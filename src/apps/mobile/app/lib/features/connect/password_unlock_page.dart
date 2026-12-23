import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/api_client.dart';
import '../../core/connection.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Unlock screen for 2.5 password-protected Bakabase instances
/// (`X-Bakabase-Access: PasswordRequired`).
class PasswordUnlockPage extends ConsumerStatefulWidget {
  const PasswordUnlockPage({super.key, required this.target});

  final NeedsPassword target;

  @override
  ConsumerState<PasswordUnlockPage> createState() => _PasswordUnlockPageState();
}

class _PasswordUnlockPageState extends ConsumerState<PasswordUnlockPage> {
  final TextEditingController _password = TextEditingController();
  bool _busy = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final pwd = _password.text;
    if (pwd.isEmpty) return;

    setState(() {
      _busy = true;
      _error = null;
    });

    try {
      await ref.read(connectionProvider.notifier).unlockWithPassword(pwd);
    } on ApiException catch (e) {
      if (!mounted) return;
      final l10n = AppLocalizations.of(context)!;
      setState(() {
        _busy = false;
        _error = switch (e.statusCode) {
          401 => l10n.passwordIncorrect,
          429 => l10n.passwordTooManyAttempts,
          _ => e.message,
        };
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(l10n.passwordUnlockTitle),
        leading: IconButton(
          icon: const Icon(LucideIcons.x),
          onPressed: () =>
              ref.read(connectionProvider.notifier).cancelPassword(),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          BakaSurface(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: t.tint,
                    borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                    border: Border.all(color: t.line),
                  ),
                  child: Icon(LucideIcons.lock, color: t.violet, size: 22),
                ),
                const SizedBox(width: 14),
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
            l10n.passwordUnlockSubtitle(widget.target.server.name),
            style: TextStyle(color: t.text, fontSize: 14, height: 1.45),
          ),
          const SizedBox(height: 20),
          TextField(
            controller: _password,
            enabled: !_busy,
            obscureText: _obscure,
            autofocus: true,
            decoration: InputDecoration(
              labelText: l10n.passwordFieldLabel,
              suffixIcon: IconButton(
                icon: Icon(
                  _obscure ? LucideIcons.eye : LucideIcons.eyeOff,
                  size: 18,
                  color: t.muted,
                ),
                onPressed: () => setState(() => _obscure = !_obscure),
              ),
            ),
            onSubmitted: (_) => _submit(),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(
              _error!,
              style: TextStyle(color: t.danger, fontSize: 13),
            ),
          ],
          const SizedBox(height: 18),
          BakaButton(
            label: l10n.passwordUnlockSubmit,
            icon: LucideIcons.lockOpen,
            loading: _busy,
            expanded: true,
            onPressed: _busy ? null : _submit,
          ),
          if (widget.target.server.pairingSupported) ...[
            const SizedBox(height: 12),
            BakaButton(
              label: l10n.pairInsteadAction,
              intent: BakaButtonIntent.secondary,
              icon: LucideIcons.link2,
              expanded: true,
              onPressed: _busy
                  ? null
                  : () => ref.read(connectionProvider.notifier).startPairing(),
            ),
          ],
        ],
      ),
    );
  }
}
