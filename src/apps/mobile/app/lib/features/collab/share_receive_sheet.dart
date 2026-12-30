import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/api_client.dart';
import '../../core/connection.dart';
import '../../core/native_platform.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../connect/connect_page.dart';

/// Result of presenting the system Share Sheet receiver bottom sheet.
enum ShareReceiveOutcome { submitted, deferredToConnect, dismissed }

/// Presents a confirmation sheet for a URL/text shared from another Android app
/// (Chrome, X, Pixiv, Bilibili, etc.) and dispatches it directly to the
/// connected Bakabase server's remote acquisition queue (`POST /acquisition/from-url`).
Future<ShareReceiveOutcome> showShareReceiveSheet({
  required BuildContext context,
  required WidgetRef ref,
  required String rawText,
}) async {
  final l10n = AppLocalizations.of(context)!;
  final extracted = extractSharedUrls(rawText);

  final outcome = await showBakaSheet<ShareReceiveOutcome>(
    context: context,
    title: l10n.shareReceiveTitle,
    builder: (sheetCtx) => _ShareReceiveSheetBody(
      parentContext: context,
      sheetContext: sheetCtx,
      rawText: rawText,
      extractedUrls: extracted,
    ),
  );

  if (outcome == ShareReceiveOutcome.submitted && context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(l10n.collabFeedUrlSuccess)),
    );
  }

  return outcome ?? ShareReceiveOutcome.dismissed;
}

class _ShareReceiveSheetBody extends ConsumerStatefulWidget {
  const _ShareReceiveSheetBody({
    required this.parentContext,
    required this.sheetContext,
    required this.rawText,
    required this.extractedUrls,
  });

  final BuildContext parentContext;
  final BuildContext sheetContext;
  final String rawText;
  final List<String> extractedUrls;

  @override
  ConsumerState<_ShareReceiveSheetBody> createState() =>
      _ShareReceiveSheetBodyState();
}

class _ShareReceiveSheetBodyState
    extends ConsumerState<_ShareReceiveSheetBody> {
  late final TextEditingController _urlCtrl = TextEditingController(
    text: widget.extractedUrls.isNotEmpty
        ? widget.extractedUrls.first
        : widget.rawText.trim(),
  );
  bool _submitting = false;
  String? _inlineError;

  @override
  void dispose() {
    _urlCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit(Connected connected) async {
    final url = _urlCtrl.text.trim();
    if (url.isEmpty || _submitting) return;
    setState(() {
      _submitting = true;
      _inlineError = null;
    });
    try {
      await connected.api.createAcquisitionFromUrl(url);
      if (!widget.sheetContext.mounted) return;
      Navigator.of(widget.sheetContext).pop(ShareReceiveOutcome.submitted);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _inlineError = e.message;
      });
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _inlineError = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final connection = ref.watch(connectionProvider);
    final extracted = widget.extractedUrls;

    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
      children: [
        Text(
          extracted.isEmpty
              ? l10n.shareReceiveNoUrl
              : l10n.shareReceiveSubtitle,
          style: TextStyle(color: t.muted, fontSize: 12.5, height: 1.4),
        ),
        if (extracted.length > 1) ...[
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final candidate in extracted)
                BakaChip(
                  icon: LucideIcons.link,
                  label: Uri.tryParse(candidate)?.host ?? candidate,
                  selected: _urlCtrl.text.trim() == candidate,
                  onTap: () => setState(() {
                    _urlCtrl.text = candidate;
                  }),
                ),
            ],
          ),
        ],
        const SizedBox(height: 12),
        TextField(
          controller: _urlCtrl,
          enabled: !_submitting,
          keyboardType: TextInputType.url,
          maxLines: 3,
          minLines: 1,
          decoration: InputDecoration(
            labelText: l10n.shareReceiveUrlLabel,
          ),
        ),
        if (_inlineError != null) ...[
          const SizedBox(height: 10),
          Text(
            _inlineError!,
            style: TextStyle(color: t.danger, fontSize: 12.5),
          ),
        ],
        const SizedBox(height: 14),
        if (connection case final Connected connected) ...[
          BakaSurface(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Row(
              children: [
                Icon(LucideIcons.server, size: 16, color: t.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    l10n.shareReceiveTargetServer(connected.server.name),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: t.ink,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          BakaButton(
            label: l10n.shareReceiveSubmit,
            icon: LucideIcons.downloadCloud,
            loading: _submitting,
            expanded: true,
            onPressed: _submitting ? null : () => _submit(connected),
          ),
        ] else ...[
          BakaSurface(
            borderColor: t.warning,
            padding: const EdgeInsets.all(12),
            child: Text(
              l10n.shareReceiveDisconnected,
              style: TextStyle(color: t.text, fontSize: 12.5, height: 1.4),
            ),
          ),
          const SizedBox(height: 14),
          BakaButton(
            label: l10n.shareReceiveConnectAction,
            icon: LucideIcons.qrCode,
            expanded: true,
            onPressed: () {
              Navigator.of(widget.sheetContext).pop(
                ShareReceiveOutcome.deferredToConnect,
              );
              if (widget.parentContext.mounted) {
                Navigator.of(widget.parentContext).push(
                  MaterialPageRoute(
                    builder: (_) => const ConnectPage(popOnConnect: true),
                  ),
                );
              }
            },
          ),
        ],
      ],
    );
  }
}
