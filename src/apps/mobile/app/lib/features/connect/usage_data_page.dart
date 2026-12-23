import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/analytics.dart';
import '../../core/connection.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

class UsageDataPage extends ConsumerStatefulWidget {
  const UsageDataPage({super.key});

  @override
  ConsumerState<UsageDataPage> createState() => _UsageDataPageState();
}

class _UsageDataPageState extends ConsumerState<UsageDataPage> {
  bool _saving = false;

  Future<void> _change(bool enabled) async {
    setState(() => _saving = true);
    await ref.read(mobileAnalyticsProvider).setLocalEnabled(enabled);
    await ref
        .read(connectionProvider.notifier)
        .refreshAnalytics(newSession: true);
    if (mounted) setState(() => _saving = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final analytics = ref.watch(mobileAnalyticsProvider);

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(title: Text(l10n.usageDataTitle)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          BakaSurface(
            child: SwitchListTile(
              title: Text(
                l10n.usageDataTitle,
                style: TextStyle(color: t.ink, fontWeight: FontWeight.w600),
              ),
              value: analytics.localEnabled,
              onChanged: _saving ? null : _change,
            ),
          ),
          const SizedBox(height: 14),
          Text(
            l10n.usageDataDescription,
            style: TextStyle(color: t.muted, fontSize: 13.5, height: 1.5),
          ),
        ],
      ),
    );
  }
}
