import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;

import 'analytics.dart';
import 'credentials.dart';
import 'generated/server_constants.dart';
import 'list_string.dart';
import 'models.dart';
import 'signed_media_url.dart';
import 'signing_interceptor.dart';

/// Why a request was turned away, from `X-Bakabase-Remote-Access` or
/// `X-Bakabase-Access` response headers.
enum RemoteAccessDenial {
  disabled,
  hostOnly,
  pathNotServable,
  transcodeDisabled,
  runsOnUserMachine,
  unauthenticated,
  signatureExpired,
  deviceRevoked,
  passwordRequired,
  unknown,
}

class ApiException implements Exception {
  ApiException(this.message, {this.denial, this.statusCode});

  final String message;
  final RemoteAccessDenial? denial;
  final int? statusCode;

  @override
  String toString() => message;
}

/// Filter options for a single property facet in `POST /resource/search`.
class PropertyFilterClause {
  const PropertyFilterClause({
    required this.propertyPool,
    required this.propertyId,
    required this.values,
    this.operation = SearchOperation.inList,
  });

  final int propertyPool;
  final int propertyId;
  final List<String> values;
  final int operation;
}

/// Typed HTTP client over a single Bakabase server node.
class BakabaseApiClient {
  BakabaseApiClient(
    this.baseUrl, {
    DeviceCredentials? credentials,
    Duration clockOffset = Duration.zero,
    String? accessSessionCookie,
    void Function(RemoteAccessDenial denial)? onDenied,
    HttpClientAdapter? httpClientAdapter,
    Duration connectTimeout = const Duration(seconds: 6),
  }) : _credentials = credentials,
       _clockOffset = clockOffset,
       _accessSessionCookie = accessSessionCookie,
       _onDenied = onDenied,
       _dio = Dio(
         BaseOptions(
           baseUrl: baseUrl,
           connectTimeout: connectTimeout,
           receiveTimeout: const Duration(seconds: 30),
           followRedirects: false,
           validateStatus: (_) => true,
         ),
       ) {
    if (httpClientAdapter != null) {
      _dio.httpClientAdapter = httpClientAdapter;
    }
    if (credentials != null) {
      _dio.interceptors.add(
        DeviceSigningInterceptor(
          credentials: () => credentials,
          clockOffset: () => clockOffset,
        ),
      );
    }
  }

  final String baseUrl;
  final Dio _dio;
  AnalyticsBinding? analytics;

  final DeviceCredentials? _credentials;
  final Duration _clockOffset;
  String? _accessSessionCookie;
  final void Function(RemoteAccessDenial denial)? _onDenied;

  bool get isPaired => _credentials != null;
  String? get deviceId => _credentials?.deviceId;
  String? get accessSessionCookie => _accessSessionCookie;

  /// Optional HTTP headers needed by image caches & media players when this
  /// unpaired device unlocked a 2.5 password-protected instance via cookie.
  Map<String, String>? get mediaHeaders => _accessSessionCookie != null
      ? <String, String>{'Cookie': _accessSessionCookie!}
      : null;

  String _signedUrl(Uri uri) {
    final credentials = _credentials;
    if (credentials == null) {
      return uri.toString();
    }
    return SignedMediaUrl.sign(
      uri,
      credentials: credentials,
      now: DateTime.now().toUtc().add(_clockOffset),
    ).toString();
  }

  Uri _thumbnailUri(String path, {int? width}) {
    final query = <String, String>{
      'path': path,
      if (width != null) 'w': width.toString(),
    };
    return Uri.parse(
      baseUrl,
    ).replace(path: '/tool/thumbnail', queryParameters: query);
  }

  Uri _rawFileUri(String path) => Uri.parse(
    baseUrl,
  ).replace(path: '/file/raw', queryParameters: {'fullname': path});

  Uri _playFileUri(String path) => Uri.parse(
    baseUrl,
  ).replace(path: '/file/play', queryParameters: {'fullname': path});

  /// Stable, token-free cache key for thumbnails so per-second `?bkbt=` tokens
  /// never defeat `CachedNetworkImage` disk/memory caching.
  String thumbnailCacheKey(String path, {int? width}) =>
      _thumbnailUri(path, width: width).toString();

  /// Stable, token-free cache key for streamed media (comic pages, etc.).
  String streamCacheKey(String path, {String? delivery}) {
    final usePlay = delivery == 'play' ||
        (delivery == null &&
            path.contains(ServerProtocolConstants.archiveEntrySeparator));
    return (usePlay ? _playFileUri(path) : _rawFileUri(path)).toString();
  }

  String thumbnailUrl(String path, {int? width}) =>
      _signedUrl(_thumbnailUri(path, width: width));

  String rawFileUrl(String path) => _signedUrl(_rawFileUri(path));

  String playFileUrl(String path) => _signedUrl(_playFileUri(path));

  String streamUrl(String path, {String? delivery}) {
    final usePlay = delivery == 'play' ||
        (delivery == null &&
            path.contains(ServerProtocolConstants.archiveEntrySeparator));
    return usePlay ? playFileUrl(path) : rawFileUrl(path);
  }

  String mediaItemUrl(ResourceMediaItem item) =>
      streamUrl(item.key, delivery: item.delivery);

  String subtitleUrl(ResourceSubtitle subtitle) =>
      streamUrl(subtitle.key, delivery: subtitle.delivery);

  // ---------------------------------------------------------------------------
  // Handshake & Access Password (2.5)
  // ---------------------------------------------------------------------------

  Future<ServerInfo> serverInfo() async {
    final data = await _get('/remote-access/server-info');
    return ServerInfo.fromJson(_dataOf(data));
  }

  /// Unlocks a 2.5 password-protected instance via `POST /access/session`.
  /// Returns the captured `Cookie` header value on success (204), or throws
  /// [ApiException] on 401 (invalid password) / 429 (rate-limited).
  Future<String?> unlockPassword(String password) async {
    final Response<dynamic> response;
    try {
      response = await _dio.post<dynamic>(
        '/access/session',
        data: {'password': password},
      );
    } on DioException catch (e) {
      throw ApiException('Could not reach the server: ${e.message}');
    }

    final status = response.statusCode ?? 0;
    if (status == 204 || (status >= 200 && status < 300)) {
      final rawCookies = response.headers['set-cookie'];
      if (rawCookies != null && rawCookies.isNotEmpty) {
        final pairs = rawCookies
            .map((c) => c.split(';').first.trim())
            .where((c) => c.isNotEmpty)
            .toList();
        if (pairs.isNotEmpty) {
          _accessSessionCookie = pairs.join('; ');
        }
      }
      return _accessSessionCookie;
    }

    if (status == 401) {
      throw ApiException(
        'Incorrect password.',
        denial: RemoteAccessDenial.passwordRequired,
        statusCode: 401,
      );
    }
    if (status == 429) {
      throw ApiException('Too many attempts.', statusCode: 429);
    }
    throw ApiException(
      _messageOf(response.data) ?? 'Server error ($status).',
      statusCode: status,
    );
  }

  Future<AnalyticsConfig> analyticsInfo() async =>
      AnalyticsConfig.fromJson(_dataOf(await _get('/app/analytics-info')));

  // ---------------------------------------------------------------------------
  // Overview, Libraries & Saved Searches
  // ---------------------------------------------------------------------------

  Future<DashboardOverview> dashboardOverview() async {
    final data = await _get('/dashboard/overview');
    return DashboardOverview.fromJson(_dataOf(data));
  }

  Future<List<MediaLibrary>> mediaLibraries() async {
    final data = await _get('/media-library-v2');
    return _listOf(data).map(MediaLibrary.fromJson).toList();
  }

  Future<List<SavedSearchItem>> savedSearches() async {
    final data = await _get('/resource/saved-searches');
    return _listOf(data).map(SavedSearchItem.fromJson).toList();
  }

  // ---------------------------------------------------------------------------
  // Resource Search & Filters
  // ---------------------------------------------------------------------------

  /// Builds the `POST /resource/search` body. Static and pure so the filter and
  /// order DSL is unit-testable.
  static Map<String, dynamic> buildSearchBody({
    String? keyword,
    int? mediaLibraryId,
    int? parentId,
    bool likedOnly = false,
    bool unplayedOnly = false,
    double? minRating,
    List<PropertyFilterClause> propertyFilters = const [],
    Map<String, dynamic>? savedSearch,
    int page = 1,
    int pageSize = 60,
    int? sortProperty,
    bool sortAsc = false,
  }) {
    final base = <String, dynamic>{
      'page': page,
      'pageSize': pageSize,
    };

    // Preserve saved-search base filters/orders/tags/keyword when active.
    final baseKeyword = savedSearch?['keyword'] as String?;
    final effectiveKeyword = (keyword != null && keyword.trim().isNotEmpty)
        ? keyword.trim()
        : (baseKeyword != null && baseKeyword.trim().isNotEmpty
              ? baseKeyword.trim()
              : null);
    if (effectiveKeyword != null) {
      base['keyword'] = effectiveKeyword;
    }

    if (sortProperty != null) {
      base['orders'] = [
        {'property': sortProperty, 'asc': sortAsc},
      ];
    } else if (savedSearch?['orders'] is List &&
        (savedSearch!['orders'] as List).isNotEmpty) {
      base['orders'] = savedSearch['orders'];
    }

    if (savedSearch?['tags'] is List &&
        (savedSearch!['tags'] as List).isNotEmpty) {
      base['tags'] = savedSearch['tags'];
    }

    final extraFilters = <Map<String, dynamic>>[];

    if (mediaLibraryId != null) {
      extraFilters.add({
        'propertyPool': PropertyPool.internal,
        'propertyId': InternalProperty.mediaLibraryV2Multi,
        'operation': SearchOperation.inList,
        'dbValue': serializeListString([mediaLibraryId.toString()]),
        'disabled': false,
      });
    }

    if (parentId != null) {
      extraFilters.add({
        'propertyPool': PropertyPool.internal,
        'propertyId': InternalProperty.parentResource,
        'operation': SearchOperation.equals,
        'dbValue': parentId.toString(),
        'disabled': false,
      });
    }

    if (likedOnly) {
      extraFilters.add({
        'propertyPool': PropertyPool.internal,
        'propertyId': InternalProperty.isLiked,
        'operation': SearchOperation.equals,
        'dbValue': 'true',
        'disabled': false,
      });
    }

    if (unplayedOnly) {
      extraFilters.add({
        'propertyPool': PropertyPool.internal,
        'propertyId': InternalProperty.playedAt,
        'operation': SearchOperation.isNull,
        'disabled': false,
      });
    }

    if (minRating != null && minRating > 0) {
      extraFilters.add({
        'propertyPool': PropertyPool.reserved,
        'propertyId': ReservedProperty.rating,
        'operation': SearchOperation.greaterThanOrEquals,
        'dbValue': minRating.toString(),
        'disabled': false,
      });
    }

    for (final clause in propertyFilters) {
      if (clause.values.isEmpty) continue;
      extraFilters.add({
        'propertyPool': clause.propertyPool,
        'propertyId': clause.propertyId,
        'operation': clause.operation,
        'dbValue': clause.operation == SearchOperation.inList
            ? serializeListString(clause.values)
            : clause.values.first,
        'disabled': false,
      });
    }

    final savedGroup = savedSearch?['group'];
    if (savedGroup is Map<String, dynamic> && extraFilters.isNotEmpty) {
      base['group'] = {
        'combinator': SearchCombinator.and,
        'disabled': false,
        'groups': [savedGroup],
        'filters': extraFilters,
      };
    } else if (savedGroup is Map<String, dynamic>) {
      base['group'] = savedGroup;
    } else if (extraFilters.isNotEmpty) {
      base['group'] = {
        'combinator': SearchCombinator.and,
        'disabled': false,
        'filters': extraFilters,
      };
    }

    return base;
  }

  Future<SearchResult> search({
    String? keyword,
    int? mediaLibraryId,
    int? parentId,
    bool likedOnly = false,
    bool unplayedOnly = false,
    double? minRating,
    List<PropertyFilterClause> propertyFilters = const [],
    Map<String, dynamic>? savedSearch,
    int page = 1,
    int pageSize = 60,
    int? sortProperty,
    bool sortAsc = false,
  }) async {
    final response = await _request(
      'POST',
      '/resource/search',
      queryParameters: {
        'additionalItems': ResourceAdditionalItem.all,
        'saveSearch': false,
      },
      body: buildSearchBody(
        keyword: keyword,
        mediaLibraryId: mediaLibraryId,
        parentId: parentId,
        likedOnly: likedOnly,
        unplayedOnly: unplayedOnly,
        minRating: minRating,
        propertyFilters: propertyFilters,
        savedSearch: savedSearch,
        page: page,
        pageSize: pageSize,
        sortProperty: sortProperty,
        sortAsc: sortAsc,
      ),
    );

    final resources = (response['data'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(ResourceSummary.fromJson)
        .toList();

    return SearchResult(
      resources: resources,
      totalCount: (response['totalCount'] as num?)?.toInt() ?? resources.length,
      page: (response['pageIndex'] as num?)?.toInt() ?? page,
      pageSize: (response['pageSize'] as num?)?.toInt() ?? pageSize,
    );
  }

  Future<List<ResourceSummary>> resourcesByIds(List<int> ids) async {
    if (ids.isEmpty) return const [];
    final response = await _request(
      'GET',
      '/resource/keys',
      queryParameters: {
        'ids': ids,
        'additionalItems': ResourceAdditionalItem.all,
      },
    );
    return _listOf(response).map(ResourceSummary.fromJson).toList();
  }

  Future<ResourceSummary?> resourceById(int id) async {
    final list = await resourcesByIds([id]);
    return list.isEmpty ? null : list.first;
  }

  Future<RandomPlayablePick?> randomPlayableCandidate() async {
    final response = await _get('/resource/play/random/candidate');
    final data = response['data'];
    if (data is Map<String, dynamic>) {
      return RandomPlayablePick.fromJson(data);
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // S1: Unified Media Manifest + S2: Consumption Progress
  // ---------------------------------------------------------------------------

  Future<ResourceMediaManifest> mediaManifest(int resourceId) async {
    final response = await _get('/resource/$resourceId/media-manifest');
    return ResourceMediaManifest.fromJson(_dataOf(response));
  }

  Future<List<ConsumptionProgress>> inProgressConsumption({
    int pageSize = 20,
    bool includeCompleted = false,
  }) async {
    final response = await _request(
      'GET',
      '/play-history/progress/in-progress',
      queryParameters: {
        'pageSize': pageSize,
        'includeCompleted': includeCompleted,
      },
    );
    return _listOf(response).map(ConsumptionProgress.fromJson).toList();
  }

  Future<Map<int, ConsumptionProgress>> consumptionProgressByResources(
    List<int> ids,
  ) async {
    if (ids.isEmpty) return const {};
    final response = await _request(
      'GET',
      '/play-history/progress/by-resources',
      queryParameters: {'ids': ids},
    );
    final result = <int, ConsumptionProgress>{};
    for (final raw in _listOf(response)) {
      final p = ConsumptionProgress.fromJson(raw);
      result[p.resourceId] = p;
    }
    return result;
  }

  Future<ConsumptionProgress?> consumptionProgressFor(int resourceId) async {
    final response = await _get('/play-history/progress/$resourceId');
    final data = response['data'];
    if (data is Map<String, dynamic>) {
      return ConsumptionProgress.fromJson(data);
    }
    return null;
  }

  Future<ConsumptionProgress> saveConsumptionProgress(
    ConsumptionProgress progress,
  ) async {
    final response = await _request(
      'PUT',
      '/play-history/progress/${progress.resourceId}',
      body: progress.toInputJson(),
    );
    return ConsumptionProgress.fromJson(_dataOf(response));
  }

  Future<void> deleteConsumptionProgress(int resourceId) =>
      _request('DELETE', '/play-history/progress/$resourceId');

  // ---------------------------------------------------------------------------
  // Resource Interactions (Like, Rating, Pin, Cover, Properties, Translate)
  // ---------------------------------------------------------------------------

  static double? ratingFromResourceJson(Map<String, dynamic> json) {
    final properties = json['properties'];
    if (properties is! Map<String, dynamic>) return null;
    final reserved = properties['${PropertyPool.reserved}'];
    if (reserved is! Map<String, dynamic>) return null;
    final rating = reserved['${ReservedProperty.rating}'];
    if (rating is! Map<String, dynamic>) return null;
    final values = rating['values'];
    if (values is! List || values.isEmpty) return null;
    final first = values.first;
    if (first is! Map<String, dynamic>) return null;
    final value = first['value'];
    return value is num ? value.toDouble() : null;
  }

  Future<int> incrementLike(int resourceId) async {
    final response = await _request('POST', '/resource/$resourceId/likes');
    return (response['data'] as num?)?.toInt() ?? 1;
  }

  Future<int> resetLike(int resourceId) async {
    final response = await _request('DELETE', '/resource/$resourceId/likes');
    return (response['data'] as num?)?.toInt() ?? 0;
  }

  Future<void> pinResource(int resourceId, bool pin) => _request(
    'PUT',
    '/resource/$resourceId/pin',
    queryParameters: {'pin': pin},
  );

  Future<void> setRating(int resourceId, double? rating) => putPropertyValue(
    resourceId,
    propertyId: ReservedProperty.rating,
    isCustomProperty: false,
    value: rating?.toString(),
  );

  Future<void> putPropertyValue(
    int resourceId, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) => _request(
    'PUT',
    '/resource/$resourceId/property-value',
    body: {
      'propertyId': propertyId,
      'isCustomProperty': isCustomProperty,
      'value': value,
    },
  );

  Future<void> markPlayed(int resourceId, {String? item}) => _request(
    'POST',
    '/resource/$resourceId/played-at',
    queryParameters: {'item': ?item},
  );

  Future<void> unmarkPlayed(int resourceId) =>
      _request('DELETE', '/resource/$resourceId/played-at');

  Future<List<String>> coverCandidates(int resourceId) async {
    final response = await _get('/resource/$resourceId/cover/candidates');
    return (response['data'] as List<dynamic>? ?? const [])
        .whereType<String>()
        .toList();
  }

  Future<void> setCoverFromFile(int resourceId, String filePath) => _request(
    'PUT',
    '/resource/$resourceId/cover/from-file',
    body: {'filePath': filePath, 'saveMode': 1},
  );

  Future<ResourceHierarchyContext> hierarchyContext(int resourceId) async {
    final response = await _get('/resource/$resourceId/hierarchy-context');
    return ResourceHierarchyContext.fromJson(_dataOf(response));
  }

  Future<List<ResourceSourceLinkItem>> sourceLinks(int resourceId) async {
    final response = await _get('/resource/$resourceId/source-links');
    return _listOf(response).map(ResourceSourceLinkItem.fromJson).toList();
  }

  Future<List<PropertyDefinition>> propertiesByPool(int pool) async {
    final response = await _get('/property/pool/$pool');
    return _listOf(response).map(PropertyDefinition.fromJson).toList();
  }

  Future<Map<String, int>> propertyValueCounts(
    int pool,
    int propertyId, {
    Map<String, dynamic>? searchBody,
  }) async {
    final response = await _request(
      'POST',
      '/property/pool/$pool/id/$propertyId/value-resource-counts',
      body: searchBody ?? const {'page': 1, 'pageSize': 1},
    );
    final data = response['data'];
    if (data is! Map<String, dynamic>) return const {};
    final counts = data['counts'];
    if (counts is! Map<String, dynamic>) return const {};
    return counts.map((k, v) => MapEntry(k, (v as num?)?.toInt() ?? 0));
  }

  Future<List<PropertyTranslationItem>> translateResource(
    int resourceId, {
    required String targetLanguage,
  }) async {
    final response = await _request(
      'POST',
      '/ai/resource/$resourceId/translate',
      body: {'targetLanguage': targetLanguage},
    );
    final data = _dataOf(response);
    return (data['translations'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PropertyTranslationItem.fromJson)
        .toList();
  }

  // ---------------------------------------------------------------------------
  // Playlists, Collections, Play History & Notifications
  // ---------------------------------------------------------------------------

  Future<List<PlaylistSummary>> playlists() async {
    final response = await _get('/playlist');
    return _listOf(response).map(PlaylistSummary.fromJson).toList();
  }

  Future<PlaylistSummary?> playlistById(int id) async {
    final response = await _get('/playlist/$id');
    final data = response['data'];
    return data is Map<String, dynamic>
        ? PlaylistSummary.fromJson(data)
        : null;
  }

  Future<void> addPlaylist(String name, {List<int> resourceIds = const []}) =>
      _request(
        'POST',
        '/playlist',
        body: {
          'name': name,
          if (resourceIds.isNotEmpty)
            'items': [
              for (final id in resourceIds) {'type': 1, 'resourceId': id},
            ],
        },
      );

  Future<void> patchPlaylistItems(
    int playlistId,
    List<PlaylistItemModel> items,
  ) => _request(
    'PATCH',
    '/playlist/$playlistId',
    body: {
      'items': [for (final item in items) item.toJson()],
    },
  );

  Future<void> addResourceToPlaylist(int playlistId, int resourceId) async {
    final existing = await playlistById(playlistId);
    if (existing == null) return;
    if (existing.containsResource(resourceId)) return;
    final updated = [
      ...existing.items,
      PlaylistItemModel(type: 1, resourceId: resourceId),
    ];
    await patchPlaylistItems(playlistId, updated);
  }

  Future<void> removeResourceFromPlaylist(
    int playlistId,
    int resourceId,
  ) async {
    final existing = await playlistById(playlistId);
    if (existing == null) return;
    final updated = existing.items
        .where((item) => !item.matchesResource(resourceId))
        .toList(growable: false);
    if (updated.length == existing.items.length) return;
    await patchPlaylistItems(playlistId, updated);
  }

  Future<void> deletePlaylist(int id) => _request('DELETE', '/playlist/$id');

  Future<BatchPlayPlaylistSnapshot?> playlistBatchSnapshot(
    int playlistId,
  ) async {
    final response = await _get(
      '/player/playlist/$playlistId/batch-play/snapshot',
    );
    final data = response['data'];
    return data is Map<String, dynamic>
        ? BatchPlayPlaylistSnapshot.fromJson(data)
        : null;
  }

  Future<List<ResourceCollectionItem>> collections() async {
    final response = await _request(
      'GET',
      '/collection',
      queryParameters: {'withProgress': true},
    );
    return _listOf(response).map(ResourceCollectionItem.fromJson).toList();
  }

  Future<CollectionMemberPageModel> collectionMembers(
    int collectionId, {
    int filter = CollectionMemberFilter.all,
    int pageIndex = 1,
    int pageSize = 60,
  }) async {
    final response = await _request(
      'GET',
      '/collection/$collectionId/members',
      queryParameters: {
        'filter': filter,
        'pageIndex': pageIndex,
        'pageSize': pageSize,
      },
    );
    return CollectionMemberPageModel.fromJson(_dataOf(response));
  }

  Future<(List<PlayHistoryEntry>, int)> playHistory({
    int page = 1,
    int pageSize = 50,
  }) async {
    final response = await _request(
      'GET',
      '/play-history',
      queryParameters: {'pageIndex': page, 'pageSize': pageSize},
    );
    final entries = _listOf(response).map(PlayHistoryEntry.fromJson).toList();
    return (
      entries,
      (response['totalCount'] as num?)?.toInt() ?? entries.length,
    );
  }

  Future<List<AppNotificationItem>> notifications({
    int pageIndex = 1,
    int pageSize = 30,
  }) async {
    final response = await _request(
      'GET',
      '/notification',
      queryParameters: {'pageIndex': pageIndex, 'pageSize': pageSize},
    );
    return _listOf(response).map(AppNotificationItem.fromJson).toList();
  }

  Future<int> unreadNotificationCount() async {
    final response = await _get('/notification/unread-count');
    return (response['data'] as num?)?.toInt() ?? 0;
  }

  Future<void> markNotificationsRead({List<int>? ids}) =>
      _request('POST', '/notification/mark-read', body: {'ids': ids});

  // ---------------------------------------------------------------------------
  // Remote Devices & Pairing Approvals
  // ---------------------------------------------------------------------------

  Future<List<RemoteDevice>> devices() async => _listOf(
    await _get('/remote-access/devices'),
  ).map(RemoteDevice.fromJson).whereType<RemoteDevice>().toList();

  Future<List<PendingPairingRequest>> pairingRequests() async => _listOf(
    await _get('/remote-access/pairing/requests'),
  ).map(PendingPairingRequest.fromJson).whereType<PendingPairingRequest>().toList();

  Future<void> approvePairingRequest(String requestId) =>
      _request('POST', '/remote-access/pairing/requests/$requestId/approve');

  Future<void> rejectPairingRequest(String requestId) =>
      _request('POST', '/remote-access/pairing/requests/$requestId/reject');

  Future<void> revokeDevice(String deviceId) =>
      _request('DELETE', '/remote-access/devices/$deviceId');

  Future<void> renameDevice(String deviceId, String name) => _request(
    'PUT',
    '/remote-access/devices/$deviceId/name',
    body: {'name': name},
  );

  // ---------------------------------------------------------------------------
  // Phase 4: Remote Acquisition, Download Center & Archive Upload
  // ---------------------------------------------------------------------------

  Future<List<RemoteAcquisitionTask>> acquisitions({int? status}) async {
    final response = await _request(
      'GET',
      '/acquisition',
      queryParameters: {'status': ?status},
    );
    return _listOf(response).map(RemoteAcquisitionTask.fromJson).toList();
  }

  Future<RemoteAcquisitionTask> createAcquisitionFromUrl(String url) async {
    final response = await _request(
      'POST',
      '/acquisition/from-url',
      body: {'url': url.trim()},
    );
    return RemoteAcquisitionTask.fromJson(_dataOf(response));
  }

  Future<void> resumeAcquisition(
    int id, {
    String? password,
    String? signalJson,
  }) =>
      _request(
        'POST',
        '/acquisition/$id/resume',
        body: {
          'signalJson': signalJson ??
              jsonEncode({
                'password': ?password,
              }),
        },
      );

  Future<void> retryAcquisition(int id) =>
      _request('POST', '/acquisition/$id/retry');

  Future<void> cancelAcquisition(int id) =>
      _request('POST', '/acquisition/$id/cancel');

  Future<List<RemoteDownloadTask>> downloadCenterTasks() async {
    final response = await _get('/download-center/tasks');
    return _listOf(response).map(RemoteDownloadTask.fromJson).toList();
  }

  Future<void> startDownloadCenterTask(String id) =>
      _request('POST', '/download-center/tasks/${Uri.encodeComponent(id)}/start');

  Future<void> stopDownloadCenterTask(String id) =>
      _request('POST', '/download-center/tasks/${Uri.encodeComponent(id)}/stop');

  Future<void> retryDownloadCenterTask(String id) =>
      _request('POST', '/download-center/tasks/${Uri.encodeComponent(id)}/retry');

  Future<void> deleteDownloadCenterTask(String id) =>
      _request('DELETE', '/download-center/tasks/${Uri.encodeComponent(id)}');

  /// Uploads a local mobile file into this server's managed mobile inbox and
  /// registers it as a Resource (optionally mapped to [mediaLibraryId]).
  Future<ArchiveUploadResult> archiveUploadLocalFile(
    File file, {
    int? mediaLibraryId,
    String? subFolder,
  }) async {
    final formData = FormData.fromMap({
      'file': await MultipartFile.fromFile(
        file.path,
        filename: p.basename(file.path),
      ),
      'mediaLibraryId': ?mediaLibraryId,
      if (subFolder != null && subFolder.trim().isNotEmpty)
        'subFolder': subFolder.trim(),
    });
    final response = await _request(
      'POST',
      '/resource/archive-upload',
      body: formData,
    );
    return ArchiveUploadResult.fromJson(_dataOf(response));
  }

  // ---------------------------------------------------------------------------
  // P2 (C3 & C4): Preference Engine + Bulk / Resource Management
  // ---------------------------------------------------------------------------

  Future<List<PreferenceProfileItem>> preferenceProfiles() async {
    final response = await _get('/preference/profiles');
    return _listOf(response).map(PreferenceProfileItem.fromJson).toList();
  }

  Future<List<ResourcePreferenceDiagnosis>> preferenceDiagnosis(
    int resourceId,
  ) async {
    final response = await _get('/preference/resource/$resourceId/diagnosis');
    return _listOf(response).map(ResourcePreferenceDiagnosis.fromJson).toList();
  }

  Future<List<SimilarResourceItem>> similarResources(
    int resourceId, {
    int count = 12,
  }) async {
    final response = await _request(
      'GET',
      '/preference/resource/$resourceId/similar',
      queryParameters: {'count': count},
    );
    return _listOf(response).map(SimilarResourceItem.fromJson).toList();
  }

  /// Records a Like (`1`) or Dislike (`-1`) feedback verdict for a resource.
  Future<void> recordPreferenceFeedback({
    required int resourceId,
    required int verdict,
    int? profileId,
  }) => _request(
    'POST',
    '/preference/feedback',
    body: {
      'resourceId': resourceId,
      'verdict': verdict,
      'profileId': ?profileId,
    },
  );

  Future<void> revokePreferenceFeedback(int resourceId) => _request(
    'POST',
    '/preference/feedback/revoke-target',
    body: {'resourceId': resourceId},
  );

  Future<void> bulkPutPropertyValue(
    List<int> resourceIds, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) => _request(
    'PUT',
    '/resource/bulk/property-value',
    body: {
      'resourceIds': resourceIds,
      'propertyId': propertyId,
      'isCustomProperty': isCustomProperty,
      'value': value,
    },
  );

  Future<void> bulkDeleteResources(
    List<int> ids, {
    bool deleteFiles = false,
  }) => _request(
    'POST',
    '/resource/bulk-delete',
    body: {'ids': ids, 'deleteFiles': deleteFiles},
  );

  /// Clears enhancement records for [resourceIds] so the server Enhancement
  /// background task re-scrapes fresh metadata for them.
  Future<void> reEnhanceResources(List<int> resourceIds) => _request(
    'DELETE',
    '/resources/enhancements',
    body: resourceIds,
  );

  // ---------------------------------------------------------------------------
  // P3: Saved Search CRUD, Playlist/Collection Management, Sync & Storage
  // ---------------------------------------------------------------------------

  Future<SavedSearchItem?> saveNewSearch({
    required Map<String, dynamic> search,
    String? name,
    String? color,
  }) async {
    final created = await _request(
      'POST',
      '/resource/saved-search',
      body: {'search': search, 'color': ?color},
    );
    final raw = created['data'];
    if (raw is! Map<String, dynamic>) return null;
    final item = SavedSearchItem.fromJson(raw);
    final trimmedName = name?.trim();
    if (trimmedName != null && trimmedName.isNotEmpty) {
      await renameSavedSearch(item.id, trimmedName);
      return SavedSearchItem(
        id: item.id,
        name: trimmedName,
        color: item.color,
        search: item.search,
      );
    }
    return item;
  }

  Future<void> renameSavedSearch(String id, String name) => _request(
    'PUT',
    '/resource/saved-search',
    queryParameters: {'id': id},
    body: jsonEncode(name.trim()),
  );

  Future<void> recolorSavedSearch(String id, String? color) => _request(
    'PUT',
    '/resource/saved-search/color',
    queryParameters: {'id': id},
    body: jsonEncode(color),
  );

  Future<void> deleteSavedSearch(String id) => _request(
    'DELETE',
    '/resource/saved-search',
    queryParameters: {'id': id},
  );

  Future<void> renamePlaylist(int id, String name) => _request(
    'PATCH',
    '/playlist/$id',
    body: {'name': name.trim()},
  );

  Future<void> updatePlaylistItems(int id, List<PlaylistItemModel> items) =>
      _request(
        'PATCH',
        '/playlist/$id',
        body: {'items': [for (final i in items) i.toJson()]},
      );

  Future<ResourceCollectionItem?> createCollection({
    required String name,
    String? description,
    String? color,
  }) async {
    final res = await _request(
      'POST',
      '/collection',
      body: {
        'name': name.trim(),
        'description': ?description,
        'color': ?color,
      },
    );
    final data = res['data'];
    return data is Map<String, dynamic>
        ? ResourceCollectionItem.fromJson(data)
        : null;
  }

  Future<ResourceCollectionItem?> updateCollection(
    int id, {
    required String name,
    String? description,
    String? color,
  }) async {
    final res = await _request(
      'PUT',
      '/collection/$id',
      body: {
        'name': name.trim(),
        'description': description,
        'color': color,
      },
    );
    final data = res['data'];
    return data is Map<String, dynamic>
        ? ResourceCollectionItem.fromJson(data)
        : null;
  }

  Future<void> deleteCollection(int id) => _request('DELETE', '/collection/$id');

  Future<Set<int>> collectionIdsForResource(int resourceId) async {
    final res = await _request(
      'GET',
      '/resource/collections',
      queryParameters: {'resourceIds': [resourceId]},
    );
    final data = res['data'];
    if (data is Map) {
      final list = data['$resourceId'] ?? data[resourceId];
      if (list is List) {
        return list.whereType<num>().map((e) => e.toInt()).toSet();
      }
    }
    return const {};
  }

  Future<void> addCollectionMembers(int collectionId, List<int> resourceIds) =>
      _request(
        'POST',
        '/collection/$collectionId/members',
        body: {'resourceIds': resourceIds},
      );

  Future<void> removeCollectionMembers(
    int collectionId,
    List<int> resourceIds,
  ) => _request(
    'DELETE',
    '/collection/$collectionId/members',
    body: {'resourceIds': resourceIds},
  );

  Future<void> setCollectionMemberIgnored(
    int collectionId,
    int resourceId,
    bool ignored,
  ) => _request(
    'PUT',
    '/collection/$collectionId/members/$resourceId/ignored',
    queryParameters: {'ignored': ignored},
  );

  Future<PathMarkSyncStatusModel> pathMarkSyncStatus() async {
    final res = await _get('/path-mark/sync-status');
    return PathMarkSyncStatusModel.fromJson(_dataOf(res));
  }

  Future<void> startPathMarkSyncAll() => _request('POST', '/path-mark/sync/start-all');

  Future<void> forceResyncAllPathMarks() =>
      _request('POST', '/path-mark/sync/force-all');

  Future<AppStorageUsageModel> appStorageUsage({bool forceRefresh = false}) async {
    final res = await _request(
      'GET',
      '/app/storage-usage',
      queryParameters: {'forceRefresh': forceRefresh},
    );
    return AppStorageUsageModel.fromJson(_dataOf(res));
  }

  // ---------------------------------------------------------------------------
  // Internal HTTP plumbing
  // ---------------------------------------------------------------------------

  Future<Map<String, dynamic>> _get(String path) => _request('GET', path);

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, dynamic>? queryParameters,
    Object? body,
  }) async {
    final headers = <String, dynamic>{};
    if (path != '/app/analytics-info') {
      final analyticsHeaders = analytics?.requestHeaders(
        Uri.parse(baseUrl).resolve(path),
        MobileAnalytics.newId(),
      );
      if (analyticsHeaders != null) {
        headers.addAll(analyticsHeaders);
      }
    }
    if (_accessSessionCookie != null) {
      headers['Cookie'] = _accessSessionCookie!;
    }

    final Response<dynamic> response;
    try {
      response = await _dio.request<dynamic>(
        path,
        data: body,
        queryParameters: queryParameters,
        options: Options(
          method: method,
          headers: headers.isEmpty ? null : headers,
        ),
      );
    } on DioException catch (e) {
      throw ApiException('Could not reach the server: ${e.message}');
    }

    final status = response.statusCode ?? 0;

    // 2.5 instance password gate returns 401 + X-Bakabase-Access: PasswordRequired.
    final accessHeader = response.headers.value('X-Bakabase-Access');
    if (accessHeader == 'PasswordRequired' && status == 401) {
      _onDenied?.call(RemoteAccessDenial.passwordRequired);
      throw ApiException(
        'PasswordRequired',
        denial: RemoteAccessDenial.passwordRequired,
        statusCode: 401,
      );
    }

    final denialHeader = response.headers.value('X-Bakabase-Remote-Access');
    if (denialHeader != null && (status == 403 || status == 401)) {
      final denial = parseDenial(denialHeader);
      if (denial == RemoteAccessDenial.deviceRevoked ||
          denial == RemoteAccessDenial.signatureExpired) {
        _onDenied?.call(denial);
      }
      throw ApiException(
        _messageOf(response.data) ?? 'The server refused this request.',
        denial: denial,
        statusCode: status,
      );
    }

    if (status < 200 || status >= 300) {
      throw ApiException(
        _messageOf(response.data) ?? 'Server error ($status).',
        statusCode: status,
      );
    }

    final data = response.data;
    if (data is! Map<String, dynamic>) {
      throw ApiException('Unexpected response shape from $path.');
    }

    final code = (data['code'] as num?)?.toInt() ?? 0;
    if (code != 0) {
      throw ApiException(
        data['message'] as String? ?? 'Server reported error $code.',
        statusCode: status,
      );
    }

    return data;
  }

  static Map<String, dynamic> _dataOf(Map<String, dynamic> envelope) {
    final data = envelope['data'];
    if (data is Map<String, dynamic>) return data;
    throw ApiException('Response carried no data.');
  }

  static List<Map<String, dynamic>> _listOf(Map<String, dynamic> envelope) {
    return (envelope['data'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
  }

  static String? _messageOf(dynamic data) =>
      data is Map<String, dynamic> ? data['message'] as String? : null;

  static RemoteAccessDenial parseDenial(String value) => switch (value) {
    'Disabled' => RemoteAccessDenial.disabled,
    'HostOnly' => RemoteAccessDenial.hostOnly,
    'PathNotServable' => RemoteAccessDenial.pathNotServable,
    'TranscodeDisabled' => RemoteAccessDenial.transcodeDisabled,
    'RunsOnUserMachine' => RemoteAccessDenial.runsOnUserMachine,
    'Unauthenticated' => RemoteAccessDenial.unauthenticated,
    'SignatureExpired' => RemoteAccessDenial.signatureExpired,
    'DeviceRevoked' => RemoteAccessDenial.deviceRevoked,
    'PasswordRequired' => RemoteAccessDenial.passwordRequired,
    _ => RemoteAccessDenial.unknown,
  };
}
