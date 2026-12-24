import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/active_node.dart';
import '../../core/connection.dart';
import '../../core/device_name.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../connect/connect_page.dart';

/// Opens the global Peer Node Switcher bottom sheet, letting the user switch
/// seamlessly between This Device (Local Node) and connected PC / NAS servers.
Future<void> showNodeSwitcherSheet(BuildContext context, WidgetRef ref) async {
  final l10n = AppLocalizations.of(context)!;
  final t = BakaTokens.of(context);
  final connection = ref.read(connectionProvider);
  final active = ref.read(activeNodeClientProvider);
  final localClient = ref.read(localNodeClientProvider).valueOrNull;

  final rawLocalName = localClient?.nodeName;
  final localDisplayName =
      rawLocalName == null ||
          isPlaceholderDeviceName(rawLocalName) ||
          rawLocalName == 'Bakabase Mobile'
      ? l10n.defaultMobileDeviceName
      : rawLocalName;

  await showBakaSheet<void>(
    context: context,
    title: l10n.nodeSwitchSheetTitle,
    builder: (sheetCtx) => ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
      children: [
        // Local Mobile Peer Node (always available offline)
        _NodeOptionCard(
          icon: LucideIcons.smartphone,
          title: localDisplayName,
          subtitle: l10n.nodeLocalOfflineReady,
          dotColor: t.accent,
          selected: active?.isLocal == true,
          badgeLabel: active?.isLocal == true ? l10n.nodeActiveBadge : null,
          onTap: () {
            ref.read(activeNodeTargetProvider.notifier).state =
                ActiveNodeTarget.local;
            Navigator.of(sheetCtx).pop();
          },
        ),
        const SizedBox(height: 8),
        // Currently connected remote PC/NAS server (if any)
        if (connection case final Connected connected) ...[
          _NodeOptionCard(
            icon: LucideIcons.server,
            title: connected.server.name,
            subtitle: connected.api.baseUrl,
            dotColor: t.success,
            selected: active?.isLocal == false,
            badgeLabel: active?.isLocal == false ? l10n.nodeActiveBadge : null,
            onTap: () {
              ref.read(activeNodeTargetProvider.notifier).state =
                  ActiveNodeTarget.remote;
              Navigator.of(sheetCtx).pop();
            },
          ),
          const SizedBox(height: 12),
        ],
        BakaButton(
          label: connection is Connected
              ? l10n.switchServerTooltip
              : l10n.onboardingConnectCta,
          icon: LucideIcons.qrCode,
          intent: connection is Connected
              ? BakaButtonIntent.secondary
              : BakaButtonIntent.primary,
          expanded: true,
          onPressed: () {
            Navigator.of(sheetCtx).pop();
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const ConnectPage(popOnConnect: true),
              ),
            );
          },
        ),
      ],
    ),
  );
}

class _NodeOptionCard extends StatelessWidget {
  const _NodeOptionCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.dotColor,
    required this.selected,
    required this.onTap,
    this.badgeLabel,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final Color dotColor;
  final bool selected;
  final String? badgeLabel;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return BakaSurface(
      onTap: onTap,
      selected: selected,
      padding: const EdgeInsets.all(13),
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: selected ? t.selected : t.raised,
              borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
              border: Border.all(color: selected ? t.accent : t.line),
            ),
            child: Icon(icon, size: 18, color: selected ? t.accent : t.violet),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 7,
                      height: 7,
                      decoration: BoxDecoration(
                        color: dotColor,
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: t.ink,
                          fontSize: 14.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: t.muted, fontSize: 12),
                ),
              ],
            ),
          ),
          if (badgeLabel != null)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
              decoration: BoxDecoration(
                color: t.accent,
                borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
              ),
              child: Text(
                badgeLabel!,
                style: TextStyle(
                  color: t.isDark ? t.primaryCtaInk : Colors.white,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
        ],
      ),
    );
  }
}
