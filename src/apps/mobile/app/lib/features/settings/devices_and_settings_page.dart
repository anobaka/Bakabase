import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/active_node.dart';
import '../../core/api_client.dart';
import '../../core/app_updater.dart';
import '../../core/connection.dart';
import '../../core/offline_media_manager.dart';
import '../../core/preferences.dart';
import '../../core/privacy_lock.dart';
import '../../core/server_profiles.dart';
import '../../design/baka_resource_card.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../../playback/external_players.dart';
import '../collab/offline_catalog_page.dart';
import '../collab/offline_media_page.dart';
import '../collab/remote_downloads_page.dart';
import '../connect/connect_page.dart';
import '../connect/devices_page.dart';
import '../connect/server_endpoints_sheet.dart';
import '../connect/usage_data_page.dart';
import '../local/local_library_manager_page.dart';
import '../local/peer_sharing_page.dart';
import '../../core/models.dart';
import '../../peer/peer_sharing_controller.dart';
import 'privacy_lock_screen.dart';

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
              _RemoteServerSyncCard(api: connected.api),
              const SizedBox(height: 8),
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
              icon: LucideIcons.hardDrive,
              title: l10n.serverStorageTitle,
              onTap: () => _openServerStorageSheet(context, connected.api),
            ),
            const SizedBox(height: 8),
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
          const SizedBox(height: 10),
          const _OfflineMediaEntryCard(),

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
          const _PrivacySecurityCard(),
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
            supportsInAppInstall: ref
                .read(appUpdateProvider.notifier)
                .supportsInAppInstall,
            onCheck: () => _openUpdateSheet(
              context,
              ref,
              forceRefresh: !updateState.hasUpdate,
            ),
            onDownload: (useMirror) {
              final ctrl = ref.read(appUpdateProvider.notifier);
              if (ctrl.supportsInAppInstall) {
                ctrl.downloadAndInstall(useMirror: useMirror);
              } else {
                final file = updateState.matchedFile;
                final url = useMirror ? file?.githubUrl : file?.cdnUrl;
                if (url != null && url.isNotEmpty) {
                  launchUrl(
                    Uri.parse(url),
                    mode: LaunchMode.externalApplication,
                  );
                }
              }
            },
            onCancelDownload: () =>
                ref.read(appUpdateProvider.notifier).cancelDownload(),
            onInstallDownloaded: () =>
                ref.read(appUpdateProvider.notifier).installDownloadedApk(),
            onOpenInstallSettings: () => ref
                .read(appUpdateProvider.notifier)
                .openInstallPermissionSettings(),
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
          final matched = st.matchedFile;
          final releaseNotes =
              manifest?.notes.itemsForLanguageCode(
                Localizations.localeOf(ctx).languageCode,
              ) ??
              const <String>[];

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
                      if (st.hasUpdate && releaseNotes.isNotEmpty) ...[
                        const SizedBox(height: 12),
                        Text(
                          l10n.appUpdateWhatsNew,
                          style: TextStyle(
                            color: t.ink,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 6),
                        for (final item in releaseNotes) ...[
                          Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '• ',
                                  style: TextStyle(
                                    color: t.accent,
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                Expanded(
                                  child: Text(
                                    item,
                                    style: TextStyle(
                                      color: t.text,
                                      fontSize: 12.5,
                                      height: 1.35,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                      if (st.hasUpdate && matched != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          [
                            matched.isIos
                                ? 'iOS'
                                : 'Android · ${matched.abiLabel}',
                            if (matched.formattedSize.isNotEmpty)
                              matched.formattedSize,
                          ].join(' · '),
                          style: TextStyle(
                            color: t.muted,
                            fontSize: 12,
                            fontFeatures: BakaTokens.tabularFigures,
                          ),
                        ),
                        const SizedBox(height: 12),
                        _UpdateActionControls(
                          state: st,
                          matched: matched,
                          supportsInAppInstall: sheetRef
                              .read(appUpdateProvider.notifier)
                              .supportsInAppInstall,
                          onDownload: (useMirror) {
                            final ctrl = sheetRef.read(
                              appUpdateProvider.notifier,
                            );
                            if (ctrl.supportsInAppInstall) {
                              ctrl.downloadAndInstall(useMirror: useMirror);
                            } else {
                              final url = useMirror
                                  ? matched.githubUrl
                                  : matched.cdnUrl;
                              if (url.isNotEmpty) {
                                launchUrl(
                                  Uri.parse(url),
                                  mode: LaunchMode.externalApplication,
                                );
                              }
                            }
                          },
                          onCancelDownload: () => sheetRef
                              .read(appUpdateProvider.notifier)
                              .cancelDownload(),
                          onInstallDownloaded: () => sheetRef
                              .read(appUpdateProvider.notifier)
                              .installDownloadedApk(),
                          onOpenInstallSettings: () => sheetRef
                              .read(appUpdateProvider.notifier)
                              .openInstallPermissionSettings(),
                          onOpenBrowserFallback: (url) => launchUrl(
                            Uri.parse(url),
                            mode: LaunchMode.externalApplication,
                          ),
                        ),
                        if (manifest.releaseUrl.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Align(
                            alignment: Alignment.centerLeft,
                            child: InkWell(
                              borderRadius: BorderRadius.circular(6),
                              onTap: () => launchUrl(
                                Uri.parse(manifest.releaseUrl),
                                mode: LaunchMode.externalApplication,
                              ),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(vertical: 2),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      LucideIcons.fileText,
                                      size: 13,
                                      color: t.muted,
                                    ),
                                    const SizedBox(width: 5),
                                    Text(
                                      l10n.appUpdateViewReleaseNotes,
                                      style: TextStyle(
                                        color: t.muted,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      ],
                    ],
                  ),
                ),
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
    final profiles = ref.watch(serverProfilesProvider).valueOrNull ?? const [];
    final matchedProfile =
        profiles.where((p) => p.id == connected.server.id).firstOrNull ??
        ServerProfile(
          id: connected.server.id,
          name: connected.server.name,
          baseUrl: connected.api.baseUrl,
          lastConnectedAt: DateTime.now(),
          paired: connected.api.isPaired,
        );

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
                      matchedProfile.alternateUrls.isEmpty
                          ? '${connected.api.baseUrl} · v${connected.server.appVersion}'
                          : '${connected.api.baseUrl} · ${l10n.serverEndpointsBackupCount(matchedProfile.alternateUrls.length)}',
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
                label: l10n.serverEndpointsManageAction,
                intent: BakaButtonIntent.secondary,
                size: BakaButtonSize.sm,
                icon: LucideIcons.network,
                onPressed: () => showServerEndpointsSheet(
                  context: context,
                  ref: ref,
                  profile: matchedProfile,
                ),
              ),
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

class _OfflineMediaEntryCard extends ConsumerWidget {
  const _OfflineMediaEntryCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final state = ref.watch(offlineMediaProvider);
    final count = state.packages.length;
    final sizeStr = OfflineMediaPackage.formatBytes(state.totalBytes);

    return _SettingsActionRow(
      icon: LucideIcons.hardDriveDownload,
      title: l10n.offlineMediaTitle,
      subtitle: count > 0
          ? l10n.offlineMediaSubtitle(count, sizeStr)
          : l10n.offlineMediaEmpty,
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => const OfflineMediaPage()),
      ),
    );
  }
}

class _PrivacySecurityCard extends ConsumerWidget {
  const _PrivacySecurityCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final lockState = ref.watch(appPrivacyLockProvider);
    final lockCtrl = ref.read(appPrivacyLockProvider.notifier);

    return BakaSurface(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(LucideIcons.lockKeyhole, size: 17, color: t.accent),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  l10n.privacySectionTitle,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(
              l10n.privacyLockTitle,
              style: TextStyle(
                color: t.ink,
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              l10n.privacyLockSubtitle,
              style: TextStyle(color: t.muted, fontSize: 12),
            ),
            value: lockState.lockEnabled,
            onChanged: (next) async {
              if (next) {
                final pin = await showSetPrivacyPinSheet(context);
                if (pin != null) {
                  await lockCtrl.enableWithPin(pin);
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text(l10n.privacyLockEnabledToast)),
                    );
                  }
                }
              } else {
                await lockCtrl.disableLock();
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(l10n.privacyLockDisabledToast)),
                  );
                }
              }
            },
          ),
          if (lockState.lockEnabled) ...[
            if (lockState.deviceAuthAvailable)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(
                  l10n.privacyLockBiometricTitle,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                subtitle: Text(
                  l10n.privacyLockBiometricSubtitle,
                  style: TextStyle(color: t.muted, fontSize: 11.5),
                ),
                value: lockState.biometricEnabled,
                onChanged: lockCtrl.setBiometricEnabled,
              ),
            Align(
              alignment: Alignment.centerLeft,
              child: BakaButton(
                label: l10n.privacyLockChangePin,
                icon: LucideIcons.keyRound,
                intent: BakaButtonIntent.secondary,
                size: BakaButtonSize.sm,
                onPressed: () async {
                  final pin = await showSetPrivacyPinSheet(context);
                  if (pin != null) {
                    await lockCtrl.enableWithPin(pin);
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text(l10n.privacyLockEnabledToast)),
                      );
                    }
                  }
                },
              ),
            ),
            const SizedBox(height: 6),
          ],
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(
              l10n.privacyLockCurtainTitle,
              style: TextStyle(
                color: t.ink,
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              l10n.privacyLockCurtainSubtitle,
              style: TextStyle(color: t.muted, fontSize: 12),
            ),
            value: lockState.privacyCurtainEnabled,
            onChanged: lockCtrl.setPrivacyCurtainEnabled,
          ),
        ],
      ),
    );
  }
}

class _RemoteServerSyncCard extends StatefulWidget {
  const _RemoteServerSyncCard({required this.api});

  final BakabaseApiClient api;

  @override
  State<_RemoteServerSyncCard> createState() => _RemoteServerSyncCardState();
}

class _RemoteServerSyncCardState extends State<_RemoteServerSyncCard> {
  PathMarkSyncStatusModel? _status;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    unawaited(_refresh());
  }

  Future<void> _refresh() async {
    try {
      final st = await widget.api.pathMarkSyncStatus();
      if (mounted) setState(() => _status = st);
    } on Object {
      // Optional status fetch.
    }
  }

  Future<void> _triggerSync({required bool force}) async {
    if (_busy) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() => _busy = true);
    try {
      if (force) {
        await widget.api.forceResyncAllPathMarks();
      } else {
        await widget.api.startPathMarkSyncAll();
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.serverSyncTriggeredToast)),
      );
      await _refresh();
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final st = _status;
    final statusText = st == null || !st.isBusy
        ? l10n.serverSyncStatusIdle
        : l10n.serverSyncStatusBusy(
            st.pendingCount,
            st.syncingCount,
            st.failedCount,
          );

    return BakaSurface(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(LucideIcons.refreshCw, size: 17, color: t.accent),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.serverSyncTitle,
                      style: TextStyle(
                        color: t.ink,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      statusText,
                      style: TextStyle(color: t.muted, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              BakaButton(
                label: l10n.serverSyncNowAction,
                icon: LucideIcons.play,
                size: BakaButtonSize.sm,
                loading: _busy,
                onPressed: () => _triggerSync(force: false),
              ),
              BakaButton(
                label: l10n.serverSyncForceAction,
                icon: LucideIcons.rotateCcw,
                intent: BakaButtonIntent.secondary,
                size: BakaButtonSize.sm,
                onPressed: _busy ? null : () => _triggerSync(force: true),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

Future<void> _openServerStorageSheet(
  BuildContext context,
  BakabaseApiClient api,
) {
  final l10n = AppLocalizations.of(context)!;
  return showBakaSheet<void>(
    context: context,
    title: l10n.serverStorageTitle,
    builder: (sheetCtx) => _ServerStorageSheetBody(api: api),
  );
}

class _ServerStorageSheetBody extends StatefulWidget {
  const _ServerStorageSheetBody({required this.api});

  final BakabaseApiClient api;

  @override
  State<_ServerStorageSheetBody> createState() =>
      _ServerStorageSheetBodyState();
}

class _ServerStorageSheetBodyState extends State<_ServerStorageSheetBody> {
  AppStorageUsageModel? _usage;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_load(forceRefresh: false));
  }

  Future<void> _load({required bool forceRefresh}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.appStorageUsage(forceRefresh: forceRefresh);
      if (!mounted) return;
      setState(() {
        _usage = res;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    if (_loading) {
      return const Padding(
        padding: EdgeInsets.all(32),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (_error != null || _usage == null) {
      return Padding(
        padding: const EdgeInsets.all(16),
        child: BakaEmptyState(
          icon: LucideIcons.hardDrive,
          title: _error ?? l10n.serverStorageTitle,
          actionLabel: l10n.retry,
          onAction: () => _load(forceRefresh: true),
        ),
      );
    }

    final usage = _usage!;
    final total = usage.totalBytes <= 0 ? 1 : usage.totalBytes;

    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                l10n.serverStorageTotal(
                  OfflineMediaPackage.formatBytes(usage.totalBytes),
                  usage.fileCount,
                ),
                style: TextStyle(
                  color: t.ink,
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  fontFeatures: BakaTokens.tabularFigures,
                ),
              ),
            ),
            BakaButton(
              label: l10n.serverStorageRefresh,
              icon: LucideIcons.refreshCw,
              intent: BakaButtonIntent.secondary,
              size: BakaButtonSize.sm,
              onPressed: () => _load(forceRefresh: true),
            ),
          ],
        ),
        if (usage.rootPath.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(
            usage.rootPath,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(color: t.muted, fontSize: 11.5),
          ),
        ],
        const SizedBox(height: 14),
        for (final cat in usage.categories) ...[
          Row(
            children: [
              Expanded(
                child: Text(
                  cat.id,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              Text(
                OfflineMediaPackage.formatBytes(cat.bytes),
                style: TextStyle(
                  color: t.muted,
                  fontSize: 12,
                  fontFeatures: BakaTokens.tabularFigures,
                ),
              ),
            ],
          ),
          const SizedBox(height: 5),
          BakaProgressBar(
            value: (cat.bytes / total).clamp(0.0, 1.0),
            color: t.violet,
          ),
          const SizedBox(height: 12),
        ],
      ],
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
    required this.supportsInAppInstall,
    required this.onCheck,
    required this.onDownload,
    required this.onCancelDownload,
    required this.onInstallDownloaded,
    required this.onOpenInstallSettings,
  });

  final AppUpdateState updateState;
  final bool supportsInAppInstall;
  final VoidCallback onCheck;
  final void Function(bool useMirror) onDownload;
  final VoidCallback onCancelDownload;
  final VoidCallback onInstallDownloaded;
  final VoidCallback onOpenInstallSettings;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final manifest = updateState.manifest;
    final matched = updateState.matchedFile;

    if (updateState.hasUpdate && manifest != null && matched != null) {
      final packageMeta = [
        matched.isIos ? 'iOS' : 'Android · ${matched.abiLabel}',
        if (matched.formattedSize.isNotEmpty) matched.formattedSize,
      ].join(' · ');
      final previewNotes = manifest.notes
          .itemsForLanguageCode(Localizations.localeOf(context).languageCode)
          .take(2)
          .toList(growable: false);

      return BakaSurface(
        selected: true,
        onTap: onCheck,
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
                        packageMeta,
                        style: TextStyle(
                          color: t.muted,
                          fontSize: 12,
                          fontFeatures: BakaTokens.tabularFigures,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (previewNotes.isNotEmpty) ...[
              const SizedBox(height: 10),
              for (final item in previewNotes)
                Padding(
                  padding: const EdgeInsets.only(bottom: 3),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '• ',
                        style: TextStyle(
                          color: t.accent,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Expanded(
                        child: Text(
                          item,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: t.text,
                            fontSize: 12,
                            height: 1.3,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: 12),
            _UpdateActionControls(
              state: updateState,
              matched: matched,
              supportsInAppInstall: supportsInAppInstall,
              onDownload: onDownload,
              onCancelDownload: onCancelDownload,
              onInstallDownloaded: onInstallDownloaded,
              onOpenInstallSettings: onOpenInstallSettings,
              onOpenBrowserFallback: (url) => launchUrl(
                Uri.parse(url),
                mode: LaunchMode.externalApplication,
              ),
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

class _UpdateActionControls extends StatelessWidget {
  const _UpdateActionControls({
    required this.state,
    required this.matched,
    required this.supportsInAppInstall,
    required this.onDownload,
    required this.onCancelDownload,
    required this.onInstallDownloaded,
    required this.onOpenInstallSettings,
    required this.onOpenBrowserFallback,
  });

  final AppUpdateState state;
  final MobileReleaseFile matched;
  final bool supportsInAppInstall;
  final void Function(bool useMirror) onDownload;
  final VoidCallback onCancelDownload;
  final VoidCallback onInstallDownloaded;
  final VoidCallback onOpenInstallSettings;
  final void Function(String url) onOpenBrowserFallback;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    if (state.downloading) {
      final progress = (state.downloadProgress ?? 0.0).clamp(0.0, 1.0);
      final pct = (progress * 100).round();
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  l10n.appUpdateDownloading(pct),
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
              ),
              TextButton(
                onPressed: onCancelDownload,
                style: TextButton.styleFrom(
                  foregroundColor: t.muted,
                  minimumSize: const Size(0, 30),
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                ),
                child: Text(l10n.cancel),
              ),
            ],
          ),
          const SizedBox(height: 6),
          BakaProgressBar(value: progress),
        ],
      );
    }

    if (supportsInAppInstall && state.downloadedFilePath != null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (state.needsInstallPermission) ...[
            Text(
              l10n.appUpdateNeedInstallPermission,
              style: TextStyle(color: t.warning, fontSize: 12, height: 1.35),
            ),
            const SizedBox(height: 8),
          ],
          BakaActionGroup(
            buttons: [
              if (state.needsInstallPermission)
                BakaButton(
                  label: l10n.appUpdateOpenInstallSettings,
                  icon: LucideIcons.shieldCheck,
                  size: BakaButtonSize.sm,
                  onPressed: onOpenInstallSettings,
                ),
              BakaButton(
                label: l10n.appUpdateInstallNow,
                icon: LucideIcons.packageCheck,
                intent: state.needsInstallPermission
                    ? BakaButtonIntent.secondary
                    : BakaButtonIntent.primary,
                size: BakaButtonSize.sm,
                onPressed: onInstallDownloaded,
              ),
            ],
          ),
        ],
      );
    }

    final fallbackUrl = matched.cdnUrl.isNotEmpty
        ? matched.cdnUrl
        : matched.githubUrl;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (state.downloadError != null) ...[
          Text(
            l10n.appUpdateDownloadFailed,
            style: TextStyle(color: t.danger, fontSize: 12, height: 1.35),
          ),
          const SizedBox(height: 8),
        ],
        BakaActionGroup(
          buttons: [
            if (matched.cdnUrl.isNotEmpty)
              BakaButton(
                label: l10n.appUpdateDownloadCdn,
                icon: LucideIcons.download,
                size: BakaButtonSize.sm,
                onPressed: () => onDownload(false),
              ),
            if (matched.githubUrl.isNotEmpty)
              BakaButton(
                label: l10n.appUpdateDownloadMirror,
                icon: LucideIcons.externalLink,
                intent: BakaButtonIntent.secondary,
                size: BakaButtonSize.sm,
                onPressed: () => onDownload(true),
              ),
          ],
        ),
        if (state.downloadError != null && fallbackUrl.isNotEmpty) ...[
          const SizedBox(height: 6),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => onOpenBrowserFallback(fallbackUrl),
              icon: const Icon(LucideIcons.globe, size: 13),
              label: Text(l10n.appUpdateOpenInBrowser),
              style: TextButton.styleFrom(
                foregroundColor: t.muted,
                padding: EdgeInsets.zero,
                minimumSize: const Size(0, 28),
              ),
            ),
          ),
        ],
      ],
    );
  }
}
