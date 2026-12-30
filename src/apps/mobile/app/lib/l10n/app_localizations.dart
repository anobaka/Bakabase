import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_zh.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations? of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations);
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('zh'),
  ];

  /// No description provided for @appTitle.
  ///
  /// In en, this message translates to:
  /// **'Bakabase'**
  String get appTitle;

  /// No description provided for @moreActions.
  ///
  /// In en, this message translates to:
  /// **'More'**
  String get moreActions;

  /// No description provided for @usageDataTitle.
  ///
  /// In en, this message translates to:
  /// **'Anonymous usage data'**
  String get usageDataTitle;

  /// No description provided for @usageDataDescription.
  ///
  /// In en, this message translates to:
  /// **'Help improve Bakabase by sharing feature usage, app versions and device types. This does not include server addresses, search text, resource titles, file paths or pairing credentials. Data is sent only when both this switch and the connected server allow it. Turning this off also discards unsent usage data.'**
  String get usageDataDescription;

  /// No description provided for @connectTitle.
  ///
  /// In en, this message translates to:
  /// **'Connect to Bakabase'**
  String get connectTitle;

  /// No description provided for @connecting.
  ///
  /// In en, this message translates to:
  /// **'Connecting…'**
  String get connecting;

  /// No description provided for @onThisNetwork.
  ///
  /// In en, this message translates to:
  /// **'On this network'**
  String get onThisNetwork;

  /// No description provided for @discoveryHint.
  ///
  /// In en, this message translates to:
  /// **'Searching… Make sure Bakabase is running with remote access enabled, and that this device is on the same network. On iOS, allow local network access when asked.'**
  String get discoveryHint;

  /// No description provided for @remembered.
  ///
  /// In en, this message translates to:
  /// **'Remembered'**
  String get remembered;

  /// No description provided for @rememberedEmpty.
  ///
  /// In en, this message translates to:
  /// **'Servers you connect to are remembered here.'**
  String get rememberedEmpty;

  /// No description provided for @byAddress.
  ///
  /// In en, this message translates to:
  /// **'By address'**
  String get byAddress;

  /// No description provided for @connect.
  ///
  /// In en, this message translates to:
  /// **'Connect'**
  String get connect;

  /// No description provided for @couldNotConnect.
  ///
  /// In en, this message translates to:
  /// **'Could not connect to {url}'**
  String couldNotConnect(String url);

  /// No description provided for @remoteAccessDisabledHint.
  ///
  /// In en, this message translates to:
  /// **'Remote access is turned off. Enable it in Bakabase on the host machine (Settings → Remote access).'**
  String get remoteAccessDisabledHint;

  /// No description provided for @protocolTooNew.
  ///
  /// In en, this message translates to:
  /// **'Server speaks protocol v{version}; this app is too old for it. Update the app.'**
  String protocolTooNew(String version);

  /// No description provided for @protocolTooOld.
  ///
  /// In en, this message translates to:
  /// **'Server speaks protocol v{version}; this app needs a newer server. Update Bakabase on the host.'**
  String protocolTooOld(String version);

  /// No description provided for @searchHint.
  ///
  /// In en, this message translates to:
  /// **'Search resources'**
  String get searchHint;

  /// No description provided for @allLibraries.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get allLibraries;

  /// No description provided for @sortTooltip.
  ///
  /// In en, this message translates to:
  /// **'Sort'**
  String get sortTooltip;

  /// No description provided for @sortAddDt.
  ///
  /// In en, this message translates to:
  /// **'Recently added'**
  String get sortAddDt;

  /// No description provided for @sortPlayedAt.
  ///
  /// In en, this message translates to:
  /// **'Recently played'**
  String get sortPlayedAt;

  /// No description provided for @sortFileModifyDt.
  ///
  /// In en, this message translates to:
  /// **'File modified'**
  String get sortFileModifyDt;

  /// No description provided for @sortFilename.
  ///
  /// In en, this message translates to:
  /// **'Filename'**
  String get sortFilename;

  /// No description provided for @sortLikeCount.
  ///
  /// In en, this message translates to:
  /// **'Most liked'**
  String get sortLikeCount;

  /// No description provided for @ascending.
  ///
  /// In en, this message translates to:
  /// **'Ascending ↑'**
  String get ascending;

  /// No description provided for @descending.
  ///
  /// In en, this message translates to:
  /// **'Descending ↓'**
  String get descending;

  /// No description provided for @playHistoryTooltip.
  ///
  /// In en, this message translates to:
  /// **'Play history'**
  String get playHistoryTooltip;

  /// No description provided for @switchServerTooltip.
  ///
  /// In en, this message translates to:
  /// **'Switch server'**
  String get switchServerTooltip;

  /// No description provided for @openWebUiTooltip.
  ///
  /// In en, this message translates to:
  /// **'Open full web UI'**
  String get openWebUiTooltip;

  /// No description provided for @playHere.
  ///
  /// In en, this message translates to:
  /// **'Play here'**
  String get playHere;

  /// No description provided for @builtInPlayer.
  ///
  /// In en, this message translates to:
  /// **'Built-in player (mpv)'**
  String get builtInPlayer;

  /// No description provided for @copyStreamLink.
  ///
  /// In en, this message translates to:
  /// **'Copy stream link'**
  String get copyStreamLink;

  /// No description provided for @streamLinkCopied.
  ///
  /// In en, this message translates to:
  /// **'Stream link copied — paste it into a player'**
  String get streamLinkCopied;

  /// No description provided for @couldNotOpenPlayer.
  ///
  /// In en, this message translates to:
  /// **'Could not open {name} — is it installed?'**
  String couldNotOpenPlayer(String name);

  /// No description provided for @otherPlayer.
  ///
  /// In en, this message translates to:
  /// **'Other player…'**
  String get otherPlayer;

  /// No description provided for @readPages.
  ///
  /// In en, this message translates to:
  /// **'Read ({count} pages)'**
  String readPages(int count);

  /// No description provided for @playSection.
  ///
  /// In en, this message translates to:
  /// **'Play'**
  String get playSection;

  /// No description provided for @otherFiles.
  ///
  /// In en, this message translates to:
  /// **'Other files'**
  String get otherFiles;

  /// No description provided for @noPlayableFiles.
  ///
  /// In en, this message translates to:
  /// **'No playable files were found in this resource.'**
  String get noPlayableFiles;

  /// No description provided for @playHistory.
  ///
  /// In en, this message translates to:
  /// **'Play history'**
  String get playHistory;

  /// No description provided for @removedResource.
  ///
  /// In en, this message translates to:
  /// **'Resource #{id} (removed)'**
  String removedResource(int id);

  /// No description provided for @pairTitle.
  ///
  /// In en, this message translates to:
  /// **'Pair this device'**
  String get pairTitle;

  /// No description provided for @pairIntro.
  ///
  /// In en, this message translates to:
  /// **'This server only serves devices it knows. Read the code from Bakabase on the server, or ask someone at a paired device to approve this one.'**
  String get pairIntro;

  /// No description provided for @pairCodeLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit code'**
  String get pairCodeLabel;

  /// No description provided for @pairSubmit.
  ///
  /// In en, this message translates to:
  /// **'Pair'**
  String get pairSubmit;

  /// No description provided for @pairAskInstead.
  ///
  /// In en, this message translates to:
  /// **'Ask for approval instead'**
  String get pairAskInstead;

  /// No description provided for @pairWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting for someone to approve this device…'**
  String get pairWaiting;

  /// No description provided for @pairCodeRejected.
  ///
  /// In en, this message translates to:
  /// **'That code was wrong or has expired. Read a fresh one from the server.'**
  String get pairCodeRejected;

  /// No description provided for @pairRequestRejected.
  ///
  /// In en, this message translates to:
  /// **'The request was turned down, or waited too long.'**
  String get pairRequestRejected;

  /// No description provided for @pairTooManyAttempts.
  ///
  /// In en, this message translates to:
  /// **'The server is not taking more attempts from here for now. Try again in a few minutes.'**
  String get pairTooManyAttempts;

  /// No description provided for @pairUnreachable.
  ///
  /// In en, this message translates to:
  /// **'The server stopped answering.'**
  String get pairUnreachable;

  /// No description provided for @pairUnsupported.
  ///
  /// In en, this message translates to:
  /// **'This server is too old to pair with.'**
  String get pairUnsupported;

  /// No description provided for @pairDeviceNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Device name'**
  String get pairDeviceNameLabel;

  /// No description provided for @denialUnauthenticated.
  ///
  /// In en, this message translates to:
  /// **'This device is not paired with that server.'**
  String get denialUnauthenticated;

  /// No description provided for @denialSignatureExpired.
  ///
  /// In en, this message translates to:
  /// **'This phone\'s clock is off, so the server rejected the request. Fix the date and time, then try again.'**
  String get denialSignatureExpired;

  /// No description provided for @denialDeviceRevoked.
  ///
  /// In en, this message translates to:
  /// **'This device was unpaired from that server. Pair it again.'**
  String get denialDeviceRevoked;

  /// No description provided for @denialRunsOnUserMachine.
  ///
  /// In en, this message translates to:
  /// **'That happens on the machine holding the files, so it cannot run from here.'**
  String get denialRunsOnUserMachine;

  /// No description provided for @denialPasswordRequired.
  ///
  /// In en, this message translates to:
  /// **'This server is protected by an access password.'**
  String get denialPasswordRequired;

  /// No description provided for @denialHostOnly.
  ///
  /// In en, this message translates to:
  /// **'Pair this device to use this action.'**
  String get denialHostOnly;

  /// No description provided for @cancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get cancel;

  /// No description provided for @save.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get save;

  /// No description provided for @retry.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get retry;

  /// No description provided for @devicesTooltip.
  ///
  /// In en, this message translates to:
  /// **'Devices'**
  String get devicesTooltip;

  /// No description provided for @devicesTitle.
  ///
  /// In en, this message translates to:
  /// **'Devices'**
  String get devicesTitle;

  /// No description provided for @devicesWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting to be let in'**
  String get devicesWaiting;

  /// No description provided for @devicesPaired.
  ///
  /// In en, this message translates to:
  /// **'Devices with access'**
  String get devicesPaired;

  /// No description provided for @devicesNone.
  ///
  /// In en, this message translates to:
  /// **'No devices are paired with this server.'**
  String get devicesNone;

  /// No description provided for @devicesUnknownAddress.
  ///
  /// In en, this message translates to:
  /// **'Address unknown'**
  String get devicesUnknownAddress;

  /// No description provided for @devicesApprove.
  ///
  /// In en, this message translates to:
  /// **'Approve'**
  String get devicesApprove;

  /// No description provided for @devicesReject.
  ///
  /// In en, this message translates to:
  /// **'Reject'**
  String get devicesReject;

  /// No description provided for @devicesThisDevice.
  ///
  /// In en, this message translates to:
  /// **'This device'**
  String get devicesThisDevice;

  /// No description provided for @devicesNeverSeen.
  ///
  /// In en, this message translates to:
  /// **'Has not connected yet'**
  String get devicesNeverSeen;

  /// No description provided for @devicesSeenJustNow.
  ///
  /// In en, this message translates to:
  /// **'Seen just now'**
  String get devicesSeenJustNow;

  /// No description provided for @devicesSeenMinutesAgo.
  ///
  /// In en, this message translates to:
  /// **'Seen {minutes} min ago'**
  String devicesSeenMinutesAgo(int minutes);

  /// No description provided for @devicesSeenHoursAgo.
  ///
  /// In en, this message translates to:
  /// **'Seen {hours} h ago'**
  String devicesSeenHoursAgo(int hours);

  /// No description provided for @devicesSeenDaysAgo.
  ///
  /// In en, this message translates to:
  /// **'Seen {days} d ago'**
  String devicesSeenDaysAgo(int days);

  /// No description provided for @deviceRenameTitle.
  ///
  /// In en, this message translates to:
  /// **'Rename'**
  String get deviceRenameTitle;

  /// No description provided for @deviceRevoke.
  ///
  /// In en, this message translates to:
  /// **'Remove access'**
  String get deviceRevoke;

  /// No description provided for @deviceRevokeTitle.
  ///
  /// In en, this message translates to:
  /// **'Remove {name}?'**
  String deviceRevokeTitle(String name);

  /// No description provided for @deviceRevokeBody.
  ///
  /// In en, this message translates to:
  /// **'That device will have to pair again before it can reach this server.'**
  String get deviceRevokeBody;

  /// No description provided for @deviceRevokeSelfBody.
  ///
  /// In en, this message translates to:
  /// **'This is the device you are using. Removing its access disconnects you from this server, and you will have to pair again to come back.'**
  String get deviceRevokeSelfBody;

  /// No description provided for @pairVoluntaryIntro.
  ///
  /// In en, this message translates to:
  /// **'This server serves this device already. Pairing names it, lets you manage who else has access, and keeps working if the server is later closed to unknown devices.'**
  String get pairVoluntaryIntro;

  /// No description provided for @pairCancel.
  ///
  /// In en, this message translates to:
  /// **'Not now'**
  String get pairCancel;

  /// No description provided for @notPairedTitle.
  ///
  /// In en, this message translates to:
  /// **'This device is not paired'**
  String get notPairedTitle;

  /// No description provided for @notPairedBody.
  ///
  /// In en, this message translates to:
  /// **'Pair it to manage devices and keep access if this server stops serving unknown ones.'**
  String get notPairedBody;

  /// No description provided for @notPairedAction.
  ///
  /// In en, this message translates to:
  /// **'Pair'**
  String get notPairedAction;

  /// No description provided for @forgetServer.
  ///
  /// In en, this message translates to:
  /// **'Forget'**
  String get forgetServer;

  /// No description provided for @forgetServerTitle.
  ///
  /// In en, this message translates to:
  /// **'Forget {name}?'**
  String forgetServerTitle(String name);

  /// No description provided for @forgetServerBody.
  ///
  /// In en, this message translates to:
  /// **'This removes the server from the list. If this device is paired with it, its key is deleted too and pairing again means a new code or approval.'**
  String get forgetServerBody;

  /// No description provided for @forgetServerConfirm.
  ///
  /// In en, this message translates to:
  /// **'Forget'**
  String get forgetServerConfirm;

  /// No description provided for @tabOverview.
  ///
  /// In en, this message translates to:
  /// **'Overview'**
  String get tabOverview;

  /// No description provided for @tabResources.
  ///
  /// In en, this message translates to:
  /// **'Resources'**
  String get tabResources;

  /// No description provided for @tabCollections.
  ///
  /// In en, this message translates to:
  /// **'Collections'**
  String get tabCollections;

  /// No description provided for @tabDevices.
  ///
  /// In en, this message translates to:
  /// **'Devices'**
  String get tabDevices;

  /// No description provided for @onboardingHeadline.
  ///
  /// In en, this message translates to:
  /// **'Your Bakabase, pocket-sized'**
  String get onboardingHeadline;

  /// No description provided for @onboardingSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Stream videos, read comics, rate & organize your PC or NAS libraries on the couch — zero transcoding required.'**
  String get onboardingSubtitle;

  /// No description provided for @onboardingConnectCta.
  ///
  /// In en, this message translates to:
  /// **'Connect PC / NAS'**
  String get onboardingConnectCta;

  /// No description provided for @onboardingExploreLater.
  ///
  /// In en, this message translates to:
  /// **'Browse later'**
  String get onboardingExploreLater;

  /// No description provided for @notConnectedTitle.
  ///
  /// In en, this message translates to:
  /// **'No server connected'**
  String get notConnectedTitle;

  /// No description provided for @notConnectedSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Scan a pairing QR code from Bakabase or pick a server on your LAN to start browsing.'**
  String get notConnectedSubtitle;

  /// No description provided for @scanQrCode.
  ///
  /// In en, this message translates to:
  /// **'Scan pairing QR'**
  String get scanQrCode;

  /// No description provided for @pasteQrLink.
  ///
  /// In en, this message translates to:
  /// **'Paste pairing URI'**
  String get pasteQrLink;

  /// No description provided for @qrInvalidPayload.
  ///
  /// In en, this message translates to:
  /// **'That does not look like a Bakabase pairing QR code.'**
  String get qrInvalidPayload;

  /// No description provided for @passwordUnlockTitle.
  ///
  /// In en, this message translates to:
  /// **'Unlock server'**
  String get passwordUnlockTitle;

  /// No description provided for @passwordUnlockSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Enter the access password configured on {name}, or pair this device to bypass password lock.'**
  String passwordUnlockSubtitle(String name);

  /// No description provided for @passwordFieldLabel.
  ///
  /// In en, this message translates to:
  /// **'Access password'**
  String get passwordFieldLabel;

  /// No description provided for @passwordUnlockSubmit.
  ///
  /// In en, this message translates to:
  /// **'Unlock'**
  String get passwordUnlockSubmit;

  /// No description provided for @passwordIncorrect.
  ///
  /// In en, this message translates to:
  /// **'Incorrect password. Try again.'**
  String get passwordIncorrect;

  /// No description provided for @passwordTooManyAttempts.
  ///
  /// In en, this message translates to:
  /// **'Too many attempts. Wait a moment and try again.'**
  String get passwordTooManyAttempts;

  /// No description provided for @pairInsteadAction.
  ///
  /// In en, this message translates to:
  /// **'Pair this device instead'**
  String get pairInsteadAction;

  /// No description provided for @continueSectionTitle.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get continueSectionTitle;

  /// No description provided for @savedSearchesTitle.
  ///
  /// In en, this message translates to:
  /// **'Saved searches'**
  String get savedSearchesTitle;

  /// No description provided for @librariesTitle.
  ///
  /// In en, this message translates to:
  /// **'Libraries'**
  String get librariesTitle;

  /// No description provided for @seeAll.
  ///
  /// In en, this message translates to:
  /// **'See all'**
  String get seeAll;

  /// No description provided for @notificationsTitle.
  ///
  /// In en, this message translates to:
  /// **'Notifications'**
  String get notificationsTitle;

  /// No description provided for @notificationsEmpty.
  ///
  /// In en, this message translates to:
  /// **'All caught up — no notifications.'**
  String get notificationsEmpty;

  /// No description provided for @markAllRead.
  ///
  /// In en, this message translates to:
  /// **'Mark all read'**
  String get markAllRead;

  /// No description provided for @statsResources.
  ///
  /// In en, this message translates to:
  /// **'Resources'**
  String get statsResources;

  /// No description provided for @statsCollections.
  ///
  /// In en, this message translates to:
  /// **'Collections'**
  String get statsCollections;

  /// No description provided for @statsAddedWeek.
  ///
  /// In en, this message translates to:
  /// **'This week'**
  String get statsAddedWeek;

  /// No description provided for @filterTitle.
  ///
  /// In en, this message translates to:
  /// **'Filters'**
  String get filterTitle;

  /// No description provided for @filterReset.
  ///
  /// In en, this message translates to:
  /// **'Reset'**
  String get filterReset;

  /// No description provided for @filterApply.
  ///
  /// In en, this message translates to:
  /// **'Apply'**
  String get filterApply;

  /// No description provided for @filterLikedOnly.
  ///
  /// In en, this message translates to:
  /// **'Liked only'**
  String get filterLikedOnly;

  /// No description provided for @filterUnplayedOnly.
  ///
  /// In en, this message translates to:
  /// **'Unplayed only'**
  String get filterUnplayedOnly;

  /// No description provided for @filterMinRating.
  ///
  /// In en, this message translates to:
  /// **'Minimum rating'**
  String get filterMinRating;

  /// No description provided for @filterAnyRating.
  ///
  /// In en, this message translates to:
  /// **'Any'**
  String get filterAnyRating;

  /// No description provided for @filterTags.
  ///
  /// In en, this message translates to:
  /// **'Properties & tags'**
  String get filterTags;

  /// No description provided for @randomPickTooltip.
  ///
  /// In en, this message translates to:
  /// **'Pick random'**
  String get randomPickTooltip;

  /// No description provided for @randomPickTitle.
  ///
  /// In en, this message translates to:
  /// **'Random pick'**
  String get randomPickTitle;

  /// No description provided for @randomPickEmpty.
  ///
  /// In en, this message translates to:
  /// **'No playable resource was found.'**
  String get randomPickEmpty;

  /// No description provided for @randomPickOpen.
  ///
  /// In en, this message translates to:
  /// **'Open resource'**
  String get randomPickOpen;

  /// No description provided for @randomPickPlay.
  ///
  /// In en, this message translates to:
  /// **'Play now'**
  String get randomPickPlay;

  /// No description provided for @randomPickAnother.
  ///
  /// In en, this message translates to:
  /// **'Pick another'**
  String get randomPickAnother;

  /// No description provided for @emptyResourcesTitle.
  ///
  /// In en, this message translates to:
  /// **'No matching resources'**
  String get emptyResourcesTitle;

  /// No description provided for @emptyResourcesSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Try clearing your search or filters.'**
  String get emptyResourcesSubtitle;

  /// No description provided for @clearFilters.
  ///
  /// In en, this message translates to:
  /// **'Clear filters'**
  String get clearFilters;

  /// No description provided for @densityCompact.
  ///
  /// In en, this message translates to:
  /// **'Compact'**
  String get densityCompact;

  /// No description provided for @densityStandard.
  ///
  /// In en, this message translates to:
  /// **'Standard'**
  String get densityStandard;

  /// No description provided for @densityComfortable.
  ///
  /// In en, this message translates to:
  /// **'Comfortable'**
  String get densityComfortable;

  /// No description provided for @coverPickerTitle.
  ///
  /// In en, this message translates to:
  /// **'Choose cover'**
  String get coverPickerTitle;

  /// No description provided for @coverUpdated.
  ///
  /// In en, this message translates to:
  /// **'Cover updated'**
  String get coverUpdated;

  /// No description provided for @pinAction.
  ///
  /// In en, this message translates to:
  /// **'Pin'**
  String get pinAction;

  /// No description provided for @unpinAction.
  ///
  /// In en, this message translates to:
  /// **'Unpin'**
  String get unpinAction;

  /// No description provided for @markUnplayedAction.
  ///
  /// In en, this message translates to:
  /// **'Mark unplayed'**
  String get markUnplayedAction;

  /// No description provided for @ratingClear.
  ///
  /// In en, this message translates to:
  /// **'Clear'**
  String get ratingClear;

  /// No description provided for @translateAction.
  ///
  /// In en, this message translates to:
  /// **'AI Translate'**
  String get translateAction;

  /// No description provided for @translatingLabel.
  ///
  /// In en, this message translates to:
  /// **'Translating…'**
  String get translatingLabel;

  /// No description provided for @showOriginal.
  ///
  /// In en, this message translates to:
  /// **'Show original'**
  String get showOriginal;

  /// No description provided for @showTranslation.
  ///
  /// In en, this message translates to:
  /// **'Show translation'**
  String get showTranslation;

  /// No description provided for @introductionTitle.
  ///
  /// In en, this message translates to:
  /// **'Introduction'**
  String get introductionTitle;

  /// No description provided for @readMore.
  ///
  /// In en, this message translates to:
  /// **'Read more'**
  String get readMore;

  /// No description provided for @showLess.
  ///
  /// In en, this message translates to:
  /// **'Show less'**
  String get showLess;

  /// No description provided for @propertiesTitle.
  ///
  /// In en, this message translates to:
  /// **'Properties'**
  String get propertiesTitle;

  /// No description provided for @editPropertyTitle.
  ///
  /// In en, this message translates to:
  /// **'Edit {name}'**
  String editPropertyTitle(String name);

  /// No description provided for @hierarchyParent.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get hierarchyParent;

  /// No description provided for @hierarchyChildren.
  ///
  /// In en, this message translates to:
  /// **'{count} child items'**
  String hierarchyChildren(int count);

  /// No description provided for @sourceLinksTitle.
  ///
  /// In en, this message translates to:
  /// **'Source links'**
  String get sourceLinksTitle;

  /// No description provided for @chaptersTitle.
  ///
  /// In en, this message translates to:
  /// **'Read'**
  String get chaptersTitle;

  /// No description provided for @videosTitle.
  ///
  /// In en, this message translates to:
  /// **'Videos'**
  String get videosTitle;

  /// No description provided for @audiosTitle.
  ///
  /// In en, this message translates to:
  /// **'Audio'**
  String get audiosTitle;

  /// No description provided for @subtitlesBadge.
  ///
  /// In en, this message translates to:
  /// **'{count} sub'**
  String subtitlesBadge(int count);

  /// No description provided for @rememberDefaultPlayer.
  ///
  /// In en, this message translates to:
  /// **'Always use this player'**
  String get rememberDefaultPlayer;

  /// No description provided for @resumeFromLabel.
  ///
  /// In en, this message translates to:
  /// **'Resume {position}'**
  String resumeFromLabel(String position);

  /// No description provided for @readerModeLtr.
  ///
  /// In en, this message translates to:
  /// **'L → R'**
  String get readerModeLtr;

  /// No description provided for @readerModeRtl.
  ///
  /// In en, this message translates to:
  /// **'R → L'**
  String get readerModeRtl;

  /// No description provided for @readerModeWebtoon.
  ///
  /// In en, this message translates to:
  /// **'Vertical'**
  String get readerModeWebtoon;

  /// No description provided for @playerSpeed.
  ///
  /// In en, this message translates to:
  /// **'Speed'**
  String get playerSpeed;

  /// No description provided for @playerSubtitles.
  ///
  /// In en, this message translates to:
  /// **'Subtitles'**
  String get playerSubtitles;

  /// No description provided for @playerSubtitlesOff.
  ///
  /// In en, this message translates to:
  /// **'Off'**
  String get playerSubtitlesOff;

  /// No description provided for @playerAudioTrack.
  ///
  /// In en, this message translates to:
  /// **'Audio track'**
  String get playerAudioTrack;

  /// No description provided for @playerErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Playback failed'**
  String get playerErrorTitle;

  /// No description provided for @playerTryExternal.
  ///
  /// In en, this message translates to:
  /// **'Open in external player'**
  String get playerTryExternal;

  /// No description provided for @segmentPlaylists.
  ///
  /// In en, this message translates to:
  /// **'Playlists'**
  String get segmentPlaylists;

  /// No description provided for @segmentCollections.
  ///
  /// In en, this message translates to:
  /// **'Collections'**
  String get segmentCollections;

  /// No description provided for @segmentHistory.
  ///
  /// In en, this message translates to:
  /// **'History'**
  String get segmentHistory;

  /// No description provided for @playlistsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No playlists yet.'**
  String get playlistsEmpty;

  /// No description provided for @createPlaylist.
  ///
  /// In en, this message translates to:
  /// **'New playlist'**
  String get createPlaylist;

  /// No description provided for @playlistNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Playlist name'**
  String get playlistNameLabel;

  /// No description provided for @playlistItemsCount.
  ///
  /// In en, this message translates to:
  /// **'{count} items'**
  String playlistItemsCount(int count);

  /// No description provided for @collectionsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No collections yet.'**
  String get collectionsEmpty;

  /// No description provided for @collectionFilterAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get collectionFilterAll;

  /// No description provided for @collectionFilterOwned.
  ///
  /// In en, this message translates to:
  /// **'Owned'**
  String get collectionFilterOwned;

  /// No description provided for @collectionFilterMissing.
  ///
  /// In en, this message translates to:
  /// **'Missing'**
  String get collectionFilterMissing;

  /// No description provided for @collectionOwnedRatio.
  ///
  /// In en, this message translates to:
  /// **'{owned}/{total} owned'**
  String collectionOwnedRatio(int owned, int total);

  /// No description provided for @historyEmpty.
  ///
  /// In en, this message translates to:
  /// **'Nothing played yet.'**
  String get historyEmpty;

  /// No description provided for @settingsSectionConnection.
  ///
  /// In en, this message translates to:
  /// **'Connected server'**
  String get settingsSectionConnection;

  /// No description provided for @settingsSectionPreferences.
  ///
  /// In en, this message translates to:
  /// **'Preferences'**
  String get settingsSectionPreferences;

  /// No description provided for @settingsTheme.
  ///
  /// In en, this message translates to:
  /// **'Appearance'**
  String get settingsTheme;

  /// No description provided for @themeDark.
  ///
  /// In en, this message translates to:
  /// **'Dark'**
  String get themeDark;

  /// No description provided for @themeLight.
  ///
  /// In en, this message translates to:
  /// **'Light'**
  String get themeLight;

  /// No description provided for @themeSystem.
  ///
  /// In en, this message translates to:
  /// **'Auto'**
  String get themeSystem;

  /// No description provided for @settingsGridDensity.
  ///
  /// In en, this message translates to:
  /// **'Card density'**
  String get settingsGridDensity;

  /// No description provided for @settingsLanguage.
  ///
  /// In en, this message translates to:
  /// **'Language'**
  String get settingsLanguage;

  /// No description provided for @languageSystem.
  ///
  /// In en, this message translates to:
  /// **'Auto'**
  String get languageSystem;

  /// No description provided for @settingsDefaultPlayer.
  ///
  /// In en, this message translates to:
  /// **'Default player'**
  String get settingsDefaultPlayer;

  /// No description provided for @settingsLocalNodeTitle.
  ///
  /// In en, this message translates to:
  /// **'Local library'**
  String get settingsLocalNodeTitle;

  /// No description provided for @settingsLocalNodeBadge.
  ///
  /// In en, this message translates to:
  /// **'Offline ready'**
  String get settingsLocalNodeBadge;

  /// No description provided for @settingsLocalNodeDesc.
  ///
  /// In en, this message translates to:
  /// **'Manage local files on this phone and sync with paired PC or NAS nodes.'**
  String get settingsLocalNodeDesc;

  /// No description provided for @disconnectAction.
  ///
  /// In en, this message translates to:
  /// **'Disconnect'**
  String get disconnectAction;

  /// No description provided for @pairedBadge.
  ///
  /// In en, this message translates to:
  /// **'Paired'**
  String get pairedBadge;

  /// No description provided for @unpairedBadge.
  ///
  /// In en, this message translates to:
  /// **'LAN Guest'**
  String get unpairedBadge;

  /// No description provided for @unrestrictedBadge.
  ///
  /// In en, this message translates to:
  /// **'Unrestricted'**
  String get unrestrictedBadge;

  /// No description provided for @nodeThisDevice.
  ///
  /// In en, this message translates to:
  /// **'This device'**
  String get nodeThisDevice;

  /// No description provided for @nodeSwitchSheetTitle.
  ///
  /// In en, this message translates to:
  /// **'Active library node'**
  String get nodeSwitchSheetTitle;

  /// No description provided for @nodeLocalOfflineReady.
  ///
  /// In en, this message translates to:
  /// **'On-device · Offline ready'**
  String get nodeLocalOfflineReady;

  /// No description provided for @nodeActiveBadge.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get nodeActiveBadge;

  /// No description provided for @onboardingManageLocalCta.
  ///
  /// In en, this message translates to:
  /// **'Manage local files'**
  String get onboardingManageLocalCta;

  /// No description provided for @localNodeManagerTitle.
  ///
  /// In en, this message translates to:
  /// **'Local library'**
  String get localNodeManagerTitle;

  /// No description provided for @localIdentitySection.
  ///
  /// In en, this message translates to:
  /// **'Device node identity'**
  String get localIdentitySection;

  /// No description provided for @localJournalStatus.
  ///
  /// In en, this message translates to:
  /// **'Rev #{revision} · Catalog #{catalog}'**
  String localJournalStatus(int revision, int catalog);

  /// No description provided for @localImportFilesAction.
  ///
  /// In en, this message translates to:
  /// **'Import files'**
  String get localImportFilesAction;

  /// No description provided for @localAddFolderAction.
  ///
  /// In en, this message translates to:
  /// **'Add PathMark'**
  String get localAddFolderAction;

  /// No description provided for @localCreateLibrary.
  ///
  /// In en, this message translates to:
  /// **'New library'**
  String get localCreateLibrary;

  /// No description provided for @localLibraryNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Library name'**
  String get localLibraryNameLabel;

  /// No description provided for @localPathMarksSection.
  ///
  /// In en, this message translates to:
  /// **'PathMarks'**
  String get localPathMarksSection;

  /// No description provided for @localPathMarksEmpty.
  ///
  /// In en, this message translates to:
  /// **'Add a local folder to automatically index videos, comics, and audio offline.'**
  String get localPathMarksEmpty;

  /// No description provided for @localPathInputLabel.
  ///
  /// In en, this message translates to:
  /// **'Folder path'**
  String get localPathInputLabel;

  /// No description provided for @localPathMarkLayer.
  ///
  /// In en, this message translates to:
  /// **'Discovery mode'**
  String get localPathMarkLayer;

  /// No description provided for @localLayerChildren.
  ///
  /// In en, this message translates to:
  /// **'By child items'**
  String get localLayerChildren;

  /// No description provided for @localLayerFiles.
  ///
  /// In en, this message translates to:
  /// **'All media files'**
  String get localLayerFiles;

  /// No description provided for @localLayerSelf.
  ///
  /// In en, this message translates to:
  /// **'Whole folder as 1 item'**
  String get localLayerSelf;

  /// No description provided for @localLayerChildrenDesc.
  ///
  /// In en, this message translates to:
  /// **'Each direct file or subfolder becomes a separate resource'**
  String get localLayerChildrenDesc;

  /// No description provided for @localLayerFilesDesc.
  ///
  /// In en, this message translates to:
  /// **'Recursively index every video, image, comic, and audio file'**
  String get localLayerFilesDesc;

  /// No description provided for @localLayerSelfDesc.
  ///
  /// In en, this message translates to:
  /// **'Treat the selected folder itself as a single resource'**
  String get localLayerSelfDesc;

  /// No description provided for @localPickFolderTooltip.
  ///
  /// In en, this message translates to:
  /// **'Choose folder'**
  String get localPickFolderTooltip;

  /// No description provided for @localScanNow.
  ///
  /// In en, this message translates to:
  /// **'Scan'**
  String get localScanNow;

  /// No description provided for @localScanDone.
  ///
  /// In en, this message translates to:
  /// **'Added {added}, updated {updated}'**
  String localScanDone(int added, int updated);

  /// No description provided for @localCustomPropertiesSection.
  ///
  /// In en, this message translates to:
  /// **'Custom properties'**
  String get localCustomPropertiesSection;

  /// No description provided for @localCreateProperty.
  ///
  /// In en, this message translates to:
  /// **'New property'**
  String get localCreateProperty;

  /// No description provided for @localPropertyNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Property name'**
  String get localPropertyNameLabel;

  /// No description provided for @localPropertyTypeLabel.
  ///
  /// In en, this message translates to:
  /// **'Property type'**
  String get localPropertyTypeLabel;

  /// No description provided for @localPropertyOptionsHint.
  ///
  /// In en, this message translates to:
  /// **'Options (comma-separated, e.g. Sci-Fi, Favorite)'**
  String get localPropertyOptionsHint;

  /// No description provided for @localPropTypeTags.
  ///
  /// In en, this message translates to:
  /// **'Tags'**
  String get localPropTypeTags;

  /// No description provided for @localPropTypeSingleChoice.
  ///
  /// In en, this message translates to:
  /// **'Single choice'**
  String get localPropTypeSingleChoice;

  /// No description provided for @localPropTypeMultiChoice.
  ///
  /// In en, this message translates to:
  /// **'Multiple choice'**
  String get localPropTypeMultiChoice;

  /// No description provided for @localPropTypeText.
  ///
  /// In en, this message translates to:
  /// **'Text'**
  String get localPropTypeText;

  /// No description provided for @localSaveSearchTooltip.
  ///
  /// In en, this message translates to:
  /// **'Save search tab'**
  String get localSaveSearchTooltip;

  /// No description provided for @localSavedSearchNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Tab name'**
  String get localSavedSearchNameLabel;

  /// No description provided for @localCreateCollection.
  ///
  /// In en, this message translates to:
  /// **'New collection'**
  String get localCreateCollection;

  /// No description provided for @localCollectionNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Collection name'**
  String get localCollectionNameLabel;

  /// No description provided for @localEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Your local library is empty'**
  String get localEmptyTitle;

  /// No description provided for @localEmptySubtitle.
  ///
  /// In en, this message translates to:
  /// **'Import local videos, images, or comics, or add a PathMark to scan offline.'**
  String get localEmptySubtitle;

  /// No description provided for @localManageAction.
  ///
  /// In en, this message translates to:
  /// **'Manage local'**
  String get localManageAction;

  /// No description provided for @localPhase3Hint.
  ///
  /// In en, this message translates to:
  /// **'Share this device on LAN so PC or NAS can pair and manage it.'**
  String get localPhase3Hint;

  /// No description provided for @peerSharingTitle.
  ///
  /// In en, this message translates to:
  /// **'LAN peer sharing'**
  String get peerSharingTitle;

  /// No description provided for @peerSharingToggleTitle.
  ///
  /// In en, this message translates to:
  /// **'Allow server management'**
  String get peerSharingToggleTitle;

  /// No description provided for @peerSharingToggleSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Run a foreground LAN service so PCs or NAS devices on your network can discover, pair, and browse this device.'**
  String get peerSharingToggleSubtitle;

  /// No description provided for @peerSharingLiveBadge.
  ///
  /// In en, this message translates to:
  /// **'SHARING'**
  String get peerSharingLiveBadge;

  /// No description provided for @peerSharingStoppedBadge.
  ///
  /// In en, this message translates to:
  /// **'OFF'**
  String get peerSharingStoppedBadge;

  /// No description provided for @peerSharingAddressesTitle.
  ///
  /// In en, this message translates to:
  /// **'Reachable LAN addresses'**
  String get peerSharingAddressesTitle;

  /// No description provided for @peerSharingPairingCodeTitle.
  ///
  /// In en, this message translates to:
  /// **'One-time pairing code'**
  String get peerSharingPairingCodeTitle;

  /// No description provided for @peerSharingRefreshCode.
  ///
  /// In en, this message translates to:
  /// **'New code'**
  String get peerSharingRefreshCode;

  /// No description provided for @peerSharingCopyLink.
  ///
  /// In en, this message translates to:
  /// **'Copy pair link'**
  String get peerSharingCopyLink;

  /// No description provided for @peerSharingCopied.
  ///
  /// In en, this message translates to:
  /// **'Copied to clipboard'**
  String get peerSharingCopied;

  /// No description provided for @peerSharingPendingTitle.
  ///
  /// In en, this message translates to:
  /// **'Pending manager requests'**
  String get peerSharingPendingTitle;

  /// No description provided for @peerSharingManagersTitle.
  ///
  /// In en, this message translates to:
  /// **'Paired managers'**
  String get peerSharingManagersTitle;

  /// No description provided for @peerSharingNoManagers.
  ///
  /// In en, this message translates to:
  /// **'No paired PC or NAS yet. Start sharing and enter the 6-digit code on Bakabase Desktop or Web.'**
  String get peerSharingNoManagers;

  /// No description provided for @peerSyncPropsTitle.
  ///
  /// In en, this message translates to:
  /// **'Sync custom properties'**
  String get peerSyncPropsTitle;

  /// No description provided for @peerSyncPropsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Pull tag & choice definitions from your connected server into this phone.'**
  String get peerSyncPropsSubtitle;

  /// No description provided for @peerSyncPropsAction.
  ///
  /// In en, this message translates to:
  /// **'Sync now'**
  String get peerSyncPropsAction;

  /// No description provided for @peerSyncPropsDone.
  ///
  /// In en, this message translates to:
  /// **'Synced: +{added} new, {updated} updated'**
  String peerSyncPropsDone(int added, int updated);

  /// No description provided for @peerSharingStartAction.
  ///
  /// In en, this message translates to:
  /// **'Start sharing'**
  String get peerSharingStartAction;

  /// No description provided for @peerSharingStopAction.
  ///
  /// In en, this message translates to:
  /// **'Stop sharing'**
  String get peerSharingStopAction;

  /// No description provided for @collabDownloadsTitle.
  ///
  /// In en, this message translates to:
  /// **'Remote downloads'**
  String get collabDownloadsTitle;

  /// No description provided for @collabDownloadsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Monitor server tasks, feed links, and enter extraction passwords.'**
  String get collabDownloadsSubtitle;

  /// No description provided for @collabFeedUrlTitle.
  ///
  /// In en, this message translates to:
  /// **'Send link to server'**
  String get collabFeedUrlTitle;

  /// No description provided for @collabFeedUrlHint.
  ///
  /// In en, this message translates to:
  /// **'Paste webpage URL or magnet link…'**
  String get collabFeedUrlHint;

  /// No description provided for @collabFeedUrlSubmit.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get collabFeedUrlSubmit;

  /// No description provided for @collabFeedUrlSuccess.
  ///
  /// In en, this message translates to:
  /// **'Sent to server acquisition queue'**
  String get collabFeedUrlSuccess;

  /// No description provided for @collabTabAcquisitions.
  ///
  /// In en, this message translates to:
  /// **'Acquisitions'**
  String get collabTabAcquisitions;

  /// No description provided for @collabTabDownloads.
  ///
  /// In en, this message translates to:
  /// **'Downloads'**
  String get collabTabDownloads;

  /// No description provided for @collabNeedsInputBadge.
  ///
  /// In en, this message translates to:
  /// **'INPUT NEEDED'**
  String get collabNeedsInputBadge;

  /// No description provided for @collabSubmitPasswordAction.
  ///
  /// In en, this message translates to:
  /// **'Enter password'**
  String get collabSubmitPasswordAction;

  /// No description provided for @collabPasswordLabel.
  ///
  /// In en, this message translates to:
  /// **'Extraction password or input'**
  String get collabPasswordLabel;

  /// No description provided for @collabResumedToast.
  ///
  /// In en, this message translates to:
  /// **'Resumed task on server'**
  String get collabResumedToast;

  /// No description provided for @collabNoTasks.
  ///
  /// In en, this message translates to:
  /// **'No active tasks on this server'**
  String get collabNoTasks;

  /// No description provided for @collabArchiveToServer.
  ///
  /// In en, this message translates to:
  /// **'Archive to server'**
  String get collabArchiveToServer;

  /// No description provided for @collabArchivePickLibrary.
  ///
  /// In en, this message translates to:
  /// **'Choose target media library'**
  String get collabArchivePickLibrary;

  /// No description provided for @collabArchiveDefaultInbox.
  ///
  /// In en, this message translates to:
  /// **'Default mobile inbox'**
  String get collabArchiveDefaultInbox;

  /// No description provided for @collabArchiveUploading.
  ///
  /// In en, this message translates to:
  /// **'Archiving…'**
  String get collabArchiveUploading;

  /// No description provided for @collabArchiveSuccess.
  ///
  /// In en, this message translates to:
  /// **'Archived to server as #{id}'**
  String collabArchiveSuccess(int id);

  /// No description provided for @collabOfflineCacheTitle.
  ///
  /// In en, this message translates to:
  /// **'Offline catalog cache'**
  String get collabOfflineCacheTitle;

  /// No description provided for @collabOfflineCacheSubtitle.
  ///
  /// In en, this message translates to:
  /// **'{count} cached items from {server} ready for offline browsing.'**
  String collabOfflineCacheSubtitle(int count, String server);

  /// No description provided for @collabOfflineCacheEmpty.
  ///
  /// In en, this message translates to:
  /// **'Save your connected server\'s catalog to browse and search offline.'**
  String get collabOfflineCacheEmpty;

  /// No description provided for @collabOfflineCacheSyncAction.
  ///
  /// In en, this message translates to:
  /// **'Cache now'**
  String get collabOfflineCacheSyncAction;

  /// No description provided for @collabOfflineCacheBrowseAction.
  ///
  /// In en, this message translates to:
  /// **'Browse offline'**
  String get collabOfflineCacheBrowseAction;

  /// No description provided for @collabOfflineCacheSynced.
  ///
  /// In en, this message translates to:
  /// **'Cached {count} resources for offline browsing'**
  String collabOfflineCacheSynced(int count);

  /// No description provided for @collabOfflineBanner.
  ///
  /// In en, this message translates to:
  /// **'Offline cache · {server}'**
  String collabOfflineBanner(String server);

  /// No description provided for @likeAction.
  ///
  /// In en, this message translates to:
  /// **'Like'**
  String get likeAction;

  /// No description provided for @stopAction.
  ///
  /// In en, this message translates to:
  /// **'Stop'**
  String get stopAction;

  /// No description provided for @platformOther.
  ///
  /// In en, this message translates to:
  /// **'Other device'**
  String get platformOther;

  /// No description provided for @defaultMobileDeviceName.
  ///
  /// In en, this message translates to:
  /// **'My Phone'**
  String get defaultMobileDeviceName;

  /// No description provided for @appUpdateTitle.
  ///
  /// In en, this message translates to:
  /// **'App updates'**
  String get appUpdateTitle;

  /// No description provided for @appUpdateCurrentVersion.
  ///
  /// In en, this message translates to:
  /// **'Version v{version}'**
  String appUpdateCurrentVersion(String version);

  /// No description provided for @appUpdateAvailableTitle.
  ///
  /// In en, this message translates to:
  /// **'Update available: v{version}'**
  String appUpdateAvailableTitle(String version);

  /// No description provided for @appUpdateAvailableSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Download the signed release package directly to update in place.'**
  String get appUpdateAvailableSubtitle;

  /// No description provided for @appUpdateUpToDate.
  ///
  /// In en, this message translates to:
  /// **'You are on the latest version'**
  String get appUpdateUpToDate;

  /// No description provided for @appUpdateChecking.
  ///
  /// In en, this message translates to:
  /// **'Checking for updates…'**
  String get appUpdateChecking;

  /// No description provided for @appUpdateCheckFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not check for updates. Verify your internet connection and retry.'**
  String get appUpdateCheckFailed;

  /// No description provided for @appUpdateDownloadCdn.
  ///
  /// In en, this message translates to:
  /// **'Fast download'**
  String get appUpdateDownloadCdn;

  /// No description provided for @appUpdateDownloadMirror.
  ///
  /// In en, this message translates to:
  /// **'GitHub mirror'**
  String get appUpdateDownloadMirror;

  /// No description provided for @appUpdateCheckNow.
  ///
  /// In en, this message translates to:
  /// **'Check now'**
  String get appUpdateCheckNow;

  /// No description provided for @appUpdateWhatsNew.
  ///
  /// In en, this message translates to:
  /// **'What\'s new'**
  String get appUpdateWhatsNew;

  /// No description provided for @appUpdateViewReleaseNotes.
  ///
  /// In en, this message translates to:
  /// **'Release page'**
  String get appUpdateViewReleaseNotes;

  /// No description provided for @playerFullscreen.
  ///
  /// In en, this message translates to:
  /// **'Fullscreen'**
  String get playerFullscreen;

  /// No description provided for @playerExitFullscreen.
  ///
  /// In en, this message translates to:
  /// **'Exit fullscreen'**
  String get playerExitFullscreen;

  /// No description provided for @playerRotateScreen.
  ///
  /// In en, this message translates to:
  /// **'Rotate screen'**
  String get playerRotateScreen;

  /// No description provided for @playerLockControls.
  ///
  /// In en, this message translates to:
  /// **'Lock screen'**
  String get playerLockControls;

  /// No description provided for @playerUnlockControls.
  ///
  /// In en, this message translates to:
  /// **'Tap to unlock'**
  String get playerUnlockControls;

  /// No description provided for @playerLockedHint.
  ///
  /// In en, this message translates to:
  /// **'Touch controls locked'**
  String get playerLockedHint;

  /// No description provided for @playerBrightness.
  ///
  /// In en, this message translates to:
  /// **'Brightness'**
  String get playerBrightness;

  /// No description provided for @playerVolume.
  ///
  /// In en, this message translates to:
  /// **'Volume'**
  String get playerVolume;

  /// No description provided for @playerBoostSpeed.
  ///
  /// In en, this message translates to:
  /// **'{rate}x speed boost'**
  String playerBoostSpeed(String rate);

  /// No description provided for @playerBackgroundAudioBadge.
  ///
  /// In en, this message translates to:
  /// **'Background playback & lock-screen controls active'**
  String get playerBackgroundAudioBadge;

  /// No description provided for @localStoragePermissionTitle.
  ///
  /// In en, this message translates to:
  /// **'Storage access required'**
  String get localStoragePermissionTitle;

  /// No description provided for @localStoragePermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Grant All Files Access so Bakabase can scan local folders including CBZ/ZIP archives, videos, and subtitles.'**
  String get localStoragePermissionBody;

  /// No description provided for @localStoragePermissionAction.
  ///
  /// In en, this message translates to:
  /// **'Grant access'**
  String get localStoragePermissionAction;

  /// No description provided for @localStoragePermissionGranted.
  ///
  /// In en, this message translates to:
  /// **'Local storage access granted'**
  String get localStoragePermissionGranted;

  /// No description provided for @localScanPermissionHint.
  ///
  /// In en, this message translates to:
  /// **'No new items found. On Android 11+, grant All Files Access to scan shared storage folders.'**
  String get localScanPermissionHint;

  /// No description provided for @addToPlaylistAction.
  ///
  /// In en, this message translates to:
  /// **'Playlists'**
  String get addToPlaylistAction;

  /// No description provided for @managePlaylistsTitle.
  ///
  /// In en, this message translates to:
  /// **'Playlists & Collections'**
  String get managePlaylistsTitle;

  /// No description provided for @managePlaylistsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No playlists yet. Create one below.'**
  String get managePlaylistsEmpty;

  /// No description provided for @createAndAddPlaylistAction.
  ///
  /// In en, this message translates to:
  /// **'New playlist & add'**
  String get createAndAddPlaylistAction;

  /// No description provided for @addedToPlaylistToast.
  ///
  /// In en, this message translates to:
  /// **'Added to \"{name}\"'**
  String addedToPlaylistToast(String name);

  /// No description provided for @removedFromPlaylistToast.
  ///
  /// In en, this message translates to:
  /// **'Removed from \"{name}\"'**
  String removedFromPlaylistToast(String name);

  /// No description provided for @manageCollectionsSection.
  ///
  /// In en, this message translates to:
  /// **'Local collections'**
  String get manageCollectionsSection;

  /// No description provided for @addedToCollectionToast.
  ///
  /// In en, this message translates to:
  /// **'Added to collection \"{name}\"'**
  String addedToCollectionToast(String name);

  /// No description provided for @removedFromCollectionToast.
  ///
  /// In en, this message translates to:
  /// **'Removed from collection \"{name}\"'**
  String removedFromCollectionToast(String name);

  /// No description provided for @shareReceiveTitle.
  ///
  /// In en, this message translates to:
  /// **'Send to remote acquisition'**
  String get shareReceiveTitle;

  /// No description provided for @shareReceiveSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Detected a shared link. Submit it directly to your connected Bakabase server.'**
  String get shareReceiveSubtitle;

  /// No description provided for @shareReceiveUrlLabel.
  ///
  /// In en, this message translates to:
  /// **'Shared URL'**
  String get shareReceiveUrlLabel;

  /// No description provided for @shareReceiveTargetServer.
  ///
  /// In en, this message translates to:
  /// **'Target server: {server}'**
  String shareReceiveTargetServer(String server);

  /// No description provided for @shareReceiveSubmit.
  ///
  /// In en, this message translates to:
  /// **'Send now'**
  String get shareReceiveSubmit;

  /// No description provided for @shareReceiveDisconnected.
  ///
  /// In en, this message translates to:
  /// **'Not connected to a server yet. Connect to your PC/NAS and this shared link will pop up automatically.'**
  String get shareReceiveDisconnected;

  /// No description provided for @shareReceiveConnectAction.
  ///
  /// In en, this message translates to:
  /// **'Connect server'**
  String get shareReceiveConnectAction;

  /// No description provided for @shareReceiveNoUrl.
  ///
  /// In en, this message translates to:
  /// **'No valid URL was detected in the shared text. You can edit it below before submitting.'**
  String get shareReceiveNoUrl;

  /// No description provided for @serverEndpointsTitle.
  ///
  /// In en, this message translates to:
  /// **'Multi-address failover'**
  String get serverEndpointsTitle;

  /// No description provided for @serverEndpointsHint.
  ///
  /// In en, this message translates to:
  /// **'Configure LAN and public/VPN addresses for the same server. Bakabase prefers LAN at home and automatically fails over when away.'**
  String get serverEndpointsHint;

  /// No description provided for @serverEndpointsPrimary.
  ///
  /// In en, this message translates to:
  /// **'Primary address'**
  String get serverEndpointsPrimary;

  /// No description provided for @serverEndpointsBackupCount.
  ///
  /// In en, this message translates to:
  /// **'+{count} fallback'**
  String serverEndpointsBackupCount(int count);

  /// No description provided for @serverEndpointsAddLabel.
  ///
  /// In en, this message translates to:
  /// **'Add fallback URL (e.g. https://home.example.com)'**
  String get serverEndpointsAddLabel;

  /// No description provided for @serverEndpointsAddAction.
  ///
  /// In en, this message translates to:
  /// **'Add'**
  String get serverEndpointsAddAction;

  /// No description provided for @serverEndpointsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No fallback addresses configured'**
  String get serverEndpointsEmpty;

  /// No description provided for @serverEndpointsManageAction.
  ///
  /// In en, this message translates to:
  /// **'Addresses'**
  String get serverEndpointsManageAction;

  /// No description provided for @serverEndpointsSaved.
  ///
  /// In en, this message translates to:
  /// **'Server addresses updated'**
  String get serverEndpointsSaved;

  /// No description provided for @appUpdateDownloading.
  ///
  /// In en, this message translates to:
  /// **'Downloading update… {percent}%'**
  String appUpdateDownloading(int percent);

  /// No description provided for @appUpdateDownloadFailed.
  ///
  /// In en, this message translates to:
  /// **'Download failed. Retry or use the mirror.'**
  String get appUpdateDownloadFailed;

  /// No description provided for @appUpdateInstallNow.
  ///
  /// In en, this message translates to:
  /// **'Install now'**
  String get appUpdateInstallNow;

  /// No description provided for @appUpdateNeedInstallPermission.
  ///
  /// In en, this message translates to:
  /// **'Allow Bakabase to install updates in system settings, then return and tap Install now.'**
  String get appUpdateNeedInstallPermission;

  /// No description provided for @appUpdateOpenInstallSettings.
  ///
  /// In en, this message translates to:
  /// **'Allow installs'**
  String get appUpdateOpenInstallSettings;

  /// No description provided for @appUpdateOpenInBrowser.
  ///
  /// In en, this message translates to:
  /// **'Browser'**
  String get appUpdateOpenInBrowser;

  /// No description provided for @readerDoublePage.
  ///
  /// In en, this message translates to:
  /// **'Spread'**
  String get readerDoublePage;

  /// No description provided for @readerSinglePage.
  ///
  /// In en, this message translates to:
  /// **'Single'**
  String get readerSinglePage;

  /// No description provided for @readerVolumeKeys.
  ///
  /// In en, this message translates to:
  /// **'Volume-key paging'**
  String get readerVolumeKeys;

  /// No description provided for @readerTapZonesHint.
  ///
  /// In en, this message translates to:
  /// **'Tap sides to turn · Center for menu · Double-tap zoom'**
  String get readerTapZonesHint;

  /// No description provided for @offlineMediaAction.
  ///
  /// In en, this message translates to:
  /// **'Cache offline'**
  String get offlineMediaAction;

  /// No description provided for @offlineMediaCachedBadge.
  ///
  /// In en, this message translates to:
  /// **'Cached offline'**
  String get offlineMediaCachedBadge;

  /// No description provided for @offlineMediaDownloading.
  ///
  /// In en, this message translates to:
  /// **'Caching {done}/{total}'**
  String offlineMediaDownloading(int done, int total);

  /// No description provided for @offlineMediaTitle.
  ///
  /// In en, this message translates to:
  /// **'Offline media'**
  String get offlineMediaTitle;

  /// No description provided for @offlineMediaSubtitle.
  ///
  /// In en, this message translates to:
  /// **'{count} works cached offline ({size}) ready for airplane mode.'**
  String offlineMediaSubtitle(int count, String size);

  /// No description provided for @offlineMediaEmpty.
  ///
  /// In en, this message translates to:
  /// **'Tap \"Cache offline\" on any remote resource to download comics, videos, or audio to your phone.'**
  String get offlineMediaEmpty;

  /// No description provided for @offlineMediaManageAction.
  ///
  /// In en, this message translates to:
  /// **'Offline media'**
  String get offlineMediaManageAction;

  /// No description provided for @offlineMediaOpenAction.
  ///
  /// In en, this message translates to:
  /// **'Open offline'**
  String get offlineMediaOpenAction;

  /// No description provided for @offlineMediaRemoveAction.
  ///
  /// In en, this message translates to:
  /// **'Remove cache'**
  String get offlineMediaRemoveAction;

  /// No description provided for @offlineMediaRemovedToast.
  ///
  /// In en, this message translates to:
  /// **'Offline cache removed'**
  String get offlineMediaRemovedToast;

  /// No description provided for @offlineMediaCompletedToast.
  ///
  /// In en, this message translates to:
  /// **'Cached for offline playback'**
  String get offlineMediaCompletedToast;

  /// No description provided for @offlineMediaPendingSync.
  ///
  /// In en, this message translates to:
  /// **'{count} offline progress entries pending sync'**
  String offlineMediaPendingSync(int count);

  /// No description provided for @offlineMediaSyncedToast.
  ///
  /// In en, this message translates to:
  /// **'Synced {count} offline progress updates'**
  String offlineMediaSyncedToast(int count);

  /// No description provided for @sortPreferenceScore.
  ///
  /// In en, this message translates to:
  /// **'Preference match'**
  String get sortPreferenceScore;

  /// No description provided for @preferenceTriageTitle.
  ///
  /// In en, this message translates to:
  /// **'Preference triage'**
  String get preferenceTriageTitle;

  /// No description provided for @preferenceTriageSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Review server recommendations and quickly sort likes & passes.'**
  String get preferenceTriageSubtitle;

  /// No description provided for @preferenceTriageStartAction.
  ///
  /// In en, this message translates to:
  /// **'Start triage'**
  String get preferenceTriageStartAction;

  /// No description provided for @preferenceLikeAction.
  ///
  /// In en, this message translates to:
  /// **'Like'**
  String get preferenceLikeAction;

  /// No description provided for @preferenceDislikeAction.
  ///
  /// In en, this message translates to:
  /// **'Pass'**
  String get preferenceDislikeAction;

  /// No description provided for @preferenceWatchLaterAction.
  ///
  /// In en, this message translates to:
  /// **'Later'**
  String get preferenceWatchLaterAction;

  /// No description provided for @preferenceUndoAction.
  ///
  /// In en, this message translates to:
  /// **'Undo'**
  String get preferenceUndoAction;

  /// No description provided for @preferenceSimilarTitle.
  ///
  /// In en, this message translates to:
  /// **'Similar works'**
  String get preferenceSimilarTitle;

  /// No description provided for @preferenceMatchScore.
  ///
  /// In en, this message translates to:
  /// **'Match {score}%'**
  String preferenceMatchScore(int score);

  /// No description provided for @preferenceTriageEmpty.
  ///
  /// In en, this message translates to:
  /// **'No more recommended works to triage right now.'**
  String get preferenceTriageEmpty;

  /// No description provided for @preferenceFeedbackSaved.
  ///
  /// In en, this message translates to:
  /// **'Preference feedback recorded'**
  String get preferenceFeedbackSaved;

  /// No description provided for @preferenceFeedbackUndone.
  ///
  /// In en, this message translates to:
  /// **'Last feedback undone'**
  String get preferenceFeedbackUndone;

  /// No description provided for @selectionCountTitle.
  ///
  /// In en, this message translates to:
  /// **'{count} selected'**
  String selectionCountTitle(int count);

  /// No description provided for @selectionSelectAll.
  ///
  /// In en, this message translates to:
  /// **'Select all'**
  String get selectionSelectAll;

  /// No description provided for @bulkTagAction.
  ///
  /// In en, this message translates to:
  /// **'Properties'**
  String get bulkTagAction;

  /// No description provided for @bulkPlaylistAction.
  ///
  /// In en, this message translates to:
  /// **'Playlist'**
  String get bulkPlaylistAction;

  /// No description provided for @bulkMarkPlayedAction.
  ///
  /// In en, this message translates to:
  /// **'Played'**
  String get bulkMarkPlayedAction;

  /// No description provided for @bulkDeleteAction.
  ///
  /// In en, this message translates to:
  /// **'Delete'**
  String get bulkDeleteAction;

  /// No description provided for @bulkUpdatedToast.
  ///
  /// In en, this message translates to:
  /// **'Updated {count} resources'**
  String bulkUpdatedToast(int count);

  /// No description provided for @deleteResourceTitle.
  ///
  /// In en, this message translates to:
  /// **'Delete resource'**
  String get deleteResourceTitle;

  /// No description provided for @deleteResourcesTitle.
  ///
  /// In en, this message translates to:
  /// **'Delete {count} resources'**
  String deleteResourcesTitle(int count);

  /// No description provided for @deleteResourceConfirmBody.
  ///
  /// In en, this message translates to:
  /// **'Remove the selected resource entries from the library.'**
  String get deleteResourceConfirmBody;

  /// No description provided for @deleteAlsoFilesOption.
  ///
  /// In en, this message translates to:
  /// **'Also delete source files on disk'**
  String get deleteAlsoFilesOption;

  /// No description provided for @deletedResourceToast.
  ///
  /// In en, this message translates to:
  /// **'Resource deleted'**
  String get deletedResourceToast;

  /// No description provided for @reEnhanceAction.
  ///
  /// In en, this message translates to:
  /// **'Re-enhance'**
  String get reEnhanceAction;

  /// No description provided for @reEnhanceQueuedToast.
  ///
  /// In en, this message translates to:
  /// **'Re-enhancement queued on server'**
  String get reEnhanceQueuedToast;

  /// No description provided for @peerSharingBackgroundBadge.
  ///
  /// In en, this message translates to:
  /// **'Background active'**
  String get peerSharingBackgroundBadge;

  /// No description provided for @peerSharingBackgroundHint.
  ///
  /// In en, this message translates to:
  /// **'Android foreground service & Wi-Fi lock keep this phone reachable even when backgrounded.'**
  String get peerSharingBackgroundHint;

  /// No description provided for @federatedAllNodes.
  ///
  /// In en, this message translates to:
  /// **'All nodes'**
  String get federatedAllNodes;

  /// No description provided for @federatedLocalBadge.
  ///
  /// In en, this message translates to:
  /// **'Local'**
  String get federatedLocalBadge;

  /// No description provided for @federatedToggleTooltip.
  ///
  /// In en, this message translates to:
  /// **'Federated search across nodes'**
  String get federatedToggleTooltip;

  /// No description provided for @playerSleepTimer.
  ///
  /// In en, this message translates to:
  /// **'Sleep timer'**
  String get playerSleepTimer;

  /// No description provided for @playerSleepOff.
  ///
  /// In en, this message translates to:
  /// **'Timer off'**
  String get playerSleepOff;

  /// No description provided for @playerSleepMinutes.
  ///
  /// In en, this message translates to:
  /// **'In {minutes} min'**
  String playerSleepMinutes(int minutes);

  /// No description provided for @playerSleepEndOfTrack.
  ///
  /// In en, this message translates to:
  /// **'End of track'**
  String get playerSleepEndOfTrack;

  /// No description provided for @playerSleepActiveBadge.
  ///
  /// In en, this message translates to:
  /// **'Stop in {remaining}'**
  String playerSleepActiveBadge(String remaining);

  /// No description provided for @playerSleepStoppedToast.
  ///
  /// In en, this message translates to:
  /// **'Sleep timer paused playback'**
  String get playerSleepStoppedToast;

  /// No description provided for @playerRepeatOff.
  ///
  /// In en, this message translates to:
  /// **'Sequential'**
  String get playerRepeatOff;

  /// No description provided for @playerRepeatAll.
  ///
  /// In en, this message translates to:
  /// **'Repeat all'**
  String get playerRepeatAll;

  /// No description provided for @playerRepeatOne.
  ///
  /// In en, this message translates to:
  /// **'Repeat one'**
  String get playerRepeatOne;

  /// No description provided for @playerRepeatShuffle.
  ///
  /// In en, this message translates to:
  /// **'Shuffle'**
  String get playerRepeatShuffle;

  /// No description provided for @playerQueueTitle.
  ///
  /// In en, this message translates to:
  /// **'Playback queue'**
  String get playerQueueTitle;

  /// No description provided for @playerPipTooltip.
  ///
  /// In en, this message translates to:
  /// **'Picture-in-Picture'**
  String get playerPipTooltip;

  /// No description provided for @playerPipUnsupported.
  ///
  /// In en, this message translates to:
  /// **'Picture-in-Picture is not supported on this device'**
  String get playerPipUnsupported;

  /// No description provided for @privacySectionTitle.
  ///
  /// In en, this message translates to:
  /// **'Privacy & security'**
  String get privacySectionTitle;

  /// No description provided for @privacyLockTitle.
  ///
  /// In en, this message translates to:
  /// **'App privacy lock'**
  String get privacyLockTitle;

  /// No description provided for @privacyLockSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Require a PIN or system biometrics when opening or resuming the app.'**
  String get privacyLockSubtitle;

  /// No description provided for @privacyLockSetPinTitle.
  ///
  /// In en, this message translates to:
  /// **'Set 4-digit PIN'**
  String get privacyLockSetPinTitle;

  /// No description provided for @privacyLockConfirmPinTitle.
  ///
  /// In en, this message translates to:
  /// **'Confirm your PIN'**
  String get privacyLockConfirmPinTitle;

  /// No description provided for @privacyLockEnterPinTitle.
  ///
  /// In en, this message translates to:
  /// **'Enter PIN to unlock Bakabase'**
  String get privacyLockEnterPinTitle;

  /// No description provided for @privacyLockPinMismatch.
  ///
  /// In en, this message translates to:
  /// **'PINs do not match, please try again'**
  String get privacyLockPinMismatch;

  /// No description provided for @privacyLockPinInvalid.
  ///
  /// In en, this message translates to:
  /// **'Incorrect PIN, please try again'**
  String get privacyLockPinInvalid;

  /// No description provided for @privacyLockEnabledToast.
  ///
  /// In en, this message translates to:
  /// **'App privacy lock enabled'**
  String get privacyLockEnabledToast;

  /// No description provided for @privacyLockDisabledToast.
  ///
  /// In en, this message translates to:
  /// **'App privacy lock disabled'**
  String get privacyLockDisabledToast;

  /// No description provided for @privacyLockChangePin.
  ///
  /// In en, this message translates to:
  /// **'Change PIN'**
  String get privacyLockChangePin;

  /// No description provided for @privacyLockBiometricTitle.
  ///
  /// In en, this message translates to:
  /// **'Unlock with system biometrics / credential'**
  String get privacyLockBiometricTitle;

  /// No description provided for @privacyLockBiometricSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Use fingerprint, face, or device lock screen to unlock quickly.'**
  String get privacyLockBiometricSubtitle;

  /// No description provided for @privacyLockBiometricAction.
  ///
  /// In en, this message translates to:
  /// **'Device unlock'**
  String get privacyLockBiometricAction;

  /// No description provided for @privacyLockCurtainTitle.
  ///
  /// In en, this message translates to:
  /// **'Background privacy curtain'**
  String get privacyLockCurtainTitle;

  /// No description provided for @privacyLockCurtainSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Hide library content in the app switcher and block screenshots.'**
  String get privacyLockCurtainSubtitle;

  /// No description provided for @privacyLockSubtitleLocked.
  ///
  /// In en, this message translates to:
  /// **'Locked to protect your library privacy'**
  String get privacyLockSubtitleLocked;

  /// No description provided for @savedSearchSaveAction.
  ///
  /// In en, this message translates to:
  /// **'Save view'**
  String get savedSearchSaveAction;

  /// No description provided for @savedSearchSaveTitle.
  ///
  /// In en, this message translates to:
  /// **'Save search view'**
  String get savedSearchSaveTitle;

  /// No description provided for @savedSearchNameLabel.
  ///
  /// In en, this message translates to:
  /// **'View name'**
  String get savedSearchNameLabel;

  /// No description provided for @savedSearchRenameTitle.
  ///
  /// In en, this message translates to:
  /// **'Rename view'**
  String get savedSearchRenameTitle;

  /// No description provided for @savedSearchColorTitle.
  ///
  /// In en, this message translates to:
  /// **'View badge color'**
  String get savedSearchColorTitle;

  /// No description provided for @savedSearchDeleteAction.
  ///
  /// In en, this message translates to:
  /// **'Delete view'**
  String get savedSearchDeleteAction;

  /// No description provided for @savedSearchSavedToast.
  ///
  /// In en, this message translates to:
  /// **'Search view saved'**
  String get savedSearchSavedToast;

  /// No description provided for @savedSearchDeletedToast.
  ///
  /// In en, this message translates to:
  /// **'Search view deleted'**
  String get savedSearchDeletedToast;

  /// No description provided for @playlistManageAction.
  ///
  /// In en, this message translates to:
  /// **'Manage items'**
  String get playlistManageAction;

  /// No description provided for @playlistRenameAction.
  ///
  /// In en, this message translates to:
  /// **'Rename playlist'**
  String get playlistRenameAction;

  /// No description provided for @playlistEmptyItems.
  ///
  /// In en, this message translates to:
  /// **'No items in this playlist yet.'**
  String get playlistEmptyItems;

  /// No description provided for @playlistItemRemovedToast.
  ///
  /// In en, this message translates to:
  /// **'Removed from playlist'**
  String get playlistItemRemovedToast;

  /// No description provided for @playlistPlayFromHere.
  ///
  /// In en, this message translates to:
  /// **'Play from here'**
  String get playlistPlayFromHere;

  /// No description provided for @collectionCreateAction.
  ///
  /// In en, this message translates to:
  /// **'New collection'**
  String get collectionCreateAction;

  /// No description provided for @collectionEditTitle.
  ///
  /// In en, this message translates to:
  /// **'Edit collection'**
  String get collectionEditTitle;

  /// No description provided for @collectionNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Collection name'**
  String get collectionNameLabel;

  /// No description provided for @collectionDescLabel.
  ///
  /// In en, this message translates to:
  /// **'Description (optional)'**
  String get collectionDescLabel;

  /// No description provided for @collectionDeleteAction.
  ///
  /// In en, this message translates to:
  /// **'Delete collection'**
  String get collectionDeleteAction;

  /// No description provided for @collectionDeleteConfirm.
  ///
  /// In en, this message translates to:
  /// **'Delete collection \"{name}\"? Media files will not be deleted.'**
  String collectionDeleteConfirm(String name);

  /// No description provided for @collectionManageAction.
  ///
  /// In en, this message translates to:
  /// **'Collections'**
  String get collectionManageAction;

  /// No description provided for @collectionMemberRemovedToast.
  ///
  /// In en, this message translates to:
  /// **'Removed from collection'**
  String get collectionMemberRemovedToast;

  /// No description provided for @collectionMemberIgnored.
  ///
  /// In en, this message translates to:
  /// **'Ignored'**
  String get collectionMemberIgnored;

  /// No description provided for @collectionToggleIgnore.
  ///
  /// In en, this message translates to:
  /// **'Toggle ignored'**
  String get collectionToggleIgnore;

  /// No description provided for @serverSyncTitle.
  ///
  /// In en, this message translates to:
  /// **'Library sync'**
  String get serverSyncTitle;

  /// No description provided for @serverSyncNowAction.
  ///
  /// In en, this message translates to:
  /// **'Sync now'**
  String get serverSyncNowAction;

  /// No description provided for @serverSyncForceAction.
  ///
  /// In en, this message translates to:
  /// **'Force full rescan'**
  String get serverSyncForceAction;

  /// No description provided for @serverSyncStatusIdle.
  ///
  /// In en, this message translates to:
  /// **'All path rules are synced'**
  String get serverSyncStatusIdle;

  /// No description provided for @serverSyncStatusBusy.
  ///
  /// In en, this message translates to:
  /// **'Pending {pending} · Syncing {syncing} · Failed {failed}'**
  String serverSyncStatusBusy(int pending, int syncing, int failed);

  /// No description provided for @serverSyncTriggeredToast.
  ///
  /// In en, this message translates to:
  /// **'Remote library sync triggered'**
  String get serverSyncTriggeredToast;

  /// No description provided for @serverStorageTitle.
  ///
  /// In en, this message translates to:
  /// **'Server storage usage'**
  String get serverStorageTitle;

  /// No description provided for @serverStorageAction.
  ///
  /// In en, this message translates to:
  /// **'Storage'**
  String get serverStorageAction;

  /// No description provided for @serverStorageTotal.
  ///
  /// In en, this message translates to:
  /// **'{size} total · {files} files'**
  String serverStorageTotal(String size, int files);

  /// No description provided for @serverStorageRefresh.
  ///
  /// In en, this message translates to:
  /// **'Rescan'**
  String get serverStorageRefresh;

  /// No description provided for @bulkUploadAction.
  ///
  /// In en, this message translates to:
  /// **'Archive'**
  String get bulkUploadAction;

  /// No description provided for @bulkUploadProgressTitle.
  ///
  /// In en, this message translates to:
  /// **'Uploading to server'**
  String get bulkUploadProgressTitle;

  /// No description provided for @bulkUploadProgressBody.
  ///
  /// In en, this message translates to:
  /// **'Processed {done} / {total} items'**
  String bulkUploadProgressBody(int done, int total);

  /// No description provided for @bulkUploadDoneToast.
  ///
  /// In en, this message translates to:
  /// **'Archive upload complete: {succeeded} succeeded, {failed} failed'**
  String bulkUploadDoneToast(int succeeded, int failed);
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['en', 'zh'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
    case 'zh':
      return AppLocalizationsZh();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
