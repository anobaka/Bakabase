import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../library/resources_page.dart';
import '../overview/overview_page.dart';
import '../playlists/playlists_page.dart';
import '../settings/devices_and_settings_page.dart';

/// 4-Tab BakaUI Next (`021-A`) application shell.
///
/// Uses the official 24×24 pixel navigation icons (`world`, `resource`,
/// `collection`, `devices`) inside an [IndexedStack] so scroll positions and
/// active filter queries survive tab switches.
class MainShellPage extends ConsumerStatefulWidget {
  const MainShellPage({super.key, this.initialIndex = 0});

  final int initialIndex;

  @override
  ConsumerState<MainShellPage> createState() => _MainShellPageState();
}

class _MainShellPageState extends ConsumerState<MainShellPage> {
  late int _index = widget.initialIndex;

  void _openResourcesWith(ResourceBrowseIntent? intent) {
    if (intent != null) {
      ref.read(resourceBrowseIntentProvider.notifier).state = intent;
    }
    setState(() => _index = 1);
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    final tabs = [
      ('world', l10n.tabOverview),
      ('resource', l10n.tabResources),
      ('collection', l10n.tabCollections),
      ('devices', l10n.tabDevices),
    ];

    return Scaffold(
      backgroundColor: t.bg,
      body: IndexedStack(
        index: _index,
        children: [
          OverviewPage(
            onOpenSavedSearch: (ss) =>
                _openResourcesWith(ResourceBrowseIntent(savedSearch: ss)),
            onOpenLibrary: (id) =>
                _openResourcesWith(ResourceBrowseIntent(mediaLibraryId: id)),
            onOpenAllResources: () => _openResourcesWith(null),
          ),
          const ResourcesPage(),
          const PlaylistsHubPage(),
          const DevicesAndSettingsPage(),
        ],
      ),
      bottomNavigationBar: Container(
        decoration: BoxDecoration(
          color: t.surface,
          border: Border(top: BorderSide(color: t.line)),
        ),
        child: SafeArea(
          top: false,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 60),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  for (var i = 0; i < tabs.length; i++)
                    Expanded(
                      child: _NavTabItem(
                        pixelIcon: tabs[i].$1,
                        label: tabs[i].$2,
                        selected: _index == i,
                        onTap: () => setState(() => _index = i),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NavTabItem extends StatelessWidget {
  const _NavTabItem({
    required this.pixelIcon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String pixelIcon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return InkWell(
      onTap: onTap,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          AnimatedContainer(
            duration: BakaTokens.motion(context),
            height: 3,
            width: selected ? 24 : 0,
            margin: const EdgeInsets.only(bottom: 4),
            decoration: BoxDecoration(
              color: t.accent,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          BakaPixelIcon(pixelIcon, size: 22, dimmed: !selected),
          const SizedBox(height: 3),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                label,
                maxLines: 1,
                softWrap: false,
                style: TextStyle(
                  color: selected ? t.ink : t.muted,
                  fontSize: 11,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
