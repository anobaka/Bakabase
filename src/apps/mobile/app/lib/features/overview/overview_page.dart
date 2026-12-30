import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/active_node.dart';
import '../../core/api_client.dart';
import '../../core/models.dart';
import '../../core/node_client.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../local/local_library_manager_page.dart';
import '../preference/preference_triage_page.dart';
import '../resource/resource_page.dart';
import '../shell/node_switcher_sheet.dart';

/// Tab 1 — Overview dashboard unified across Local Mobile Node and Remote PC/NAS.
class OverviewPage extends ConsumerStatefulWidget {
  const OverviewPage({
    super.key,
    required this.onOpenSavedSearch,
    required this.onOpenLibrary,
    required this.onOpenAllResources,
  });

  final void Function(SavedSearchItem search) onOpenSavedSearch;
  final void Function(int libraryId) onOpenLibrary;
  final VoidCallback onOpenAllResources;

  @override
  ConsumerState<OverviewPage> createState() => _OverviewPageState();
}

class _OverviewPageState extends ConsumerState<OverviewPage> {
  String? _loadedKey;
  bool _loading = false;
  String? _error;

  DashboardOverview? _overview;
  List<SavedSearchItem> _savedSearches = const [];
  List<MediaLibrary> _libraries = const [];
  List<(ConsumptionProgress, ResourceSummary)> _continueItems = const [];
  int _unreadNotifications = 0;
  PathMarkSyncStatusModel? _syncStatus;
  bool _syncingNow = false;

  Future<void> _load(BakabaseNodeClient node) async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final results = await Future.wait<dynamic>([
        node
            .dashboardOverview()
            .then<DashboardOverview?>((v) => v)
            .catchError((_) => null),
        node.savedSearches().catchError((_) => const <SavedSearchItem>[]),
        node.mediaLibraries().catchError((_) => const <MediaLibrary>[]),
        node
            .inProgressConsumption(pageSize: 12)
            .catchError((_) => const <ConsumptionProgress>[]),
        node.supportsNotifications
            ? node.unreadNotificationCount().catchError((_) => 0)
            : Future.value(0),
        node.supportsRemoteSync
            ? node.pathMarkSyncStatus().catchError((_) => null)
            : Future.value(null),
      ]);

      final inProgress = results[3] as List<ConsumptionProgress>;
      final continuePairs = <(ConsumptionProgress, ResourceSummary)>[];
      if (inProgress.isNotEmpty) {
        final ids = inProgress.map((p) => p.resourceId).toSet().toList();
        final resources = await node
            .resourcesByIds(ids)
            .catchError((_) => const <ResourceSummary>[]);
        final byId = {for (final r in resources) r.id: r};
        for (final p in inProgress) {
          final res = byId[p.resourceId];
          if (res != null) continuePairs.add((p, res));
        }
      }

      if (!mounted) return;
      setState(() {
        _overview = results[0] as DashboardOverview?;
        _savedSearches = results[1] as List<SavedSearchItem>;
        _libraries = results[2] as List<MediaLibrary>;
        _continueItems = continuePairs;
        _unreadNotifications = results[4] as int;
        _syncStatus = results[5] as PathMarkSyncStatusModel?;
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

  Future<void> _openNotifications(BakabaseNodeClient node) async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);

    List<AppNotificationItem> items = const [];
    try {
      items = await node.notifications(pageSize: 30);
    } on ApiException {
      items = const [];
    }
    if (!mounted) return;

    await showBakaSheet<void>(
      context: context,
      title: l10n.notificationsTitle,
      trailing: items.any((n) => n.isUnread)
          ? TextButton(
              onPressed: () async {
                await node.markNotificationsRead();
                if (mounted) {
                  setState(() => _unreadNotifications = 0);
                  Navigator.of(context).pop();
                }
              },
              child: Text(
                l10n.markAllRead,
                style: TextStyle(color: t.violet, fontSize: 12.5),
              ),
            )
          : null,
      builder: (sheetCtx) {
        if (items.isEmpty) {
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 32),
            child: BakaEmptyState(title: l10n.notificationsEmpty),
          );
        }
        return ListView.separated(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
          itemCount: items.length,
          separatorBuilder: (_, _) => const SizedBox(height: 8),
          itemBuilder: (ctx, i) {
            final item = items[i];
            return BakaSurface(
              selected: item.isUnread,
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      if (item.isUnread) ...[
                        Container(
                          width: 7,
                          height: 7,
                          decoration: BoxDecoration(
                            color: t.accent,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 6),
                      ],
                      Expanded(
                        child: Text(
                          item.title,
                          style: TextStyle(
                            color: t.ink,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (item.body != null && item.body!.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      item.body!,
                      style: TextStyle(
                        color: t.muted,
                        fontSize: 12.5,
                        height: 1.4,
                      ),
                    ),
                  ],
                ],
              ),
            );
          },
        );
      },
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

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        titleSpacing: 16,
        title: const BakaBrandWordmark(height: 21),
        actions: [
          _ActiveNodePill(
            node: node,
            onTap: () => showNodeSwitcherSheet(context, ref),
          ),
          if (node != null && node.supportsNotifications)
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: IconButton(
                tooltip: l10n.notificationsTitle,
                onPressed: () => _openNotifications(node),
                icon: Badge(
                  isLabelVisible: _unreadNotifications > 0,
                  label: Text(
                    _unreadNotifications > 99 ? '99+' : '$_unreadNotifications',
                    style: const TextStyle(fontSize: 10),
                  ),
                  backgroundColor: t.danger,
                  child: const Icon(LucideIcons.bell, size: 20),
                ),
              ),
            )
          else
            const SizedBox(width: 10),
        ],
      ),
      body: node == null
          ? const Center(child: CircularProgressIndicator())
          : _buildNodeBody(t, l10n, node),
    );
  }

  Widget _buildNodeBody(
    BakaTokens t,
    AppLocalizations l10n,
    BakabaseNodeClient node,
  ) {
    if (_loading && _overview == null && _libraries.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null && _libraries.isEmpty) {
      return BakaEmptyState(
        icon: LucideIcons.wifiOff,
        title: _error!,
        actionLabel: l10n.retry,
        onAction: () => _load(node),
      );
    }

    // Empty local library onboarding prompt right on Overview.
    if (node.isLocal &&
        (_overview?.totalResourceCount ?? 0) == 0 &&
        _libraries.isEmpty) {
      return BakaEmptyState(
        title: l10n.localEmptyTitle,
        subtitle: l10n.localEmptySubtitle,
        actionLabel: l10n.localManageAction,
        onAction: () => Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => const LocalLibraryManagerPage()),
        ),
        secondaryLabel: l10n.onboardingConnectCta,
        onSecondary: () => showNodeSwitcherSheet(context, ref),
      );
    }

    return RefreshIndicator(
      onRefresh: () => _load(node),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 28),
        children: [
          if (_overview != null) ...[
            _StatsStrip(overview: _overview!),
            const SizedBox(height: 16),
          ],
          if (node is RemoteNodeClient) ...[
            if (node.supportsRemoteSync) ...[
              BakaSurface(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Row(
                  children: [
                    Icon(LucideIcons.refreshCw, size: 17, color: t.accent),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            l10n.serverSyncTitle,
                            style: TextStyle(
                              color: t.ink,
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            (_syncStatus == null || !_syncStatus!.isBusy)
                                ? l10n.serverSyncStatusIdle
                                : l10n.serverSyncStatusBusy(
                                    _syncStatus!.pendingCount,
                                    _syncStatus!.syncingCount,
                                    _syncStatus!.failedCount,
                                  ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(color: t.muted, fontSize: 11.5),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    BakaButton(
                      label: l10n.serverSyncNowAction,
                      size: BakaButtonSize.sm,
                      loading: _syncingNow,
                      onPressed: () async {
                        if (_syncingNow) return;
                        setState(() => _syncingNow = true);
                        try {
                          await node.startPathMarkSyncAll();
                          if (!mounted) return;
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(l10n.serverSyncTriggeredToast),
                            ),
                          );
                          await _load(node);
                        } on ApiException catch (e) {
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: Text(e.message)),
                            );
                          }
                        } finally {
                          if (mounted) setState(() => _syncingNow = false);
                        }
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
            ],
            BakaSurface(
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => PreferenceTriagePage(node: node),
                ),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: [
                  Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(
                      color: t.tint,
                      borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                    ),
                    child: Icon(
                      LucideIcons.sparkles,
                      size: 18,
                      color: t.accent,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l10n.preferenceTriageTitle,
                          style: TextStyle(
                            color: t.ink,
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          l10n.preferenceTriageSubtitle,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: t.muted, fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Icon(LucideIcons.chevronRight, size: 17, color: t.muted),
                ],
              ),
            ),
            const SizedBox(height: 20),
          ],
          if (_continueItems.isNotEmpty) ...[
            BakaSectionHeader(
              title: l10n.continueSectionTitle,
              count: _continueItems.length,
            ),
            const SizedBox(height: 10),
            SizedBox(
              height:
                  196 +
                  (MediaQuery.textScalerOf(context).scale(1.0) - 1.0).clamp(
                        0.0,
                        0.4,
                      ) *
                      40,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _continueItems.length,
                separatorBuilder: (_, _) => const SizedBox(width: 10),
                itemBuilder: (ctx, i) {
                  final (progress, resource) = _continueItems[i];
                  return _ContinueCard(
                    node: node,
                    resource: resource,
                    progress: progress,
                    onTap: () async {
                      await Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => ResourcePage(
                            node: node,
                            resource: resource,
                          ),
                        ),
                      );
                      if (mounted) _load(node);
                    },
                  );
                },
              ),
            ),
            const SizedBox(height: 22),
          ],
          if (_savedSearches.isNotEmpty) ...[
            BakaSectionHeader(
              title: l10n.savedSearchesTitle,
              count: _savedSearches.length,
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final ss in _savedSearches)
                  BakaChip(
                    label: ss.name.isEmpty ? '#${ss.id}' : ss.name,
                    dotColor: parseHexColor(ss.color) ?? t.violet,
                    onTap: () => widget.onOpenSavedSearch(ss),
                  ),
              ],
            ),
            const SizedBox(height: 22),
          ],
          BakaSectionHeader(
            title: l10n.librariesTitle,
            count: _libraries.length,
            actionLabel: l10n.seeAll,
            onAction: widget.onOpenAllResources,
          ),
          const SizedBox(height: 10),
          if (_libraries.isEmpty)
            BakaEmptyState(
              title: node.isLocal ? l10n.localEmptyTitle : l10n.emptyResourcesTitle,
              actionLabel: node.isLocal ? l10n.localManageAction : null,
              onAction: node.isLocal
                  ? () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const LocalLibraryManagerPage(),
                      ),
                    )
                  : null,
            )
          else
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                crossAxisSpacing: 10,
                mainAxisSpacing: 10,
                mainAxisExtent:
                    80 *
                    MediaQuery.textScalerOf(context)
                        .scale(1.0)
                        .clamp(1.0, 1.35),
              ),
              itemCount: _libraries.length,
              itemBuilder: (ctx, i) {
                final lib = _libraries[i];
                final dot = parseHexColor(lib.color) ?? t.violet;
                return BakaSurface(
                  onTap: () => widget.onOpenLibrary(lib.id),
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 9,
                            height: 9,
                            decoration: BoxDecoration(
                              color: dot,
                              borderRadius: BorderRadius.circular(2),
                            ),
                          ),
                          const SizedBox(width: 7),
                          Expanded(
                            child: Text(
                              lib.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: t.ink,
                                fontSize: 13.5,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                      Text(
                        '${lib.resourceCount}',
                        style: TextStyle(
                          color: t.muted,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          fontFeatures: BakaTokens.tabularFigures,
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
        ],
      ),
    );
  }
}

class _ActiveNodePill extends StatelessWidget {
  const _ActiveNodePill({required this.node, required this.onTap});

  final BakabaseNodeClient? node;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final label = node == null
        ? l10n.nodeThisDevice
        : (node!.isLocal ? l10n.nodeThisDevice : node!.nodeName);
    final dotColor = node?.isLocal == true ? t.accent : t.success;

    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(maxWidth: 164),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: t.surface,
              borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
              border: Border.all(color: t.line),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: dotColor,
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: t.ink,
                      fontSize: 12,
                      height: 1.2,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(width: 3),
                Icon(LucideIcons.chevronDown, size: 13, color: t.muted),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StatsStrip extends StatelessWidget {
  const _StatsStrip({required this.overview});

  final DashboardOverview overview;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Row(
      children: [
        Expanded(
          child: _StatTile(
            label: l10n.statsResources,
            value: '${overview.totalResourceCount}',
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _StatTile(
            label: l10n.statsCollections,
            value: '${overview.collectionCount}',
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _StatTile(
            label: l10n.statsAddedWeek,
            value: '+${overview.thisWeekAddedCount}',
            highlight: overview.thisWeekAddedCount > 0,
          ),
        ),
      ],
    );
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({
    required this.label,
    required this.value,
    this.highlight = false,
  });

  final String label;
  final String value;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return BakaSurface(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              maxLines: 1,
              style: TextStyle(
                color: highlight ? t.accent : t.ink,
                fontSize: 18,
                fontWeight: FontWeight.w800,
                fontFeatures: BakaTokens.tabularFigures,
              ),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(color: t.muted, fontSize: 11.5),
          ),
        ],
      ),
    );
  }
}

class _ContinueCard extends StatelessWidget {
  const _ContinueCard({
    required this.node,
    required this.resource,
    required this.progress,
    required this.onTap,
  });

  final BakabaseNodeClient node;
  final ResourceSummary resource;
  final ConsumptionProgress progress;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final coverPath = resource.covers.firstOrNull;
    final label = progress.shortLabel;

    return SizedBox(
      width: 132,
      child: BakaSurface(
        onTap: onTap,
        radius: BakaTokens.radiusMd,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  BakaMediaImage(
                    image: coverPath != null
                        ? node.resolveThumbnail(coverPath, width: 320)
                        : null,
                    fit: BoxFit.cover,
                  ),
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 0,
                    child: BakaProgressBar(
                      value: progress.fraction ?? 0.05,
                      height: 3.5,
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 7, 8, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    resource.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: t.ink,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (label != null) ...[
                    const SizedBox(height: 2),
                    Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: t.violet,
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        fontFeatures: BakaTokens.tabularFigures,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
