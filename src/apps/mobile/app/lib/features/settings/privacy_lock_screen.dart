import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/privacy_lock.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Full-screen 4-digit PIN & system credential lock overlay displayed above the
/// entire app navigator when privacy lock is engaged.
class PrivacyLockOverlay extends ConsumerStatefulWidget {
  const PrivacyLockOverlay({super.key});

  @override
  ConsumerState<PrivacyLockOverlay> createState() => _PrivacyLockOverlayState();
}

class _PrivacyLockOverlayState extends ConsumerState<PrivacyLockOverlay> {
  String _entered = '';
  String? _error;
  bool _autoPrompted = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _autoPrompted) return;
      final lockState = ref.read(appPrivacyLockProvider);
      if (lockState.biometricEnabled && lockState.deviceAuthAvailable) {
        _autoPrompted = true;
        unawaited(_triggerDeviceAuth());
      }
    });
  }

  Future<void> _triggerDeviceAuth() async {
    final l10n = AppLocalizations.of(context);
    if (l10n == null) return;
    await ref
        .read(appPrivacyLockProvider.notifier)
        .unlockWithDeviceCredential(
          title: l10n.privacyLockTitle,
          description: l10n.privacyLockSubtitleLocked,
        );
  }

  Future<void> _appendDigit(String digit) async {
    if (_entered.length >= 4) return;
    final next = '$_entered$digit';
    setState(() {
      _entered = next;
      _error = null;
    });
    if (next.length == 4) {
      final ok = await ref
          .read(appPrivacyLockProvider.notifier)
          .verifyAndUnlock(next);
      if (!mounted) return;
      if (!ok) {
        setState(() {
          _entered = '';
          _error = AppLocalizations.of(context)?.privacyLockPinInvalid ??
              'Incorrect PIN';
        });
      }
    }
  }

  void _backspace() {
    if (_entered.isEmpty) return;
    setState(() {
      _entered = _entered.substring(0, _entered.length - 1);
      _error = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final lockState = ref.watch(appPrivacyLockProvider);

    return Material(
      color: t.bg,
      child: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 320),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 60,
                    height: 60,
                    decoration: BoxDecoration(
                      color: t.tint,
                      borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
                      border: Border.all(color: t.line),
                    ),
                    child: Icon(LucideIcons.shieldCheck, size: 28, color: t.accent),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    l10n.privacyLockEnterPinTitle,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: t.ink,
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    l10n.privacyLockSubtitleLocked,
                    textAlign: TextAlign.center,
                    style: TextStyle(color: t.muted, fontSize: 12.5),
                  ),
                  const SizedBox(height: 22),
                  _PinDots(length: _entered.length, hasError: _error != null),
                  const SizedBox(height: 10),
                  SizedBox(
                    height: 20,
                    child: _error == null
                        ? null
                        : Text(
                            _error!,
                            style: TextStyle(
                              color: t.danger,
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                  ),
                  const SizedBox(height: 14),
                  _PinKeypad(
                    onDigit: _appendDigit,
                    onBackspace: _backspace,
                  ),
                  if (lockState.biometricEnabled &&
                      lockState.deviceAuthAvailable) ...[
                    const SizedBox(height: 16),
                    BakaButton(
                      label: l10n.privacyLockBiometricAction,
                      icon: LucideIcons.fingerprintPattern,
                      intent: BakaButtonIntent.secondary,
                      expanded: true,
                      onPressed: _triggerDeviceAuth,
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Minimal branded veil shown over the app when switching tasks so library
/// covers are never exposed in Android/iOS recents previews.
class PrivacyCurtainOverlay extends StatelessWidget {
  const PrivacyCurtainOverlay({super.key});

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    return Material(
      color: t.bg,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const LilBakaMascot(size: 64),
            const SizedBox(height: 14),
            Text(
              l10n.appTitle,
              style: TextStyle(
                color: t.ink,
                fontSize: 18,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              l10n.privacyLockSubtitleLocked,
              style: TextStyle(color: t.muted, fontSize: 12.5),
            ),
          ],
        ),
      ),
    );
  }
}

/// Two-step modal sheet to set or change the 4-digit privacy lock PIN.
Future<String?> showSetPrivacyPinSheet(BuildContext context) {
  final l10n = AppLocalizations.of(context)!;
  return showBakaSheet<String>(
    context: context,
    title: l10n.privacyLockSetPinTitle,
    builder: (sheetCtx) => _SetPinSheetBody(
      onConfirmed: (pin) => Navigator.of(sheetCtx).pop(pin),
    ),
  );
}

class _SetPinSheetBody extends StatefulWidget {
  const _SetPinSheetBody({required this.onConfirmed});

  final ValueChanged<String> onConfirmed;

  @override
  State<_SetPinSheetBody> createState() => _SetPinSheetBodyState();
}

class _SetPinSheetBodyState extends State<_SetPinSheetBody> {
  String? _firstPin;
  String _current = '';
  String? _error;

  void _onDigit(String digit) {
    if (_current.length >= 4) return;
    final next = '$_current$digit';
    setState(() {
      _current = next;
      _error = null;
    });
    if (next.length == 4) {
      if (_firstPin == null) {
        setState(() {
          _firstPin = next;
          _current = '';
        });
      } else if (_firstPin == next) {
        widget.onConfirmed(next);
      } else {
        setState(() {
          _firstPin = null;
          _current = '';
          _error = AppLocalizations.of(context)?.privacyLockPinMismatch ??
              'PIN mismatch';
        });
      }
    }
  }

  void _onBackspace() {
    if (_current.isEmpty) return;
    setState(() {
      _current = _current.substring(0, _current.length - 1);
      _error = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 22),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            _firstPin == null
                ? l10n.privacyLockSetPinTitle
                : l10n.privacyLockConfirmPinTitle,
            style: TextStyle(
              color: t.ink,
              fontSize: 14,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 16),
          _PinDots(length: _current.length, hasError: _error != null),
          const SizedBox(height: 8),
          SizedBox(
            height: 18,
            child: _error == null
                ? null
                : Text(
                    _error!,
                    style: TextStyle(color: t.danger, fontSize: 12),
                  ),
          ),
          const SizedBox(height: 12),
          _PinKeypad(onDigit: _onDigit, onBackspace: _onBackspace),
        ],
      ),
    );
  }
}

class _PinDots extends StatelessWidget {
  const _PinDots({required this.length, required this.hasError});

  final int length;
  final bool hasError;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        for (var i = 0; i < 4; i++)
          Container(
            width: 14,
            height: 14,
            margin: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: i < length
                  ? (hasError ? t.danger : t.primaryCtaBg)
                  : Colors.transparent,
              border: Border.all(
                color: hasError
                    ? t.danger
                    : (i < length ? t.primaryCtaBg : t.line),
                width: 1.8,
              ),
            ),
          ),
      ],
    );
  }
}

class _PinKeypad extends StatelessWidget {
  const _PinKeypad({required this.onDigit, required this.onBackspace});

  final ValueChanged<String> onDigit;
  final VoidCallback onBackspace;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final rows = [
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['7', '8', '9'],
      ['', '0', 'del'],
    ];
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final row in rows)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 5),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                for (final cell in row)
                  if (cell.isEmpty)
                    const SizedBox(width: 64, height: 52)
                  else if (cell == 'del')
                    SizedBox(
                      width: 64,
                      height: 52,
                      child: IconButton(
                        onPressed: onBackspace,
                        icon: Icon(LucideIcons.delete, color: t.muted, size: 22),
                      ),
                    )
                  else
                    SizedBox(
                      width: 64,
                      height: 52,
                      child: Material(
                        color: t.surface,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                          side: BorderSide(color: t.line),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: InkWell(
                          onTap: () => onDigit(cell),
                          child: Center(
                            child: Text(
                              cell,
                              style: TextStyle(
                                color: t.ink,
                                fontSize: 20,
                                fontWeight: FontWeight.w700,
                                fontFeatures: BakaTokens.tabularFigures,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
              ],
            ),
          ),
      ],
    );
  }
}
