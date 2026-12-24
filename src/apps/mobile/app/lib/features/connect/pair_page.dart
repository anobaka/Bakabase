import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/connection.dart';
import '../../core/device_name.dart';
import '../../core/pairing.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Getting a device HMAC key from a Bakabase server, via 6-digit code or
/// approval from an already-paired device.
class PairPage extends ConsumerStatefulWidget {
  const PairPage({super.key, required this.target});

  final NeedsPairing target;

  @override
  ConsumerState<PairPage> createState() => _PairPageState();
}

class _PairPageState extends ConsumerState<PairPage> {
  late final PairingService _pairing = PairingService(widget.target.baseUrl);
  late final TextEditingController _code = TextEditingController(
    text: widget.target.initialCode ?? '',
  );
  late final TextEditingController _deviceName = TextEditingController();
  bool _deviceNameInitialized = false;

  Timer? _polling;
  bool _busy = false;
  String? _error;
  bool _waitingForApproval = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_deviceNameInitialized) {
      _deviceNameInitialized = true;
      final l10n = AppLocalizations.of(context);
      _deviceName.text = resolveFriendlyDefaultDeviceName(
        fallback: l10n?.defaultMobileDeviceName ?? 'Bakabase Mobile',
      );
    }
  }

  @override
  void dispose() {
    _polling?.cancel();
    _code.dispose();
    _deviceName.dispose();
    super.dispose();
  }

  String _describe(AppLocalizations l10n, PairingOutcome outcome) =>
      switch (outcome) {
        PairingOutcome.codeRejected => l10n.pairCodeRejected,
        PairingOutcome.requestRejected => l10n.pairRequestRejected,
        PairingOutcome.tooManyAttempts => l10n.pairTooManyAttempts,
        PairingOutcome.unreachable => l10n.pairUnreachable,
        PairingOutcome.unsupported => l10n.pairUnsupported,
        PairingOutcome.paired || PairingOutcome.awaitingApproval => '',
      };

  Future<void> _finish(PairingResult result, String method) async {
    final credentials = result.credentials;
    if (credentials == null) return;
    _polling?.cancel();
    await ref.read(connectionProvider.notifier).completePairing(
          widget.target.baseUrl,
          widget.target.server,
          widget.target.clockOffset,
          credentials,
          method: method,
        );
  }

  Future<void> _pairWithCode() async {
    setState(() {
      _busy = true;
      _error = null;
    });

    final result = await _pairing.pairWithCode(
      _code.text,
      _deviceName.text.trim(),
    );

    if (!mounted) return;
    if (result.outcome == PairingOutcome.paired) {
      await _finish(result, 'code');
      return;
    }

    _recordFailure(result.outcome, 'code');
    setState(() {
      _busy = false;
      _error = _describe(AppLocalizations.of(context)!, result.outcome);
    });
  }

  Future<void> _requestApproval() async {
    setState(() {
      _busy = true;
      _error = null;
    });

    final result = await _pairing.requestPairing(_deviceName.text.trim());
    if (!mounted) return;

    if (result.outcome != PairingOutcome.awaitingApproval ||
        result.requestId == null) {
      _recordFailure(result.outcome, 'approval');
      setState(() {
        _busy = false;
        _error = _describe(AppLocalizations.of(context)!, result.outcome);
      });
      return;
    }

    setState(() {
      _busy = false;
      _waitingForApproval = true;
    });

    final requestId = result.requestId!;
    _polling = Timer.periodic(const Duration(seconds: 2), (_) async {
      final claim = await _pairing.claim(requestId);
      if (!mounted) return;
      if (claim.outcome == PairingOutcome.paired) {
        await _finish(claim, 'approval');
      } else if (claim.outcome != PairingOutcome.awaitingApproval) {
        _recordFailure(claim.outcome, 'approval');
        _polling?.cancel();
        setState(() {
          _waitingForApproval = false;
          _error = _describe(AppLocalizations.of(context)!, claim.outcome);
        });
      }
    });
  }

  void _recordFailure(PairingOutcome outcome, String method) {
    widget.target.resumeTo?.api.analytics?.capture('pairing_result', {
      'method': method,
      'outcome': switch (outcome) {
        PairingOutcome.unreachable => 'unreachable',
        PairingOutcome.unsupported => 'unsupported',
        PairingOutcome.codeRejected ||
        PairingOutcome.requestRejected => 'rejected',
        _ => 'failed',
      },
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final leave = ref.read(connectionProvider.notifier).cancelPairing;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(l10n.pairTitle),
        leading: IconButton(
          icon: const Icon(LucideIcons.x),
          tooltip: l10n.pairCancel,
          onPressed: leave,
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          BakaSurface(
            padding: const EdgeInsets.all(14),
            child: Row(
              children: [
                const BakaBrandMark(size: 34),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.target.server.name,
                        style: TextStyle(
                          color: t.ink,
                          fontSize: 15.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        widget.target.baseUrl,
                        style: TextStyle(color: t.muted, fontSize: 12.5),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text(
            widget.target.resumeTo == null
                ? l10n.pairIntro
                : l10n.pairVoluntaryIntro,
            style: TextStyle(color: t.text, fontSize: 14, height: 1.45),
          ),
          const SizedBox(height: 22),
          TextField(
            controller: _deviceName,
            decoration: InputDecoration(labelText: l10n.pairDeviceNameLabel),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _code,
            enabled: !_busy && !_waitingForApproval,
            keyboardType: TextInputType.number,
            style: const TextStyle(
              fontSize: 20,
              letterSpacing: 6,
              fontWeight: FontWeight.w700,
              fontFeatures: BakaTokens.tabularFigures,
            ),
            inputFormatters: [
              FilteringTextInputFormatter.digitsOnly,
              LengthLimitingTextInputFormatter(6),
            ],
            decoration: InputDecoration(labelText: l10n.pairCodeLabel),
            onSubmitted: (_) => _pairWithCode(),
          ),
          const SizedBox(height: 16),
          BakaButton(
            label: l10n.pairSubmit,
            icon: LucideIcons.keyRound,
            loading: _busy,
            expanded: true,
            onPressed: _busy || _waitingForApproval ? null : _pairWithCode,
          ),
          const SizedBox(height: 10),
          BakaButton(
            label: l10n.pairAskInstead,
            intent: BakaButtonIntent.secondary,
            icon: LucideIcons.userCheck,
            expanded: true,
            onPressed: _busy || _waitingForApproval ? null : _requestApproval,
          ),
          if (_waitingForApproval) ...[
            const SizedBox(height: 18),
            const LinearProgressIndicator(),
            const SizedBox(height: 8),
            Text(
              l10n.pairWaiting,
              style: TextStyle(color: t.violet, fontSize: 13.5),
            ),
          ],
          if (_error != null && _error!.isNotEmpty) ...[
            const SizedBox(height: 16),
            BakaSurface(
              padding: const EdgeInsets.all(12),
              borderColor: t.danger,
              child: Text(
                _error!,
                style: TextStyle(color: t.danger, fontSize: 13),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
