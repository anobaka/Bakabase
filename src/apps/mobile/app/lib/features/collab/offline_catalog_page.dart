import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/active_node.dart';
import '../../core/models.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Phase 4 — Offline browser for a cached PC / NAS metadata snapshot stored in
/// SQLite (`remote_catalog_cache`), letting users search and browse their remote
/// library catalog completely offline while away from home.
class OfflineCatalogPage extends ConsumerStatefulWidget {
  const OfflineCatalogPage({
    super.key,
    required this.meta,
  });

  final OfflineCatalogMeta meta;

  @override
  ConsumerState<OfflineCatalogPage> createState() => _OfflineCatalogPageState();
}

class _OfflineCatalogPageState extends ConsumerState<OfflineCatalogPage> {
  final TextEditingController _searchController = TextEditingController();
  List<ResourceSummary> _items = const [];
  int _total = 0;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final db = await ref.read(localDatabaseProvider.future);
    final res = await db.searchRemoteCatalogCache(
      widget.meta.serverId,
      keyword: _searchController.text.trim(),
      page: 1,
      pageSize: 100,
    );
    if (!mounted) return;
    setState(() {
      _items = res.resources;
      _total = res.totalCount;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(l10n.collabOfflineBanner(widget.meta.serverName)),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
            child: TextField(
              controller: _searchController,
              decoration: InputDecoration(
                prefixIcon: Icon(LucideIcons.search, size: 17, color: t.muted),
                hintText: l10n.searchHint,
                suffixIcon: _searchController.text.isEmpty
                    ? null
                    : IconButton(
                        icon: Icon(LucideIcons.x, size: 16, color: t.muted),
                        onPressed: () {
                          _searchController.clear();
                          _load();
                        },
                      ),
              ),
              onChanged: (_) => _load(),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Row(
              children: [
                Icon(LucideIcons.cloudOff, size: 14, color: t.violet),
                const SizedBox(width: 6),
                Text(
                  '$_total / ${widget.meta.itemCount}',
                  style: TextStyle(
                    color: t.muted,
                    fontSize: 12,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _items.isEmpty
                    ? BakaEmptyState(
                        icon: LucideIcons.searchX,
                        title: l10n.emptyResourcesTitle,
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
                        itemCount: _items.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (ctx, i) {
                          final item = _items[i];
                          return BakaSurface(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    if (item.pinned) ...[
                                      Icon(
                                        LucideIcons.pin,
                                        size: 13,
                                        color: t.accent,
                                      ),
                                      const SizedBox(width: 6),
                                    ],
                                    Expanded(
                                      child: Text(
                                        item.title,
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          color: t.ink,
                                          fontWeight: FontWeight.w700,
                                          fontSize: 14,
                                        ),
                                      ),
                                    ),
                                    if (item.rating != null && item.rating! > 0) ...[
                                      const SizedBox(width: 8),
                                      Icon(
                                        Icons.star_rounded,
                                        size: 14,
                                        color: t.warning,
                                      ),
                                      Text(
                                        item.rating!.toStringAsFixed(1),
                                        style: TextStyle(
                                          color: t.ink,
                                          fontSize: 12,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                                if (item.mediaLibraries.isNotEmpty ||
                                    item.properties.isNotEmpty) ...[
                                  const SizedBox(height: 6),
                                  Wrap(
                                    spacing: 6,
                                    runSpacing: 6,
                                    children: [
                                      for (final lib in item.mediaLibraries)
                                        BakaChip(
                                          label: lib.name,
                                          dotColor: parseHexColor(lib.color),
                                        ),
                                      for (final prop in item.properties.take(3))
                                        BakaChip(
                                          label:
                                              '${prop.name}: ${prop.displayValues.join(', ')}',
                                        ),
                                    ],
                                  ),
                                ],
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
