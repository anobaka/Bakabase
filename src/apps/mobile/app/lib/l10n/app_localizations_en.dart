// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'Bakabase';

  @override
  String get moreActions => 'More';

  @override
  String get usageDataTitle => 'Anonymous usage data';

  @override
  String get usageDataDescription =>
      'Help improve Bakabase by sharing feature usage, app versions and device types. This does not include server addresses, search text, resource titles, file paths or pairing credentials. Data is sent only when both this switch and the connected server allow it. Turning this off also discards unsent usage data.';

  @override
  String get connectTitle => 'Connect to Bakabase';

  @override
  String get connecting => 'Connecting…';

  @override
  String get onThisNetwork => 'On this network';

  @override
  String get discoveryHint =>
      'Searching… Make sure Bakabase is running with remote access enabled, and that this device is on the same network. On iOS, allow local network access when asked.';

  @override
  String get remembered => 'Remembered';

  @override
  String get rememberedEmpty => 'Servers you connect to are remembered here.';

  @override
  String get byAddress => 'By address';

  @override
  String get connect => 'Connect';

  @override
  String couldNotConnect(String url) {
    return 'Could not connect to $url';
  }

  @override
  String get remoteAccessDisabledHint =>
      'Remote access is turned off. Enable it in Bakabase on the host machine (Settings → Remote access).';

  @override
  String protocolTooNew(String version) {
    return 'Server speaks protocol v$version; this app is too old for it. Update the app.';
  }

  @override
  String protocolTooOld(String version) {
    return 'Server speaks protocol v$version; this app needs a newer server. Update Bakabase on the host.';
  }

  @override
  String get searchHint => 'Search resources';

  @override
  String get allLibraries => 'All';

  @override
  String get sortTooltip => 'Sort';

  @override
  String get sortAddDt => 'Recently added';

  @override
  String get sortPlayedAt => 'Recently played';

  @override
  String get sortFileModifyDt => 'File modified';

  @override
  String get sortFilename => 'Filename';

  @override
  String get sortLikeCount => 'Most liked';

  @override
  String get ascending => 'Ascending ↑';

  @override
  String get descending => 'Descending ↓';

  @override
  String get playHistoryTooltip => 'Play history';

  @override
  String get switchServerTooltip => 'Switch server';

  @override
  String get openWebUiTooltip => 'Open full web UI';

  @override
  String get playHere => 'Play here';

  @override
  String get builtInPlayer => 'Built-in player (mpv)';

  @override
  String get copyStreamLink => 'Copy stream link';

  @override
  String get streamLinkCopied => 'Stream link copied — paste it into a player';

  @override
  String couldNotOpenPlayer(String name) {
    return 'Could not open $name — is it installed?';
  }

  @override
  String get otherPlayer => 'Other player…';

  @override
  String readPages(int count) {
    return 'Read ($count pages)';
  }

  @override
  String get playSection => 'Play';

  @override
  String get otherFiles => 'Other files';

  @override
  String get noPlayableFiles =>
      'No playable files were found in this resource.';

  @override
  String get playHistory => 'Play history';

  @override
  String removedResource(int id) {
    return 'Resource #$id (removed)';
  }

  @override
  String get pairTitle => 'Pair this device';

  @override
  String get pairIntro =>
      'This server only serves devices it knows. Read the code from Bakabase on the server, or ask someone at a paired device to approve this one.';

  @override
  String get pairCodeLabel => '6-digit code';

  @override
  String get pairSubmit => 'Pair';

  @override
  String get pairAskInstead => 'Ask for approval instead';

  @override
  String get pairWaiting => 'Waiting for someone to approve this device…';

  @override
  String get pairCodeRejected =>
      'That code was wrong or has expired. Read a fresh one from the server.';

  @override
  String get pairRequestRejected =>
      'The request was turned down, or waited too long.';

  @override
  String get pairTooManyAttempts =>
      'The server is not taking more attempts from here for now. Try again in a few minutes.';

  @override
  String get pairUnreachable => 'The server stopped answering.';

  @override
  String get pairUnsupported => 'This server is too old to pair with.';

  @override
  String get pairDeviceNameLabel => 'Device name';

  @override
  String get denialUnauthenticated =>
      'This device is not paired with that server.';

  @override
  String get denialSignatureExpired =>
      'This phone\'s clock is off, so the server rejected the request. Fix the date and time, then try again.';

  @override
  String get denialDeviceRevoked =>
      'This device was unpaired from that server. Pair it again.';

  @override
  String get denialRunsOnUserMachine =>
      'That happens on the machine holding the files, so it cannot run from here.';

  @override
  String get denialPasswordRequired =>
      'This server is protected by an access password.';

  @override
  String get denialHostOnly => 'Pair this device to use this action.';

  @override
  String get cancel => 'Cancel';

  @override
  String get save => 'Save';

  @override
  String get retry => 'Try again';

  @override
  String get devicesTooltip => 'Devices';

  @override
  String get devicesTitle => 'Devices';

  @override
  String get devicesWaiting => 'Waiting to be let in';

  @override
  String get devicesPaired => 'Devices with access';

  @override
  String get devicesNone => 'No devices are paired with this server.';

  @override
  String get devicesUnknownAddress => 'Address unknown';

  @override
  String get devicesApprove => 'Approve';

  @override
  String get devicesReject => 'Reject';

  @override
  String get devicesThisDevice => 'This device';

  @override
  String get devicesNeverSeen => 'Has not connected yet';

  @override
  String get devicesSeenJustNow => 'Seen just now';

  @override
  String devicesSeenMinutesAgo(int minutes) {
    return 'Seen $minutes min ago';
  }

  @override
  String devicesSeenHoursAgo(int hours) {
    return 'Seen $hours h ago';
  }

  @override
  String devicesSeenDaysAgo(int days) {
    return 'Seen $days d ago';
  }

  @override
  String get deviceRenameTitle => 'Rename';

  @override
  String get deviceRevoke => 'Remove access';

  @override
  String deviceRevokeTitle(String name) {
    return 'Remove $name?';
  }

  @override
  String get deviceRevokeBody =>
      'That device will have to pair again before it can reach this server.';

  @override
  String get deviceRevokeSelfBody =>
      'This is the device you are using. Removing its access disconnects you from this server, and you will have to pair again to come back.';

  @override
  String get pairVoluntaryIntro =>
      'This server serves this device already. Pairing names it, lets you manage who else has access, and keeps working if the server is later closed to unknown devices.';

  @override
  String get pairCancel => 'Not now';

  @override
  String get notPairedTitle => 'This device is not paired';

  @override
  String get notPairedBody =>
      'Pair it to manage devices and keep access if this server stops serving unknown ones.';

  @override
  String get notPairedAction => 'Pair';

  @override
  String get forgetServer => 'Forget';

  @override
  String forgetServerTitle(String name) {
    return 'Forget $name?';
  }

  @override
  String get forgetServerBody =>
      'This removes the server from the list. If this device is paired with it, its key is deleted too and pairing again means a new code or approval.';

  @override
  String get forgetServerConfirm => 'Forget';

  @override
  String get tabOverview => 'Overview';

  @override
  String get tabResources => 'Resources';

  @override
  String get tabCollections => 'Collections';

  @override
  String get tabDevices => 'Devices';

  @override
  String get onboardingHeadline => 'Your Bakabase, pocket-sized';

  @override
  String get onboardingSubtitle =>
      'Stream videos, read comics, rate & organize your PC or NAS libraries on the couch — zero transcoding required.';

  @override
  String get onboardingConnectCta => 'Connect PC / NAS';

  @override
  String get onboardingExploreLater => 'Browse later';

  @override
  String get notConnectedTitle => 'No server connected';

  @override
  String get notConnectedSubtitle =>
      'Scan a pairing QR code from Bakabase or pick a server on your LAN to start browsing.';

  @override
  String get scanQrCode => 'Scan pairing QR';

  @override
  String get pasteQrLink => 'Paste pairing URI';

  @override
  String get qrInvalidPayload =>
      'That does not look like a Bakabase pairing QR code.';

  @override
  String get passwordUnlockTitle => 'Unlock server';

  @override
  String passwordUnlockSubtitle(String name) {
    return 'Enter the access password configured on $name, or pair this device to bypass password lock.';
  }

  @override
  String get passwordFieldLabel => 'Access password';

  @override
  String get passwordUnlockSubmit => 'Unlock';

  @override
  String get passwordIncorrect => 'Incorrect password. Try again.';

  @override
  String get passwordTooManyAttempts =>
      'Too many attempts. Wait a moment and try again.';

  @override
  String get pairInsteadAction => 'Pair this device instead';

  @override
  String get continueSectionTitle => 'Continue';

  @override
  String get savedSearchesTitle => 'Saved searches';

  @override
  String get librariesTitle => 'Libraries';

  @override
  String get seeAll => 'See all';

  @override
  String get notificationsTitle => 'Notifications';

  @override
  String get notificationsEmpty => 'All caught up — no notifications.';

  @override
  String get markAllRead => 'Mark all read';

  @override
  String get statsResources => 'Resources';

  @override
  String get statsCollections => 'Collections';

  @override
  String get statsAddedWeek => 'This week';

  @override
  String get filterTitle => 'Filters';

  @override
  String get filterReset => 'Reset';

  @override
  String get filterApply => 'Apply';

  @override
  String get filterLikedOnly => 'Liked only';

  @override
  String get filterUnplayedOnly => 'Unplayed only';

  @override
  String get filterMinRating => 'Minimum rating';

  @override
  String get filterAnyRating => 'Any';

  @override
  String get filterTags => 'Properties & tags';

  @override
  String get randomPickTooltip => 'Pick random';

  @override
  String get randomPickTitle => 'Random pick';

  @override
  String get randomPickEmpty => 'No playable resource was found.';

  @override
  String get randomPickOpen => 'Open resource';

  @override
  String get randomPickPlay => 'Play now';

  @override
  String get randomPickAnother => 'Pick another';

  @override
  String get emptyResourcesTitle => 'No matching resources';

  @override
  String get emptyResourcesSubtitle => 'Try clearing your search or filters.';

  @override
  String get clearFilters => 'Clear filters';

  @override
  String get densityCompact => 'Compact';

  @override
  String get densityStandard => 'Standard';

  @override
  String get densityComfortable => 'Comfortable';

  @override
  String get coverPickerTitle => 'Choose cover';

  @override
  String get coverUpdated => 'Cover updated';

  @override
  String get pinAction => 'Pin';

  @override
  String get unpinAction => 'Unpin';

  @override
  String get markUnplayedAction => 'Mark unplayed';

  @override
  String get ratingClear => 'Clear';

  @override
  String get translateAction => 'AI Translate';

  @override
  String get translatingLabel => 'Translating…';

  @override
  String get showOriginal => 'Show original';

  @override
  String get showTranslation => 'Show translation';

  @override
  String get introductionTitle => 'Introduction';

  @override
  String get readMore => 'Read more';

  @override
  String get showLess => 'Show less';

  @override
  String get propertiesTitle => 'Properties';

  @override
  String editPropertyTitle(String name) {
    return 'Edit $name';
  }

  @override
  String get hierarchyParent => 'Parent';

  @override
  String hierarchyChildren(int count) {
    return '$count child items';
  }

  @override
  String get sourceLinksTitle => 'Source links';

  @override
  String get chaptersTitle => 'Read';

  @override
  String get videosTitle => 'Videos';

  @override
  String get audiosTitle => 'Audio';

  @override
  String subtitlesBadge(int count) {
    return '$count sub';
  }

  @override
  String get rememberDefaultPlayer => 'Always use this player';

  @override
  String resumeFromLabel(String position) {
    return 'Resume $position';
  }

  @override
  String get readerModeLtr => 'L → R';

  @override
  String get readerModeRtl => 'R → L';

  @override
  String get readerModeWebtoon => 'Vertical';

  @override
  String get playerSpeed => 'Speed';

  @override
  String get playerSubtitles => 'Subtitles';

  @override
  String get playerSubtitlesOff => 'Off';

  @override
  String get playerAudioTrack => 'Audio track';

  @override
  String get playerErrorTitle => 'Playback failed';

  @override
  String get playerTryExternal => 'Open in external player';

  @override
  String get segmentPlaylists => 'Playlists';

  @override
  String get segmentCollections => 'Collections';

  @override
  String get segmentHistory => 'History';

  @override
  String get playlistsEmpty => 'No playlists yet.';

  @override
  String get createPlaylist => 'New playlist';

  @override
  String get playlistNameLabel => 'Playlist name';

  @override
  String playlistItemsCount(int count) {
    return '$count items';
  }

  @override
  String get collectionsEmpty => 'No collections yet.';

  @override
  String get collectionFilterAll => 'All';

  @override
  String get collectionFilterOwned => 'Owned';

  @override
  String get collectionFilterMissing => 'Missing';

  @override
  String collectionOwnedRatio(int owned, int total) {
    return '$owned/$total owned';
  }

  @override
  String get historyEmpty => 'Nothing played yet.';

  @override
  String get settingsSectionConnection => 'Connected server';

  @override
  String get settingsSectionPreferences => 'Preferences';

  @override
  String get settingsTheme => 'Appearance';

  @override
  String get themeDark => 'Dark';

  @override
  String get themeLight => 'Light';

  @override
  String get themeSystem => 'Auto';

  @override
  String get settingsGridDensity => 'Card density';

  @override
  String get settingsLanguage => 'Language';

  @override
  String get languageSystem => 'Auto';

  @override
  String get settingsDefaultPlayer => 'Default player';

  @override
  String get settingsLocalNodeTitle => 'Local library';

  @override
  String get settingsLocalNodeBadge => 'Offline ready';

  @override
  String get settingsLocalNodeDesc =>
      'Manage local files on this phone and sync with paired PC or NAS nodes.';

  @override
  String get disconnectAction => 'Disconnect';

  @override
  String get pairedBadge => 'Paired';

  @override
  String get unpairedBadge => 'LAN Guest';

  @override
  String get unrestrictedBadge => 'Unrestricted';

  @override
  String get nodeThisDevice => 'This device';

  @override
  String get nodeSwitchSheetTitle => 'Active library node';

  @override
  String get nodeLocalOfflineReady => 'On-device · Offline ready';

  @override
  String get nodeActiveBadge => 'Active';

  @override
  String get onboardingManageLocalCta => 'Manage local files';

  @override
  String get localNodeManagerTitle => 'Local library';

  @override
  String get localIdentitySection => 'Device node identity';

  @override
  String localJournalStatus(int revision, int catalog) {
    return 'Rev #$revision · Catalog #$catalog';
  }

  @override
  String get localImportFilesAction => 'Import files';

  @override
  String get localAddFolderAction => 'Add PathMark';

  @override
  String get localCreateLibrary => 'New library';

  @override
  String get localLibraryNameLabel => 'Library name';

  @override
  String get localPathMarksSection => 'PathMarks';

  @override
  String get localPathMarksEmpty =>
      'Add a local folder to automatically index videos, comics, and audio offline.';

  @override
  String get localPathInputLabel => 'Folder path';

  @override
  String get localPathMarkLayer => 'Discovery mode';

  @override
  String get localLayerChildren => 'By child items';

  @override
  String get localLayerFiles => 'All media files';

  @override
  String get localLayerSelf => 'Whole folder as 1 item';

  @override
  String get localLayerChildrenDesc =>
      'Each direct file or subfolder becomes a separate resource';

  @override
  String get localLayerFilesDesc =>
      'Recursively index every video, image, comic, and audio file';

  @override
  String get localLayerSelfDesc =>
      'Treat the selected folder itself as a single resource';

  @override
  String get localPickFolderTooltip => 'Choose folder';

  @override
  String get localScanNow => 'Scan';

  @override
  String localScanDone(int added, int updated) {
    return 'Added $added, updated $updated';
  }

  @override
  String get localCustomPropertiesSection => 'Custom properties';

  @override
  String get localCreateProperty => 'New property';

  @override
  String get localPropertyNameLabel => 'Property name';

  @override
  String get localPropertyTypeLabel => 'Property type';

  @override
  String get localPropertyOptionsHint =>
      'Options (comma-separated, e.g. Sci-Fi, Favorite)';

  @override
  String get localPropTypeTags => 'Tags';

  @override
  String get localPropTypeSingleChoice => 'Single choice';

  @override
  String get localPropTypeMultiChoice => 'Multiple choice';

  @override
  String get localPropTypeText => 'Text';

  @override
  String get localSaveSearchTooltip => 'Save search tab';

  @override
  String get localSavedSearchNameLabel => 'Tab name';

  @override
  String get localCreateCollection => 'New collection';

  @override
  String get localCollectionNameLabel => 'Collection name';

  @override
  String get localEmptyTitle => 'Your local library is empty';

  @override
  String get localEmptySubtitle =>
      'Import local videos, images, or comics, or add a PathMark to scan offline.';

  @override
  String get localManageAction => 'Manage local';

  @override
  String get localPhase3Hint =>
      'Share this device on LAN so PC or NAS can pair and manage it.';

  @override
  String get peerSharingTitle => 'LAN peer sharing';

  @override
  String get peerSharingToggleTitle => 'Allow server management';

  @override
  String get peerSharingToggleSubtitle =>
      'Run a foreground LAN service so PCs or NAS devices on your network can discover, pair, and browse this device.';

  @override
  String get peerSharingLiveBadge => 'SHARING';

  @override
  String get peerSharingStoppedBadge => 'OFF';

  @override
  String get peerSharingAddressesTitle => 'Reachable LAN addresses';

  @override
  String get peerSharingPairingCodeTitle => 'One-time pairing code';

  @override
  String get peerSharingRefreshCode => 'New code';

  @override
  String get peerSharingCopyLink => 'Copy pair link';

  @override
  String get peerSharingCopied => 'Copied to clipboard';

  @override
  String get peerSharingPendingTitle => 'Pending manager requests';

  @override
  String get peerSharingManagersTitle => 'Paired managers';

  @override
  String get peerSharingNoManagers =>
      'No paired PC or NAS yet. Start sharing and enter the 6-digit code on Bakabase Desktop or Web.';

  @override
  String get peerSyncPropsTitle => 'Sync custom properties';

  @override
  String get peerSyncPropsSubtitle =>
      'Pull tag & choice definitions from your connected server into this phone.';

  @override
  String get peerSyncPropsAction => 'Sync now';

  @override
  String peerSyncPropsDone(int added, int updated) {
    return 'Synced: +$added new, $updated updated';
  }

  @override
  String get peerSharingStartAction => 'Start sharing';

  @override
  String get peerSharingStopAction => 'Stop sharing';

  @override
  String get collabDownloadsTitle => 'Remote downloads';

  @override
  String get collabDownloadsSubtitle =>
      'Monitor server tasks, feed links, and enter extraction passwords.';

  @override
  String get collabFeedUrlTitle => 'Send link to server';

  @override
  String get collabFeedUrlHint => 'Paste webpage URL or magnet link…';

  @override
  String get collabFeedUrlSubmit => 'Send';

  @override
  String get collabFeedUrlSuccess => 'Sent to server acquisition queue';

  @override
  String get collabTabAcquisitions => 'Acquisitions';

  @override
  String get collabTabDownloads => 'Downloads';

  @override
  String get collabNeedsInputBadge => 'INPUT NEEDED';

  @override
  String get collabSubmitPasswordAction => 'Enter password';

  @override
  String get collabPasswordLabel => 'Extraction password or input';

  @override
  String get collabResumedToast => 'Resumed task on server';

  @override
  String get collabNoTasks => 'No active tasks on this server';

  @override
  String get collabArchiveToServer => 'Archive to server';

  @override
  String get collabArchivePickLibrary => 'Choose target media library';

  @override
  String get collabArchiveDefaultInbox => 'Default mobile inbox';

  @override
  String get collabArchiveUploading => 'Archiving…';

  @override
  String collabArchiveSuccess(int id) {
    return 'Archived to server as #$id';
  }

  @override
  String get collabOfflineCacheTitle => 'Offline catalog cache';

  @override
  String collabOfflineCacheSubtitle(int count, String server) {
    return '$count cached items from $server ready for offline browsing.';
  }

  @override
  String get collabOfflineCacheEmpty =>
      'Save your connected server\'s catalog to browse and search offline.';

  @override
  String get collabOfflineCacheSyncAction => 'Cache now';

  @override
  String get collabOfflineCacheBrowseAction => 'Browse offline';

  @override
  String collabOfflineCacheSynced(int count) {
    return 'Cached $count resources for offline browsing';
  }

  @override
  String collabOfflineBanner(String server) {
    return 'Offline cache · $server';
  }

  @override
  String get likeAction => 'Like';

  @override
  String get stopAction => 'Stop';

  @override
  String get platformOther => 'Other device';

  @override
  String get defaultMobileDeviceName => 'My Phone';

  @override
  String get appUpdateTitle => 'App updates';

  @override
  String appUpdateCurrentVersion(String version) {
    return 'Version v$version';
  }

  @override
  String appUpdateAvailableTitle(String version) {
    return 'Update available: v$version';
  }

  @override
  String get appUpdateAvailableSubtitle =>
      'Download the signed release package directly to update in place.';

  @override
  String get appUpdateUpToDate => 'You are on the latest version';

  @override
  String get appUpdateChecking => 'Checking for updates…';

  @override
  String get appUpdateCheckFailed =>
      'Could not check for updates. Verify your internet connection and retry.';

  @override
  String get appUpdateDownloadCdn => 'Fast download';

  @override
  String get appUpdateDownloadMirror => 'GitHub mirror';

  @override
  String get appUpdateCheckNow => 'Check now';

  @override
  String get appUpdateWhatsNew => 'What\'s new';

  @override
  String get appUpdateViewReleaseNotes => 'Release page';

  @override
  String get playerFullscreen => 'Fullscreen';

  @override
  String get playerExitFullscreen => 'Exit fullscreen';

  @override
  String get playerRotateScreen => 'Rotate screen';

  @override
  String get playerLockControls => 'Lock screen';

  @override
  String get playerUnlockControls => 'Tap to unlock';

  @override
  String get playerLockedHint => 'Touch controls locked';

  @override
  String get playerBrightness => 'Brightness';

  @override
  String get playerVolume => 'Volume';

  @override
  String playerBoostSpeed(String rate) {
    return '${rate}x speed boost';
  }

  @override
  String get playerBackgroundAudioBadge =>
      'Background playback & lock-screen controls active';

  @override
  String get localStoragePermissionTitle => 'Storage access required';

  @override
  String get localStoragePermissionBody =>
      'Grant All Files Access so Bakabase can scan local folders including CBZ/ZIP archives, videos, and subtitles.';

  @override
  String get localStoragePermissionAction => 'Grant access';

  @override
  String get localStoragePermissionGranted => 'Local storage access granted';

  @override
  String get localScanPermissionHint =>
      'No new items found. On Android 11+, grant All Files Access to scan shared storage folders.';

  @override
  String get addToPlaylistAction => 'Playlists';

  @override
  String get managePlaylistsTitle => 'Playlists & Collections';

  @override
  String get managePlaylistsEmpty => 'No playlists yet. Create one below.';

  @override
  String get createAndAddPlaylistAction => 'New playlist & add';

  @override
  String addedToPlaylistToast(String name) {
    return 'Added to \"$name\"';
  }

  @override
  String removedFromPlaylistToast(String name) {
    return 'Removed from \"$name\"';
  }

  @override
  String get manageCollectionsSection => 'Local collections';

  @override
  String addedToCollectionToast(String name) {
    return 'Added to collection \"$name\"';
  }

  @override
  String removedFromCollectionToast(String name) {
    return 'Removed from collection \"$name\"';
  }

  @override
  String get shareReceiveTitle => 'Send to remote acquisition';

  @override
  String get shareReceiveSubtitle =>
      'Detected a shared link. Submit it directly to your connected Bakabase server.';

  @override
  String get shareReceiveUrlLabel => 'Shared URL';

  @override
  String shareReceiveTargetServer(String server) {
    return 'Target server: $server';
  }

  @override
  String get shareReceiveSubmit => 'Send now';

  @override
  String get shareReceiveDisconnected =>
      'Not connected to a server yet. Connect to your PC/NAS and this shared link will pop up automatically.';

  @override
  String get shareReceiveConnectAction => 'Connect server';

  @override
  String get shareReceiveNoUrl =>
      'No valid URL was detected in the shared text. You can edit it below before submitting.';

  @override
  String get serverEndpointsTitle => 'Multi-address failover';

  @override
  String get serverEndpointsHint =>
      'Configure LAN and public/VPN addresses for the same server. Bakabase prefers LAN at home and automatically fails over when away.';

  @override
  String get serverEndpointsPrimary => 'Primary address';

  @override
  String serverEndpointsBackupCount(int count) {
    return '+$count fallback';
  }

  @override
  String get serverEndpointsAddLabel =>
      'Add fallback URL (e.g. https://home.example.com)';

  @override
  String get serverEndpointsAddAction => 'Add';

  @override
  String get serverEndpointsEmpty => 'No fallback addresses configured';

  @override
  String get serverEndpointsManageAction => 'Addresses';

  @override
  String get serverEndpointsSaved => 'Server addresses updated';

  @override
  String appUpdateDownloading(int percent) {
    return 'Downloading update… $percent%';
  }

  @override
  String get appUpdateDownloadFailed =>
      'Download failed. Retry or use the mirror.';

  @override
  String get appUpdateInstallNow => 'Install now';

  @override
  String get appUpdateNeedInstallPermission =>
      'Allow Bakabase to install updates in system settings, then return and tap Install now.';

  @override
  String get appUpdateOpenInstallSettings => 'Allow installs';

  @override
  String get appUpdateOpenInBrowser => 'Browser';

  @override
  String get readerDoublePage => 'Spread';

  @override
  String get readerSinglePage => 'Single';

  @override
  String get readerVolumeKeys => 'Volume-key paging';

  @override
  String get readerTapZonesHint =>
      'Tap sides to turn · Center for menu · Double-tap zoom';

  @override
  String get offlineMediaAction => 'Cache offline';

  @override
  String get offlineMediaCachedBadge => 'Cached offline';

  @override
  String offlineMediaDownloading(int done, int total) {
    return 'Caching $done/$total';
  }

  @override
  String get offlineMediaTitle => 'Offline media';

  @override
  String offlineMediaSubtitle(int count, String size) {
    return '$count works cached offline ($size) ready for airplane mode.';
  }

  @override
  String get offlineMediaEmpty =>
      'Tap \"Cache offline\" on any remote resource to download comics, videos, or audio to your phone.';

  @override
  String get offlineMediaManageAction => 'Offline media';

  @override
  String get offlineMediaOpenAction => 'Open offline';

  @override
  String get offlineMediaRemoveAction => 'Remove cache';

  @override
  String get offlineMediaRemovedToast => 'Offline cache removed';

  @override
  String get offlineMediaCompletedToast => 'Cached for offline playback';

  @override
  String offlineMediaPendingSync(int count) {
    return '$count offline progress entries pending sync';
  }

  @override
  String offlineMediaSyncedToast(int count) {
    return 'Synced $count offline progress updates';
  }

  @override
  String get sortPreferenceScore => 'Preference match';

  @override
  String get preferenceTriageTitle => 'Preference triage';

  @override
  String get preferenceTriageSubtitle =>
      'Review server recommendations and quickly sort likes & passes.';

  @override
  String get preferenceTriageStartAction => 'Start triage';

  @override
  String get preferenceLikeAction => 'Like';

  @override
  String get preferenceDislikeAction => 'Pass';

  @override
  String get preferenceWatchLaterAction => 'Later';

  @override
  String get preferenceUndoAction => 'Undo';

  @override
  String get preferenceSimilarTitle => 'Similar works';

  @override
  String preferenceMatchScore(int score) {
    return 'Match $score%';
  }

  @override
  String get preferenceTriageEmpty =>
      'No more recommended works to triage right now.';

  @override
  String get preferenceFeedbackSaved => 'Preference feedback recorded';

  @override
  String get preferenceFeedbackUndone => 'Last feedback undone';

  @override
  String selectionCountTitle(int count) {
    return '$count selected';
  }

  @override
  String get selectionSelectAll => 'Select all';

  @override
  String get bulkTagAction => 'Properties';

  @override
  String get bulkPlaylistAction => 'Playlist';

  @override
  String get bulkMarkPlayedAction => 'Played';

  @override
  String get bulkDeleteAction => 'Delete';

  @override
  String bulkUpdatedToast(int count) {
    return 'Updated $count resources';
  }

  @override
  String get deleteResourceTitle => 'Delete resource';

  @override
  String deleteResourcesTitle(int count) {
    return 'Delete $count resources';
  }

  @override
  String get deleteResourceConfirmBody =>
      'Remove the selected resource entries from the library.';

  @override
  String get deleteAlsoFilesOption => 'Also delete source files on disk';

  @override
  String get deletedResourceToast => 'Resource deleted';

  @override
  String get reEnhanceAction => 'Re-enhance';

  @override
  String get reEnhanceQueuedToast => 'Re-enhancement queued on server';

  @override
  String get peerSharingBackgroundBadge => 'Background active';

  @override
  String get peerSharingBackgroundHint =>
      'Android foreground service & Wi-Fi lock keep this phone reachable even when backgrounded.';

  @override
  String get federatedAllNodes => 'All nodes';

  @override
  String get federatedLocalBadge => 'Local';

  @override
  String get federatedToggleTooltip => 'Federated search across nodes';

  @override
  String get playerSleepTimer => 'Sleep timer';

  @override
  String get playerSleepOff => 'Timer off';

  @override
  String playerSleepMinutes(int minutes) {
    return 'In $minutes min';
  }

  @override
  String get playerSleepEndOfTrack => 'End of track';

  @override
  String playerSleepActiveBadge(String remaining) {
    return 'Stop in $remaining';
  }

  @override
  String get playerSleepStoppedToast => 'Sleep timer paused playback';

  @override
  String get playerRepeatOff => 'Sequential';

  @override
  String get playerRepeatAll => 'Repeat all';

  @override
  String get playerRepeatOne => 'Repeat one';

  @override
  String get playerRepeatShuffle => 'Shuffle';

  @override
  String get playerQueueTitle => 'Playback queue';

  @override
  String get playerPipTooltip => 'Picture-in-Picture';

  @override
  String get playerPipUnsupported =>
      'Picture-in-Picture is not supported on this device';

  @override
  String get privacySectionTitle => 'Privacy & security';

  @override
  String get privacyLockTitle => 'App privacy lock';

  @override
  String get privacyLockSubtitle =>
      'Require a PIN or system biometrics when opening or resuming the app.';

  @override
  String get privacyLockSetPinTitle => 'Set 4-digit PIN';

  @override
  String get privacyLockConfirmPinTitle => 'Confirm your PIN';

  @override
  String get privacyLockEnterPinTitle => 'Enter PIN to unlock Bakabase';

  @override
  String get privacyLockPinMismatch => 'PINs do not match, please try again';

  @override
  String get privacyLockPinInvalid => 'Incorrect PIN, please try again';

  @override
  String get privacyLockEnabledToast => 'App privacy lock enabled';

  @override
  String get privacyLockDisabledToast => 'App privacy lock disabled';

  @override
  String get privacyLockChangePin => 'Change PIN';

  @override
  String get privacyLockBiometricTitle =>
      'Unlock with system biometrics / credential';

  @override
  String get privacyLockBiometricSubtitle =>
      'Use fingerprint, face, or device lock screen to unlock quickly.';

  @override
  String get privacyLockBiometricAction => 'Device unlock';

  @override
  String get privacyLockCurtainTitle => 'Background privacy curtain';

  @override
  String get privacyLockCurtainSubtitle =>
      'Hide library content in the app switcher and block screenshots.';

  @override
  String get privacyLockSubtitleLocked =>
      'Locked to protect your library privacy';

  @override
  String get savedSearchSaveAction => 'Save view';

  @override
  String get savedSearchSaveTitle => 'Save search view';

  @override
  String get savedSearchNameLabel => 'View name';

  @override
  String get savedSearchRenameTitle => 'Rename view';

  @override
  String get savedSearchColorTitle => 'View badge color';

  @override
  String get savedSearchDeleteAction => 'Delete view';

  @override
  String get savedSearchSavedToast => 'Search view saved';

  @override
  String get savedSearchDeletedToast => 'Search view deleted';

  @override
  String get playlistManageAction => 'Manage items';

  @override
  String get playlistRenameAction => 'Rename playlist';

  @override
  String get playlistEmptyItems => 'No items in this playlist yet.';

  @override
  String get playlistItemRemovedToast => 'Removed from playlist';

  @override
  String get playlistPlayFromHere => 'Play from here';

  @override
  String get collectionCreateAction => 'New collection';

  @override
  String get collectionEditTitle => 'Edit collection';

  @override
  String get collectionNameLabel => 'Collection name';

  @override
  String get collectionDescLabel => 'Description (optional)';

  @override
  String get collectionDeleteAction => 'Delete collection';

  @override
  String collectionDeleteConfirm(String name) {
    return 'Delete collection \"$name\"? Media files will not be deleted.';
  }

  @override
  String get collectionManageAction => 'Collections';

  @override
  String get collectionMemberRemovedToast => 'Removed from collection';

  @override
  String get collectionMemberIgnored => 'Ignored';

  @override
  String get collectionToggleIgnore => 'Toggle ignored';

  @override
  String get serverSyncTitle => 'Library sync';

  @override
  String get serverSyncNowAction => 'Sync now';

  @override
  String get serverSyncForceAction => 'Force full rescan';

  @override
  String get serverSyncStatusIdle => 'All path rules are synced';

  @override
  String serverSyncStatusBusy(int pending, int syncing, int failed) {
    return 'Pending $pending · Syncing $syncing · Failed $failed';
  }

  @override
  String get serverSyncTriggeredToast => 'Remote library sync triggered';

  @override
  String get serverStorageTitle => 'Server storage usage';

  @override
  String get serverStorageAction => 'Storage';

  @override
  String serverStorageTotal(String size, int files) {
    return '$size total · $files files';
  }

  @override
  String get serverStorageRefresh => 'Rescan';

  @override
  String get bulkUploadAction => 'Archive';

  @override
  String get bulkUploadProgressTitle => 'Uploading to server';

  @override
  String bulkUploadProgressBody(int done, int total) {
    return 'Processed $done / $total items';
  }

  @override
  String bulkUploadDoneToast(int succeeded, int failed) {
    return 'Archive upload complete: $succeeded succeeded, $failed failed';
  }
}
