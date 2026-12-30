import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/api_client.dart';
import '../../core/connection.dart';
import '../../core/device_name.dart';
import '../../core/pairing.dart';
import '../../core/pairing_qr.dart';
import '../../core/server_profiles.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../discovery/discovered_server.dart';
import '../../discovery/discovery_service.dart';
import '../../l10n/app_localizations.dart';
import 'qr_scanner_page.dart';
import 'server_endpoints_sheet.dart';
import 'usage_data_page.dart';

/// Server picker & QR pairing screen. Can be pushed as a route from anywhere
/// (Overview server pill, Devices & Settings) or shown full-screen.
class ConnectPage extends ConsumerStatefulWidget {
  const ConnectPage({super.key, this.popOnConnect = false});

  /// When opened modally from inside the 4-tab shell, pops automatically once
  /// a connection or pairing flow takes over.
  final bool popOnConnect;

  @override
  ConsumerState<ConnectPage> createState() => _ConnectPageState();
}

class _ConnectPageState extends ConsumerState<ConnectPage> {
  final TextEditingController _urlController = TextEditingController();
  final DiscoveryService _discovery = DiscoveryService();
  List<DiscoveredServer> _discovered = const [];
  bool _qrBusy = false;

  void _onServersChanged() {
    if (mounted) setState(() => _discovered = _discovery.servers.value);
  }

  @override
  void initState() {
    super.initState();
    _discovery.servers.addListener(_onServersChanged);
    _discovery.start();
  }

  @override
  void dispose() {
    _urlController.dispose();
    _discovery.servers.removeListener(_onServersChanged);
    _discovery.dispose();
    super.dispose();
  }

  String _defaultDeviceName(AppLocalizations l10n) =>
      resolveFriendlyDefaultDeviceName(fallback: l10n.defaultMobileDeviceName);

  Future<void> _connect(String rawUrl) async {
    final trimmed = rawUrl.trim();
    if (trimmed.isEmpty) return;
    final withScheme = trimmed.contains('://') ? trimmed : 'http://$trimmed';
    final normalized = withScheme.replaceFirst(RegExp(r'/+$'), '');
    await ref.read(connectionProvider.notifier).connect(normalized);
    if (!mounted) return;
    final current = ref.read(connectionProvider);
    if (widget.popOnConnect &&
        (current is Connected ||
            current is NeedsPairing ||
            current is NeedsPassword)) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _connectProfile(ServerProfile profile) async {
    await ref.read(connectionProvider.notifier).connectProfile(profile);
    if (!mounted) return;
    final current = ref.read(connectionProvider);
    if (widget.popOnConnect &&
        (current is Connected ||
            current is NeedsPairing ||
            current is NeedsPassword)) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _scanQr() async {
    final qr = await Navigator.of(context).push<PairingQrPayload>(
      MaterialPageRoute(builder: (_) => const QrScannerPage()),
    );
    if (qr == null || !mounted) return;

    setState(() => _qrBusy = true);
    final outcome = await ref
        .read(connectionProvider.notifier)
        .connectWithQrPayload(qr, _defaultDeviceName(AppLocalizations.of(context)!));
    if (!mounted) return;
    setState(() => _qrBusy = false);

    if (widget.popOnConnect &&
        (outcome == PairingOutcome.paired ||
            ref.read(connectionProvider) is NeedsPairing)) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _forget(ServerProfile profile) async {
    final l10n = AppLocalizations.of(context)!;
    final confirmed = await showBakaModal<bool>(
      context: context,
      title: l10n.forgetServerTitle(profile.name),
      content: Text(l10n.forgetServerBody),
      actions: [
        BakaButton(
          label: l10n.cancel,
          intent: BakaButtonIntent.ghost,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(false),
        ),
        BakaButton(
          label: l10n.forgetServerConfirm,
          intent: BakaButtonIntent.danger,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(true),
        ),
      ],
    );
    if (confirmed == true) {
      await ref.read(connectionProvider.notifier).forget(profile.id);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final connection = ref.watch(connectionProvider);
    final profiles = ref.watch(serverProfilesProvider);
    final connecting = connection is Connecting || _qrBusy;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(l10n.connectTitle),
        actions: [
          IconButton(
            tooltip: l10n.usageDataTitle,
            icon: const Icon(LucideIcons.shieldCheck, size: 20),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const UsageDataPage()),
            ),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
        children: [
          // Primary 021-A QR Pairing CTA card
          BakaSurface(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    const BakaBrandMark(size: 36),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            l10n.scanQrCode,
                            style: TextStyle(
                              color: t.ink,
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            l10n.notConnectedSubtitle,
                            style: TextStyle(color: t.muted, fontSize: 12.5),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                BakaButton(
                  label: l10n.scanQrCode,
                  icon: LucideIcons.qrCode,
                  loading: _qrBusy,
                  expanded: true,
                  onPressed: connecting ? null : _scanQr,
                ),
              ],
            ),
          ),
          if (connection is ConnectionFailed) ...[
            const SizedBox(height: 14),
            _FailureBanner(failure: connection),
          ],
          if (connecting) ...[
            const SizedBox(height: 14),
            const LinearProgressIndicator(),
            const SizedBox(height: 6),
            Text(
              l10n.connecting,
              style: TextStyle(color: t.muted, fontSize: 12.5),
            ),
          ],
          const SizedBox(height: 22),
          BakaSectionHeader(
            title: l10n.onThisNetwork,
            count: _discovered.isNotEmpty ? _discovered.length : null,
          ),
          const SizedBox(height: 10),
          if (_discovered.isEmpty)
            BakaSurface(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: t.violet,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      l10n.discoveryHint,
                      style: TextStyle(color: t.muted, fontSize: 12.5, height: 1.4),
                    ),
                  ),
                ],
              ),
            )
          else
            for (final server in _discovered) ...[
              BakaSurface(
                onTap: connecting ? null : () => _connect(server.baseUrl),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                child: Row(
                  children: [
                    Container(
                      width: 38,
                      height: 38,
                      decoration: BoxDecoration(
                        color: t.tint,
                        borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                      ),
                      child: Icon(LucideIcons.server, color: t.violet, size: 19),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            server.name,
                            style: TextStyle(
                              color: t.ink,
                              fontWeight: FontWeight.w600,
                              fontSize: 14.5,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            server.baseUrl,
                            style: TextStyle(color: t.muted, fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                    Icon(LucideIcons.chevronRight, size: 18, color: t.muted),
                  ],
                ),
              ),
              const SizedBox(height: 8),
            ],
          const SizedBox(height: 18),
          BakaSectionHeader(title: l10n.remembered),
          const SizedBox(height: 10),
          profiles.when(
            data: (list) {
              if (list.isEmpty) {
                return BakaSurface(
                  padding: const EdgeInsets.all(14),
                  child: Text(
                    l10n.rememberedEmpty,
                    style: TextStyle(color: t.muted, fontSize: 13),
                  ),
                );
              }
              return Column(
                children: [
                  for (final profile in list) ...[
                    BakaSurface(
                      onTap: connecting ? null : () => _connectProfile(profile),
                      padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
                      child: Row(
                        children: [
                          Container(
                            width: 36,
                            height: 36,
                            decoration: BoxDecoration(
                              color: profile.paired ? t.selected : t.raised,
                              borderRadius: BorderRadius.circular(
                                BakaTokens.radiusMd,
                              ),
                              border: Border.all(
                                color: profile.paired ? t.accent : t.line,
                              ),
                            ),
                            child: Icon(
                              profile.paired
                                  ? LucideIcons.shieldCheck
                                  : LucideIcons.history,
                              size: 18,
                              color: profile.paired ? t.accent : t.muted,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  profile.name,
                                  style: TextStyle(
                                    color: t.ink,
                                    fontWeight: FontWeight.w600,
                                    fontSize: 14,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  profile.alternateUrls.isEmpty
                                      ? profile.baseUrl
                                      : '${profile.baseUrl} · ${l10n.serverEndpointsBackupCount(profile.alternateUrls.length)}',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: t.muted,
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            tooltip: l10n.serverEndpointsTitle,
                            icon: Icon(
                              LucideIcons.network,
                              size: 17,
                              color: profile.alternateUrls.isNotEmpty
                                  ? t.violet
                                  : t.muted,
                            ),
                            onPressed: connecting
                                ? null
                                : () => showServerEndpointsSheet(
                                      context: context,
                                      ref: ref,
                                      profile: profile,
                                    ),
                          ),
                          IconButton(
                            tooltip: l10n.forgetServer,
                            icon: Icon(
                              LucideIcons.trash2,
                              size: 17,
                              color: t.muted,
                            ),
                            onPressed: connecting
                                ? null
                                : () => _forget(profile),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                ],
              );
            },
            loading: () => const SizedBox.shrink(),
            error: (_, _) => const SizedBox.shrink(),
          ),
          const SizedBox(height: 18),
          BakaSectionHeader(title: l10n.byAddress),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _urlController,
                  enabled: !connecting,
                  keyboardType: TextInputType.url,
                  decoration: const InputDecoration(
                    hintText: 'http://192.168.1.5:34567',
                  ),
                  onSubmitted: _connect,
                ),
              ),
              const SizedBox(width: 10),
              BakaButton(
                label: l10n.connect,
                onPressed: connecting
                    ? null
                    : () => _connect(_urlController.text),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _FailureBanner extends StatelessWidget {
  const _FailureBanner({required this.failure});

  final ConnectionFailed failure;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    final body = switch (failure.kind) {
      ConnectionFailureKind.protocolTooNew =>
        l10n.protocolTooNew(failure.detail),
      ConnectionFailureKind.protocolTooOld =>
        l10n.protocolTooOld(failure.detail),
      ConnectionFailureKind.network => switch (failure.denial) {
        RemoteAccessDenial.disabled => l10n.remoteAccessDisabledHint,
        RemoteAccessDenial.unauthenticated => l10n.denialUnauthenticated,
        RemoteAccessDenial.signatureExpired => l10n.denialSignatureExpired,
        RemoteAccessDenial.deviceRevoked => l10n.denialDeviceRevoked,
        RemoteAccessDenial.passwordRequired => l10n.denialPasswordRequired,
        _ => failure.detail,
      },
    };

    return BakaSurface(
      padding: const EdgeInsets.all(14),
      borderColor: t.danger,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(LucideIcons.circleAlert, color: t.danger, size: 18),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.couldNotConnect(failure.baseUrl),
                  style: TextStyle(
                    color: t.danger,
                    fontWeight: FontWeight.w700,
                    fontSize: 13.5,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  body,
                  style: TextStyle(color: t.text, fontSize: 12.5, height: 1.4),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
