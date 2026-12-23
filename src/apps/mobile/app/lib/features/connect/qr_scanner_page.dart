import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../core/pairing_qr.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Camera QR scanner for `bakabase://pair?...` pairing payloads, with a manual
/// paste fallback for devices or emulators without a camera.
class QrScannerPage extends StatefulWidget {
  const QrScannerPage({super.key});

  @override
  State<QrScannerPage> createState() => _QrScannerPageState();
}

class _QrScannerPageState extends State<QrScannerPage> {
  final MobileScannerController _scanner = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
  );
  bool _handled = false;
  String? _error;

  @override
  void dispose() {
    _scanner.dispose();
    super.dispose();
  }

  void _handleRaw(String raw) {
    if (_handled) return;
    final parsed = PairingQrPayload.tryParse(raw);
    if (parsed == null) {
      setState(() => _error = AppLocalizations.of(context)!.qrInvalidPayload);
      return;
    }
    _handled = true;
    Navigator.of(context).pop(parsed);
  }

  Future<void> _pasteUri() async {
    final l10n = AppLocalizations.of(context)!;
    final controller = TextEditingController();
    final raw = await showBakaModal<String>(
      context: context,
      title: l10n.pasteQrLink,
      content: TextField(
        controller: controller,
        autofocus: true,
        decoration: const InputDecoration(
          hintText: 'bakabase://pair?v=1&code=123456&url=http://...',
        ),
        onSubmitted: (value) => Navigator.of(context).pop(value),
      ),
      actions: [
        BakaButton(
          label: l10n.cancel,
          intent: BakaButtonIntent.ghost,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(),
        ),
        BakaButton(
          label: l10n.connect,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(controller.text),
        ),
      ],
    );
    controller.dispose();
    if (raw != null && raw.trim().isNotEmpty && mounted) {
      _handleRaw(raw);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text(
          l10n.scanQrCode,
          style: const TextStyle(color: Colors.white),
        ),
        actions: [
          IconButton(
            tooltip: l10n.pasteQrLink,
            icon: const Icon(LucideIcons.clipboardPaste, color: Colors.white),
            onPressed: _pasteUri,
          ),
        ],
      ),
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(
            controller: _scanner,
            onDetect: (capture) {
              for (final barcode in capture.barcodes) {
                final raw = barcode.rawValue;
                if (raw != null && raw.isNotEmpty) {
                  _handleRaw(raw);
                  break;
                }
              }
            },
            errorBuilder: (context, error) => BakaEmptyState(
              icon: LucideIcons.cameraOff,
              title: error.errorDetails?.message ?? l10n.scanQrCode,
              actionLabel: l10n.pasteQrLink,
              onAction: _pasteUri,
            ),
          ),
          // 021-A reticle frame
          Center(
            child: IgnorePointer(
              child: Container(
                width: 240,
                height: 240,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
                  border: Border.all(color: t.primaryCtaBg, width: 2.5),
                ),
              ),
            ),
          ),
          if (_error != null)
            Positioned(
              left: 20,
              right: 20,
              bottom: 32,
              child: BakaSurface(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                borderColor: t.danger,
                child: Text(
                  _error!,
                  textAlign: TextAlign.center,
                  style: TextStyle(color: t.danger, fontSize: 13),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
