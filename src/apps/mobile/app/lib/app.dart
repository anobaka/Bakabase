import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/active_node.dart';
import 'core/analytics.dart';
import 'core/app_updater.dart';
import 'core/connection.dart';
import 'core/native_platform.dart';
import 'core/offline_media_manager.dart';
import 'core/preferences.dart';
import 'core/privacy_lock.dart';
import 'design/baka_tokens.dart';
import 'features/collab/share_receive_sheet.dart';
import 'features/connect/connect_page.dart';
import 'features/connect/pair_page.dart';
import 'features/connect/password_unlock_page.dart';
import 'features/local/local_library_manager_page.dart';
import 'features/onboarding/onboarding_page.dart';
import 'features/settings/privacy_lock_screen.dart';
import 'features/shell/main_shell_page.dart';
import 'l10n/app_localizations.dart';

class BakabaseApp extends ConsumerStatefulWidget {
  const BakabaseApp({super.key});

  @override
  ConsumerState<BakabaseApp> createState() => _BakabaseAppState();
}

class _BakabaseAppState extends ConsumerState<BakabaseApp>
    with WidgetsBindingObserver {
  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();
  Timer? _analyticsRefresh;
  StreamSubscription<String>? _shareSub;
  String? _pendingSharedText;
  bool _shareSheetOpen = false;

  void _startAnalyticsRefresh() {
    _analyticsRefresh?.cancel();
    _analyticsRefresh = Timer.periodic(const Duration(minutes: 4), (_) {
      unawaited(ref.read(connectionProvider.notifier).refreshAnalytics());
    });
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(ref.read(mobileAnalyticsProvider).initialize());
    unawaited(ref.read(appPrivacyLockProvider.notifier).initialize());
    _startAnalyticsRefresh();
    ref.read(connectionProvider.notifier).resumeLastServer();
    Future.microtask(
      () => ref.read(appUpdateProvider.notifier).checkForUpdates(silent: true),
    );
    _shareSub = NativePlatformBridge.instance.sharedTextStream.listen(
      _onIncomingShare,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final initial = await NativePlatformBridge.instance
          .getInitialSharedText();
      if (initial != null && initial.isNotEmpty) {
        _onIncomingShare(initial);
      }
    });
  }

  void _onIncomingShare(String rawText) {
    if (!mounted) return;
    _pendingSharedText = rawText;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_presentPendingShareIfReady());
    });
  }

  Future<void> _presentPendingShareIfReady() async {
    if (!mounted || _shareSheetOpen || _pendingSharedText == null) return;
    final navContext = _navigatorKey.currentContext;
    if (navContext == null) return;

    final payload = _pendingSharedText!;
    _shareSheetOpen = true;
    try {
      final outcome = await showShareReceiveSheet(
        context: navContext,
        ref: ref,
        rawText: payload,
      );
      // Keep the payload pending if the user chose to connect a server first.
      if (outcome != ShareReceiveOutcome.deferredToConnect &&
          _pendingSharedText == payload) {
        _pendingSharedText = null;
      }
    } finally {
      _shareSheetOpen = false;
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final privacy = ref.read(appPrivacyLockProvider.notifier);
    if (state == AppLifecycleState.resumed) {
      privacy.handleLifecycleResumed();
      _startAnalyticsRefresh();
      unawaited(
        ref
            .read(connectionProvider.notifier)
            .refreshAnalytics(newSession: true),
      );
    } else if (state == AppLifecycleState.inactive) {
      privacy.handleLifecycleInactiveOrPaused(paused: false);
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      privacy.handleLifecycleInactiveOrPaused(paused: true);
      _analyticsRefresh?.cancel();
      ref.read(connectionProvider.notifier).suspendAnalytics();
    }
  }

  @override
  void dispose() {
    _shareSub?.cancel();
    _analyticsRefresh?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<ServerConnectionState>(connectionProvider, (prev, next) {
      if (prev is Connected && next is! Connected) {
        _navigatorKey.currentState?.popUntil((route) => route.isFirst);
      }
      if (next is Connected) {
        ref.read(activeNodeTargetProvider.notifier).state =
            ActiveNodeTarget.remote;
        unawaited(
          ref.read(mobilePreferencesProvider.notifier).markOnboardingCompleted(),
        );
        unawaited(
          ref
              .read(offlineMediaProvider.notifier)
              .flushProgressOutbox(next)
              .catchError((_) => 0),
        );
        if (_pendingSharedText != null) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            unawaited(_presentPendingShareIfReady());
          });
        }
      }
    });

    final connection = ref.watch(connectionProvider);
    final prefs = ref.watch(mobilePreferencesProvider);
    final privacyState = ref.watch(appPrivacyLockProvider);
    ref.watch(mobileAnalyticsProvider);

    if (connection is Connected) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) connection.api.analytics?.capture('ui_ready');
      });
    }

    final Widget home = switch (connection) {
      NeedsPairing target => PairPage(target: target),
      NeedsPassword target => PasswordUnlockPage(target: target),
      _ when !prefs.onboardingCompleted && connection is Disconnected =>
        OnboardingPage(
          onConnect: () {
            ref
                .read(mobilePreferencesProvider.notifier)
                .markOnboardingCompleted();
            _navigatorKey.currentState?.push(
              MaterialPageRoute(
                builder: (_) => const ConnectPage(popOnConnect: true),
              ),
            );
          },
          onManageLocal: () {
            ref.read(activeNodeTargetProvider.notifier).state =
                ActiveNodeTarget.local;
            ref
                .read(mobilePreferencesProvider.notifier)
                .markOnboardingCompleted();
            _navigatorKey.currentState?.push(
              MaterialPageRoute(
                builder: (_) => const LocalLibraryManagerPage(),
              ),
            );
          },
          onSkip: () {
            ref
                .read(mobilePreferencesProvider.notifier)
                .markOnboardingCompleted();
          },
        ),
      _ => const MainShellPage(),
    };

    return MaterialApp(
      navigatorKey: _navigatorKey,
      debugShowCheckedModeBanner: false,
      onGenerateTitle: (context) => AppLocalizations.of(context)!.appTitle,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      locale: prefs.locale,
      theme: BakaTheme.light(),
      darkTheme: BakaTheme.dark(),
      themeMode: prefs.themeMode,
      builder: (context, child) {
        final media = MediaQuery.of(context);
        final scaled = MediaQuery(
          data: media.copyWith(
            textScaler: media.textScaler.clamp(
              minScaleFactor: 0.85,
              maxScaleFactor: 1.30,
            ),
          ),
          child: child ?? const SizedBox.shrink(),
        );
        if (!privacyState.isLocked && !privacyState.isCurtainVisible) {
          return scaled;
        }
        return Stack(
          fit: StackFit.expand,
          children: [
            scaled,
            if (privacyState.isLocked)
              const PrivacyLockOverlay()
            else if (privacyState.isCurtainVisible)
              const PrivacyCurtainOverlay(),
          ],
        );
      },
      home: home,
    );
  }
}
