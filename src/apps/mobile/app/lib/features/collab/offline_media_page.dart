import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/active_node.dart';
import '../../core/connection.dart';
import '../../core/offline_media_manager.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../resource/resource_page.dart';

/// Displays all remote works downloaded onto this device for true offline
/// reading and playback, plus pending progress sync status.
class OfflineMediaPage extends ConsumerStatefulWidget {
  const OfflineMediaPage({super.key});

  @override
  ConsumerState<OfflineMediaPage> createState() => _OfflineMediaPageState();
}

class _OfflineMediaPageState extends ConsumerState<OfflineMediaPage> {
  bool _syncing = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(offlineMediaProvider.notifier).refresh());
  }

  Future<void> _syncPendingProgress(Connected connected) async {
    final l10n = AppLocalizations.of(context)!;
    setState(() => _syncing = true);
    try {
      final count = await ref
          .read(offlineMediaProvider.notifier)
          .flushProgressOutbox(connected);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.offlineMediaSyncedToast(count))),
      );
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  Future<void> _openPackage(OfflineMediaPackage pkg) async {
    final db = await ref.read(localDatabaseProvider.future);
    if (!mounted) return;
    final offlineNode = OfflineCachedNodeClient(
      package: pkg,
      db: db,
      onProgressQueued: () =>
          ref.read(offlineMediaProvider.notifier).refresh(),
    );
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ResourcePage(
          node: offlineNode,
          resource: pkg.toResourceSummary(),
        ),
      ),
    );
  }

  Future<void> _removePackage(OfflineMediaPackage pkg) async {
    final l10n = AppLocalizations.of(context)!;
    await ref
        .read(offlineMediaProvider.notifier)
        .removeCachedResource(pkg.serverId, pkg.resourceId);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(l10n.offlineMediaRemovedToast)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final offlineState = ref.watch(offlineMediaProvider);
    final connection = ref.watch(connectionProvider);
    final connected = connection is Connected ? connection : null;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(title: Text(l10n.offlineMediaTitle)),
      body: offlineState.packages.isEmpty
          ? BakaEmptyState(
              icon: LucideIcons.hardDriveDownload,
              title: l10n.offlineMediaTitle,
              subtitle: l10n.offlineMediaEmpty,
            )
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 32),
              children: [
                if (offlineState.pendingProgressCount > 0) ...[
                  BakaSurface(
                    borderColor: t.violet,
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      children: [
                        Icon(LucideIcons.refreshCw, size: 16, color: t.violet),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            l10n.offlineMediaPendingSync(
                              offlineState.pendingProgressCount,
                            ),
                            style: TextStyle(color: t.ink, fontSize: 12.5),
                          ),
                        ),
                        if (connected != null)
                          BakaButton(
                            label: l10n.collabOfflineCacheSyncAction,
                            size: BakaButtonSize.sm,
                            loading: _syncing,
                            onPressed: _syncing
                                ? null
                                : () => _syncPendingProgress(connected),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                for (final pkg in offlineState.packages) ...[
                  BakaSurface(
                    onTap: () => _openPackage(pkg),
                    padding: const EdgeInsets.all(10),
                    child: Row(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(
                            BakaTokens.radiusSm,
                          ),
                          child: SizedBox(
                            width: 56,
                            height: 76,
                            child: BakaMediaImage(
                              image: pkg.coverLocalPath != null
                                  ? BakaLocalFileImageRef(pkg.coverLocalPath!)
                                  : null,
                              fit: BoxFit.cover,
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                pkg.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: t.ink,
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${pkg.serverName} · ${pkg.formattedSize}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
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
                          tooltip: l10n.offlineMediaRemoveAction,
                          icon: Icon(
                            LucideIcons.trash2,
                            size: 17,
                            color: t.muted,
                          ),
                          onPressed: () => _removePackage(pkg),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
              ],
            ),
    );
  }
}
