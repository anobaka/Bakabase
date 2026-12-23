import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/api_client.dart';
import '../../core/connection.dart';
import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Manage paired devices and approve/reject pending pairing requests on the
/// connected server.
class DevicesPage extends ConsumerStatefulWidget {
  const DevicesPage({super.key, required this.api});

  final BakabaseApiClient api;

  @override
  ConsumerState<DevicesPage> createState() => _DevicesPageState();
}

class _DevicesPageState extends ConsumerState<DevicesPage> {
  static const _pollInterval = Duration(seconds: 5);

  Timer? _timer;
  List<RemoteDevice> _devices = const [];
  List<PendingPairingRequest> _requests = const [];
  bool _loading = true;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(_pollInterval, (_) => _load(quiet: true));
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load({bool quiet = false}) async {
    if (quiet && _busy) return;
    try {
      final devices = await widget.api.devices();
      final requests = await _pendingRequests();
      if (!mounted) return;
      setState(() {
        _devices = devices;
        _requests = requests;
        _loading = false;
        _error = null;
      });
    } on ApiException catch (e) {
      if (!mounted || quiet) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<List<PendingPairingRequest>> _pendingRequests() async {
    try {
      return await widget.api.pairingRequests();
    } on ApiException {
      return const [];
    }
  }

  Future<void> _act(Future<void> Function() action) async {
    setState(() => _busy = true);
    try {
      await action();
      await _load();
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _revoke(RemoteDevice device) async {
    final l10n = AppLocalizations.of(context)!;
    final isSelf = device.id == widget.api.deviceId;

    final confirmed = await showBakaModal<bool>(
      context: context,
      title: l10n.deviceRevokeTitle(device.name),
      content: Text(isSelf ? l10n.deviceRevokeSelfBody : l10n.deviceRevokeBody),
      actions: [
        BakaButton(
          label: l10n.cancel,
          intent: BakaButtonIntent.ghost,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(false),
        ),
        BakaButton(
          label: l10n.deviceRevoke,
          intent: BakaButtonIntent.danger,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(true),
        ),
      ],
    );

    if (confirmed != true) return;

    await _act(() async {
      await widget.api.revokeDevice(device.id);
      if (!isSelf || !mounted) return;
      final connection = ref.read(connectionProvider);
      Navigator.of(context).pop();
      if (connection is Connected) {
        await ref.read(connectionProvider.notifier).forget(connection.server.id);
      }
    });
  }

  Future<void> _rename(RemoteDevice device) async {
    final l10n = AppLocalizations.of(context)!;
    final controller = TextEditingController(text: device.name);
    final name = await showBakaModal<String>(
      context: context,
      title: l10n.deviceRenameTitle,
      content: TextField(
        controller: controller,
        autofocus: true,
        decoration: InputDecoration(labelText: l10n.pairDeviceNameLabel),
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

    if (name == null || name.isEmpty || name == device.name) return;
    await _act(() => widget.api.renameDevice(device.id, name));
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(title: Text(l10n.devicesTitle)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _buildBody(t, l10n),
      ),
    );
  }

  Widget _buildBody(BakaTokens t, AppLocalizations l10n) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null) {
      return BakaEmptyState(
        icon: LucideIcons.wifiOff,
        title: _error!,
        actionLabel: l10n.retry,
        onAction: _load,
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
      children: [
        if (_requests.isNotEmpty) ...[
          BakaSectionHeader(title: l10n.devicesWaiting, count: _requests.length),
          const SizedBox(height: 10),
          for (final request in _requests) ...[
            _requestCard(t, l10n, request),
            const SizedBox(height: 10),
          ],
          const SizedBox(height: 12),
        ],
        BakaSectionHeader(title: l10n.devicesPaired, count: _devices.length),
        const SizedBox(height: 10),
        if (_devices.isEmpty)
          BakaEmptyState(title: l10n.devicesNone)
        else
          for (final device in _devices) ...[
            _deviceCard(t, l10n, device),
            const SizedBox(height: 8),
          ],
      ],
    );
  }

  Widget _requestCard(
    BakaTokens t,
    AppLocalizations l10n,
    PendingPairingRequest request,
  ) {
    return BakaSurface(
      padding: const EdgeInsets.all(14),
      borderColor: t.violet,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(_platformIcon(request.platform), color: t.violet, size: 20),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      request.deviceName,
                      style: TextStyle(
                        color: t.ink,
                        fontWeight: FontWeight.w700,
                        fontSize: 14.5,
                      ),
                    ),
                    Text(
                      request.remoteAddress ?? l10n.devicesUnknownAddress,
                      style: TextStyle(color: t.muted, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: BakaButton(
                  label: l10n.devicesReject,
                  intent: BakaButtonIntent.secondary,
                  size: BakaButtonSize.sm,
                  onPressed: _busy
                      ? null
                      : () => _act(
                          () => widget.api.rejectPairingRequest(request.id),
                        ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: BakaButton(
                  label: l10n.devicesApprove,
                  size: BakaButtonSize.sm,
                  onPressed: _busy
                      ? null
                      : () => _act(
                          () => widget.api.approvePairingRequest(request.id),
                        ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _deviceCard(
    BakaTokens t,
    AppLocalizations l10n,
    RemoteDevice device,
  ) {
    final isSelf = device.id == widget.api.deviceId;
    return BakaSurface(
      padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
      selected: isSelf,
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: isSelf ? t.selected : t.raised,
              borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
              border: Border.all(color: isSelf ? t.accent : t.line),
            ),
            child: Icon(
              _platformIcon(device.platform),
              size: 18,
              color: isSelf ? t.accent : t.muted,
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
                        device.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: t.ink,
                          fontWeight: FontWeight.w600,
                          fontSize: 14.5,
                        ),
                      ),
                    ),
                    if (isSelf) ...[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: t.accent,
                          borderRadius: BorderRadius.circular(
                            BakaTokens.radiusSm,
                          ),
                        ),
                        child: Text(
                          l10n.devicesThisDevice,
                          style: TextStyle(
                            color: t.isDark ? t.primaryCtaInk : Colors.white,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  _lastSeen(l10n, device),
                  style: TextStyle(color: t.muted, fontSize: 12),
                ),
              ],
            ),
          ),
          PopupMenuButton<String>(
            enabled: !_busy,
            icon: Icon(LucideIcons.ellipsisVertical, size: 18, color: t.muted),
            onSelected: (value) =>
                value == 'rename' ? _rename(device) : _revoke(device),
            itemBuilder: (context) => [
              PopupMenuItem(
                value: 'rename',
                child: Text(l10n.deviceRenameTitle),
              ),
              PopupMenuItem(
                value: 'revoke',
                child: Text(
                  l10n.deviceRevoke,
                  style: TextStyle(color: t.danger),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  String _lastSeen(AppLocalizations l10n, RemoteDevice device) {
    final seen = device.lastSeenAt;
    if (seen == null) return l10n.devicesNeverSeen;
    final ago = DateTime.now().toUtc().difference(seen);
    if (ago.inMinutes < 1) return l10n.devicesSeenJustNow;
    if (ago.inHours < 1) return l10n.devicesSeenMinutesAgo(ago.inMinutes);
    if (ago.inDays < 1) return l10n.devicesSeenHoursAgo(ago.inHours);
    return l10n.devicesSeenDaysAgo(ago.inDays);
  }

  IconData _platformIcon(int platform) => switch (platform) {
    RemoteDevicePlatform.windows ||
    RemoteDevicePlatform.macOS ||
    RemoteDevicePlatform.linux => LucideIcons.monitor,
    RemoteDevicePlatform.android ||
    RemoteDevicePlatform.ios => LucideIcons.smartphone,
    _ => LucideIcons.cpu,
  };
}
