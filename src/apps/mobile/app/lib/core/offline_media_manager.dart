import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show VoidCallback;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../design/baka_media_image.dart';
import '../local/local_library_db.dart';
import 'active_node.dart';
import 'analytics.dart';
import 'api_client.dart';
import 'connection.dart';
import 'models.dart';
import 'node_client.dart';

/// Metadata & local manifest for a remote resource downloaded onto this device
/// for airplane-mode reading or video/audio playback.
class OfflineMediaPackage {
  const OfflineMediaPackage({
    required this.serverId,
    required this.resourceId,
    required this.serverName,
    required this.title,
    this.coverLocalPath,
    required this.manifest,
    required this.totalBytes,
    required this.downloadedAt,
  });

  final String serverId;
  final int resourceId;
  final String serverName;
  final String title;
  final String? coverLocalPath;
  final ResourceMediaManifest manifest;
  final int totalBytes;
  final DateTime downloadedAt;

  String get cacheKey => '$serverId:$resourceId';

  String get formattedSize => formatBytes(totalBytes);

  ResourceSummary toResourceSummary() => ResourceSummary(
    id: resourceId,
    path: coverLocalPath ?? '',
    displayName: title,
    hasLocalPath: true,
    covers: coverLocalPath != null && coverLocalPath!.isNotEmpty
        ? [coverLocalPath!]
        : const [],
  );

  static String formatBytes(int bytes) {
    if (bytes <= 0) return '0 MB';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(0)} KB';
    }
    if (bytes < 1024 * 1024 * 1024) {
      return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    }
    return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
  }

  static OfflineMediaPackage fromRow(Map<String, Object?> row) {
    ResourceMediaManifest manifest;
    try {
      final decoded = jsonDecode(row['manifest_json'] as String? ?? '{}');
      manifest = decoded is Map<String, dynamic>
          ? ResourceMediaManifest.fromJson(decoded)
          : ResourceMediaManifest(
              resourceId: (row['resource_id'] as num).toInt(),
              hasLocalPath: true,
            );
    } on Object {
      manifest = ResourceMediaManifest(
        resourceId: (row['resource_id'] as num).toInt(),
        hasLocalPath: true,
      );
    }
    return OfflineMediaPackage(
      serverId: row['server_id'] as String? ?? '',
      resourceId: (row['resource_id'] as num).toInt(),
      serverName: row['server_name'] as String? ?? 'Bakabase',
      title: row['title'] as String? ?? '#${row['resource_id']}',
      coverLocalPath: row['cover_local_path'] as String?,
      manifest: manifest,
      totalBytes: (row['total_bytes'] as num?)?.toInt() ?? 0,
      downloadedAt:
          DateTime.tryParse(row['downloaded_at'] as String? ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0),
    );
  }
}

class OfflineDownloadTaskState {
  const OfflineDownloadTaskState({
    required this.serverId,
    required this.resourceId,
    required this.doneFiles,
    required this.totalFiles,
    this.error,
  });

  final String serverId;
  final int resourceId;
  final int doneFiles;
  final int totalFiles;
  final String? error;

  double get progress =>
      totalFiles > 0 ? (doneFiles / totalFiles).clamp(0.0, 1.0) : 0.0;
}

class OfflineMediaState {
  const OfflineMediaState({
    this.packages = const [],
    this.activeDownloads = const {},
    this.pendingProgressCount = 0,
  });

  final List<OfflineMediaPackage> packages;
  final Map<String, OfflineDownloadTaskState> activeDownloads;
  final int pendingProgressCount;

  int get totalBytes => packages.fold<int>(0, (sum, p) => sum + p.totalBytes);

  OfflineMediaPackage? find(String serverId, int resourceId) {
    final key = '$serverId:$resourceId';
    for (final pkg in packages) {
      if (pkg.cacheKey == key) return pkg;
    }
    return null;
  }

  OfflineDownloadTaskState? downloadFor(String serverId, int resourceId) =>
      activeDownloads['$serverId:$resourceId'];

  OfflineMediaState copyWith({
    List<OfflineMediaPackage>? packages,
    Map<String, OfflineDownloadTaskState>? activeDownloads,
    int? pendingProgressCount,
  }) => OfflineMediaState(
    packages: packages ?? this.packages,
    activeDownloads: activeDownloads ?? this.activeDownloads,
    pendingProgressCount: pendingProgressCount ?? this.pendingProgressCount,
  );
}

/// Manages downloading remote media files for offline consumption and
/// automatically replaying offline progress back to the server on reconnect.
class OfflineMediaController extends StateNotifier<OfflineMediaState> {
  OfflineMediaController({
    required Future<LocalLibraryDatabase> Function() dbLoader,
    Dio? dio,
    Future<Directory> Function()? storageDirLoader,
  }) : _dbLoader = dbLoader,
       _dio =
           dio ??
           Dio(
             BaseOptions(
               connectTimeout: const Duration(seconds: 15),
               receiveTimeout: const Duration(minutes: 5),
             ),
           ),
       _storageDirLoader = storageDirLoader ?? getApplicationSupportDirectory,
       super(const OfflineMediaState());

  final Future<LocalLibraryDatabase> Function() _dbLoader;
  final Dio _dio;
  final Future<Directory> Function() _storageDirLoader;
  final Map<String, CancelToken> _cancelTokens = {};

  static String _safeDirSegment(String raw) =>
      raw.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');

  Future<void> refresh() async {
    final db = await _dbLoader();
    final rows = await db.queryOfflineMediaPackages();
    final outbox = await db.getOfflineProgressOutbox();
    if (!mounted) return;
    state = state.copyWith(
      packages: rows.map(OfflineMediaPackage.fromRow).toList(growable: false),
      pendingProgressCount: outbox.length,
    );
  }

  /// Downloads all image pages, videos, audios, subtitles, and cover for a
  /// remote resource into app-private offline storage.
  Future<OfflineMediaPackage?> downloadResource({
    required RemoteNodeClient remote,
    required ResourceSummary resource,
    required ResourceMediaManifest manifest,
  }) async {
    final serverId = remote.server.id;
    final key = '$serverId:${resource.id}';
    if (_cancelTokens.containsKey(key)) return null;

    final cancelToken = CancelToken();
    _cancelTokens[key] = cancelToken;

    final totalFiles =
        (resource.covers.isNotEmpty ? 1 : 0) +
        manifest.totalImagePages +
        manifest.videos.length +
        manifest.audios.length +
        manifest.videos.fold<int>(0, (s, v) => s + v.subtitles.length) +
        manifest.audios.fold<int>(0, (s, a) => s + a.subtitles.length);

    var doneFiles = 0;
    void emitProgress({String? error}) {
      if (!mounted) return;
      final next = Map<String, OfflineDownloadTaskState>.from(
        state.activeDownloads,
      );
      next[key] = OfflineDownloadTaskState(
        serverId: serverId,
        resourceId: resource.id,
        doneFiles: doneFiles,
        totalFiles: totalFiles > 0 ? totalFiles : 1,
        error: error,
      );
      state = state.copyWith(activeDownloads: next);
    }

    emitProgress();

    try {
      final root = await _storageDirLoader();
      final pkgDir = Directory(
        p.join(
          root.path,
          'offline_media',
          _safeDirSegment(serverId),
          '${resource.id}',
        ),
      );
      if (!pkgDir.existsSync()) {
        await pkgDir.create(recursive: true);
      }

      var totalBytes = 0;
      var fileSeq = 0;

      Future<String> downloadToLocal(String url, String hintName) async {
        final ext = p.extension(hintName).replaceAll(RegExp(r'[^a-zA-Z0-9.]'), '');
        final safeName = '${(++fileSeq).toString().padLeft(4, '0')}${ext.isNotEmpty ? ext : '.bin'}';
        final dest = p.join(pkgDir.path, safeName);
        final headers = remote.mediaHeaders;
        await _dio.download(
          url,
          dest,
          cancelToken: cancelToken,
          options: headers != null ? Options(headers: headers) : null,
          deleteOnError: true,
        );
        final f = File(dest);
        if (f.existsSync()) {
          totalBytes += await f.length();
        }
        doneFiles++;
        emitProgress();
        return dest;
      }

      String? coverLocalPath;
      if (resource.covers.isNotEmpty) {
        try {
          final coverUrl = remote.api.thumbnailUrl(
            resource.covers.first,
            width: 640,
          );
          coverLocalPath = await downloadToLocal(coverUrl, 'cover.jpg');
        } on Object {
          // Cover is best-effort; continue downloading playable content.
          doneFiles++;
          emitProgress();
        }
      }

      final localChapters = <ResourceMediaChapter>[];
      for (final ch in manifest.imageChapters) {
        final localPages = <ResourceMediaItem>[];
        for (final page in ch.pages) {
          final url = remote.api.mediaItemUrl(page);
          final localPath = await downloadToLocal(url, page.displayName);
          localPages.add(
            ResourceMediaItem(
              key: localPath,
              displayName: page.displayName,
              mediaType: page.mediaType,
              origin: page.origin,
              isArchiveEntry: false,
              seekable: true,
              delivery: 'local',
              sizeBytes: File(localPath).existsSync()
                  ? File(localPath).lengthSync()
                  : page.sizeBytes,
            ),
          );
        }
        localChapters.add(
          ResourceMediaChapter(
            title: ch.title,
            archivePath: null,
            pages: localPages,
          ),
        );
      }

      Future<List<ResourceMediaItem>> downloadMediaItems(
        List<ResourceMediaItem> items,
      ) async {
        final out = <ResourceMediaItem>[];
        for (final item in items) {
          final url = await remote.resolvePlayableUrl(item);
          final localPath = await downloadToLocal(url, item.displayName);
          final localSubs = <ResourceSubtitle>[];
          for (final sub in item.subtitles) {
            final subUrl = await remote.resolveSubtitleUrl(sub);
            final subLocal = await downloadToLocal(subUrl, sub.displayName);
            localSubs.add(
              ResourceSubtitle(
                key: subLocal,
                displayName: sub.displayName,
                languageHint: sub.languageHint,
                delivery: 'local',
              ),
            );
          }
          out.add(
            ResourceMediaItem(
              key: localPath,
              displayName: item.displayName,
              mediaType: item.mediaType,
              origin: item.origin,
              isArchiveEntry: false,
              seekable: true,
              delivery: 'local',
              sizeBytes: File(localPath).existsSync()
                  ? File(localPath).lengthSync()
                  : item.sizeBytes,
              subtitles: localSubs,
            ),
          );
        }
        return out;
      }

      final localVideos = await downloadMediaItems(manifest.videos);
      final localAudios = await downloadMediaItems(manifest.audios);

      final localManifest = ResourceMediaManifest(
        resourceId: resource.id,
        hasLocalPath: true,
        imageChapters: localChapters,
        videos: localVideos,
        audios: localAudios,
      );

      final db = await _dbLoader();
      await db.saveOfflineMediaPackage(
        serverId: serverId,
        resourceId: resource.id,
        serverName: remote.server.name,
        title: resource.title,
        coverLocalPath: coverLocalPath,
        manifestJson: jsonEncode(localManifest.toJson()),
        totalBytes: totalBytes,
      );

      _clearActive(key);
      await refresh();
      return state.find(serverId, resource.id);
    } on Object {
      _clearActive(key);
      rethrow;
    } finally {
      _cancelTokens.remove(key);
    }
  }

  void cancelDownload(String serverId, int resourceId) {
    final key = '$serverId:$resourceId';
    _cancelTokens[key]?.cancel('user_cancelled');
    _cancelTokens.remove(key);
    _clearActive(key);
  }

  void _clearActive(String key) {
    if (!mounted) return;
    final next = Map<String, OfflineDownloadTaskState>.from(
      state.activeDownloads,
    )..remove(key);
    state = state.copyWith(activeDownloads: next);
  }

  Future<void> removeCachedResource(String serverId, int resourceId) async {
    final db = await _dbLoader();
    await db.deleteOfflineMediaPackageRow(serverId, resourceId);
    try {
      final root = await _storageDirLoader();
      final pkgDir = Directory(
        p.join(
          root.path,
          'offline_media',
          _safeDirSegment(serverId),
          '$resourceId',
        ),
      );
      if (pkgDir.existsSync()) {
        await pkgDir.delete(recursive: true);
      }
    } on Object {
      // Best-effort disk cleanup.
    }
    await refresh();
  }

  /// Replays queued offline reading/watching progress back to [connected] and
  /// returns how many entries were synced.
  Future<int> flushProgressOutbox(Connected connected) async {
    final db = await _dbLoader();
    final entries = await db.getOfflineProgressOutbox(
      serverId: connected.server.id,
    );
    if (entries.isEmpty) return 0;

    var synced = 0;
    for (final (serverId, progress) in entries) {
      try {
        await connected.api.saveConsumptionProgress(progress);
        await db.deleteOfflineProgressOutboxEntry(serverId, progress.resourceId);
        synced++;
      } on Object {
        // Keep entry in outbox for next reconnect attempt.
      }
    }
    await refresh();
    return synced;
  }
}

/// Offline-only [BakabaseNodeClient] wrapper around a single downloaded
/// [OfflineMediaPackage], allowing [ResourcePage], [ReaderPage], and
/// [PlayerPage] to run 100% offline and queue progress for automatic resync.
class OfflineCachedNodeClient extends BakabaseNodeClient {
  OfflineCachedNodeClient({
    required this.package,
    required this.db,
    this.onProgressQueued,
  });

  final OfflineMediaPackage package;
  final LocalLibraryDatabase db;
  final VoidCallback? onProgressQueued;

  @override
  String get nodeKey => 'offline:${package.cacheKey}';

  @override
  String get nodeName => '${package.serverName} (Offline)';

  @override
  bool get isLocal => true;

  @override
  bool get supportsAiTranslation => false;

  @override
  bool get supportsWebUi => false;

  @override
  bool get supportsNotifications => false;

  @override
  bool get supportsExternalStreamUrl => false;

  @override
  bool get supportsCollectionMembershipEdit => false;

  @override
  bool get supportsCollectionEdit => false;

  @override
  bool get supportsSavedSearchEdit => false;

  @override
  bool get supportsPreferenceEngine => false;

  @override
  bool get supportsResourceDelete => false;

  @override
  bool get supportsReEnhance => false;

  @override
  bool get supportsRemoteSync => false;

  @override
  bool get supportsStorageUsage => false;

  @override
  String? get webUiBaseUrl => null;

  @override
  AnalyticsBinding? get analytics => null;

  @override
  Map<String, String>? get mediaHeaders => null;

  @override
  BakaImageRef resolveThumbnail(String path, {int? width}) =>
      BakaLocalFileImageRef(path);

  @override
  BakaImageRef resolveImageItem(ResourceMediaItem item) =>
      BakaLocalFileImageRef(item.key);

  @override
  Future<String> resolvePlayableUrl(ResourceMediaItem item) async => item.key;

  @override
  Future<String> resolveSubtitleUrl(ResourceSubtitle subtitle) async =>
      subtitle.key;

  @override
  Future<ResourceSummary?> resourceById(int id) async =>
      package.toResourceSummary();

  @override
  Future<ResourceMediaManifest> mediaManifest(int resourceId) async =>
      package.manifest;

  @override
  Future<ConsumptionProgress?> consumptionProgressFor(int resourceId) =>
      db.getOfflineProgressFor(package.serverId, resourceId);

  @override
  Future<ConsumptionProgress> saveConsumptionProgress(
    ConsumptionProgress progress,
  ) async {
    await db.enqueueOfflineProgress(package.serverId, progress);
    onProgressQueued?.call();
    return progress;
  }

  @override
  Future<void> deleteConsumptionProgress(int resourceId) async {
    await db.deleteOfflineProgressOutboxEntry(package.serverId, resourceId);
    onProgressQueued?.call();
  }

  @override
  Future<void> markPlayed(int resourceId, {String? item}) async {}

  @override
  Future<void> unmarkPlayed(int resourceId) async {}

  @override
  Future<DashboardOverview> dashboardOverview() async =>
      const DashboardOverview(
        totalResourceCount: 1,
        localResourceCount: 1,
        mediaLibraryCount: 0,
        collectionCount: 0,
        pendingResourceCount: 0,
        thisWeekAddedCount: 0,
      );

  @override
  Future<List<MediaLibrary>> mediaLibraries() async => const [];

  @override
  Future<List<SavedSearchItem>> savedSearches() async => const [];

  @override
  Future<SavedSearchItem?> saveNewSearch({
    required Map<String, dynamic> search,
    required String name,
    String? color,
  }) async => null;

  @override
  Future<void> renameSavedSearch(String id, String name) async {}

  @override
  Future<void> recolorSavedSearch(String id, String? color) async {}

  @override
  Future<void> deleteSavedSearch(String id) async {}

  @override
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
  }) async => SearchResult(
    resources: [package.toResourceSummary()],
    totalCount: 1,
    page: 1,
    pageSize: pageSize,
  );

  @override
  Future<List<ResourceSummary>> resourcesByIds(List<int> ids) async =>
      ids.contains(package.resourceId) ? [package.toResourceSummary()] : const [];

  @override
  Future<RandomPlayablePick?> randomPlayableCandidate() async => null;

  @override
  Future<List<ConsumptionProgress>> inProgressConsumption({
    int pageSize = 20,
    bool includeCompleted = false,
  }) async => const [];

  @override
  Future<Map<int, ConsumptionProgress>> consumptionProgressByResources(
    List<int> ids,
  ) async => const {};

  @override
  Future<int> incrementLike(int resourceId) async => 0;

  @override
  Future<int> resetLike(int resourceId) async => 0;

  @override
  Future<void> pinResource(int resourceId, bool pin) async {}

  @override
  Future<void> setRating(int resourceId, double? rating) async {}

  @override
  Future<void> putPropertyValue(
    int resourceId, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) async {}

  @override
  Future<List<String>> coverCandidates(int resourceId) async => const [];

  @override
  Future<void> setCoverFromFile(int resourceId, String filePath) async {}

  @override
  Future<ResourceHierarchyContext> hierarchyContext(int resourceId) async =>
      const ResourceHierarchyContext();

  @override
  Future<List<ResourceSourceLinkItem>> sourceLinks(int resourceId) async =>
      const [];

  @override
  Future<List<PropertyDefinition>> propertiesByPool(int pool) async => const [];

  @override
  Future<Map<String, int>> propertyValueCounts(
    int pool,
    int propertyId, {
    Map<String, dynamic>? searchBody,
  }) async => const {};

  @override
  Future<List<PropertyTranslationItem>> translateResource(
    int resourceId, {
    required String targetLanguage,
  }) async => const [];

  @override
  Future<List<PlaylistSummary>> playlists() async => const [];

  @override
  Future<void> addPlaylist(String name, {List<int> resourceIds = const []}) async {}

  @override
  Future<void> renamePlaylist(int id, String name) async {}

  @override
  Future<void> updatePlaylistItems(int id, List<PlaylistItemModel> items) async {}

  @override
  Future<void> addResourceToPlaylist(int playlistId, int resourceId) async {}

  @override
  Future<void> removeResourceFromPlaylist(int playlistId, int resourceId) async {}

  @override
  Future<void> deletePlaylist(int id) async {}

  @override
  Future<BatchPlayPlaylistSnapshot?> playlistBatchSnapshot(int playlistId) async =>
      null;

  @override
  Future<List<ResourceCollectionItem>> collections() async => const [];

  @override
  Future<void> createCollection({
    required String name,
    String? description,
    String? color,
  }) async {}

  @override
  Future<void> updateCollection(
    int id, {
    required String name,
    String? description,
    String? color,
  }) async {}

  @override
  Future<void> deleteCollection(int id) async {}

  @override
  Future<Set<int>> collectionIdsForResource(int resourceId) async => const {};

  @override
  Future<void> addResourceToCollection(int collectionId, int resourceId) async {}

  @override
  Future<void> removeResourceFromCollection(
    int collectionId,
    int resourceId,
  ) async {}

  @override
  Future<void> setCollectionMemberIgnored(
    int collectionId,
    int resourceId,
    bool ignored,
  ) async {}

  @override
  Future<CollectionMemberPageModel> collectionMembers(
    int collectionId, {
    int filter = 0,
    int pageIndex = 1,
    int pageSize = 60,
  }) async => const CollectionMemberPageModel(
    resourceIds: [],
    totalCount: 0,
    pageIndex: 1,
    pageSize: 60,
  );

  @override
  Future<(List<PlayHistoryEntry>, int)> playHistory({
    int page = 1,
    int pageSize = 50,
  }) async => (const <PlayHistoryEntry>[], 0);

  @override
  Future<List<AppNotificationItem>> notifications({
    int pageIndex = 1,
    int pageSize = 30,
  }) async => const [];

  @override
  Future<int> unreadNotificationCount() async => 0;

  @override
  Future<void> markNotificationsRead({List<int>? ids}) async {}

  @override
  Future<void> bulkPutPropertyValue(
    List<int> resourceIds, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) async {}

  @override
  Future<void> deleteResources(List<int> ids, {bool deleteFiles = false}) async {}

  @override
  Future<void> reEnhanceResources(List<int> resourceIds) async {}

  @override
  Future<List<ResourcePreferenceDiagnosis>> preferenceDiagnosis(
    int resourceId,
  ) async => const [];

  @override
  Future<List<SimilarResourceItem>> similarResources(
    int resourceId, {
    int count = 12,
  }) async => const [];

  @override
  Future<void> recordPreferenceFeedback({
    required int resourceId,
    required int verdict,
  }) async {}

  @override
  Future<void> revokePreferenceFeedback(int resourceId) async {}

  @override
  Future<PathMarkSyncStatusModel?> pathMarkSyncStatus() async => null;

  @override
  Future<void> startPathMarkSyncAll() async {}

  @override
  Future<void> forceResyncAllPathMarks() async {}

  @override
  Future<AppStorageUsageModel?> appStorageUsage({
    bool forceRefresh = false,
  }) async => null;
}

final offlineMediaProvider =
    StateNotifierProvider<OfflineMediaController, OfflineMediaState>((ref) {
      final ctrl = OfflineMediaController(
        dbLoader: () => ref.read(localDatabaseProvider.future),
      );
      ctrl.refresh();
      return ctrl;
    });
