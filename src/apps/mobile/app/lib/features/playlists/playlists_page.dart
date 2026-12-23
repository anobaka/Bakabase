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

  Future<void> _createLocalCollection(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final controller = TextEditingController();
    final name = await showBakaModal<String>(
      context: context,
      title: l10n.localCreateCollection,
      content: TextField(
        controller: controller,
        autofocus: true,
        decoration: InputDecoration(labelText: l10n.localCollectionNameLabel),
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
    final db = await ref.read(localDatabaseProvider.future);
    await db.createCollection(name, color: '#BC9BFF');
    ref.read(localDataVersionProvider.notifier).state++;
    await _load(node);
  }

  Future<void> _playPlaylist(
    BakabaseNodeClient node,
    PlaylistSummary playlist,
  ) async {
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
          else if (_segment == _HubSegment.collections && node.isLocal)
            IconButton(
              tooltip: l10n.localCreateCollection,
              icon: const Icon(LucideIcons.plus, size: 20),
              onPressed: () => _createLocalCollection(node),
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
          onTap: () => _playPlaylist(node, pl),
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
                icon: Icon(LucideIcons.play, size: 18, color: t.accent),
                onPressed: () => _playPlaylist(node, pl),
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
            actionLabel: node.isLocal ? l10n.localCreateCollection : null,
            onAction: node.isLocal ? () => _createLocalCollection(node) : null,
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
