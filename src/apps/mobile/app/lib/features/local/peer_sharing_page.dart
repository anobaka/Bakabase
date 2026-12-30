import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/connection.dart';
import '../../core/generated/server_constants.dart';
import '../../core/native_platform.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../../peer/peer_sharing_controller.dart';

/// Phase 3 — Bidirectional Peer Sharing console:
/// - Toggle foreground LAN HTTP server + mDNS / UDP discovery on/off
/// - Display reachable LAN URLs, 6-digit one-time pairing code & pair link
/// - Approve / reject incoming manager pairing requests
/// - List & revoke paired PC / NAS managers
/// - One-tap pull of CustomProperty definitions from connected PC / NAS (S7)
class PeerSharingPage extends ConsumerStatefulWidget {
  const PeerSharingPage({super.key});

  @override
  ConsumerState<PeerSharingPage> createState() => _PeerSharingPageState();
}

class _PeerSharingPageState extends ConsumerState<PeerSharingPage> {
  bool _syncingProps = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(peerSharingProvider).initialize());
  }

  Future<void> _copy(String text) async {
    final l10n = AppLocalizations.of(context)!;
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(l10n.peerSharingCopied)),
    );
  }

  Future<void> _syncCustomProperties() async {
    final l10n = AppLocalizations.of(context)!;
    setState(() => _syncingProps = true);
    try {
      final res = await ref
          .read(peerSharingProvider)
          .pullCustomPropertiesFromConnectedPeer();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.peerSyncPropsDone(res.added, res.updated)),
        ),
      );
    } on Object catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    } finally {
      if (mounted) setState(() => _syncingProps = false);
    }
  }

  String _formatCode(String raw) {
    if (raw.length == 6) return '${raw.substring(0, 3)} ${raw.substring(3)}';
    return raw;
  }

  String _platformLabel(AppLocalizations l10n, int platform) =>
      switch (platform) {
        RemoteDevicePlatform.windows => 'Windows',
        RemoteDevicePlatform.macOS => 'macOS',
        RemoteDevicePlatform.linux => 'Linux',
        RemoteDevicePlatform.android => 'Android',
        RemoteDevicePlatform.ios => 'iOS',
        _ => l10n.platformOther,
      };

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final ctrl = ref.watch(peerSharingProvider);
    final state = ctrl.state;
    final connection = ref.watch(connectionProvider);
    final isConnectedRemote = connection is Connected;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(title: Text(l10n.peerSharingTitle)),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 36),
        children: [
          // Main Sharing Status & Toggle Card
          BakaSurface(
            selected: state.isRunning,
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: state.isRunning ? t.selected : t.tint,
                        borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                        border: Border.all(
                          color: state.isRunning ? t.accent : t.line,
                        ),
                      ),
                      child: Icon(
                        LucideIcons.radio,
                        color: state.isRunning ? t.accent : t.violet,
                        size: 20,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  l10n.peerSharingToggleTitle,
                                  style: TextStyle(
                                    color: t.ink,
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 7,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: (state.isRunning ? t.success : t.muted)
                                      .withValues(alpha: 0.16),
                                  borderRadius: BorderRadius.circular(
                                    BakaTokens.radiusSm,
                                  ),
                                  border: Border.all(
                                    color: (state.isRunning ? t.success : t.line)
                                        .withValues(alpha: 0.6),
                                  ),
                                ),
                                child: Text(
                                  state.isRunning
                                      ? l10n.peerSharingLiveBadge
                                      : l10n.peerSharingStoppedBadge,
                                  style: TextStyle(
                                    color: state.isRunning ? t.success : t.muted,
                                    fontSize: 10,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            l10n.peerSharingToggleSubtitle,
                            style: TextStyle(color: t.muted, fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                if (state.error != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    state.error!,
                    style: TextStyle(color: t.danger, fontSize: 12),
                  ),
                ],
                if (state.isRunning && NativePlatformBridge.instance.isAndroid) ...[
                  const SizedBox(height: 10),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(LucideIcons.shieldCheck, size: 14, color: t.success),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          '${l10n.peerSharingBackgroundBadge} · ${l10n.peerSharingBackgroundHint}',
                          style: TextStyle(
                            color: t.success,
                            fontSize: 11.5,
                            height: 1.35,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 14),
                BakaButton(
                  label: state.isRunning
                      ? l10n.peerSharingStopAction
                      : l10n.peerSharingStartAction,
                  icon: state.isRunning ? LucideIcons.square : LucideIcons.play,
                  intent: state.isRunning
                      ? BakaButtonIntent.secondary
                      : BakaButtonIntent.primary,
                  loading: state.isBusy,
                  expanded: true,
                  onPressed: state.isBusy
                      ? null
                      : () => state.isRunning
                          ? ctrl.stopSharing()
                          : ctrl.startSharing(),
                ),
              ],
            ),
          ),

          // Active LAN Addresses & Pairing Code
          if (state.isRunning) ...[
            const SizedBox(height: 18),
            BakaSectionHeader(title: l10n.peerSharingPairingCodeTitle),
            const SizedBox(height: 8),
            BakaSurface(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (state.activeCode != null) ...[
                    Center(
                      child: SelectableText(
                        _formatCode(state.activeCode!.code),
                        style: TextStyle(
                          color: t.accent,
                          fontSize: 32,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 4,
                          fontFeatures: BakaTokens.tabularFigures,
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  BakaActionGroup(
                    buttons: [
                      BakaButton(
                        label: l10n.peerSharingRefreshCode,
                        icon: LucideIcons.refreshCw,
                        intent: BakaButtonIntent.secondary,
                        size: BakaButtonSize.sm,
                        onPressed: ctrl.refreshPairingCode,
                      ),
                      if (state.qrPayload != null)
                        BakaButton(
                          label: l10n.peerSharingCopyLink,
                          icon: LucideIcons.copy,
                          size: BakaButtonSize.sm,
                          onPressed: () => _copy(state.qrPayload!),
                        ),
                    ],
                  ),
                ],
              ),
            ),

            const SizedBox(height: 16),
            BakaSectionHeader(title: l10n.peerSharingAddressesTitle),
            const SizedBox(height: 8),
            for (final url in state.reachableUrls) ...[
              BakaSurface(
                onTap: () => _copy(url),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                child: Row(
                  children: [
                    Icon(LucideIcons.wifi, size: 16, color: t.success),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        url,
                        style: TextStyle(
                          color: t.ink,
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          fontFeatures: BakaTokens.tabularFigures,
                        ),
                      ),
                    ),
                    Icon(LucideIcons.copy, size: 15, color: t.muted),
                  ],
                ),
              ),
              const SizedBox(height: 6),
            ],
          ],

          // Pending Manager Approval Requests
          if (state.pendingRequests.isNotEmpty) ...[
            const SizedBox(height: 18),
            BakaSectionHeader(
              title: l10n.peerSharingPendingTitle,
              count: state.pendingRequests.length,
            ),
            const SizedBox(height: 8),
            for (final req in state.pendingRequests) ...[
              BakaSurface(
                borderColor: t.violet,
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Icon(LucideIcons.monitor, size: 18, color: t.violet),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                req.deviceName,
                                style: TextStyle(
                                  color: t.ink,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                '${_platformLabel(l10n, req.platform)}${req.remoteAddress != null ? ' · ${req.remoteAddress}' : ''}',
                                style: TextStyle(color: t.muted, fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    BakaActionGroup(
                      buttons: [
                        BakaButton(
                          label: l10n.devicesApprove,
                          size: BakaButtonSize.sm,
                          onPressed: () => ctrl.approveRequest(req.id),
                        ),
                        BakaButton(
                          label: l10n.devicesReject,
                          intent: BakaButtonIntent.ghost,
                          size: BakaButtonSize.sm,
                          onPressed: () => ctrl.rejectRequest(req.id),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
            ],
          ],

          // Paired Managers
          const SizedBox(height: 18),
          BakaSectionHeader(
            title: l10n.peerSharingManagersTitle,
            count: state.pairedManagers.length,
          ),
          const SizedBox(height: 8),
          if (state.pairedManagers.isEmpty)
            BakaSurface(
              padding: const EdgeInsets.all(14),
              child: Text(
                l10n.peerSharingNoManagers,
                style: TextStyle(color: t.muted, fontSize: 12.5),
              ),
            )
          else
            for (final dev in state.pairedManagers) ...[
              BakaSurface(
                padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
                child: Row(
                  children: [
                    Icon(LucideIcons.monitor, size: 18, color: t.accent),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            dev.name,
                            style: TextStyle(
                              color: t.ink,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            _platformLabel(l10n, dev.platform),
                            style: TextStyle(color: t.muted, fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                    TextButton(
                      onPressed: () => ctrl.revokeManager(dev.id),
                      child: Text(
                        l10n.deviceRevoke,
                        style: TextStyle(color: t.danger),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
            ],

          // S7: Pull Custom Properties from Connected PC/NAS
          if (isConnectedRemote) ...[
            const SizedBox(height: 20),
            BakaSectionHeader(title: l10n.peerSyncPropsTitle),
            const SizedBox(height: 8),
            BakaSurface(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    l10n.peerSyncPropsSubtitle,
                    style: TextStyle(color: t.muted, fontSize: 12.5),
                  ),
                  const SizedBox(height: 12),
                  BakaButton(
                    label: l10n.peerSyncPropsAction,
                    icon: LucideIcons.arrowDownToLine,
                    intent: BakaButtonIntent.secondary,
                    size: BakaButtonSize.sm,
                    loading: _syncingProps,
                    onPressed: _syncingProps ? null : _syncCustomProperties,
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
