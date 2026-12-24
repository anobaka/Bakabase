import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/active_node.dart';
import '../../core/app_updater.dart';
import '../../core/connection.dart';
import '../../core/preferences.dart';
import '../../design/baka_resource_card.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../../playback/external_players.dart';
import '../collab/offline_catalog_page.dart';
import '../collab/remote_downloads_page.dart';
import '../connect/connect_page.dart';
import '../connect/devices_page.dart';
import '../connect/usage_data_page.dart';
import '../local/local_library_manager_page.dart';
import '../local/peer_sharing_page.dart';
import '../../core/models.dart';
import '../../peer/peer_sharing_controller.dart';

/// Tab 4 — First-Class Peer Node hub: Local Device Node, Remote PC/NAS Servers,
/// Pairing Approvals & App Preferences.
class DevicesAndSettingsPage extends ConsumerWidget {
  const DevicesAndSettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final connection = ref.watch(connectionProvider);
    final activeNode = ref.watch(activeNodeClientProvider);
    final prefs = ref.watch(mobilePreferencesProvider);
    final prefsCtrl = ref.read(mobilePreferencesProvider.notifier);
    final peerSharing = ref.watch(peerSharingProvider).state;
    final updateState = ref.watch(appUpdateProvider);
    if (updateState.currentVersion.isEmpty) {
      Future.microtask(
        () => ref.read(appUpdateProvider.notifier).ensureCurrentVersionLoaded(),
      );
    }

    final isLocalActive = activeNode?.isLocal == true;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(title: Text(l10n.tabDevices)),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 36),
        children: [
          // First-Class Local Mobile Node card
          BakaSectionHeader(title: l10n.settingsLocalNodeTitle),
          const SizedBox(height: 10),
          BakaSurface(
            selected: isLocalActive,
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      width: 38,
                      height: 38,
                      decoration: BoxDecoration(
                        color: isLocalActive ? t.selected : t.tint,
                        borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                        border: Border.all(
                          color: isLocalActive ? t.accent : t.line,
                        ),
                      ),
                      child: Icon(
                        LucideIcons.smartphone,
                        color: isLocalActive ? t.accent : t.violet,
                        size: 19,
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
                                  l10n.nodeThisDevice,
                                  style: TextStyle(
                                    color: t.ink,
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              if (isLocalActive) ...[
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: t.accent,
                                    borderRadius: BorderRadius.circular(
                                      BakaTokens.radiusSm,
                                    ),
                                  ),
                                  child: Text(
                                    l10n.nodeActiveBadge,
                                    style: TextStyle(
                                      color: t.isDark
                                          ? t.primaryCtaInk
                                          : Colors.white,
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
                            l10n.nodeLocalOfflineReady,
                            style: TextStyle(color: t.muted, fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                BakaActionGroup(
                  buttons: [
                    BakaButton(
                      label: l10n.localManageAction,
                      icon: LucideIcons.folderCog,
                      size: BakaButtonSize.sm,
                      onPressed: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const LocalLibraryManagerPage(),
                        ),
                      ),
                    ),
                    if (!isLocalActive)
                      BakaButton(
                        label: l10n.nodeThisDevice,
                        intent: BakaButtonIntent.secondary,
                        size: BakaButtonSize.sm,
                        onPressed: () {
                          ref.read(activeNodeTargetProvider.notifier).state =
                              ActiveNodeTarget.local;
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                _SettingsActionRow(
                  icon: LucideIcons.radio,
                  title: l10n.peerSharingTitle,
                  subtitle: peerSharing.isRunning
                      ? '${l10n.peerSharingLiveBadge} · ${peerSharing.reachableUrls.firstOrNull ?? ''}'
                      : l10n.localPhase3Hint,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const PeerSharingPage()),
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 22),

          // Remote Connected Server section
          BakaSectionHeader(title: l10n.settingsSectionConnection),
          const SizedBox(height: 10),
          if (connection case final Connected connected) ...[
            _ConnectedServerCard(
              connected: connected,
              isActive: !isLocalActive,
            ),
            if (!connected.api.isPaired &&
                connected.server.pairingSupported &&
                !connected.server.isUnrestricted) ...[
              const SizedBox(height: 10),
              BakaSurface(
                padding: const EdgeInsets.all(14),
                borderColor: t.violet,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      l10n.notPairedTitle,
                      style: TextStyle(
                        color: t.ink,
                        fontWeight: FontWeight.w700,
                        fontSize: 14,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      l10n.notPairedBody,
                      style: TextStyle(color: t.muted, fontSize: 12.5),
                    ),
                    const SizedBox(height: 12),
                    BakaButton(
                      label: l10n.notPairedAction,
                      icon: LucideIcons.keyRound,
                      size: BakaButtonSize.sm,
                      onPressed: () =>
                          ref.read(connectionProvider.notifier).startPairing(),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 10),
            if (connected.api.isPaired || connected.server.isUnrestricted) ...[
              _SettingsActionRow(
                icon: LucideIcons.downloadCloud,
                title: l10n.collabDownloadsTitle,
                subtitle: l10n.collabDownloadsSubtitle,
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => RemoteDownloadsPage(
                      api: connected.api,
                      serverName: connected.server.name,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 8),
              _SettingsActionRow(
                icon: LucideIcons.smartphone,
                title: l10n.devicesTitle,
                onTap: () {
                  connected.api.analytics?.capture('client_action_completed', {
                    'action': 'view_devices',
                  });
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => DevicesPage(api: connected.api),
                    ),
                  );
                },
              ),
              const SizedBox(height: 8),
            ],
            _SettingsActionRow(
              icon: LucideIcons.globe,
              title: l10n.openWebUiTooltip,
              onTap: () {
                connected.api.analytics?.capture('client_action_completed', {
                  'action': 'open_web_ui',
                });
                launchUrl(
                  Uri.parse(connected.api.baseUrl),
                  mode: LaunchMode.externalApplication,
                );
              },
            ),
          ] else ...[
            BakaSurface(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    l10n.notConnectedTitle,
                    style: TextStyle(
                      color: t.ink,
                      fontWeight: FontWeight.w700,
                      fontSize: 14.5,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    l10n.notConnectedSubtitle,
                    style: TextStyle(color: t.muted, fontSize: 12.5),
                  ),
                  const SizedBox(height: 14),
                  BakaButton(
                    label: l10n.onboardingConnectCta,
                    icon: LucideIcons.qrCode,
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const ConnectPage(popOnConnect: true),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],

          const SizedBox(height: 16),
          _OfflineCatalogCacheCard(connection: connection),

          const SizedBox(height: 24),
          BakaSectionHeader(title: l10n.settingsSectionPreferences),
          const SizedBox(height: 10),

          BakaSurface(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.settingsTheme,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 10),
                BakaSegmentedControl<ThemeMode>(
                  value: prefs.themeMode,
                  onChanged: prefsCtrl.setThemeMode,
                  segments: [
                    (ThemeMode.dark, l10n.themeDark),
                    (ThemeMode.light, l10n.themeLight),
                    (ThemeMode.system, l10n.themeSystem),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),

          BakaSurface(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.settingsGridDensity,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 10),
                BakaSegmentedControl<ResourceGridDensity>(
                  value: prefs.gridDensity,
                  onChanged: prefsCtrl.setGridDensity,
                  segments: [
                    (ResourceGridDensity.compact, l10n.densityCompact),
                    (ResourceGridDensity.standard, l10n.densityStandard),
                    (ResourceGridDensity.comfortable, l10n.densityComfortable),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),

          BakaSurface(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.settingsLanguage,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 10),
                BakaSegmentedControl<String?>(
                  value: prefs.localeCode,
                  onChanged: prefsCtrl.setLocaleCode,
                  segments: [
                    (null, l10n.languageSystem),
                    ('zh', '中文'),
                    ('en', 'English'),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),

          _SettingsActionRow(
            icon: LucideIcons.play,
            title: l10n.settingsDefaultPlayer,
            subtitle: prefs.rememberDefaultPlayer
                ? _playerLabel(l10n, prefs.defaultPlayerId)
                : l10n.playHere,
            onTap: () => _pickDefaultPlayer(context, ref),
          ),
          const SizedBox(height: 8),

          _SettingsActionRow(
            icon: LucideIcons.shieldCheck,
            title: l10n.usageDataTitle,
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const UsageDataPage()),
            ),
          ),
          const SizedBox(height: 10),
          _AppUpdateCard(
            updateState: updateState,
            onCheck: () => _openUpdateSheet(
              context,
              ref,
              forceRefresh: !updateState.hasUpdate,
            ),
            onLaunchUrl: (url) => launchUrl(
              Uri.parse(url),
              mode: LaunchMode.externalApplication,
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _openUpdateSheet(
    BuildContext context,
    WidgetRef ref, {
    bool forceRefresh = true,
  }) async {
    final l10n = AppLocalizations.of(context)!;
    final current = ref.read(appUpdateProvider);
    if (forceRefresh || current.manifest == null) {
      ref.read(appUpdateProvider.notifier).checkForUpdates(silent: false);
    }

    await showBakaSheet<void>(
      context: context,
      title: l10n.appUpdateTitle,
      trailing: IconButton(
        tooltip: l10n.appUpdateCheckNow,
        icon: Icon(
          LucideIcons.refreshCw,
          size: 17,
          color: BakaTokens.of(context).muted,
        ),
        onPressed: () =>
            ref.read(appUpdateProvider.notifier).checkForUpdates(silent: false),
      ),
      builder: (sheetCtx) => Consumer(
        builder: (ctx, sheetRef, _) {
          final st = sheetRef.watch(appUpdateProvider);
          final t = BakaTokens.of(ctx);
          final manifest = st.manifest;
          final preferred = manifest?.preferredFile();

          return ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
            children: [
              if (st.currentVersion.isNotEmpty)
                Text(
                  l10n.appUpdateCurrentVersion(st.currentVersion),
                  style: TextStyle(
                    color: t.muted,
                    fontSize: 12.5,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
              const SizedBox(height: 12),
              if (st.checking)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 20),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: t.accent,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text(
                        l10n.appUpdateChecking,
                        style: TextStyle(color: t.text, fontSize: 13.5),
                      ),
                    ],
                  ),
                )
              else if (st.error != null) ...[
                BakaSurface(
                  borderColor: t.danger,
                  padding: const EdgeInsets.all(14),
                  child: Text(
                    l10n.appUpdateCheckFailed,
                    style: TextStyle(color: t.danger, fontSize: 13),
                  ),
                ),
                const SizedBox(height: 12),
                BakaButton(
                  label: l10n.retry,
                  icon: LucideIcons.refreshCw,
                  expanded: true,
                  onPressed: () => sheetRef
                      .read(appUpdateProvider.notifier)
                      .checkForUpdates(silent: false),
                ),
              ] else if (manifest != null) ...[
                BakaSurface(
                  selected: st.hasUpdate,
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          if (!st.hasUpdate) ...[
                            Icon(
                              LucideIcons.checkCircle2,
                              size: 18,
                              color: t.success,
                            ),
                            const SizedBox(width: 8),
                          ],
                          Expanded(
                            child: Text(
                              st.hasUpdate
                                  ? l10n.appUpdateAvailableTitle(
                                      manifest.version,
                                    )
                                  : l10n.appUpdateUpToDate,
                              style: TextStyle(
                                color: t.ink,
                                fontSize: 15,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        st.hasUpdate
                            ? l10n.appUpdateAvailableSubtitle
                            : 'v${manifest.version}',
                        style: TextStyle(color: t.muted, fontSize: 12.5),
                      ),
                      if (st.hasUpdate && preferred != null) ...[
                        const SizedBox(height: 14),
                        BakaActionGroup(
                          buttons: [
                            if (preferred.cdnUrl.isNotEmpty)
                              BakaButton(
                                label: l10n.appUpdateDownloadCdn,
                                icon: LucideIcons.download,
                                size: BakaButtonSize.sm,
                                onPressed: () => launchUrl(
                                  Uri.parse(preferred.cdnUrl),
                                  mode: LaunchMode.externalApplication,
                                ),
                              ),
                            if (preferred.githubUrl.isNotEmpty)
                              BakaButton(
                                label: l10n.appUpdateDownloadMirror,
                                icon: LucideIcons.externalLink,
                                intent: BakaButtonIntent.secondary,
                                size: BakaButtonSize.sm,
                                onPressed: () => launchUrl(
                                  Uri.parse(preferred.githubUrl),
                                  mode: LaunchMode.externalApplication,
                                ),
                              ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                if (st.hasUpdate && manifest.files.length > 1) ...[
                  const SizedBox(height: 14),
                  Text(
                    l10n.appUpdateAllPackages,
                    style: TextStyle(
                      color: t.muted,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  for (final file in manifest.files) ...[
                    BakaSurface(
                      onTap: () {
                        final target = file.cdnUrl.isNotEmpty
                            ? file.cdnUrl
                            : file.githubUrl;
                        if (target.isNotEmpty) {
                          launchUrl(
                            Uri.parse(target),
                            mode: LaunchMode.externalApplication,
                          );
                        }
                      },
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 10,
                      ),
                      child: Row(
                        children: [
                          Icon(
                            file.isIos
                                ? LucideIcons.smartphone
                                : LucideIcons.package,
                            size: 16,
                            color: t.violet,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  file.abiLabel,
                                  style: TextStyle(
                                    color: t.ink,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                if (file.formattedSize.isNotEmpty)
                                  Text(
                                    file.formattedSize,
                                    style: TextStyle(
                                      color: t.muted,
                                      fontSize: 11.5,
                                      fontFeatures: BakaTokens.tabularFigures,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          Icon(LucideIcons.download, size: 16, color: t.muted),
                        ],
                      ),
                    ),
                    const SizedBox(height: 6),
                  ],
                ],
              ],
            ],
          );
        },
      ),
    );
  }

  String _playerLabel(AppLocalizations l10n, String id) {
    if (id == 'built_in') return l10n.builtInPlayer;
    final external = ExternalPlayer.byId(id);
    return external?.name ?? id;
  }

  Future<void> _pickDefaultPlayer(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    final prefs = ref.read(mobilePreferencesProvider);
    final ctrl = ref.read(mobilePreferencesProvider.notifier);
    final externals = ExternalPlayer.forThisDevice();

    await showBakaSheet<void>(
      context: context,
      title: l10n.settingsDefaultPlayer,
      builder: (sheetCtx) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
        children: [
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.playHere, style: TextStyle(color: t.ink)),
            trailing: !prefs.rememberDefaultPlayer
                ? Icon(LucideIcons.check, size: 18, color: t.accent)
                : null,
            onTap: () {
              ctrl.setRememberDefaultPlayer(false);
              Navigator.of(sheetCtx).pop();
            },
          ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.builtInPlayer, style: TextStyle(color: t.ink)),
            trailing:
                prefs.rememberDefaultPlayer &&
                    prefs.defaultPlayerId == 'built_in'
                ? Icon(LucideIcons.check, size: 18, color: t.accent)
                : null,
            onTap: () {
              ctrl.setDefaultPlayer('built_in', remember: true);
              Navigator.of(sheetCtx).pop();
            },
          ),
          for (final p in externals)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(
                p.id == 'chooser' ? l10n.otherPlayer : p.name,
                style: TextStyle(color: t.ink),
              ),
              trailing:
                  prefs.rememberDefaultPlayer && prefs.defaultPlayerId == p.id
                  ? Icon(LucideIcons.check, size: 18, color: t.accent)
                  : null,
              onTap: () {
                ctrl.setDefaultPlayer(p.id, remember: true);
                Navigator.of(sheetCtx).pop();
              },
            ),
        ],
      ),
    );
  }
}

class _ConnectedServerCard extends ConsumerWidget {
  const _ConnectedServerCard({required this.connected, required this.isActive});

  final Connected connected;
  final bool isActive;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    final badgeText = connected.api.isPaired
        ? l10n.pairedBadge
        : (connected.server.isUnrestricted
              ? l10n.unrestrictedBadge
              : l10n.unpairedBadge);
    final badgeColor = connected.api.isPaired ? t.success : t.violet;

    return BakaSurface(
      selected: isActive,
      onTap: isActive
          ? null
          : () => ref.read(activeNodeTargetProvider.notifier).state =
                ActiveNodeTarget.remote,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const BakaBrandMark(size: 36),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            connected.server.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: t.ink,
                              fontSize: 15.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: badgeColor.withValues(alpha: 0.16),
                            borderRadius: BorderRadius.circular(
                              BakaTokens.radiusSm,
                            ),
                            border: Border.all(
                              color: badgeColor.withValues(alpha: 0.5),
                            ),
                          ),
                          child: Text(
                            badgeText,
                            style: TextStyle(
                              color: badgeColor,
                              fontSize: 10.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${connected.api.baseUrl} · v${connected.server.appVersion}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: t.muted, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          BakaActionGroup(
            buttons: [
              BakaButton(
                label: l10n.switchServerTooltip,
                intent: BakaButtonIntent.secondary,
                size: BakaButtonSize.sm,
                icon: LucideIcons.arrowLeftRight,
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const ConnectPage(popOnConnect: true),
                  ),
                ),
              ),
              BakaButton(
                label: l10n.disconnectAction,
                intent: BakaButtonIntent.ghost,
                size: BakaButtonSize.sm,
                icon: LucideIcons.logOut,
                onPressed: () =>
                    ref.read(connectionProvider.notifier).disconnect(),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _OfflineCatalogCacheCard extends ConsumerStatefulWidget {
  const _OfflineCatalogCacheCard({required this.connection});

  final ServerConnectionState connection;

  @override
  ConsumerState<_OfflineCatalogCacheCard> createState() =>
      _OfflineCatalogCacheCardState();
}

class _OfflineCatalogCacheCardState
    extends ConsumerState<_OfflineCatalogCacheCard> {
  List<OfflineCatalogMeta> _cached = const [];
  bool _syncing = false;

  @override
  void initState() {
    super.initState();
    _loadMeta();
  }

  Future<void> _loadMeta() async {
    final db = await ref.read(localDatabaseProvider.future);
    final meta = await db.getRemoteCatalogMeta();
    if (!mounted) return;
    setState(() => _cached = meta);
  }

  Future<void> _cacheNow(Connected connected) async {
    final l10n = AppLocalizations.of(context)!;
    setState(() => _syncing = true);
    try {
      final collected = <ResourceSummary>[];
      for (var page = 1; page <= 5; page++) {
        final batch = await connected.api.search(
          page: page,
          pageSize: 100,
        );
        collected.addAll(batch.resources);
        if (!batch.hasMore || batch.resources.isEmpty) break;
      }
      final db = await ref.read(localDatabaseProvider.future);
      await db.saveRemoteCatalogSnapshot(
        serverId: connected.server.id,
        serverName: connected.server.name,
        resources: collected,
      );
      await _loadMeta();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.collabOfflineCacheSynced(collected.length)),
        ),
      );
    } on Object catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final connected = widget.connection is Connected
        ? widget.connection as Connected
        : null;
    final primary = _cached.firstOrNull;

    return BakaSurface(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(LucideIcons.cloudOff, size: 18, color: t.violet),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.collabOfflineCacheTitle,
                      style: TextStyle(
                        color: t.ink,
                        fontWeight: FontWeight.w700,
                        fontSize: 14,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      primary != null
                          ? l10n.collabOfflineCacheSubtitle(
                              primary.itemCount,
                              primary.serverName,
                            )
                          : l10n.collabOfflineCacheEmpty,
                      style: TextStyle(color: t.muted, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          BakaActionGroup(
            buttons: [
              if (connected != null)
                BakaButton(
                  label: l10n.collabOfflineCacheSyncAction,
                  icon: LucideIcons.download,
                  intent: BakaButtonIntent.secondary,
                  size: BakaButtonSize.sm,
                  loading: _syncing,
                  onPressed: _syncing ? null : () => _cacheNow(connected),
                ),
              if (primary != null)
                BakaButton(
                  label: l10n.collabOfflineCacheBrowseAction,
                  icon: LucideIcons.bookOpen,
                  size: BakaButtonSize.sm,
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => OfflineCatalogPage(meta: primary),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SettingsActionRow extends StatelessWidget {
  const _SettingsActionRow({
    required this.icon,
    required this.title,
    this.subtitle,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return BakaSurface(
      onTap: onTap,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      child: Row(
        children: [
          Icon(icon, size: 19, color: t.violet),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (subtitle != null && subtitle!.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    subtitle!,
                    style: TextStyle(color: t.muted, fontSize: 12),
                  ),
                ],
              ],
            ),
          ),
          Icon(LucideIcons.chevronRight, size: 16, color: t.muted),
        ],
      ),
    );
  }
}

class _AppUpdateCard extends StatelessWidget {
  const _AppUpdateCard({
    required this.updateState,
    required this.onCheck,
    required this.onLaunchUrl,
  });

  final AppUpdateState updateState;
  final VoidCallback onCheck;
  final void Function(String url) onLaunchUrl;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final manifest = updateState.manifest;
    final preferred = manifest?.preferredFile();

    if (updateState.hasUpdate && manifest != null) {
      return BakaSurface(
        selected: true,
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(LucideIcons.sparkles, size: 18, color: t.accent),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.appUpdateAvailableTitle(manifest.version),
                        style: TextStyle(
                          color: t.ink,
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        l10n.appUpdateAvailableSubtitle,
                        style: TextStyle(color: t.muted, fontSize: 12),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            BakaActionGroup(
              buttons: [
                if (preferred != null && preferred.cdnUrl.isNotEmpty)
                  BakaButton(
                    label: l10n.appUpdateDownloadCdn,
                    icon: LucideIcons.download,
                    size: BakaButtonSize.sm,
                    onPressed: () => onLaunchUrl(preferred.cdnUrl),
                  ),
                BakaButton(
                  label: l10n.appUpdateAllPackages,
                  intent: BakaButtonIntent.secondary,
                  size: BakaButtonSize.sm,
                  onPressed: onCheck,
                ),
              ],
            ),
          ],
        ),
      );
    }

    final subtitle = updateState.checking
        ? l10n.appUpdateChecking
        : (updateState.currentVersion.isNotEmpty
              ? l10n.appUpdateCurrentVersion(updateState.currentVersion)
              : l10n.appUpdateCheckNow);

    return _SettingsActionRow(
      icon: LucideIcons.download,
      title: l10n.appUpdateTitle,
      subtitle: subtitle,
      onTap: onCheck,
    );
  }
}
