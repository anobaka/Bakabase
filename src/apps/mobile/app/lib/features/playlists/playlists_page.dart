import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/active_node.dart';
import '../../core/api_client.dart';
import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../core/node_client.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../player/player_page.dart';
import '../resource/resource_page.dart';

enum _HubSegment { playlists, collections, history }

/// Tab 3 — Unified Playlists, Collections & Play History hub supporting both
/// Local Mobile Node (SQLite) and Remote PC/NAS servers.
class PlaylistsHubPage extends ConsumerStatefulWidget {
  const PlaylistsHubPage({super.key});

  @override
  ConsumerState<PlaylistsHubPage> createState() => _PlaylistsHubPageState();
}

class _PlaylistsHubPageState extends ConsumerState<PlaylistsHubPage> {
  _HubSegment _segment = _HubSegment.playlists;
  String? _loadedKey;

  List<PlaylistSummary> _playlists = const [];
  List<ResourceCollectionItem> _collections = const [];
  List<PlayHistoryEntry> _history = const [];
  Map<int, ResourceSummary> _historyResources = const {};
  bool _loading = false;
  String? _error;

  Future<void> _load(BakabaseNodeClient node) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>([
        node.playlists().catchError((_) => const <PlaylistSummary>[]),
        node.collections().catchError((_) => const <ResourceCollectionItem>[]),
        node
            .playHistory(page: 1, pageSize: 60)
            .catchError((_) => (const <PlayHistoryEntry>[], 0)),
      ]);

      final (historyEntries, _) = results[2] as (List<PlayHistoryEntry>, int);
      final ids = historyEntries.map((e) => e.resourceId).toSet().toList();
      final resList = ids.isEmpty
          ? const <ResourceSummary>[]
          : await node
                .resourcesByIds(ids)
                .catchError((_) => const <ResourceSummary>[]);

      if (!mounted) return;
      setState(() {
        _playlists = results[0] as List<PlaylistSummary>;
        _collections = results[1] as List<ResourceCollectionItem>;
        _history = historyEntries;
        _historyResources = {for (final r in resList) r.id: r};
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _createPlaylist(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final controller = TextEditingController();
    final name = await showBakaModal<String>(
      context: context,
      title: l10n.createPlaylist,
      content: TextField(
        controller: controller,
        autofocus: true,
        decoration: InputDecoration(labelText: l10n.playlistNameLabel),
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
          onPressed: () => Navigator.of(context).pop(controller.text.trim()),
        ),
      ],
    );
    controller.dispose();
    if (name == null || name.isEmpty || !mounted) return;
    try {
      await node.addPlaylist(name);
      await _load(node);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    }
  }

  static const _collectionColors = [
    '#BC9BFF',
    '#BAF600',
    '#58E4BD',
    '#FFCF66',
    '#FF8FA6',
  ];

  Future<void> _createOrEditCollection(
    BakabaseNodeClient node, {
    ResourceCollectionItem? existing,
  }) async {
    final l10n = AppLocalizations.of(context)!;
    var draftName = existing?.name ?? '';
    var draftDesc = existing?.description ?? '';
    var selectedColor = existing?.color ?? _collectionColors.first;

    final ok = await showBakaModal<bool>(
      context: context,
      title: existing == null
          ? l10n.collectionCreateAction
          : l10n.collectionEditTitle,
      content: StatefulBuilder(
        builder: (ctx, setModalState) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextFormField(
              initialValue: draftName,
              autofocus: true,
              onChanged: (v) => draftName = v,
              decoration: InputDecoration(labelText: l10n.collectionNameLabel),
            ),
            const SizedBox(height: 10),
            TextFormField(
              initialValue: draftDesc,
              onChanged: (v) => draftDesc = v,
              maxLines: 2,
              decoration: InputDecoration(labelText: l10n.collectionDescLabel),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 10,
              children: [
                for (final hex in _collectionColors)
                  GestureDetector(
                    onTap: () => setModalState(() => selectedColor = hex),
                    child: Container(
                      width: 26,
                      height: 26,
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
    final desc = draftDesc.trim().isEmpty ? null : draftDesc.trim();
    try {
      if (existing == null) {
        await node.createCollection(
          name: name,
          description: desc,
          color: selectedColor,
        );
      } else {
        await node.updateCollection(
          existing.id,
          name: name,
          description: desc,
          color: selectedColor,
        );
      }
      if (node.isLocal) {
        ref.read(localDataVersionProvider.notifier).state++;
      }
      if (mounted) await _load(node);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _deleteCollection(
    BakabaseNodeClient node,
    ResourceCollectionItem col,
  ) async {
    final l10n = AppLocalizations.of(context)!;
    final ok = await showBakaModal<bool>(
      context: context,
      title: l10n.collectionDeleteAction,
      content: Text(l10n.collectionDeleteConfirm(col.name)),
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
    if (ok != true || !mounted) return;
    try {
      await node.deleteCollection(col.id);
      if (node.isLocal) {
        ref.read(localDataVersionProvider.notifier).state++;
      }
      if (mounted) await _load(node);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _openPlaylistDetail(
    BakabaseNodeClient node,
    PlaylistSummary playlist,
  ) async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => _PlaylistDetailPage(
          node: node,
          playlist: playlist,
          onPlayPlaylist: (startIdx) =>
              _playPlaylist(node, playlist, initialIndex: startIdx),
        ),
      ),
    );
    if (changed == true && mounted) {
      await _load(node);
    }
  }

  Future<void> _playPlaylist(
    BakabaseNodeClient node,
    PlaylistSummary playlist, {
    int initialIndex = 0,
  }) async {
    final l10n = AppLocalizations.of(context)!;
    try {
      final snapshot = await node.playlistBatchSnapshot(playlist.id);
      if (!mounted) return;
      if (snapshot == null || snapshot.entries.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.noPlayableFiles)),
        );
        return;
      }
      final items = snapshot.entries
          .map(
            (e) => ResourceMediaItem(
              key: e.path,
              displayName: e.fileName,
              mediaType: MediaType.video,
              delivery: e.path.contains(
                    ServerProtocolConstants.archiveEntrySeparator,
                  )
                  ? 'play'
                  : 'raw',
            ),
          )
          .toList();
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PlayerPage(
            node: node,
            resourceId: snapshot.entries.first.resourceId ?? 0,
            resourceTitle: snapshot.name,
            items: items,
            initialIndex: initialIndex.clamp(0, items.length - 1),
          ),
        ),
      );
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    }
  }

  Future<void> _openCollection(
    BakabaseNodeClient node,
    ResourceCollectionItem collection,
  ) async {
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => _CollectionDetailPage(
          node: node,
          collection: collection,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final node = ref.watch(activeNodeClientProvider);
    final localVer = ref.watch(localDataVersionProvider);

    if (node != null) {
      final key = '${node.nodeKey}#$localVer';
      if (_loadedKey != key) {
        _loadedKey = key;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _load(node);
        });
      }
    } else {
      _loadedKey = null;
    }

    if (node == null) {
      return Scaffold(
        backgroundColor: t.bg,
        appBar: AppBar(title: Text(l10n.tabCollections)),
        body: const Center(child: CircularProgressIndicator()),
      );
    }

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(l10n.tabCollections),
        actions: [
          if (_segment == _HubSegment.playlists)
            IconButton(
              tooltip: l10n.createPlaylist,
              icon: const Icon(LucideIcons.plus, size: 20),
              onPressed: () => _createPlaylist(node),
            )
          else if (_segment == _HubSegment.collections &&
              node.supportsCollectionEdit)
            IconButton(
              tooltip: l10n.collectionCreateAction,
              icon: const Icon(LucideIcons.plus, size: 20),
              onPressed: () => _createOrEditCollection(node),
            ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
            child: BakaSegmentedControl<_HubSegment>(
              value: _segment,
              onChanged: (seg) => setState(() => _segment = seg),
              segments: [
                (_HubSegment.playlists, l10n.segmentPlaylists),
                (_HubSegment.collections, l10n.segmentCollections),
                (_HubSegment.history, l10n.segmentHistory),
              ],
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => _load(node),
              child: _loading &&
                      _playlists.isEmpty &&
                      _collections.isEmpty &&
                      _history.isEmpty
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                  ? BakaEmptyState(
                      icon: LucideIcons.wifiOff,
                      title: _error!,
                      actionLabel: l10n.retry,
                      onAction: () => _load(node),
                    )
                  : switch (_segment) {
                      _HubSegment.playlists => _buildPlaylists(t, l10n, node),
                      _HubSegment.collections =>
                        _buildCollections(t, l10n, node),
                      _HubSegment.history => _buildHistory(t, l10n, node),
                    },
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPlaylists(
    BakaTokens t,
    AppLocalizations l10n,
    BakabaseNodeClient node,
  ) {
    if (_playlists.isEmpty) {
      return ListView(
        children: [
          const SizedBox(height: 60),
          BakaEmptyState(
            title: l10n.playlistsEmpty,
            actionLabel: l10n.createPlaylist,
            onAction: () => _createPlaylist(node),
          ),
        ],
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
      itemCount: _playlists.length,
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (ctx, i) {
        final pl = _playlists[i];
        return BakaSurface(
          onTap: () => _openPlaylistDetail(node, pl),
          padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
          child: Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: t.tint,
                  borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                ),
                child: Icon(LucideIcons.listVideo, color: t.violet, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      pl.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: t.ink,
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      l10n.playlistItemsCount(pl.items.length),
                      style: TextStyle(
                        color: t.muted,
                        fontSize: 12,
                        fontFeatures: BakaTokens.tabularFigures,
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: l10n.playHere,
                icon: Icon(LucideIcons.play, size: 18, color: t.accent),
                onPressed: () => _playPlaylist(node, pl),
              ),
              IconButton(
                tooltip: l10n.playlistManageAction,
                icon: Icon(LucideIcons.slidersHorizontal, size: 16, color: t.muted),
                onPressed: () => _openPlaylistDetail(node, pl),
              ),
              IconButton(
                icon: Icon(LucideIcons.trash2, size: 16, color: t.muted),
                onPressed: () async {
                  await node.deletePlaylist(pl.id);
                  if (mounted) _load(node);
                },
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildCollections(
    BakaTokens t,
    AppLocalizations l10n,
    BakabaseNodeClient node,
  ) {
    if (_collections.isEmpty) {
      return ListView(
        children: [
          const SizedBox(height: 60),
          BakaEmptyState(
            title: l10n.collectionsEmpty,
            actionLabel: node.supportsCollectionEdit
                ? l10n.collectionCreateAction
                : null,
            onAction: node.supportsCollectionEdit
                ? () => _createOrEditCollection(node)
                : null,
          ),
        ],
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
      itemCount: _collections.length,
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (ctx, i) {
        final col = _collections[i];
        final dot = parseHexColor(col.color) ?? t.violet;
        final p = col.progress;

        return BakaSurface(
          onTap: () => _openCollection(node, col),
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    width: 10,
                    height: 10,
                    decoration: BoxDecoration(
                      color: dot,
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      col.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: t.ink,
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (p != null)
                    Text(
                      l10n.collectionOwnedRatio(p.owned, p.total),
                      style: TextStyle(
                        color: t.muted,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        fontFeatures: BakaTokens.tabularFigures,
                      ),
                    ),
                  if (node.supportsCollectionEdit)
                    PopupMenuButton<String>(
                      padding: EdgeInsets.zero,
                      icon: Icon(
                        LucideIcons.ellipsisVertical,
                        size: 16,
                        color: t.muted,
                      ),
                      onSelected: (v) {
                        if (v == 'edit') {
                          _createOrEditCollection(node, existing: col);
                        } else if (v == 'delete') {
                          _deleteCollection(node, col);
                        }
                      },
                      itemBuilder: (ctx) => [
                        PopupMenuItem(
                          value: 'edit',
                          child: Text(l10n.collectionEditTitle),
                        ),
                        PopupMenuItem(
                          value: 'delete',
                          child: Text(
                            l10n.collectionDeleteAction,
                            style: TextStyle(color: t.danger),
                          ),
                        ),
                      ],
                    ),
                ],
              ),
              if (col.description != null && col.description!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  col.description!,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: t.muted, fontSize: 12.5),
                ),
              ],
              if (p != null) ...[
                const SizedBox(height: 10),
                BakaProgressBar(value: p.ratio, color: dot),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _buildHistory(
    BakaTokens t,
    AppLocalizations l10n,
    BakabaseNodeClient node,
  ) {
    if (_history.isEmpty) {
      return ListView(
        children: [
          const SizedBox(height: 60),
          BakaEmptyState(title: l10n.historyEmpty),
        ],
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
      itemCount: _history.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (ctx, i) {
        final entry = _history[i];
        final resource = _historyResources[entry.resourceId];
        final coverPath = resource?.covers.firstOrNull;
        final itemName = entry.item?.split(RegExp(r'[/\\]')).last;

        return BakaSurface(
          onTap: resource == null
              ? null
              : () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) =>
                        ResourcePage(node: node, resource: resource),
                  ),
                ),
          padding: const EdgeInsets.all(10),
          child: Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                child: SizedBox(
                  width: 46,
                  height: 62,
                  child: coverPath != null
                      ? BakaMediaImage(
                          image: node.resolveThumbnail(coverPath, width: 160),
                          fit: BoxFit.cover,
                        )
                      : Container(
                          color: t.raised,
                          child: Icon(
                            LucideIcons.clock,
                            size: 18,
                            color: t.muted,
                          ),
                        ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      resource?.title ?? l10n.removedResource(entry.resourceId),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: t.ink,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (itemName != null && itemName.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        itemName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: t.muted, fontSize: 11.5),
                      ),
                    ],
                    if (entry.playedAt != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        entry.playedAt!,
                        style: TextStyle(
                          color: t.muted,
                          fontSize: 11,
                          fontFeatures: BakaTokens.tabularFigures,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _CollectionDetailPage extends StatefulWidget {
  const _CollectionDetailPage({required this.node, required this.collection});

  final BakabaseNodeClient node;
  final ResourceCollectionItem collection;

  @override
  State<_CollectionDetailPage> createState() => _CollectionDetailPageState();
}

class _CollectionDetailPageState extends State<_CollectionDetailPage> {
  int _filter = CollectionMemberFilter.all;
  List<ResourceSummary> _members = const [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final page = await widget.node.collectionMembers(
        widget.collection.id,
        filter: _filter,
        pageSize: 80,
      );
      final resources = page.resourceIds.isEmpty
          ? const <ResourceSummary>[]
          : await widget.node.resourcesByIds(page.resourceIds);
      if (mounted) {
        setState(() {
          _members = resources;
          _loading = false;
        });
      }
    } on ApiException {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(title: Text(widget.collection.name)),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
            child: BakaSegmentedControl<int>(
              value: _filter,
              onChanged: (f) {
                setState(() => _filter = f);
                _load();
              },
              segments: [
                (CollectionMemberFilter.all, l10n.collectionFilterAll),
                (CollectionMemberFilter.owned, l10n.collectionFilterOwned),
                (CollectionMemberFilter.missing, l10n.collectionFilterMissing),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _members.isEmpty
                ? BakaEmptyState(title: l10n.emptyResourcesTitle)
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
                    itemCount: _members.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (ctx, i) {
                      final r = _members[i];
                      final coverPath = r.covers.firstOrNull;
                      return BakaSurface(
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) =>
                                ResourcePage(node: widget.node, resource: r),
                          ),
                        ),
                        padding: const EdgeInsets.all(10),
                        child: Row(
                          children: [
                            ClipRRect(
                              borderRadius: BorderRadius.circular(
                                BakaTokens.radiusSm,
                              ),
                              child: SizedBox(
                                width: 44,
                                height: 60,
                                child: coverPath != null
                                    ? BakaMediaImage(
                                        image: widget.node.resolveThumbnail(
                                          coverPath,
                                          width: 160,
                                        ),
                                        fit: BoxFit.cover,
                                      )
                                    : Container(
                                        color: t.raised,
                                        alignment: Alignment.center,
                                        child: Icon(
                                          r.hasLocalPath
                                              ? LucideIcons.file
                                              : LucideIcons.cloudOff,
                                          size: 16,
                                          color: t.muted,
                                        ),
                                      ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    r.title,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      color: t.ink,
                                      fontSize: 13.5,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  if (!r.hasLocalPath) ...[
                                    const SizedBox(height: 3),
                                    Text(
                                      l10n.collectionFilterMissing,
                                      style: TextStyle(
                                        color: t.warning,
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                            if (widget.node.supportsCollectionMembershipEdit)
                              PopupMenuButton<String>(
                                icon: Icon(
                                  LucideIcons.ellipsisVertical,
                                  size: 16,
                                  color: t.muted,
                                ),
                                onSelected: (action) async {
                                  final messenger = ScaffoldMessenger.of(
                                    context,
                                  );
                                  try {
                                    if (action == 'ignore') {
                                      final nextIgnored =
                                          _filter != CollectionMemberFilter.ignored;
                                      await widget.node
                                          .setCollectionMemberIgnored(
                                            widget.collection.id,
                                            r.id,
                                            nextIgnored,
                                          );
                                      await _load();
                                    } else if (action == 'remove') {
                                      await widget.node
                                          .removeResourceFromCollection(
                                            widget.collection.id,
                                            r.id,
                                          );
                                      if (mounted) {
                                        messenger.showSnackBar(
                                          SnackBar(
                                            content: Text(
                                              l10n.collectionMemberRemovedToast,
                                            ),
                                          ),
                                        );
                                      }
                                      await _load();
                                    }
                                  } on ApiException catch (e) {
                                    if (mounted) {
                                      messenger.showSnackBar(
                                        SnackBar(content: Text(e.message)),
                                      );
                                    }
                                  }
                                },
                                itemBuilder: (ctx) => [
                                  PopupMenuItem(
                                    value: 'ignore',
                                    child: Text(l10n.collectionToggleIgnore),
                                  ),
                                  PopupMenuItem(
                                    value: 'remove',
                                    child: Text(
                                      l10n.bulkDeleteAction,
                                      style: TextStyle(color: t.danger),
                                    ),
                                  ),
                                ],
                              ),
                          ],
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _PlaylistDetailPage extends StatefulWidget {
  const _PlaylistDetailPage({
    required this.node,
    required this.playlist,
    required this.onPlayPlaylist,
  });

  final BakabaseNodeClient node;
  final PlaylistSummary playlist;
  final Future<void> Function(int startIndex) onPlayPlaylist;

  @override
  State<_PlaylistDetailPage> createState() => _PlaylistDetailPageState();
}

class _PlaylistDetailPageState extends State<_PlaylistDetailPage> {
  late String _name = widget.playlist.name;
  late List<PlaylistItemModel> _items = List<PlaylistItemModel>.of(
    widget.playlist.items,
  );
  Map<int, ResourceSummary> _resourcesById = const {};
  bool _loading = true;
  bool _dirty = false;

  @override
  void initState() {
    super.initState();
    _loadResources();
  }

  Future<void> _loadResources() async {
    setState(() => _loading = true);
    final ids = _items
        .map((e) => e.resourceId)
        .whereType<int>()
        .toSet()
        .toList();
    if (ids.isEmpty) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    try {
      final list = await widget.node.resourcesByIds(ids);
      if (mounted) {
        setState(() {
          _resourcesById = {for (final r in list) r.id: r};
          _loading = false;
        });
      }
    } on Object {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _rename() async {
    final l10n = AppLocalizations.of(context)!;
    var draft = _name;
    final ok = await showBakaModal<bool>(
      context: context,
      title: l10n.playlistRenameAction,
      content: TextFormField(
        initialValue: draft,
        autofocus: true,
        onChanged: (v) => draft = v,
        onFieldSubmitted: (_) => Navigator.of(context).pop(true),
        decoration: InputDecoration(labelText: l10n.playlistNameLabel),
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
    final trimmed = draft.trim();
    if (ok != true || trimmed.isEmpty || trimmed == _name || !mounted) return;
    try {
      await widget.node.renamePlaylist(widget.playlist.id, trimmed);
      if (mounted) {
        setState(() {
          _name = trimmed;
          _dirty = true;
        });
      }
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _saveItems(List<PlaylistItemModel> next) async {
    final prev = _items;
    setState(() {
      _items = next;
      _dirty = true;
    });
    try {
      await widget.node.updatePlaylistItems(widget.playlist.id, next);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _items = prev);
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_dirty);
      },
      child: Scaffold(
        backgroundColor: t.bg,
        appBar: AppBar(
          leading: IconButton(
            icon: const Icon(LucideIcons.arrowLeft),
            onPressed: () => Navigator.of(context).pop(_dirty),
          ),
          title: Text(_name, maxLines: 1, overflow: TextOverflow.ellipsis),
          actions: [
            IconButton(
              tooltip: l10n.playlistRenameAction,
              icon: const Icon(LucideIcons.pencil, size: 18),
              onPressed: _rename,
            ),
            if (_items.isNotEmpty)
              IconButton(
                tooltip: l10n.playHere,
                icon: Icon(LucideIcons.play, size: 19, color: t.accent),
                onPressed: () => widget.onPlayPlaylist(0),
              ),
          ],
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _items.isEmpty
            ? BakaEmptyState(title: l10n.playlistEmptyItems)
            : ReorderableListView.builder(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
                itemCount: _items.length,
                onReorderItem: (oldIndex, newIndex) {
                  final next = List<PlaylistItemModel>.of(_items);
                  final moved = next.removeAt(oldIndex);
                  next.insert(newIndex, moved);
                  _saveItems(next);
                },
                itemBuilder: (ctx, i) {
                  final item = _items[i];
                  final res = item.resourceId != null
                      ? _resourcesById[item.resourceId!]
                      : null;
                  final title = res?.title ??
                      (item.file?.split(RegExp(r'[/\\]')).last ??
                          '#${item.resourceId ?? i + 1}');
                  return Padding(
                    key: ValueKey('pl_item_${i}_${item.resourceId}_${item.file}'),
                    padding: const EdgeInsets.only(bottom: 8),
                    child: BakaSurface(
                      onTap: res != null
                          ? () => Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => ResourcePage(
                                  node: widget.node,
                                  resource: res,
                                ),
                              ),
                            )
                          : () => widget.onPlayPlaylist(i),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 8,
                      ),
                      child: Row(
                        children: [
                          Icon(
                            LucideIcons.gripVertical,
                            size: 16,
                            color: t.muted,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              title,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: t.ink,
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          IconButton(
                            tooltip: l10n.playlistPlayFromHere,
                            icon: Icon(
                              LucideIcons.play,
                              size: 16,
                              color: t.accent,
                            ),
                            onPressed: () => widget.onPlayPlaylist(i),
                          ),
                          IconButton(
                            icon: Icon(
                              LucideIcons.x,
                              size: 16,
                              color: t.muted,
                            ),
                            onPressed: () {
                              final next = List<PlaylistItemModel>.of(_items)
                                ..removeAt(i);
                              _saveItems(next);
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(l10n.playlistItemRemovedToast),
                                ),
                              );
                            },
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
      ),
    );
  }
}
