import '../core/analytics.dart';
import '../core/api_client.dart';
import '../core/models.dart';
import '../core/node_client.dart';
import '../design/baka_media_image.dart';
import 'local_library_db.dart';
import 'local_media_inspector.dart';

/// [BakabaseNodeClient] backed by the on-device SQLite [LocalLibraryDatabase]
/// and pure-Dart [LocalMediaInspector] — works 100% offline in airplane mode.
class LocalNodeClient extends BakabaseNodeClient {
  LocalNodeClient(this.db, {required String deviceName})
    : _deviceName = deviceName;

  final LocalLibraryDatabase db;
  String _deviceName;

  void updateCachedName(String name) => _deviceName = name;

  @override
  String get nodeKey => 'local';

  @override
  String get nodeName => _deviceName;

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
  bool get supportsCollectionMembershipEdit => true;

  @override
  bool get supportsCollectionEdit => true;

  @override
  bool get supportsSavedSearchEdit => true;

  @override
  bool get supportsPreferenceEngine => false;

  @override
  bool get supportsResourceDelete => true;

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
  BakaImageRef resolveThumbnail(String path, {int? width}) {
    final split = LocalMediaInspector.splitArchiveEntry(path);
    if (split != null) {
      return BakaLocalArchiveImageRef(split.$1, split.$2);
    }
    return BakaLocalFileImageRef(path);
  }

  @override
  BakaImageRef resolveImageItem(ResourceMediaItem item) =>
      resolveThumbnail(item.key);

  @override
  Future<String> resolvePlayableUrl(ResourceMediaItem item) async {
    final split = LocalMediaInspector.splitArchiveEntry(item.key);
    if (split != null) {
      final extracted = await LocalMediaInspector.extractZipEntryToTemp(
        split.$1,
        split.$2,
      );
      if (extracted != null) return extracted;
    }
    return item.key;
  }

  @override
  Future<String> resolveSubtitleUrl(ResourceSubtitle subtitle) async =>
      subtitle.key;

  @override
  Future<DashboardOverview> dashboardOverview() => db.getDashboardOverview();

  @override
  Future<List<MediaLibrary>> mediaLibraries() => db.getMediaLibraries();

  @override
  Future<List<SavedSearchItem>> savedSearches() => db.getSavedSearches();

  @override
  Future<SavedSearchItem?> saveNewSearch({
    required Map<String, dynamic> search,
    required String name,
    String? color,
  }) => db.saveSavedSearch(name: name, color: color, search: search);

  @override
  Future<void> renameSavedSearch(String id, String name) =>
      db.renameSavedSearch(id, name);

  @override
  Future<void> recolorSavedSearch(String id, String? color) =>
      db.recolorSavedSearch(id, color);

  @override
  Future<void> deleteSavedSearch(String id) => db.deleteSavedSearch(id);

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
  }) => db.searchResources(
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
      db.getResourcesByIds(ids);

  @override
  Future<ResourceSummary?> resourceById(int id) => db.getResourceById(id);

  @override
  Future<RandomPlayablePick?> randomPlayableCandidate() =>
      db.pickRandomPlayable();

  @override
  Future<ResourceMediaManifest> mediaManifest(int resourceId) async {
    final res = await db.getResourceById(resourceId);
    if (res == null || !res.hasLocalPath) {
      return ResourceMediaManifest(resourceId: resourceId, hasLocalPath: false);
    }
    return LocalMediaInspector.inspectResource(resourceId, res.path);
  }

  @override
  Future<List<ConsumptionProgress>> inProgressConsumption({
    int pageSize = 20,
    bool includeCompleted = false,
  }) => db.getInProgressConsumption(
    pageSize: pageSize,
    includeCompleted: includeCompleted,
  );

  @override
  Future<Map<int, ConsumptionProgress>> consumptionProgressByResources(
    List<int> ids,
  ) => db.getConsumptionProgressByResources(ids);

  @override
  Future<ConsumptionProgress?> consumptionProgressFor(int resourceId) =>
      db.getConsumptionProgressFor(resourceId);

  @override
  Future<ConsumptionProgress> saveConsumptionProgress(
    ConsumptionProgress progress,
  ) => db.saveConsumptionProgress(progress);

  @override
  Future<void> deleteConsumptionProgress(int resourceId) =>
      db.deleteConsumptionProgress(resourceId);

  @override
  Future<int> incrementLike(int resourceId) => db.incrementLike(resourceId);

  @override
  Future<int> resetLike(int resourceId) => db.resetLike(resourceId);

  @override
  Future<void> pinResource(int resourceId, bool pin) =>
      db.pinResource(resourceId, pin);

  @override
  Future<void> setRating(int resourceId, double? rating) =>
      db.setRating(resourceId, rating);

  @override
  Future<void> putPropertyValue(
    int resourceId, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) => db.putPropertyValue(
    resourceId,
    propertyId: propertyId,
    isCustomProperty: isCustomProperty,
    value: value,
  );

  @override
  Future<void> markPlayed(int resourceId, {String? item}) =>
      db.markPlayed(resourceId, item: item);

  @override
  Future<void> unmarkPlayed(int resourceId) => db.unmarkPlayed(resourceId);

  @override
  Future<List<String>> coverCandidates(int resourceId) async {
    final res = await db.getResourceById(resourceId);
    if (res == null || !res.hasLocalPath) return const [];
    return LocalMediaInspector.coverCandidates(res.path);
  }

  @override
  Future<void> setCoverFromFile(int resourceId, String filePath) =>
      db.setCoverFromFile(resourceId, filePath);

  @override
  Future<ResourceHierarchyContext> hierarchyContext(int resourceId) =>
      db.getHierarchyContext(resourceId);

  @override
  Future<List<ResourceSourceLinkItem>> sourceLinks(int resourceId) async =>
      const [];

  @override
  Future<List<PropertyDefinition>> propertiesByPool(int pool) =>
      db.getPropertiesByPool(pool);

  @override
  Future<Map<String, int>> propertyValueCounts(
    int pool,
    int propertyId, {
    Map<String, dynamic>? searchBody,
  }) => db.getPropertyValueCounts(pool, propertyId);

  @override
  Future<List<PropertyTranslationItem>> translateResource(
    int resourceId, {
    required String targetLanguage,
  }) async => const [];

  @override
  Future<List<PlaylistSummary>> playlists() => db.getPlaylists();

  @override
  Future<void> addPlaylist(String name, {List<int> resourceIds = const []}) =>
      db.addPlaylist(name, resourceIds: resourceIds);

  @override
  Future<void> renamePlaylist(int id, String name) =>
      db.renamePlaylist(id, name);

  @override
  Future<void> updatePlaylistItems(int id, List<PlaylistItemModel> items) =>
      db.updatePlaylistItems(id, items);

  @override
  Future<void> addResourceToPlaylist(int playlistId, int resourceId) =>
      db.addResourceToPlaylist(playlistId, resourceId);

  @override
  Future<void> removeResourceFromPlaylist(int playlistId, int resourceId) =>
      db.removeResourceFromPlaylist(playlistId, resourceId);

  @override
  Future<void> deletePlaylist(int id) => db.deletePlaylist(id);

  @override
  Future<BatchPlayPlaylistSnapshot?> playlistBatchSnapshot(int playlistId) =>
      db.getPlaylistBatchSnapshot(playlistId);

  @override
  Future<List<ResourceCollectionItem>> collections() => db.getCollections();

  @override
  Future<void> createCollection({
    required String name,
    String? description,
    String? color,
  }) => db.createCollection(name, description: description, color: color);

  @override
  Future<void> updateCollection(
    int id, {
    required String name,
    String? description,
    String? color,
  }) => db.updateCollection(
    id,
    name: name,
    description: description,
    color: color,
  );

  @override
  Future<void> deleteCollection(int id) => db.deleteCollection(id);

  @override
  Future<Set<int>> collectionIdsForResource(int resourceId) =>
      db.getCollectionIdsForResource(resourceId);

  @override
  Future<void> addResourceToCollection(int collectionId, int resourceId) =>
      db.addCollectionMembers(collectionId, [resourceId]);

  @override
  Future<void> removeResourceFromCollection(int collectionId, int resourceId) =>
      db.removeCollectionMembers(collectionId, [resourceId]);

  @override
  Future<void> setCollectionMemberIgnored(
    int collectionId,
    int resourceId,
    bool ignored,
  ) => db.setCollectionMemberIgnored(collectionId, resourceId, ignored);

  @override
  Future<CollectionMemberPageModel> collectionMembers(
    int collectionId, {
    int filter = 0,
    int pageIndex = 1,
    int pageSize = 60,
  }) => db.getCollectionMembers(
    collectionId,
    filter: filter,
    pageIndex: pageIndex,
    pageSize: pageSize,
  );

  @override
  Future<(List<PlayHistoryEntry>, int)> playHistory({
    int page = 1,
    int pageSize = 50,
  }) => db.getPlayHistory(page: page, pageSize: pageSize);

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
  }) => db.bulkPutPropertyValue(
    resourceIds,
    propertyId: propertyId,
    isCustomProperty: isCustomProperty,
    value: value,
  );

  @override
  Future<void> deleteResources(List<int> ids, {bool deleteFiles = false}) =>
      db.deleteLocalResources(ids, deleteFiles: deleteFiles);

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
