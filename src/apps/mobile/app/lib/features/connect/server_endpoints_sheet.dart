import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/connection.dart';
import '../../core/server_profiles.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Bottom sheet allowing the user to configure LAN + public/VPN fallback
/// endpoints for the same Bakabase server.
Future<void> showServerEndpointsSheet({
  required BuildContext context,
  required WidgetRef ref,
  required ServerProfile profile,
}) async {
  final l10n = AppLocalizations.of(context)!;

  await showBakaSheet<void>(
    context: context,
    title: '${profile.name} · ${l10n.serverEndpointsTitle}',
    builder: (sheetCtx) => _ServerEndpointsSheetBody(profile: profile),
  );
}

class _ServerEndpointsSheetBody extends ConsumerStatefulWidget {
  const _ServerEndpointsSheetBody({required this.profile});

  final ServerProfile profile;

  @override
  ConsumerState<_ServerEndpointsSheetBody> createState() =>
      _ServerEndpointsSheetBodyState();
}

class _ServerEndpointsSheetBodyState
    extends ConsumerState<_ServerEndpointsSheetBody> {
  final TextEditingController _inputCtrl = TextEditingController();
  late final List<String> _alternates = List<String>.from(
    widget.profile.alternateUrls,
  );
  bool _saving = false;

  @override
  void dispose() {
    _inputCtrl.dispose();
    super.dispose();
  }

  Future<void> _persist(List<String> next) async {
    setState(() => _saving = true);
    await ref
        .read(connectionProvider.notifier)
        .updateProfileAlternateUrls(widget.profile.id, next);
    if (!mounted) return;
    setState(() => _saving = false);
  }

  Future<void> _addUrl() async {
    final normalized = ServerProfile.normalizeUrl(_inputCtrl.text);
    if (normalized.isEmpty) return;
    if (normalized == ServerProfile.normalizeUrl(widget.profile.baseUrl) ||
        _alternates.contains(normalized)) {
      _inputCtrl.clear();
      return;
    }
    _inputCtrl.clear();
    _alternates.add(normalized);
    await _persist(_alternates);
  }

  Future<void> _removeUrl(String url) async {
    _alternates.remove(url);
    await _persist(_alternates);
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
      children: [
        Text(
          l10n.serverEndpointsHint,
          style: TextStyle(color: t.muted, fontSize: 12.5, height: 1.4),
        ),
        const SizedBox(height: 14),
        Text(
          l10n.serverEndpointsPrimary,
          style: TextStyle(
            color: t.muted,
            fontSize: 12,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 6),
        BakaSurface(
          selected: true,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Row(
            children: [
              Icon(
                ServerProfile.isLikelyLanUrl(widget.profile.baseUrl)
                    ? LucideIcons.wifi
                    : LucideIcons.globe,
                size: 16,
                color: t.accent,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  widget.profile.baseUrl,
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
        const SizedBox(height: 16),
        if (_alternates.isEmpty)
          BakaSurface(
            padding: const EdgeInsets.all(12),
            child: Text(
              l10n.serverEndpointsEmpty,
              style: TextStyle(color: t.muted, fontSize: 12.5),
            ),
          )
        else
          for (final url in _alternates) ...[
            BakaSurface(
              padding: const EdgeInsets.fromLTRB(12, 6, 4, 6),
              child: Row(
                children: [
                  Icon(
                    ServerProfile.isLikelyLanUrl(url)
                        ? LucideIcons.wifi
                        : LucideIcons.globe,
                    size: 16,
                    color: t.violet,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      url,
                      style: TextStyle(color: t.text, fontSize: 13),
                    ),
                  ),
                  IconButton(
                    icon: Icon(LucideIcons.trash2, size: 16, color: t.muted),
                    onPressed: _saving ? null : () => _removeUrl(url),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
          ],
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _inputCtrl,
                enabled: !_saving,
                keyboardType: TextInputType.url,
                decoration: InputDecoration(
                  labelText: l10n.serverEndpointsAddLabel,
                ),
                onSubmitted: (_) => _addUrl(),
              ),
            ),
            const SizedBox(width: 10),
            BakaButton(
              label: l10n.serverEndpointsAddAction,
              size: BakaButtonSize.sm,
              loading: _saving,
              onPressed: _saving ? null : _addUrl,
            ),
          ],
        ),
      ],
    );
  }
}
