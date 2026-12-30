import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/active_node.dart';
import '../../core/analytics.dart';
import '../../core/api_client.dart';
import '../../core/connection.dart';
import '../../core/federated_search.dart';
import '../../core/generated/server_constants.dart';
import '../../core/list_string.dart';
import '../../core/models.dart';
import '../../core/node_client.dart';
import '../../core/preferences.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_resource_card.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../local/local_library_manager_page.dart';
import '../preference/preference_triage_page.dart';
import '../resource/resource_page.dart';

/// Cross-tab browse intent so Overview or Resource Detail can jump straight to
/// Tab 2 with a Saved Search, Library, or Property filter applied.
class ResourceBrowseIntent {
  const ResourceBrowseIntent({
    this.savedSearch,
    this.mediaLibraryId,
    this.propertyFilter,
  });

  final SavedSearchItem? savedSearch;
  final int? mediaLibraryId;
  final PropertyFilterClause? propertyFilter;
}

final resourceBrowseIntentProvider = StateProvider<ResourceBrowseIntent?>(
  (ref) => null,
);

/// Tab 2 — Resources discovery & filtering grid unified across Local Mobile Node
/// and Remote PC/NAS servers.
class ResourcesPage extends ConsumerStatefulWidget {
  const ResourcesPage({super.key});

  @override
  ConsumerState<ResourcesPage> createState() => _ResourcesPageState();
}

class _ResourcesPageState extends ConsumerState<ResourcesPage> {
  static const _presetTabColors = [
    '#BC9BFF',
    '#BAF600',
    '#58E4BD',
    '#FFCF66',
    '#FF8FA6',
  ];

  final TextEditingController _searchController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  List<MediaLibrary> _libraries = const [];
  List<SavedSearchItem> _savedSearches = const [];
  List<PropertyDefinition> _filterProperties = const [];

  SavedSearchItem? _selectedSavedSearch;
  int? _selectedLibraryId;
  bool _likedOnly = false;
  bool _unplayedOnly = false;
  double? _minRating;
  final Map<String, PropertyFilterClause> _propertyFilters = {};

  int _sortProperty = ResourceSearchSortableProperty.addDt;
  bool _sortAsc = false;

  List<ResourceSummary> _resources = const [];
  List<FederatedResourceHit> _federatedHits = const [];
  bool _federatedMode = false;
  final Set<int> _selectedIds = {};
  bool _bulkBusy = false;
  Map<int, ConsumptionProgress> _progressMap = const {};
  int _totalCount = 0;
  int _page = 1;
  bool _hasMore = false;
  bool _loading = false;
  String? _error;

  String? _loadedNodeKey;
  Timer? _debounce;
  int _searchGeneration = 0;

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  int get _activeFilterCount =>
      (_likedOnly ? 1 : 0) +
      (_unplayedOnly ? 1 : 0) +
      (_minRating != null ? 1 : 0) +
      _propertyFilters.length;

  void _onScroll() {
    if (!_loading &&
        _hasMore &&
        _scrollController.hasClients &&
        _scrollController.position.pixels >=
            _scrollController.position.maxScrollExtent - 400) {
      _loadResources(reset: false, searchKind: 'manual');
    }
  }

  Future<void> _initForNode(BakabaseNodeClient node) async {
    final results = await Future.wait<dynamic>([
      node.mediaLibraries().catchError((_) => const <MediaLibrary>[]),
      node.savedSearches().catchError((_) => const <SavedSearchItem>[]),
      node
          .propertiesByPool(PropertyPool.custom)
          .catchError((_) => const <PropertyDefinition>[]),
    ]);
    if (!mounted) return;
    setState(() {
      _libraries = results[0] as List<MediaLibrary>;
      _savedSearches = results[1] as List<SavedSearchItem>;
      _filterProperties = (results[2] as List<PropertyDefinition>)
          .where((p) => p.isChoiceLike && p.options.isNotEmpty)
          .toList();
    });
    await _loadResources(reset: true, searchKind: 'restored');
  }

  Future<void> _loadResources({
    required bool reset,
    required String searchKind,
  }) async {
    final node = ref.read(activeNodeClientProvider);
    if (node == null) return;
    final analytics = node.analytics;

    final nextPage = reset ? 1 : _page + 1;
    final gen = ++_searchGeneration;

    setState(() {
      _loading = true;
      if (reset) _error = null;
    });

    final keyword = _searchController.text.trim();
    final hasFilters =
        _selectedLibraryId != null ||
        _selectedSavedSearch != null ||
        _activeFilterCount > 0;

    if (_federatedMode) {
      final nodes = _availableNodes();
      final l10n = AppLocalizations.of(context);
      final fed = await FederatedSearchEngine.search(
        nodes: nodes,
        keyword: keyword.isEmpty ? null : keyword,
        likedOnly: _likedOnly,
        unplayedOnly: _unplayedOnly,
        minRating: _minRating,
        propertyFilters: _propertyFilters.values.toList(),
        page: 1,
        pageSize: 40,
        sortProperty: _sortProperty,
        sortAsc: _sortAsc,
        localLabel: l10n?.federatedLocalBadge ?? 'Local',
      );
      if (!mounted || gen != _searchGeneration) return;
      setState(() {
        _federatedHits = fed.hits;
        _resources = const [];
        _totalCount = fed.totalCount;
        _page = 1;
        _hasMore = false;
        _loading = false;
      });
      return;
    }

    try {
      final result = await node.search(
        keyword: keyword.isEmpty ? null : keyword,
        mediaLibraryId: _selectedLibraryId,
        likedOnly: _likedOnly,
        unplayedOnly: _unplayedOnly,
        minRating: _minRating,
        propertyFilters: _propertyFilters.values.toList(),
        savedSearch: _selectedSavedSearch?.search,
        page: nextPage,
        sortProperty: _selectedSavedSearch == null ? _sortProperty : null,
        sortAsc: _sortAsc,
      );

      if (!mounted || gen != _searchGeneration) return;

      final merged = reset
          ? result.resources
          : [..._resources, ...result.resources];
      setState(() {
        _resources = merged;
        _totalCount = result.totalCount;
        _page = result.page;
        _hasMore = result.hasMore;
        _loading = false;
      });

      if (identical(analytics, node.analytics)) {
        analytics?.capture('resource_query_presented', {
          'has_keyword': keyword.isNotEmpty,
          'has_filters': hasFilters,
          'has_library_filter': _selectedLibraryId != null,
          'search_kind': searchKind,
          'load_mode': reset ? 'replace' : 'append',
          'is_next_page': !reset,
          'outcome': 'success',
          'result_count_bucket': MobileAnalytics.countBucket(
            result.resources.length,
          ),
        });
      }

      if (result.resources.isNotEmpty) {
        final ids = result.resources.map((r) => r.id).toList();
        node
            .consumptionProgressByResources(ids)
            .then((map) {
              if (!mounted || map.isEmpty) return;
              setState(() {
                _progressMap = reset ? map : {..._progressMap, ...map};
              });
            })
            .catchError((_) {});
      }
    } on ApiException catch (e) {
      if (!mounted || gen != _searchGeneration) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  void _onSearchChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () {
      if (mounted) _loadResources(reset: true, searchKind: 'manual');
    });
  }

  void _clearAllFilters() {
    _searchController.clear();
    setState(() {
      _selectedSavedSearch = null;
      _selectedLibraryId = null;
      _likedOnly = false;
      _unplayedOnly = false;
      _minRating = null;
      _propertyFilters.clear();
    });
    _loadResources(reset: true, searchKind: 'manual');
  }

  Future<void> _saveSearchView(BakabaseNodeClient node) async {
    if (!node.supportsSavedSearchEdit) return;
    final l10n = AppLocalizations.of(context)!;
    var draftName = '';
    var color = _presetTabColors.first;

    final ok = await showBakaModal<bool>(
      context: context,
      title: l10n.savedSearchSaveTitle,
      content: StatefulBuilder(
        builder: (ctx, setModalState) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              autofocus: true,
              onChanged: (v) => draftName = v,
              onSubmitted: (_) => Navigator.of(context).pop(true),
              decoration: InputDecoration(labelText: l10n.savedSearchNameLabel),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 10,
              children: [
                for (final hex in _presetTabColors)
                  GestureDetector(
                    onTap: () => setModalState(() => color = hex),
                    child: Container(
                      width: 26,
                      height: 26,
                      decoration: BoxDecoration(
                        color: parseHexColor(hex),
                        borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                        border: Border.all(
                          color: color == hex ? Colors.white : Colors.transparent,
                          width: 2,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
      actions: [
        BakaButton(
          label: l10n.cancel,
          intent: BakaButtonIntent.ghost,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(false),
        ),
        BakaButton(
          label: l10n.save,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(true),
        ),
      ],
    );
    final name = draftName.trim();
    if (ok != true || name.isEmpty || !mounted) return;

    final kw = _searchController.text.trim();
    final Map<String, dynamic> searchPayload = node.isLocal
        ? {
            if (kw.isNotEmpty) 'keyword': kw,
            if (_selectedLibraryId != null)
              'mediaLibraryId': _selectedLibraryId,
            if (_likedOnly) 'likedOnly': true,
            if (_unplayedOnly) 'unplayedOnly': true,
            if (_minRating != null) 'minRating': _minRating,
          }
        : BakabaseApiClient.buildSearchBody(
            keyword: kw.isEmpty ? null : kw,
            mediaLibraryId: _selectedLibraryId,
            likedOnly: _likedOnly,
            unplayedOnly: _unplayedOnly,
            minRating: _minRating,
            propertyFilters: _propertyFilters.values.toList(),
            savedSearch: _selectedSavedSearch?.search,
            sortProperty: _sortProperty,
            sortAsc: _sortAsc,
          );

    try {
      await node.saveNewSearch(
        search: searchPayload,
        name: name,
        color: color,
      );
      if (!mounted) return;
      if (node.isLocal) {
        ref.read(localDataVersionProvider.notifier).state++;
      } else {
        final refreshed = await node.savedSearches().catchError(
          (_) => _savedSearches,
        );
        if (mounted) setState(() => _savedSearches = refreshed);
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.savedSearchSavedToast)),
        );
      }
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _manageSavedSearch(
    BakabaseNodeClient node,
    SavedSearchItem ss,
  ) async {
    if (!node.supportsSavedSearchEdit) return;
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    var draftName = ss.name;
    var selectedColor = ss.color ?? _presetTabColors.first;

    final action = await showBakaSheet<String>(
      context: context,
      title: ss.name.isEmpty ? '#${ss.id}' : ss.name,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (ctx, setSheetState) => ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
          children: [
            TextFormField(
              initialValue: draftName,
              onChanged: (v) => draftName = v,
              decoration: InputDecoration(labelText: l10n.savedSearchRenameTitle),
            ),
            const SizedBox(height: 12),
            Text(
              l10n.savedSearchColorTitle,
              style: TextStyle(
                color: t.muted,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 10,
              children: [
                for (final hex in _presetTabColors)
                  GestureDetector(
                    onTap: () => setSheetState(() => selectedColor = hex),
                    child: Container(
                      width: 28,
                      height: 28,
                      decoration: BoxDecoration(
                        color: parseHexColor(hex),
                        borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                        border: Border.all(
                          color: selectedColor == hex
                              ? Colors.white
                              : Colors.transparent,
                          width: 2,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            BakaButton(
              label: l10n.save,
              expanded: true,
              onPressed: () => Navigator.of(sheetCtx).pop('save'),
            ),
            const SizedBox(height: 8),
            BakaButton(
              label: l10n.savedSearchDeleteAction,
              icon: LucideIcons.trash2,
              intent: BakaButtonIntent.danger,
              expanded: true,
              onPressed: () => Navigator.of(sheetCtx).pop('delete'),
            ),
          ],
        ),
      ),
    );
    if (action == null || !mounted) return;
    try {
      if (action == 'delete') {
        await node.deleteSavedSearch(ss.id);
        if (_selectedSavedSearch?.id == ss.id && mounted) {
          setState(() => _selectedSavedSearch = null);
          unawaited(_loadResources(reset: true, searchKind: 'manual'));
        }
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(l10n.savedSearchDeletedToast)),
          );
        }
      } else if (action == 'save') {
        final trimmed = draftName.trim();
        if (trimmed.isNotEmpty && trimmed != ss.name) {
          await node.renameSavedSearch(ss.id, trimmed);
        }
        if (selectedColor != ss.color) {
          await node.recolorSavedSearch(ss.id, selectedColor);
        }
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(l10n.savedSearchSavedToast)),
          );
        }
      }
      if (node.isLocal) {
        ref.read(localDataVersionProvider.notifier).state++;
      } else {
        final refreshed = await node.savedSearches().catchError(
          (_) => _savedSearches,
        );
        if (mounted) setState(() => _savedSearches = refreshed);
      }
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _toggleCardLike(BakabaseNodeClient node, int index) async {
    final item = _resources[index];
    final nextLiked = !item.isLiked;
    try {
      final count = nextLiked
          ? await node.incrementLike(item.id)
          : await node.resetLike(item.id);
      if (!mounted || index >= _resources.length) return;
      final updated = List<ResourceSummary>.of(_resources);
      updated[index] = item.copyWith(likeCount: count, isLiked: count > 0);
      setState(() => _resources = updated);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    }
  }

  Future<void> _pickRandom(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);

    try {
      final pick = await node.randomPlayableCandidate();
      if (!mounted) return;
      if (pick == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.randomPickEmpty)),
        );
        return;
      }
      final resource = await node.resourceById(pick.resourceId);
      if (!mounted || resource == null) return;

      final coverPath = resource.covers.firstOrNull;
      await showBakaModal<void>(
        context: context,
        title: l10n.randomPickTitle,
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (coverPath != null)
              ClipRRect(
                borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                child: SizedBox(
                  height: 180,
                  child: BakaMediaImage(
                    image: node.resolveThumbnail(coverPath, width: 480),
                    fit: BoxFit.cover,
                  ),
                ),
              ),
            const SizedBox(height: 12),
            Text(
              resource.title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: t.ink,
                fontSize: 15,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
        actions: [
          BakaButton(
            label: l10n.randomPickAnother,
            intent: BakaButtonIntent.secondary,
            size: BakaButtonSize.sm,
            onPressed: () {
              Navigator.of(context).pop();
              _pickRandom(node);
            },
          ),
          BakaButton(
            label: l10n.randomPickOpen,
            size: BakaButtonSize.sm,
            onPressed: () {
              Navigator.of(context).pop();
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => ResourcePage(node: node, resource: resource),
                ),
              );
            },
          ),
        ],
      );
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    }
  }

  List<BakabaseNodeClient> _availableNodes() {
    final nodes = <BakabaseNodeClient>[];
    final conn = ref.read(connectionProvider);
    if (conn is Connected) {
      nodes.add(RemoteNodeClient(api: conn.api, server: conn.server));
    }
    final local = ref.read(localNodeClientProvider).valueOrNull;
    if (local != null) {
      nodes.add(local);
    }
    return nodes;
  }

  void _toggleSelection(int id) {
    setState(() {
      if (!_selectedIds.remove(id)) {
        _selectedIds.add(id);
      }
    });
  }

  void _clearSelection() {
    if (_selectedIds.isNotEmpty) {
      setState(() => _selectedIds.clear());
    }
  }

  Future<void> _bulkEditProperty(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final ids = _selectedIds.toList();
    if (ids.isEmpty || _bulkBusy) return;
    final defs = await node.propertiesByPool(PropertyPool.custom);
    if (!mounted || defs.isEmpty) return;

    final chosen = await showBakaSheet<PropertyDefinition>(
      context: context,
      title: l10n.propertiesTitle,
      builder: (sheetCtx) => ListView.separated(
        shrinkWrap: true,
        padding: const EdgeInsets.all(14),
        itemCount: defs.length,
        separatorBuilder: (_, _) => const SizedBox(height: 6),
        itemBuilder: (ctx, i) {
          final def = defs[i];
          return BakaSurface(
            onTap: () => Navigator.of(sheetCtx).pop(def),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Text(
              def.name,
              style: TextStyle(
                color: BakaTokens.of(ctx).ink,
                fontWeight: FontWeight.w600,
              ),
            ),
          );
        },
      ),
    );
    if (chosen == null || !mounted) return;

    String? serialized;
    if (chosen.isChoiceLike && chosen.options.isNotEmpty) {
      final selected = <String>{};
      final multi = chosen.type != PropertyType.singleChoice;
      final saved = await showBakaSheet<bool>(
        context: context,
        title: l10n.editPropertyTitle(chosen.name),
        builder: (sheetCtx) => StatefulBuilder(
          builder: (ctx, setSheetState) => Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.all(14),
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final opt in chosen.options)
                          BakaChip(
                            label: opt.label,
                            dotColor: parseHexColor(opt.color),
                            selected: selected.contains(opt.value),
                            onTap: () => setSheetState(() {
                              if (!multi) {
                                selected
                                  ..clear()
                                  ..add(opt.value);
                              } else if (!selected.remove(opt.value)) {
                                selected.add(opt.value);
                              }
                            }),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                child: BakaButton(
                  label: l10n.save,
                  expanded: true,
                  onPressed: () => Navigator.of(sheetCtx).pop(true),
                ),
              ),
            ],
          ),
        ),
      );
      if (saved != true || !mounted) return;
      serialized = selected.isEmpty
          ? null
          : (multi ? serializeListString(selected.toList()) : selected.first);
    } else {
      var draft = '';
      final updated = await showBakaModal<String>(
        context: context,
        title: l10n.editPropertyTitle(chosen.name),
        content: TextField(
          autofocus: true,
          onChanged: (v) => draft = v,
          onSubmitted: (v) => Navigator.of(context).pop(v.trim()),
        ),
        actions: [
          BakaButton(
            label: l10n.cancel,
            intent: BakaButtonIntent.ghost,
            size: BakaButtonSize.sm,
            onPressed: () => Navigator.of(context).pop(),
          ),
          BakaButton(
            label: l10n.save,
            size: BakaButtonSize.sm,
            onPressed: () => Navigator.of(context).pop(draft.trim()),
          ),
        ],
      );
      if (updated == null || !mounted) return;
      serialized = updated.isEmpty ? null : updated;
    }

    setState(() => _bulkBusy = true);
    try {
      await node.bulkPutPropertyValue(
        ids,
        propertyId: chosen.id,
        isCustomProperty: true,
        value: serialized,
      );
      if (!mounted) return;
      _clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.bulkUpdatedToast(ids.length))),
      );
      await _loadResources(reset: true, searchKind: 'refresh');
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkAddToPlaylist(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final ids = _selectedIds.toList();
    if (ids.isEmpty || _bulkBusy) return;
    final playlists = await node.playlists();
    if (!mounted) return;
    final chosen = await showBakaSheet<PlaylistSummary>(
      context: context,
      title: l10n.managePlaylistsTitle,
      builder: (sheetCtx) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.all(14),
        children: [
          if (playlists.isEmpty)
            Text(
              l10n.managePlaylistsEmpty,
              style: TextStyle(color: BakaTokens.of(sheetCtx).muted),
            ),
          for (final pl in playlists) ...[
            BakaSurface(
              onTap: () => Navigator.of(sheetCtx).pop(pl),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Text(
                pl.name,
                style: TextStyle(
                  color: BakaTokens.of(sheetCtx).ink,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(height: 8),
          ],
        ],
      ),
    );
    if (chosen == null || !mounted) return;

    setState(() => _bulkBusy = true);
    try {
      for (final id in ids) {
        await node.addResourceToPlaylist(chosen.id, id);
      }
      if (!mounted) return;
      _clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.bulkUpdatedToast(ids.length))),
      );
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkMarkPlayed(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final ids = _selectedIds.toList();
    if (ids.isEmpty || _bulkBusy) return;
    setState(() => _bulkBusy = true);
    try {
      for (final id in ids) {
        await node.markPlayed(id);
      }
      if (!mounted) return;
      _clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.bulkUpdatedToast(ids.length))),
      );
      await _loadResources(reset: true, searchKind: 'refresh');
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkDelete(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    final ids = _selectedIds.toList();
    if (ids.isEmpty || _bulkBusy || !node.supportsResourceDelete) return;

    var deleteFiles = false;
    final confirmed = await showBakaModal<bool>(
      context: context,
      title: l10n.deleteResourcesTitle(ids.length),
      content: StatefulBuilder(
        builder: (ctx, setModalState) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              l10n.deleteResourceConfirmBody,
              style: TextStyle(color: t.text, fontSize: 13.5),
            ),
            const SizedBox(height: 10),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              title: Text(
                l10n.deleteAlsoFilesOption,
                style: TextStyle(color: t.danger, fontSize: 13),
              ),
              value: deleteFiles,
              onChanged: (v) => setModalState(() => deleteFiles = v ?? false),
            ),
          ],
        ),
      ),
      actions: [
        BakaButton(
          label: l10n.cancel,
          intent: BakaButtonIntent.ghost,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(false),
        ),
        BakaButton(
          label: l10n.bulkDeleteAction,
          intent: BakaButtonIntent.danger,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(true),
        ),
      ],
    );
    if (confirmed != true || !mounted) return;

    setState(() => _bulkBusy = true);
    try {
      await node.deleteResources(ids, deleteFiles: deleteFiles);
      if (node.isLocal) {
        ref.read(localDataVersionProvider.notifier).state++;
      }
      if (!mounted) return;
      _clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.bulkUpdatedToast(ids.length))),
      );
      await _loadResources(reset: true, searchKind: 'refresh');
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkArchiveUpload(Connected connected) async {
    final l10n = AppLocalizations.of(context)!;
    final selectedItems = _resources
        .where((r) => _selectedIds.contains(r.id) && r.path.isNotEmpty)
        .toList();
    if (selectedItems.isEmpty || _bulkBusy) return;

    setState(() => _bulkBusy = true);
    final progress = ValueNotifier<int>(0);
    var dialogOpen = true;
    unawaited(
      showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          title: Text(l10n.bulkUploadProgressTitle),
          content: ValueListenableBuilder<int>(
            valueListenable: progress,
            builder: (ctx, done, _) => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(l10n.bulkUploadProgressBody(done, selectedItems.length)),
                const SizedBox(height: 12),
                LinearProgressIndicator(
                  value: selectedItems.isEmpty
                      ? 0
                      : done / selectedItems.length,
                ),
              ],
            ),
          ),
        ),
      ).whenComplete(() => dialogOpen = false),
    );

    var succeeded = 0;
    var failed = 0;
    try {
      for (final item in selectedItems) {
        try {
          await connected.api.archiveUploadLocalFile(File(item.path));
          succeeded++;
        } on Object {
          failed++;
        }
        progress.value = succeeded + failed;
      }
    } finally {
      if (dialogOpen && mounted) {
        Navigator.of(context, rootNavigator: true).pop();
      }
      progress.dispose();
      if (mounted) {
        setState(() => _bulkBusy = false);
        _clearSelection();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.bulkUploadDoneToast(succeeded, failed))),
        );
      }
    }
  }

  Future<void> _openSortSheet() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    final activeNode = ref.read(activeNodeClientProvider);
    final options = [
      if (activeNode?.supportsPreferenceEngine == true)
        (
          ResourceSearchSortableProperty.preferenceScore,
          l10n.sortPreferenceScore,
        ),
      (ResourceSearchSortableProperty.addDt, l10n.sortAddDt),
      (ResourceSearchSortableProperty.playedAt, l10n.sortPlayedAt),
      (ResourceSearchSortableProperty.fileModifyDt, l10n.sortFileModifyDt),
      (ResourceSearchSortableProperty.filename, l10n.sortFilename),
      (ResourceSearchSortableProperty.likeCount, l10n.sortLikeCount),
    ];

    await showBakaSheet<void>(
      context: context,
      title: l10n.sortTooltip,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (sheetCtx, setSheetState) => ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
          children: [
            BakaSegmentedControl<bool>(
              value: _sortAsc,
              onChanged: (asc) {
                setSheetState(() => _sortAsc = asc);
                setState(() => _sortAsc = asc);
                _loadResources(reset: true, searchKind: 'manual');
              },
              segments: [
                (false, l10n.descending),
                (true, l10n.ascending),
              ],
            ),
            const SizedBox(height: 12),
            for (final (prop, label) in options)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(
                  label,
                  style: TextStyle(
                    color: _sortProperty == prop ? t.accent : t.ink,
                    fontWeight: _sortProperty == prop
                        ? FontWeight.w700
                        : FontWeight.w500,
                  ),
                ),
                trailing: _sortProperty == prop
                    ? Icon(LucideIcons.check, size: 18, color: t.accent)
                    : null,
                onTap: () {
                  setState(() {
                    _selectedSavedSearch = null;
                    _sortProperty = prop;
                  });
                  Navigator.of(sheetCtx).pop();
                  _loadResources(reset: true, searchKind: 'manual');
                },
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _openFilterSheet(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);

    var liked = _likedOnly;
    var unplayed = _unplayedOnly;
    var minRating = _minRating;
    final propSelections = <String, Set<String>>{
      for (final entry in _propertyFilters.entries)
        entry.key: Set<String>.from(entry.value.values),
    };
    final countsCache = <int, Map<String, int>>{};

    final applied = await showBakaSheet<bool>(
      context: context,
      title: l10n.filterTitle,
      trailing: TextButton(
        onPressed: () {
          liked = false;
          unplayed = false;
          minRating = null;
          propSelections.clear();
          Navigator.of(context).pop(true);
        },
        child: Text(l10n.filterReset, style: TextStyle(color: t.danger)),
      ),
      builder: (sheetCtx) => StatefulBuilder(
        builder: (sheetCtx, setSheetState) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Flexible(
              child: ListView(
                shrinkWrap: true,
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                children: [
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      l10n.filterLikedOnly,
                      style: TextStyle(color: t.ink),
                    ),
                    value: liked,
                    onChanged: (v) => setSheetState(() => liked = v),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      l10n.filterUnplayedOnly,
                      style: TextStyle(color: t.ink),
                    ),
                    value: unplayed,
                    onChanged: (v) => setSheetState(() => unplayed = v),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    l10n.filterMinRating,
                    style: TextStyle(
                      color: t.muted,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final threshold in [null, 3.0, 4.0, 4.5])
                        BakaChip(
                          label: threshold == null
                              ? l10n.filterAnyRating
                              : '★ $threshold+',
                          selected: minRating == threshold,
                          onTap: () =>
                              setSheetState(() => minRating = threshold),
                        ),
                    ],
                  ),
                  if (_filterProperties.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    Text(
                      l10n.filterTags,
                      style: TextStyle(
                        color: t.muted,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 8),
                    for (final prop in _filterProperties.take(8))
                      ExpansionTile(
                        tilePadding: EdgeInsets.zero,
                        title: Text(
                          prop.name,
                          style: TextStyle(
                            color: t.ink,
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        onExpansionChanged: (expanded) {
                          if (expanded && !countsCache.containsKey(prop.id)) {
                            node
                                .propertyValueCounts(prop.pool, prop.id)
                                .then((counts) {
                                  countsCache[prop.id] = counts;
                                  setSheetState(() {});
                                })
                                .catchError((_) {});
                          }
                        },
                        children: [
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: [
                                  for (final opt in prop.options.take(40))
                                    BakaChip(
                                      label: opt.label,
                                      dotColor: parseHexColor(opt.color),
                                      count: countsCache[prop.id]?[opt.value],
                                      selected:
                                          propSelections['${prop.pool}:${prop.id}']
                                              ?.contains(opt.value) ??
                                          false,
                                      onTap: () {
                                        final k = '${prop.pool}:${prop.id}';
                                        setSheetState(() {
                                          final set = propSelections
                                              .putIfAbsent(k, () => <String>{});
                                          if (!set.remove(opt.value)) {
                                            set.add(opt.value);
                                          }
                                          if (set.isEmpty) {
                                            propSelections.remove(k);
                                          }
                                        });
                                      },
                                    ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                  ],
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
              child: BakaButton(
                label: l10n.filterApply,
                expanded: true,
                onPressed: () => Navigator.of(sheetCtx).pop(true),
              ),
            ),
          ],
        ),
      ),
    );

    if (applied != true || !mounted) return;
    setState(() {
      _likedOnly = liked;
      _unplayedOnly = unplayed;
      _minRating = minRating;
      _propertyFilters.clear();
      for (final entry in propSelections.entries) {
        final parts = entry.key.split(':');
        if (parts.length == 2 && entry.value.isNotEmpty) {
          _propertyFilters[entry.key] = PropertyFilterClause(
            propertyPool: int.parse(parts[0]),
            propertyId: int.parse(parts[1]),
            values: entry.value.toList(),
          );
        }
      }
    });
    _loadResources(reset: true, searchKind: 'manual');
  }

  void _applyPendingIntent() {
    final intent = ref.read(resourceBrowseIntentProvider);
    if (intent == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(resourceBrowseIntentProvider.notifier).state = null;
      setState(() {
        _selectedSavedSearch = intent.savedSearch;
        _selectedLibraryId = intent.mediaLibraryId;
        if (intent.propertyFilter != null) {
          final f = intent.propertyFilter!;
          _propertyFilters['${f.propertyPool}:${f.propertyId}'] = f;
        }
      });
      _loadResources(reset: true, searchKind: 'manual');
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final node = ref.watch(activeNodeClientProvider);
    final connection = ref.watch(connectionProvider);
    final localNode = ref.watch(localNodeClientProvider).valueOrNull;
    final canFederate = connection is Connected && localNode != null;
    final localVer = ref.watch(localDataVersionProvider);
    final prefs = ref.watch(mobilePreferencesProvider);
    ref.watch(resourceBrowseIntentProvider);

    if (!canFederate && _federatedMode) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) setState(() => _federatedMode = false);
      });
    }

    if (node != null) {
      final key = '${node.nodeKey}#$localVer';
      if (_loadedNodeKey != key) {
        _loadedNodeKey = key;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _initForNode(node);
        });
      }
      _applyPendingIntent();
    } else {
      _loadedNodeKey = null;
    }

    if (node == null) {
      return Scaffold(
        backgroundColor: t.bg,
        appBar: AppBar(title: Text(l10n.tabResources)),
        body: const Center(child: CircularProgressIndicator()),
      );
    }

    final density = prefs.gridDensity;
    final width = MediaQuery.sizeOf(context).width;
    final crossAxisCount = switch (density) {
      ResourceGridDensity.compact => width >= 600 ? 5 : 3,
      ResourceGridDensity.standard => width >= 600 ? 4 : 2,
      ResourceGridDensity.comfortable => width >= 600 ? 3 : 2,
    };
    final aspectRatio = switch (density) {
      ResourceGridDensity.compact => 0.62,
      ResourceGridDensity.standard => 0.64,
      ResourceGridDensity.comfortable => 0.72,
    };

    final conn = ref.watch(connectionProvider);

    return Scaffold(
      backgroundColor: t.bg,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            if (_selectedIds.isNotEmpty)
              Container(
                color: t.surface,
                padding: const EdgeInsets.fromLTRB(8, 6, 8, 6),
                child: Row(
                  children: [
                    IconButton(
                      icon: const Icon(LucideIcons.x, size: 20),
                      onPressed: _clearSelection,
                    ),
                    Expanded(
                      child: Text(
                        l10n.selectionCountTitle(_selectedIds.length),
                        style: TextStyle(
                          color: t.ink,
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: () {
                        setState(() {
                          if (_selectedIds.length == _resources.length) {
                            _selectedIds.clear();
                          } else {
                            _selectedIds.addAll(_resources.map((r) => r.id));
                          }
                        });
                      },
                      child: Text(
                        l10n.selectionSelectAll,
                        style: TextStyle(color: t.accent),
                      ),
                    ),
                  ],
                ),
              )
            else
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 10, 8, 6),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _searchController,
                        onChanged: _onSearchChanged,
                        textInputAction: TextInputAction.search,
                        onSubmitted: (_) =>
                            _loadResources(reset: true, searchKind: 'manual'),
                        decoration: InputDecoration(
                          hintText: l10n.searchHint,
                          prefixIcon: Icon(
                            LucideIcons.search,
                            size: 18,
                            color: t.muted,
                          ),
                          suffixIcon: _searchController.text.isNotEmpty
                              ? IconButton(
                                  icon: Icon(
                                    LucideIcons.x,
                                    size: 16,
                                    color: t.muted,
                                  ),
                                  onPressed: () {
                                    _searchController.clear();
                                    _loadResources(
                                      reset: true,
                                      searchKind: 'manual',
                                    );
                                  },
                                )
                              : null,
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 4),
                    IconButton(
                      tooltip: l10n.filterTitle,
                      onPressed: () => _openFilterSheet(node),
                      icon: Badge(
                        isLabelVisible: _activeFilterCount > 0,
                        label: Text('$_activeFilterCount'),
                        backgroundColor: t.violet,
                        child: const Icon(
                          LucideIcons.slidersHorizontal,
                          size: 19,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: l10n.sortTooltip,
                      onPressed: _openSortSheet,
                      icon: const Icon(LucideIcons.arrowUpDown, size: 19),
                    ),
                    if (node is RemoteNodeClient)
                      IconButton(
                        tooltip: l10n.preferenceTriageTitle,
                        onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => PreferenceTriagePage(node: node),
                          ),
                        ),
                        icon: Icon(
                          LucideIcons.sparkles,
                          size: 19,
                          color: t.accent,
                        ),
                      ),
                    IconButton(
                      tooltip: l10n.randomPickTooltip,
                      onPressed: () => _pickRandom(node),
                      icon: const Icon(LucideIcons.dices, size: 19),
                    ),
                  ],
                ),
              ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 3),
              child: Row(
                children: [
                  if (canFederate)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: BakaChip(
                        icon: LucideIcons.layers,
                        label: l10n.federatedAllNodes,
                        selected: _federatedMode,
                        onTap: () {
                          setState(() {
                            _federatedMode = !_federatedMode;
                            _selectedIds.clear();
                            if (_federatedMode) {
                              _selectedLibraryId = null;
                              _selectedSavedSearch = null;
                            }
                          });
                          _loadResources(reset: true, searchKind: 'manual');
                        },
                      ),
                    ),
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: BakaChip(
                      label: l10n.allLibraries,
                      selected:
                          !_federatedMode &&
                          _selectedLibraryId == null &&
                          _selectedSavedSearch == null,
                      onTap: () {
                        setState(() {
                          _federatedMode = false;
                          _selectedLibraryId = null;
                          _selectedSavedSearch = null;
                        });
                        _loadResources(reset: true, searchKind: 'manual');
                      },
                    ),
                  ),
                  for (final ss in _savedSearches)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: GestureDetector(
                        onLongPress: node.supportsSavedSearchEdit
                            ? () => _manageSavedSearch(node, ss)
                            : null,
                        child: BakaChip(
                          label: ss.name.isEmpty ? '#${ss.id}' : ss.name,
                          dotColor: parseHexColor(ss.color) ?? t.violet,
                          selected: _selectedSavedSearch?.id == ss.id,
                          onTap: () {
                            setState(() {
                              _selectedSavedSearch = ss;
                              _selectedLibraryId = null;
                            });
                            _loadResources(reset: true, searchKind: 'manual');
                          },
                        ),
                      ),
                    ),
                  for (final lib in _libraries)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: BakaChip(
                        label: '${lib.name} (${lib.resourceCount})',
                        dotColor: parseHexColor(lib.color),
                        selected: _selectedLibraryId == lib.id,
                        onTap: () {
                          setState(() {
                            _selectedLibraryId = lib.id;
                            _selectedSavedSearch = null;
                          });
                          _loadResources(reset: true, searchKind: 'manual');
                        },
                      ),
                    ),
                  if (node.supportsSavedSearchEdit)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: BakaChip(
                        icon: LucideIcons.bookmarkPlus,
                        label: l10n.savedSearchSaveAction,
                        onTap: () => _saveSearchView(node),
                      ),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 4, 10, 4),
              child: Row(
                children: [
                  Text(
                    '$_totalCount',
                    style: TextStyle(
                      color: t.muted,
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      fontFeatures: BakaTokens.tabularFigures,
                    ),
                  ),
                  if (_activeFilterCount > 0) ...[
                    const SizedBox(width: 8),
                    GestureDetector(
                      onTap: _clearAllFilters,
                      child: Text(
                        l10n.clearFilters,
                        style: TextStyle(
                          color: t.violet,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                  const Spacer(),
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    icon: Icon(
                      switch (density) {
                        ResourceGridDensity.compact => LucideIcons.grid3x3,
                        ResourceGridDensity.standard => LucideIcons.layoutGrid,
                        ResourceGridDensity.comfortable => LucideIcons.rows2,
                      },
                      size: 17,
                      color: t.muted,
                    ),
                    onPressed: () {
                      final next = switch (density) {
                        ResourceGridDensity.compact =>
                          ResourceGridDensity.standard,
                        ResourceGridDensity.standard =>
                          ResourceGridDensity.comfortable,
                        ResourceGridDensity.comfortable =>
                          ResourceGridDensity.compact,
                      };
                      ref
                          .read(mobilePreferencesProvider.notifier)
                          .setGridDensity(next);
                    },
                  ),
                ],
              ),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: () =>
                    _loadResources(reset: true, searchKind: 'refresh'),
                child: _federatedMode
                    ? _buildFederatedGrid(
                        t,
                        l10n,
                        density,
                        crossAxisCount,
                        aspectRatio,
                      )
                    : _buildGrid(
                        t,
                        l10n,
                        node,
                        density,
                        crossAxisCount,
                        aspectRatio,
                      ),
              ),
            ),
            if (_selectedIds.isNotEmpty)
              Container(
                decoration: BoxDecoration(
                  color: t.surface,
                  border: Border(top: BorderSide(color: t.line)),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                child: SafeArea(
                  top: false,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceAround,
                    children: [
                      Expanded(
                        child: _BulkActionButton(
                          icon: LucideIcons.tag,
                          label: l10n.bulkTagAction,
                          onTap: _bulkBusy ? null : () => _bulkEditProperty(node),
                        ),
                      ),
                      Expanded(
                        child: _BulkActionButton(
                          icon: LucideIcons.listPlus,
                          label: l10n.bulkPlaylistAction,
                          onTap:
                              _bulkBusy ? null : () => _bulkAddToPlaylist(node),
                        ),
                      ),
                      Expanded(
                        child: _BulkActionButton(
                          icon: LucideIcons.checkCheck,
                          label: l10n.bulkMarkPlayedAction,
                          onTap: _bulkBusy ? null : () => _bulkMarkPlayed(node),
                        ),
                      ),
                      if (node.isLocal && conn is Connected)
                        Expanded(
                          child: _BulkActionButton(
                            icon: LucideIcons.uploadCloud,
                            label: l10n.bulkUploadAction,
                            onTap: _bulkBusy
                                ? null
                                : () => _bulkArchiveUpload(conn),
                          ),
                        ),
                      if (node.supportsResourceDelete)
                        Expanded(
                          child: _BulkActionButton(
                            icon: LucideIcons.trash2,
                            label: l10n.bulkDeleteAction,
                            danger: true,
                            onTap: _bulkBusy ? null : () => _bulkDelete(node),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildGrid(
    BakaTokens t,
    AppLocalizations l10n,
    BakabaseNodeClient node,
    ResourceGridDensity density,
    int crossAxisCount,
    double aspectRatio,
  ) {
    if (_loading && _resources.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null && _resources.isEmpty) {
      return BakaEmptyState(
        icon: LucideIcons.wifiOff,
        title: _error!,
        actionLabel: l10n.retry,
        onAction: () => _loadResources(reset: true, searchKind: 'refresh'),
      );
    }

    if (_resources.isEmpty) {
      final hasQuery =
          _activeFilterCount > 0 || _searchController.text.isNotEmpty;
      return ListView(
        children: [
          const SizedBox(height: 60),
          BakaEmptyState(
            title: (!hasQuery && node.isLocal)
                ? l10n.localEmptyTitle
                : l10n.emptyResourcesTitle,
            subtitle: (!hasQuery && node.isLocal)
                ? l10n.localEmptySubtitle
                : l10n.emptyResourcesSubtitle,
            actionLabel: hasQuery
                ? l10n.clearFilters
                : (node.isLocal ? l10n.localManageAction : null),
            onAction: hasQuery
                ? _clearAllFilters
                : (node.isLocal
                      ? () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => const LocalLibraryManagerPage(),
                          ),
                        )
                      : null),
          ),
        ],
      );
    }

    return GridView.builder(
      controller: _scrollController,
      padding: const EdgeInsets.fromLTRB(12, 6, 12, 24),
      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: crossAxisCount,
        crossAxisSpacing: density == ResourceGridDensity.compact ? 8 : 10,
        mainAxisSpacing: density == ResourceGridDensity.compact ? 8 : 10,
        childAspectRatio: aspectRatio,
      ),
      itemCount: _resources.length + (_hasMore ? 1 : 0),
      itemBuilder: (context, index) {
        if (index >= _resources.length) {
          return const Center(child: CircularProgressIndicator(strokeWidth: 2));
        }
        final item = _resources[index];
        final coverPath = item.covers.firstOrNull;
        final progress = _progressMap[item.id];
        final thumbWidth = density == ResourceGridDensity.compact ? 260 : 400;
        final isSelected = _selectedIds.contains(item.id);
        final prefBadge = (item.preferenceScore != null &&
                (_sortProperty ==
                        ResourceSearchSortableProperty.preferenceScore ||
                    (item.preferenceTier ?? 0) >= 3))
            ? '${(item.preferenceScore! <= 1.0 ? item.preferenceScore! * 100 : item.preferenceScore!).round().clamp(0, 100)}%'
            : null;

        return BakaResourceCard(
          title: item.title,
          subtitle: item.primaryLibraryName,
          coverImage: coverPath != null
              ? node.resolveThumbnail(coverPath, width: thumbWidth)
              : null,
          rating: item.rating,
          isLiked: item.isLiked,
          likeCount: item.likeCount,
          pinned: item.pinned,
          isPlayed: item.playedAt != null,
          badgeText: prefBadge,
          selected: isSelected,
          progressFraction: (progress != null && !progress.completed)
              ? progress.fraction
              : null,
          progressLabel: (progress != null && !progress.completed)
              ? progress.shortLabel
              : null,
          density: density,
          onToggleLike: _selectedIds.isEmpty
              ? () => _toggleCardLike(node, index)
              : null,
          onLongPress: () => _toggleSelection(item.id),
          onTap: () async {
            if (_selectedIds.isNotEmpty) {
              _toggleSelection(item.id);
              return;
            }
            final deleted = await Navigator.of(context).push<bool>(
              MaterialPageRoute(
                builder: (_) => ResourcePage(
                  node: node,
                  resource: item,
                  onOpenPropertyFilter: (clause) {
                    setState(() {
                      _propertyFilters['${clause.propertyPool}:${clause.propertyId}'] =
                          clause;
                    });
                    _loadResources(reset: true, searchKind: 'manual');
                  },
                ),
              ),
            );
            if (deleted == true && mounted) {
              _loadResources(reset: true, searchKind: 'refresh');
            }
          },
        );
      },
    );
  }

  Widget _buildFederatedGrid(
    BakaTokens t,
    AppLocalizations l10n,
    ResourceGridDensity density,
    int crossAxisCount,
    double aspectRatio,
  ) {
    if (_loading && _federatedHits.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_federatedHits.isEmpty) {
      return ListView(
        children: [
          const SizedBox(height: 60),
          BakaEmptyState(
            title: l10n.emptyResourcesTitle,
            subtitle: l10n.emptyResourcesSubtitle,
          ),
        ],
      );
    }
    final thumbWidth = density == ResourceGridDensity.compact ? 260 : 400;
    return GridView.builder(
      padding: const EdgeInsets.fromLTRB(12, 6, 12, 24),
      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: crossAxisCount,
        crossAxisSpacing: density == ResourceGridDensity.compact ? 8 : 10,
        mainAxisSpacing: density == ResourceGridDensity.compact ? 8 : 10,
        childAspectRatio: aspectRatio,
      ),
      itemCount: _federatedHits.length,
      itemBuilder: (context, index) {
        final hit = _federatedHits[index];
        final item = hit.resource;
        final coverPath = item.covers.firstOrNull;
        return BakaResourceCard(
          title: item.title,
          subtitle: item.primaryLibraryName ?? hit.sourceLabel,
          badgeText: hit.sourceLabel,
          coverImage: coverPath != null
              ? hit.node.resolveThumbnail(coverPath, width: thumbWidth)
              : null,
          rating: item.rating,
          isLiked: item.isLiked,
          likeCount: item.likeCount,
          pinned: item.pinned,
          isPlayed: item.playedAt != null,
          density: density,
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => ResourcePage(node: hit.node, resource: item),
            ),
          ),
        );
      },
    );
  }
}

class _BulkActionButton extends StatelessWidget {
  const _BulkActionButton({
    required this.icon,
    required this.label,
    required this.onTap,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final color = danger ? t.danger : t.ink;
    return InkWell(
      borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 18, color: color),
            const SizedBox(height: 3),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: TextStyle(
                color: color,
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
