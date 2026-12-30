import '../design/baka_media_image.dart';
import 'analytics.dart';
import 'api_client.dart';
import 'models.dart';

/// Unified client contract shared by Remote PC/NAS nodes ([RemoteNodeClient])
/// and the on-device Local Mobile Node ([LocalNodeClient]).
///
/// Keeps all consumption UI (Overview, Resources, Detail, Reader, Player,
/// Playlists/Collections/History) completely source-agnostic.
abstract class BakabaseNodeClient {
  String get nodeKey;
  String get nodeName;
  bool get isLocal;
  bool get supportsAiTranslation;
  bool get supportsWebUi;
  bool get supportsNotifications;
  bool get supportsExternalStreamUrl;
  bool get supportsCollectionMembershipEdit;
  bool get supportsPreferenceEngine;
  bool get supportsResourceDelete;
  bool get supportsReEnhance;
  String? get webUiBaseUrl;
  AnalyticsBinding? get analytics;
  Map<String, String>? get mediaHeaders;

  BakaImageRef resolveThumbnail(String path, {int? width});
  BakaImageRef resolveImageItem(ResourceMediaItem item);
  Future<String> resolvePlayableUrl(ResourceMediaItem item);
  Future<String> resolveSubtitleUrl(ResourceSubtitle subtitle);

  Future<DashboardOverview> dashboardOverview();
  Future<List<MediaLibrary>> mediaLibraries();
  Future<List<SavedSearchItem>> savedSearches();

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
  });

  Future<List<ResourceSummary>> resourcesByIds(List<int> ids);
  Future<ResourceSummary?> resourceById(int id);
  Future<RandomPlayablePick?> randomPlayableCandidate();

  Future<ResourceMediaManifest> mediaManifest(int resourceId);
  Future<List<ConsumptionProgress>> inProgressConsumption({
    int pageSize = 20,
    bool includeCompleted = false,
  });
  Future<Map<int, ConsumptionProgress>> consumptionProgressByResources(
    List<int> ids,
  );
  Future<ConsumptionProgress?> consumptionProgressFor(int resourceId);
  Future<ConsumptionProgress> saveConsumptionProgress(
    ConsumptionProgress progress,
  );
  Future<void> deleteConsumptionProgress(int resourceId);

  Future<int> incrementLike(int resourceId);
  Future<int> resetLike(int resourceId);
  Future<void> pinResource(int resourceId, bool pin);
  Future<void> setRating(int resourceId, double? rating);
  Future<void> putPropertyValue(
    int resourceId, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  });
  Future<void> markPlayed(int resourceId, {String? item});
  Future<void> unmarkPlayed(int resourceId);
  Future<List<String>> coverCandidates(int resourceId);
  Future<void> setCoverFromFile(int resourceId, String filePath);
  Future<ResourceHierarchyContext> hierarchyContext(int resourceId);
  Future<List<ResourceSourceLinkItem>> sourceLinks(int resourceId);
  Future<List<PropertyDefinition>> propertiesByPool(int pool);
  Future<Map<String, int>> propertyValueCounts(
    int pool,
    int propertyId, {
    Map<String, dynamic>? searchBody,
  });
  Future<List<PropertyTranslationItem>> translateResource(
    int resourceId, {
    required String targetLanguage,
  });

  Future<List<PlaylistSummary>> playlists();
  Future<void> addPlaylist(String name, {List<int> resourceIds = const []});
  Future<void> addResourceToPlaylist(int playlistId, int resourceId);
  Future<void> removeResourceFromPlaylist(int playlistId, int resourceId);
  Future<void> deletePlaylist(int id);
  Future<BatchPlayPlaylistSnapshot?> playlistBatchSnapshot(int playlistId);

  Future<List<ResourceCollectionItem>> collections();
  Future<Set<int>> collectionIdsForResource(int resourceId);
  Future<void> addResourceToCollection(int collectionId, int resourceId);
  Future<void> removeResourceFromCollection(int collectionId, int resourceId);
  Future<CollectionMemberPageModel> collectionMembers(
    int collectionId, {
    int filter = 0,
    int pageIndex = 1,
    int pageSize = 60,
  });

  Future<(List<PlayHistoryEntry>, int)> playHistory({
    int page = 1,
    int pageSize = 50,
  });

  Future<List<AppNotificationItem>> notifications({
    int pageIndex = 1,
    int pageSize = 30,
  });
  Future<int> unreadNotificationCount();
  Future<void> markNotificationsRead({List<int>? ids});

  Future<void> bulkPutPropertyValue(
    List<int> resourceIds, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  });
  Future<void> deleteResources(List<int> ids, {bool deleteFiles = false});
  Future<void> reEnhanceResources(List<int> resourceIds);

  Future<List<ResourcePreferenceDiagnosis>> preferenceDiagnosis(int resourceId);
  Future<List<SimilarResourceItem>> similarResources(
    int resourceId, {
    int count = 12,
  });
  Future<void> recordPreferenceFeedback({
    required int resourceId,
    required int verdict,
  });
  Future<void> revokePreferenceFeedback(int resourceId);
}

/// [BakabaseNodeClient] backed by a connected remote PC/NAS [BakabaseApiClient].
class RemoteNodeClient extends BakabaseNodeClient {
  RemoteNodeClient({required this.api, required this.server});

  final BakabaseApiClient api;
  final ServerInfo server;

  @override
  String get nodeKey => 'remote:${server.id}@${api.baseUrl}';

  @override
  String get nodeName => server.name;

  @override
  bool get isLocal => false;

  @override
  bool get supportsAiTranslation => true;

  @override
  bool get supportsWebUi => true;

  @override
  bool get supportsNotifications => true;

  @override
  bool get supportsExternalStreamUrl => true;

  @override
  bool get supportsCollectionMembershipEdit => false;

  @override
  bool get supportsPreferenceEngine => true;

  @override
  bool get supportsResourceDelete => api.isPaired || server.isUnrestricted;

  @override
  bool get supportsReEnhance => api.isPaired || server.isUnrestricted;

  @override
  String? get webUiBaseUrl => api.baseUrl;

  @override
  AnalyticsBinding? get analytics => api.analytics;

  @override
  Map<String, String>? get mediaHeaders => api.mediaHeaders;

  @override
  BakaImageRef resolveThumbnail(String path, {int? width}) =>
      BakaNetworkImageRef(
        api.thumbnailUrl(path, width: width),
        cacheKey: api.thumbnailCacheKey(path, width: width),
        headers: api.mediaHeaders,
      );

  @override
  BakaImageRef resolveImageItem(ResourceMediaItem item) => BakaNetworkImageRef(
    api.mediaItemUrl(item),
    cacheKey: api.streamCacheKey(item.key, delivery: item.delivery),
    headers: api.mediaHeaders,
  );

  @override
  Future<String> resolvePlayableUrl(ResourceMediaItem item) async =>
      api.mediaItemUrl(item);

  @override
  Future<String> resolveSubtitleUrl(ResourceSubtitle subtitle) async =>
      api.subtitleUrl(subtitle);

  @override
  Future<DashboardOverview> dashboardOverview() => api.dashboardOverview();

  @override
  Future<List<MediaLibrary>> mediaLibraries() => api.mediaLibraries();

  @override
  Future<List<SavedSearchItem>> savedSearches() => api.savedSearches();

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
  }) => api.search(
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
  );

  @override
  Future<List<ResourceSummary>> resourcesByIds(List<int> ids) =>
      api.resourcesByIds(ids);

  @override
  Future<ResourceSummary?> resourceById(int id) => api.resourceById(id);

  @override
  Future<RandomPlayablePick?> randomPlayableCandidate() =>
      api.randomPlayableCandidate();

  @override
  Future<ResourceMediaManifest> mediaManifest(int resourceId) =>
      api.mediaManifest(resourceId);

  @override
  Future<List<ConsumptionProgress>> inProgressConsumption({
    int pageSize = 20,
    bool includeCompleted = false,
  }) => api.inProgressConsumption(
    pageSize: pageSize,
    includeCompleted: includeCompleted,
  );

  @override
  Future<Map<int, ConsumptionProgress>> consumptionProgressByResources(
    List<int> ids,
  ) => api.consumptionProgressByResources(ids);

  @override
  Future<ConsumptionProgress?> consumptionProgressFor(int resourceId) =>
      api.consumptionProgressFor(resourceId);

  @override
  Future<ConsumptionProgress> saveConsumptionProgress(
    ConsumptionProgress progress,
  ) => api.saveConsumptionProgress(progress);

  @override
  Future<void> deleteConsumptionProgress(int resourceId) =>
      api.deleteConsumptionProgress(resourceId);

  @override
  Future<int> incrementLike(int resourceId) => api.incrementLike(resourceId);

  @override
  Future<int> resetLike(int resourceId) => api.resetLike(resourceId);

  @override
  Future<void> pinResource(int resourceId, bool pin) =>
      api.pinResource(resourceId, pin);

  @override
  Future<void> setRating(int resourceId, double? rating) =>
      api.setRating(resourceId, rating);

  @override
  Future<void> putPropertyValue(
    int resourceId, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) => api.putPropertyValue(
    resourceId,
    propertyId: propertyId,
    isCustomProperty: isCustomProperty,
    value: value,
  );

  @override
  Future<void> markPlayed(int resourceId, {String? item}) =>
      api.markPlayed(resourceId, item: item);

  @override
  Future<void> unmarkPlayed(int resourceId) => api.unmarkPlayed(resourceId);

  @override
  Future<List<String>> coverCandidates(int resourceId) =>
      api.coverCandidates(resourceId);

  @override
  Future<void> setCoverFromFile(int resourceId, String filePath) =>
      api.setCoverFromFile(resourceId, filePath);

  @override
  Future<ResourceHierarchyContext> hierarchyContext(int resourceId) =>
      api.hierarchyContext(resourceId);

  @override
  Future<List<ResourceSourceLinkItem>> sourceLinks(int resourceId) =>
      api.sourceLinks(resourceId);

  @override
  Future<List<PropertyDefinition>> propertiesByPool(int pool) =>
      api.propertiesByPool(pool);

  @override
  Future<Map<String, int>> propertyValueCounts(
    int pool,
    int propertyId, {
    Map<String, dynamic>? searchBody,
  }) => api.propertyValueCounts(pool, propertyId, searchBody: searchBody);

  @override
  Future<List<PropertyTranslationItem>> translateResource(
    int resourceId, {
    required String targetLanguage,
  }) => api.translateResource(resourceId, targetLanguage: targetLanguage);

  @override
  Future<List<PlaylistSummary>> playlists() => api.playlists();

  @override
  Future<void> addPlaylist(String name, {List<int> resourceIds = const []}) =>
      api.addPlaylist(name, resourceIds: resourceIds);

  @override
  Future<void> addResourceToPlaylist(int playlistId, int resourceId) =>
      api.addResourceToPlaylist(playlistId, resourceId);

  @override
  Future<void> removeResourceFromPlaylist(int playlistId, int resourceId) =>
      api.removeResourceFromPlaylist(playlistId, resourceId);

  @override
  Future<void> deletePlaylist(int id) => api.deletePlaylist(id);

  @override
  Future<BatchPlayPlaylistSnapshot?> playlistBatchSnapshot(int playlistId) =>
      api.playlistBatchSnapshot(playlistId);

  @override
  Future<List<ResourceCollectionItem>> collections() => api.collections();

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
  Future<CollectionMemberPageModel> collectionMembers(
    int collectionId, {
    int filter = 0,
    int pageIndex = 1,
    int pageSize = 60,
  }) => api.collectionMembers(
    collectionId,
    filter: filter,
    pageIndex: pageIndex,
    pageSize: pageSize,
  );

  @override
  Future<(List<PlayHistoryEntry>, int)> playHistory({
    int page = 1,
    int pageSize = 50,
  }) => api.playHistory(page: page, pageSize: pageSize);

  @override
  Future<List<AppNotificationItem>> notifications({
    int pageIndex = 1,
    int pageSize = 30,
  }) => api.notifications(pageIndex: pageIndex, pageSize: pageSize);

  @override
  Future<int> unreadNotificationCount() => api.unreadNotificationCount();

  @override
  Future<void> markNotificationsRead({List<int>? ids}) =>
      api.markNotificationsRead(ids: ids);

  @override
  Future<void> bulkPutPropertyValue(
    List<int> resourceIds, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) => api.bulkPutPropertyValue(
    resourceIds,
    propertyId: propertyId,
    isCustomProperty: isCustomProperty,
    value: value,
  );

  @override
  Future<void> deleteResources(List<int> ids, {bool deleteFiles = false}) =>
      api.bulkDeleteResources(ids, deleteFiles: deleteFiles);

  @override
  Future<void> reEnhanceResources(List<int> resourceIds) =>
      api.reEnhanceResources(resourceIds);

  @override
  Future<List<ResourcePreferenceDiagnosis>> preferenceDiagnosis(
    int resourceId,
  ) => api.preferenceDiagnosis(resourceId);

  @override
  Future<List<SimilarResourceItem>> similarResources(
    int resourceId, {
    int count = 12,
  }) => api.similarResources(resourceId, count: count);

  @override
  Future<void> recordPreferenceFeedback({
    required int resourceId,
    required int verdict,
  }) => api.recordPreferenceFeedback(resourceId: resourceId, verdict: verdict);

  @override
  Future<void> revokePreferenceFeedback(int resourceId) =>
      api.revokePreferenceFeedback(resourceId);
}
