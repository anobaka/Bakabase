import 'dart:convert';
import 'dart:typed_data';

import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/app_updater.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/features/settings/devices_and_settings_page.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _MockManifestAdapter implements HttpClientAdapter {
  _MockManifestAdapter(this.handler);

  final ResponseBody Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _jsonResponse(Map<String, dynamic> body, {int status = 200}) {
  return ResponseBody.fromString(
    jsonEncode(body),
    status,
    headers: {
      Headers.contentTypeHeader: ['application/json'],
    },
  );
}

const _sampleManifestJson = <String, dynamic>{
  'version': '2.1.0',
  'publishedAt': '2026-12-24T06:00:00Z',
  'releaseUrl': 'https://github.com/anobaka/Bakabase/releases/tag/mobile-v2.1.0',
  'sidestoreSourceUrl':
      'https://raw.githubusercontent.com/anobaka/Bakabase/sidestore/source.json',
  'files': [
    {
      'name': 'bakabase-mobile-2.1.0-android-arm64-v8a.apk',
      'platform': 'android-arm64-v8a',
      'size': 81133326,
      'githubUrl':
          'https://github.com/anobaka/Bakabase/releases/download/mobile-v2.1.0/bakabase-mobile-2.1.0-android-arm64-v8a.apk',
      'cdnUrl':
          'https://cdn-public.anobaka.com/app/bakabase-mobile/archives/2.1.0/bakabase-mobile-2.1.0-android-arm64-v8a.apk',
    },
    {
      'name': 'bakabase-mobile-2.1.0-android-armeabi-v7a.apk',
      'platform': 'android-armeabi-v7a',
      'size': 72000000,
      'githubUrl':
          'https://github.com/anobaka/Bakabase/releases/download/mobile-v2.1.0/bakabase-mobile-2.1.0-android-armeabi-v7a.apk',
      'cdnUrl':
          'https://cdn-public.anobaka.com/app/bakabase-mobile/archives/2.1.0/bakabase-mobile-2.1.0-android-armeabi-v7a.apk',
    },
    {
      'name': 'bakabase-mobile-2.1.0-ios-unsigned.ipa',
      'platform': 'ios',
      'size': 31000000,
      'githubUrl':
          'https://github.com/anobaka/Bakabase/releases/download/mobile-v2.1.0/bakabase-mobile-2.1.0-ios-unsigned.ipa',
      'cdnUrl':
          'https://cdn-public.anobaka.com/app/bakabase-mobile/archives/2.1.0/bakabase-mobile-2.1.0-ios-unsigned.ipa',
    },
  ],
};

void main() {
  setUpAll(() {
    sqfliteFfiInit();
  });

  group('compareMobileVersions', () {
    test('compares core semver and prerelease versions accurately', () {
      expect(compareMobileVersions('2.0.1', '2.0.0'), greaterThan(0));
      expect(compareMobileVersions('2.1.0', '2.0.9'), greaterThan(0));
      expect(compareMobileVersions('2.0.0', '2.0.0'), equals(0));
      expect(compareMobileVersions('v2.0.0+5', '2.0.0+1'), equals(0));
      expect(compareMobileVersions('2.0.0', '2.0.1'), lessThan(0));
      expect(compareMobileVersions('2.0.0', '2.0.0-beta.1'), greaterThan(0));
      expect(
        compareMobileVersions('2.0.0-beta.10', '2.0.0-beta.2'),
        greaterThan(0),
      );
      expect(compareMobileVersions('2.0.0', '0.1.0'), greaterThan(0));
    });
  });

  group('MobileReleaseManifest & AppUpdateController', () {
    test('matches device ABI priority on Android and isolates iOS strictly', () {
      final manifest = MobileReleaseManifest.fromJson(_sampleManifestJson);
      expect(manifest.version, '2.1.0');
      expect(manifest.androidFiles, hasLength(2));

      final arm64Pick = manifest.preferredFile(
        isIos: false,
        androidSupportedAbis: const ['arm64-v8a', 'armeabi-v7a'],
      );
      expect(arm64Pick?.platform, 'android-arm64-v8a');
      expect(arm64Pick?.cdnUrl, contains('cdn-public.anobaka.com'));
      expect(arm64Pick?.formattedSize, '77.4 MB');

      final armv7Pick = manifest.preferredFile(
        isIos: false,
        androidSupportedAbis: const ['armeabi-v7a', 'armeabi'],
      );
      expect(armv7Pick?.platform, 'android-armeabi-v7a');

      final iosPick = manifest.preferredFile(isIos: true);
      expect(iosPick?.platform, 'ios');

      // Android-only manifest must not match on iOS (never fall back to APK).
      final androidOnly = MobileReleaseManifest.fromJson({
        ..._sampleManifestJson,
        'files': (_sampleManifestJson['files'] as List).take(2).toList(),
      });
      expect(androidOnly.preferredFile(isIos: true), isNull);
    });

    test('parses bilingual release notes with clean locale fallback', () {
      final manifest = MobileReleaseManifest.fromJson({
        ..._sampleManifestJson,
        'notes': {
          'zh': ['新增更新前新功能预览'],
          'en': ['Preview release notes before updating'],
        },
      });
      expect(manifest.notes.itemsForLanguageCode('zh'), ['新增更新前新功能预览']);
      expect(manifest.notes.itemsForLanguageCode('en'), [
        'Preview release notes before updating',
      ]);

      final enOnly = MobileReleaseManifest.fromJson({
        ..._sampleManifestJson,
        'notes': {
          'zh': <String>[],
          'en': ['Auto-match device ABI'],
        },
      });
      expect(enOnly.notes.itemsForLanguageCode('zh'), ['Auto-match device ABI']);
    });

    test('detects newer version and matches device ABI from public CDN manifest', () async {
      final dio = Dio()
        ..httpClientAdapter = _MockManifestAdapter(
          (_) => _jsonResponse(_sampleManifestJson),
        );
      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.0.0',
        abiLoader: () async => const ['armeabi-v7a'],
        isIosOverride: false,
      );
      await ctrl.checkForUpdates();

      expect(ctrl.state.currentVersion, '2.0.0');
      expect(ctrl.state.manifest?.version, '2.1.0');
      expect(ctrl.state.matchedFile?.platform, 'android-armeabi-v7a');
      expect(ctrl.state.hasUpdate, isTrue);
      expect(ctrl.state.error, isNull);
    });

    test('reports no update on iOS when manifest contains only Android APKs', () async {
      final dio = Dio()
        ..httpClientAdapter = _MockManifestAdapter(
          (_) => _jsonResponse({
            ..._sampleManifestJson,
            'files': (_sampleManifestJson['files'] as List).take(2).toList(),
          }),
        );
      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.0.0',
        abiLoader: () async => const [],
        isIosOverride: true,
      );
      await ctrl.checkForUpdates();

      expect(ctrl.state.matchedFile, isNull);
      expect(ctrl.state.hasUpdate, isFalse);
    });

    test('silent check swallows offline errors without setting error state', () async {
      final dio = Dio()
        ..httpClientAdapter = _MockManifestAdapter(
          (_) => throw DioException(
            requestOptions: RequestOptions(path: kMobilePublicManifestUrl),
            message: 'Network unreachable',
          ),
        );
      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.0.0',
      );
      await ctrl.checkForUpdates(silent: true);
      expect(ctrl.state.error, isNull);
      expect(ctrl.state.hasUpdate, isFalse);

      await ctrl.checkForUpdates(silent: false);
      expect(ctrl.state.error, isNotNull);
    });
  });

  group('DevicesAndSettingsPage update UI (360dp narrow @ 1.25x)', () {
    late LocalLibraryDatabase db;

    setUp(() async {
      db = await LocalLibraryDatabase.openWithFactory(
        databaseFactoryFfiNoIsolate,
        inMemoryDatabasePath,
      );
    });

    tearDown(() async {
      await db.close();
    });

    testWidgets('shows only the device-matched package on update banner and sheet', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final dio = Dio()
        ..httpClientAdapter = _MockManifestAdapter(
          (_) => _jsonResponse(_sampleManifestJson),
        );
      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.0.0',
        abiLoader: () async => const ['armeabi-v7a'],
        isIosOverride: false,
      );
      await tester.runAsync(() => ctrl.checkForUpdates());

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            appUpdateProvider.overrideWith((ref) => ctrl),
          ],
          child: MaterialApp(
            locale: const Locale('zh'),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            theme: BakaTheme.dark(),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(context).copyWith(
                textScaler: const TextScaler.linear(1.25),
              ),
              child: child ?? const SizedBox.shrink(),
            ),
            home: const DevicesAndSettingsPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('发现新版本 v2.1.0'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.ensureVisible(find.text('发现新版本 v2.1.0'));
      await tester.pumpAndSettle();
      expect(find.text('发现新版本 v2.1.0'), findsOneWidget);
      expect(find.text('Android · armeabi-v7a · 68.7 MB'), findsOneWidget);
      expect(find.text('高速下载'), findsOneWidget);
      expect(find.text('备用下载'), findsOneWidget);
      expect(find.textContaining('arm64-v8a'), findsNothing);
      expect(find.text('全部安装包'), findsNothing);

      // Tapping the banner opens the update sheet, which also shows only the matched ABI.
      await tester.tap(find.text('发现新版本 v2.1.0'));
      await tester.pumpAndSettle();

      expect(find.text('Android · armeabi-v7a · 68.7 MB'), findsNWidgets(2));
      expect(find.textContaining('arm64-v8a'), findsNothing);
      expect(find.text('ios'), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('renders localized release notes in update banner and sheet before download', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final manifestWithNotes = <String, dynamic>{
        ..._sampleManifestJson,
        'notes': {
          'zh': ['自动匹配设备架构下载对应安装包', '更新前可直接查看新功能说明', '优化窄屏布局与弱网提示'],
          'en': [
            'Auto-match device ABI for downloads',
            'Preview release notes before updating',
            'Improve narrow-screen layout',
          ],
        },
      };
      final dio = Dio()
        ..httpClientAdapter = _MockManifestAdapter(
          (_) => _jsonResponse(manifestWithNotes),
        );
      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.0.0',
        abiLoader: () async => const ['arm64-v8a'],
        isIosOverride: false,
      );
      await tester.runAsync(() => ctrl.checkForUpdates());

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            appUpdateProvider.overrideWith((ref) => ctrl),
          ],
          child: MaterialApp(
            locale: const Locale('zh'),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            theme: BakaTheme.dark(),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(context).copyWith(
                textScaler: const TextScaler.linear(1.25),
              ),
              child: child ?? const SizedBox.shrink(),
            ),
            home: const DevicesAndSettingsPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('发现新版本 v2.1.0'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.ensureVisible(find.text('发现新版本 v2.1.0'));
      await tester.pumpAndSettle();

      // Banner previews up to 2 bullets directly.
      expect(find.text('自动匹配设备架构下载对应安装包'), findsOneWidget);
      expect(find.text('更新前可直接查看新功能说明'), findsOneWidget);
      expect(find.text('优化窄屏布局与弱网提示'), findsNothing);

      // Opening the update sheet reveals the full What's New section and release page link.
      await tester.tap(find.text('发现新版本 v2.1.0'));
      await tester.pumpAndSettle();

      expect(find.text('更新内容'), findsOneWidget);
      expect(find.text('优化窄屏布局与弱网提示'), findsOneWidget);
      expect(find.text('查看发布页'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('hides download buttons and package list when already up to date', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final dio = Dio()
        ..httpClientAdapter = _MockManifestAdapter(
          (_) => _jsonResponse(_sampleManifestJson),
        );
      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.1.0',
      );
      await tester.runAsync(() => ctrl.checkForUpdates());

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            appUpdateProvider.overrideWith((ref) => ctrl),
          ],
          child: MaterialApp(
            locale: const Locale('zh'),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            theme: BakaTheme.dark(),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(context).copyWith(
                textScaler: const TextScaler.linear(1.25),
              ),
              child: child ?? const SizedBox.shrink(),
            ),
            home: const DevicesAndSettingsPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('检查应用更新'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.ensureVisible(find.text('检查应用更新'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('检查应用更新'));
      await tester.runAsync(() async {});
      await tester.pumpAndSettle();

      expect(find.text('当前已是最新版本'), findsOneWidget);
      expect(find.text('高速下载'), findsNothing);
      expect(find.text('备用下载'), findsNothing);
      expect(find.text('全部安装包'), findsNothing);
      expect(find.text('arm64-v8a'), findsNothing);
      expect(find.text('armeabi-v7a'), findsNothing);
      expect(tester.takeException(), isNull);
    });
  });
}
