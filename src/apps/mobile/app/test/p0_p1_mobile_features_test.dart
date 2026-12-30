import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/api_client.dart';
import 'package:bakabase_mobile/core/app_updater.dart';
import 'package:bakabase_mobile/core/connection.dart';
import 'package:bakabase_mobile/core/models.dart';
import 'package:bakabase_mobile/core/native_platform.dart';
import 'package:bakabase_mobile/core/server_profiles.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/features/collab/share_receive_sheet.dart';
import 'package:bakabase_mobile/features/connect/server_endpoints_sheet.dart';
import 'package:bakabase_mobile/features/local/local_library_manager_page.dart';
import 'package:bakabase_mobile/features/resource/resource_page.dart';
import 'package:bakabase_mobile/features/settings/devices_and_settings_page.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:bakabase_mobile/local/local_node_client.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _FakeNativePlatformBridge implements NativePlatformBridge {
  _FakeNativePlatformBridge({
    this.isAndroid = true,
    this.storagePermission = StoragePermissionStatus.granted,
    this.canInstall = true,
  });

  @override
  bool isAndroid;

  StoragePermissionStatus storagePermission;
  StoragePermissionStatus? permissionAfterRequest;
  bool canInstall;
  bool wakelockEnabled = false;
  double brightness = 0.5;
  double volume = 0.5;
  final List<String> installedApks = [];
  int openInstallSettingsCalls = 0;
  final List<AudioSessionState> audioUpdates = [];
  int audioStopCalls = 0;

  final StreamController<String> _shareCtrl =
      StreamController<String>.broadcast();
  final StreamController<AudioRemoteCommand> _audioCmdCtrl =
      StreamController<AudioRemoteCommand>.broadcast();

  @override
  Future<void> setWakelock(bool enabled) async => wakelockEnabled = enabled;

  @override
  Future<double?> getBrightness() async => brightness;

  @override
  Future<void> setBrightness(double value) async => brightness = value;

  @override
  Future<void> resetBrightness() async => brightness = 0.5;

  @override
  Future<double?> getVolume() async => volume;

  @override
  Future<void> setVolume(double value) async => volume = value;

  @override
  Future<StoragePermissionStatus> checkStoragePermission() async =>
      storagePermission;

  @override
  Future<StoragePermissionStatus> requestStoragePermission() async {
    if (permissionAfterRequest != null) {
      storagePermission = permissionAfterRequest!;
    }
    return storagePermission;
  }

  @override
  Future<void> openAllFilesAccessSettings() async {}

  @override
  Future<String?> getInitialSharedText() async => null;

  @override
  Stream<String> get sharedTextStream => _shareCtrl.stream;

  @override
  Future<bool> canInstallPackages() async => canInstall;

  @override
  Future<void> openInstallPermissionSettings() async {
    openInstallSettingsCalls++;
  }

  @override
  Future<bool> installApk(String filePath) async {
    installedApks.add(filePath);
    return true;
  }

  @override
  Future<void> updateAudioSession(AudioSessionState state) async {
    audioUpdates.add(state);
  }

  @override
  Future<void> stopAudioSession() async {
    audioStopCalls++;
  }

  @override
  Stream<AudioRemoteCommand> get audioRemoteCommands => _audioCmdCtrl.stream;

  @override
  Future<void> setVolumeKeyPaging(bool enabled) async {}

  @override
  Stream<VolumeKeyDirection> get volumeKeyEvents =>
      const Stream<VolumeKeyDirection>.empty();

  @override
  Future<void> startPeerKeepAlive({
    required String deviceName,
    required String url,
  }) async {}

  @override
  Future<void> stopPeerKeepAlive() async {}

  @override
  Stream<void> get peerStopRequests => const Stream<void>.empty();

  @override
  Future<bool> enterPictureInPicture({
    int aspectWidth = 16,
    int aspectHeight = 9,
  }) async => false;

  @override
  Stream<bool> get pipModeEvents => const Stream<bool>.empty();

  @override
  Future<void> setSecureScreen(bool enabled) async {}

  @override
  Future<bool> canAuthenticateDeviceCredential() async => false;

  @override
  Future<bool> authenticateDeviceCredential({
    required String title,
    required String description,
  }) async => false;

  void dispose() {
    _shareCtrl.close();
    _audioCmdCtrl.close();
  }
}

class _StubHttpAdapter implements HttpClientAdapter {
  _StubHttpAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) => handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _jsonBody(Map<String, dynamic> payload, {int status = 200}) =>
    ResponseBody.fromString(
      jsonEncode(payload),
      status,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );

Widget _narrowTestApp({
  required Widget home,
  List<Override> overrides = const [],
}) {
  return ProviderScope(
    overrides: overrides,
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
      home: home,
    ),
  );
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
  });

  group('A1: PlayerGestureMath & A2: AudioSession codec', () {
    test('vertical drag maps brightness/volume smoothly and clamps', () {
      final up = PlayerGestureMath.applyVerticalDelta(
        startValue: 0.5,
        totalDy: -100,
        surfaceHeight: 400,
      );
      expect(up, greaterThan(0.5));
      expect(up, lessThanOrEqualTo(1.0));

      final maxed = PlayerGestureMath.applyVerticalDelta(
        startValue: 0.9,
        totalDy: -500,
        surfaceHeight: 400,
      );
      expect(maxed, equals(1.0));

      final floored = PlayerGestureMath.applyVerticalDelta(
        startValue: 0.1,
        totalDy: 500,
        surfaceHeight: 400,
        min: 0.01,
      );
      expect(floored, equals(0.01));
    });

    test('horizontal seek target clamps within video duration and formats delta', () {
      final target = PlayerGestureMath.computeSeekTarget(
        startPosition: const Duration(seconds: 100),
        duration: const Duration(seconds: 600),
        totalDx: 100,
        surfaceWidth: 400,
      );
      // 100 / 400 * 180s = +45s
      expect(target.inSeconds, equals(145));

      final clampedStart = PlayerGestureMath.computeSeekTarget(
        startPosition: const Duration(seconds: 10),
        duration: const Duration(seconds: 600),
        totalDx: -400,
        surfaceWidth: 400,
      );
      expect(clampedStart, equals(Duration.zero));

      expect(
        PlayerGestureMath.formatSignedDelta(const Duration(seconds: 75)),
        '+01:15',
      );
      expect(
        PlayerGestureMath.formatSignedDelta(const Duration(seconds: -10)),
        '-00:10',
      );
    });

    test('AudioSessionState & AudioRemoteCommand serialize/parse accurately', () {
      const st = AudioSessionState(
        title: 'Track 01',
        subtitle: 'Album A',
        playing: true,
        positionMs: 12000,
        durationMs: 180000,
        hasPrev: true,
        hasNext: true,
      );
      expect(st.toMap()['title'], 'Track 01');
      expect(st.toMap()['playing'], isTrue);
      expect(st.toMap()['hasNext'], isTrue);

      expect(
        AudioRemoteCommand.fromMap({'action': 'play'})?.action,
        AudioRemoteAction.play,
      );
      final seek = AudioRemoteCommand.fromMap({
        'action': 'seek',
        'positionMs': 42000,
      });
      expect(seek?.action, AudioRemoteAction.seek);
      expect(seek?.positionMs, 42000);
      expect(AudioRemoteCommand.fromMap({'action': 'bogus'}), isNull);
    });
  });

  group('C1: extractSharedUrls & ShareReceiveSheet', () {
    test('extracts clean URLs from noisy Chrome/Bilibili/X/Wikipedia share text', () {
      expect(
        extractSharedUrls('【超赞作品】快来看看 https://www.pixiv.net/artworks/12345678）'),
        ['https://www.pixiv.net/artworks/12345678'],
      );
      expect(
        extractSharedUrls(
          'Check out https://en.wikipedia.org/wiki/Manga_(comics). Also https://b23.tv/abc123!',
        ),
        [
          'https://en.wikipedia.org/wiki/Manga_(comics)',
          'https://b23.tv/abc123',
        ],
      );
      expect(extractSharedUrls('No links in this note'), isEmpty);
    });

    testWidgets('ShareReceiveSheet submits extracted URL to connected server', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      String? capturedUrl;
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        httpClientAdapter: _StubHttpAdapter((options) async {
          if (options.path == '/acquisition/from-url') {
            capturedUrl = (options.data as Map)['url'] as String?;
            return _jsonBody({
              'code': 0,
              'data': {
                'id': 9,
                'sourceUrl': capturedUrl,
                'status': 1,
                'progress': 0,
              },
            });
          }
          return _jsonBody({'code': 0, 'data': null});
        }),
      );
      const server = ServerInfo(
        id: 'srv-1',
        name: 'Home NAS',
        appVersion: '2.5.0',
        protocolVersion: 1,
        requirePairing: false,
      );

      final container = ProviderContainer();
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            locale: const Locale('zh'),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            theme: BakaTheme.dark(),
            home: Scaffold(
              body: Consumer(
                builder: (ctx, ref, _) => ElevatedButton(
                  onPressed: () => showShareReceiveSheet(
                    context: ctx,
                    ref: ref,
                    rawText: '好东西分享 https://example.com/gallery/42」',
                  ),
                  child: const Text('Open Share'),
                ),
              ),
            ),
          ),
        ),
      );

      // Put connection into Connected state directly via a test override approach:
      // verify Disconnected state first!
      await tester.tap(find.text('Open Share'));
      await tester.pumpAndSettle();
      expect(find.text('推送到远程获取'), findsOneWidget);
      expect(find.text('去连接服务端'), findsOneWidget);
      expect(find.text('https://example.com/gallery/42'), findsOneWidget);
      Navigator.of(tester.element(find.text('推送到远程获取'))).pop();
      await tester.pumpAndSettle();

      // Now test Connected state via overridden notifier.
      await tester.pumpWidget(
        _narrowTestApp(
          overrides: [
            connectionProvider.overrideWith(
              () => _FixedConnectionController(Connected(api, server)),
            ),
          ],
          home: Scaffold(
            body: Consumer(
              builder: (ctx, ref, _) => ElevatedButton(
                onPressed: () => showShareReceiveSheet(
                  context: ctx,
                  ref: ref,
                  rawText: '推荐链接 https://example.com/gallery/42）',
                ),
                child: const Text('Open Connected Share'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Open Connected Share'));
      await tester.pumpAndSettle();

      expect(find.text('目标服务端：Home NAS'), findsOneWidget);
      expect(find.text('立即推送'), findsOneWidget);
      await tester.tap(find.text('立即推送'));
      await tester.pumpAndSettle();

      expect(capturedUrl, 'https://example.com/gallery/42');
      expect(tester.takeException(), isNull);
    });
  });

  group('D1: Android storage permission banner in LocalLibraryManagerPage', () {
    late LocalLibraryDatabase db;
    late NativePlatformBridge originalPlatform;

    setUp(() async {
      originalPlatform = NativePlatformBridge.instance;
      db = await LocalLibraryDatabase.openWithFactory(
        databaseFactoryFfiNoIsolate,
        inMemoryDatabasePath,
      );
    });

    tearDown(() async {
      NativePlatformBridge.instance = originalPlatform;
      await db.close();
    });

    testWidgets('shows permission banner when denied and clears when granted', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final fake = _FakeNativePlatformBridge(
        isAndroid: true,
        storagePermission: StoragePermissionStatus.denied,
      )..permissionAfterRequest = StoragePermissionStatus.granted;
      addTearDown(fake.dispose);
      NativePlatformBridge.instance = fake;

      await tester.pumpWidget(
        _narrowTestApp(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
          ],
          home: const LocalLibraryManagerPage(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('需要本地文件访问权限'), findsOneWidget);
      expect(find.text('立即授权'), findsOneWidget);

      await tester.tap(find.text('立即授权'));
      await tester.pumpAndSettle();

      expect(find.text('需要本地文件访问权限'), findsNothing);
      expect(find.text('已开启本地文件访问权限'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('C2: Playlist & Collection membership on ResourcePage and API', () {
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

    test('remote API add/remove playlist items preserves existing item fields', () async {
      List<dynamic>? patchedItems;
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        httpClientAdapter: _StubHttpAdapter((options) async {
          if (options.method == 'GET' && options.path == '/playlist/5') {
            return _jsonBody({
              'code': 0,
              'data': {
                'id': 5,
                'name': 'Favorites',
                'items': [
                  {
                    'type': 2,
                    'resourceId': 10,
                    'file': '/clip.mp4',
                    'startTime': '00:01:00',
                    'endTime': '00:02:00',
                  },
                ],
              },
            });
          }
          if (options.method == 'PATCH' && options.path == '/playlist/5') {
            patchedItems = (options.data as Map)['items'] as List<dynamic>;
            return _jsonBody({'code': 0});
          }
          return _jsonBody({'code': 0});
        }),
      );

      await api.addResourceToPlaylist(5, 42);
      expect(patchedItems, hasLength(2));
      expect((patchedItems![0] as Map)['startTime'], '00:01:00');
      expect((patchedItems![1] as Map)['resourceId'], 42);
    });

    test('local DB add/remove playlist & collection membership is idempotent', () async {
      final tmp = await Directory.systemTemp.createTemp('bakabase_pl_test_');
      addTearDown(() => tmp.delete(recursive: true));
      final lib = await db.createMediaLibrary('Local Manga');
      await db.importPaths([tmp.path], mediaLibraryId: lib.id);
      final resId = (await db.searchResources()).resources.first.id;
      final plId = await db.addPlaylist('Weekend Queue');
      final colId = await db.createCollection('Top Picks');

      await db.addResourceToPlaylist(plId, resId);
      await db.addResourceToPlaylist(plId, resId); // duplicate ignored
      var lists = await db.getPlaylists();
      expect(lists.single.items, hasLength(1));
      expect(lists.single.containsResource(resId), isTrue);

      await db.removeResourceFromPlaylist(plId, resId);
      lists = await db.getPlaylists();
      expect(lists.single.items, isEmpty);

      await db.addCollectionMembers(colId, [resId]);
      expect(await db.getCollectionIdsForResource(resId), {colId});
      await db.removeCollectionMembers(colId, [resId]);
      expect(await db.getCollectionIdsForResource(resId), isEmpty);
    });

    testWidgets('ResourcePage quick chip toggles playlists and local collections cleanly', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final tmp = Directory.systemTemp.createTempSync('bakabase_res_ui_');
      addTearDown(() {
        if (tmp.existsSync()) tmp.deleteSync(recursive: true);
      });
      final lib = await tester.runAsync(() => db.createMediaLibrary('Local'));
      await tester.runAsync(
        () => db.importPaths([tmp.path], mediaLibraryId: lib!.id),
      );
      final resource =
          (await tester.runAsync(() => db.searchResources()))!.resources.first;
      final resId = resource.id;
      final plId = await tester.runAsync(() => db.addPlaylist('Night Watch'));
      await tester.runAsync(() => db.createCollection('Favorites'));
      final node = LocalNodeClient(db, deviceName: 'My Phone');

      await tester.pumpWidget(
        _narrowTestApp(
          home: ResourcePage(node: node, resource: resource),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('加入片单'), findsOneWidget);
      await tester.tap(find.text('加入片单'));
      await tester.pumpAndSettle();

      expect(find.text('片单与合集'), findsOneWidget);
      expect(find.text('Night Watch'), findsOneWidget);
      expect(find.text('本地合集'), findsOneWidget);
      expect(find.text('Favorites'), findsOneWidget);

      await tester.tap(find.text('Night Watch'));
      await tester.pumpAndSettle();
      final updated = (await tester.runAsync(() => db.getPlaylists()))!;
      expect(
        updated.firstWhere((p) => p.id == plId).containsResource(resId),
        isTrue,
      );

      await tester.tap(find.text('Favorites'));
      await tester.pumpAndSettle();
      expect(
        await tester.runAsync(() => db.getCollectionIdsForResource(resId)),
        isNotEmpty,
      );
      expect(tester.takeException(), isNull);
    });
  });

  group('B2: Multi-endpoint LAN + Public/VPN failover', () {
    test('ServerProfile prefers LAN first and swaps primary/alternate cleanly', () {
      final p = ServerProfile(
        id: 'srv-home',
        name: 'Home PC',
        baseUrl: 'https://home.example.com',
        lastConnectedAt: DateTime(2026, 5, 1),
        alternateUrls: const ['http://192.168.1.10:34567'],
      );
      expect(ServerProfile.isLikelyLanUrl('http://192.168.1.10:34567'), isTrue);
      expect(ServerProfile.isLikelyLanUrl('https://home.example.com'), isFalse);
      expect(ServerProfile.isLikelyLanUrl('http://100.64.0.12:34567'), isFalse);
      expect(p.failoverOrder, [
        'http://192.168.1.10:34567',
        'https://home.example.com',
      ]);

      // Switching from remote back to LAN preserves remote as alternate.
      final merged = ServerProfileStore.merge(
        [p],
        ServerProfile(
          id: 'srv-home',
          name: 'Home PC',
          baseUrl: 'http://192.168.1.10:34567',
          lastConnectedAt: DateTime(2026, 5, 2),
        ),
      );
      expect(merged.single.baseUrl, 'http://192.168.1.10:34567');
      expect(merged.single.alternateUrls, ['https://home.example.com']);
    });

    test('ConnectionController.connectProfile fails over from unreachable LAN to remote URL', () async {
      TestWidgetsFlutterBinding.ensureInitialized();
      SharedPreferences.setMockInitialValues({});
      FlutterSecureStorage.setMockInitialValues({});
      final store = ServerProfileStore();
      final profile = ServerProfile(
        id: 'srv-home',
        name: 'Home PC',
        baseUrl: 'http://192.168.1.10:34567',
        lastConnectedAt: DateTime(2026, 5, 1),
        alternateUrls: const ['https://home.example.com'],
      );
      await store.save(profile);

      final probedUrls = <String>[];
      final container = ProviderContainer(
        overrides: [
          apiClientFactoryProvider.overrideWithValue(
            (
              String baseUrl, {
              credentials,
              Duration clockOffset = Duration.zero,
              String? accessSessionCookie,
              onDenied,
              Duration connectTimeout = const Duration(seconds: 6),
            }) {
              return BakabaseApiClient(
                baseUrl,
                credentials: credentials,
                clockOffset: clockOffset,
                accessSessionCookie: accessSessionCookie,
                onDenied: onDenied,
                connectTimeout: connectTimeout,
                httpClientAdapter: _StubHttpAdapter((options) async {
                  if (options.path == '/remote-access/server-info') {
                    probedUrls.add(baseUrl);
                    if (baseUrl.contains('192.168.1.10')) {
                      throw DioException(
                        requestOptions: options,
                        type: DioExceptionType.connectionTimeout,
                        message: 'LAN unreachable',
                      );
                    }
                    return _jsonBody({
                      'code': 0,
                      'data': {
                        'id': 'srv-home',
                        'name': 'Home PC',
                        'appVersion': '2.5.0',
                        'protocolVersion': 1,
                        'requirePairing': false,
                        'accessMode': 2,
                      },
                    });
                  }
                  if (options.path == '/media-library-v2') {
                    return _jsonBody({'code': 0, 'data': []});
                  }
                  return _jsonBody({'code': 0, 'data': {}});
                }),
              );
            },
          ),
        ],
      );
      addTearDown(container.dispose);

      await container
          .read(connectionProvider.notifier)
          .connectProfile(profile);

      final state = container.read(connectionProvider);
      expect(probedUrls, [
        'http://192.168.1.10:34567',
        'https://home.example.com',
      ]);
      expect(state, isA<Connected>());
      expect((state as Connected).api.baseUrl, 'https://home.example.com');

      // Ensure LAN address was preserved as an alternate!
      final saved = await store.load();
      expect(saved.single.baseUrl, 'https://home.example.com');
      expect(saved.single.alternateUrls, ['http://192.168.1.10:34567']);
    });

    testWidgets('showServerEndpointsSheet adds and persists fallback URLs', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final profile = ServerProfile(
        id: 'srv-1',
        name: 'NAS',
        baseUrl: 'http://192.168.1.5:34567',
        lastConnectedAt: DateTime(2026, 5, 1),
      );
      await ServerProfileStore().save(profile);

      await tester.pumpWidget(
        _narrowTestApp(
          home: Scaffold(
            body: Consumer(
              builder: (ctx, ref, _) => ElevatedButton(
                onPressed: () => showServerEndpointsSheet(
                  context: ctx,
                  ref: ref,
                  profile: profile,
                ),
                child: const Text('Manage Endpoints'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Manage Endpoints'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), 'https://nas.example.com/');
      await tester.tap(find.text('添加'));
      await tester.pumpAndSettle();

      expect(find.text('https://nas.example.com'), findsOneWidget);
      final persisted = await ServerProfileStore().load();
      expect(persisted.single.alternateUrls, ['https://nas.example.com']);
      expect(tester.takeException(), isNull);
    });
  });

  group('D2: In-app APK download & PackageInstaller launch', () {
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

    test('downloads APK into cache/updates and handles permission + install', () async {
      final tempDir = await Directory.systemTemp.createTemp('bakabase_apk_test_');
      addTearDown(() => tempDir.delete(recursive: true));

      final fakePlatform = _FakeNativePlatformBridge(
        isAndroid: true,
        canInstall: false,
      );
      addTearDown(fakePlatform.dispose);

      final fakeApkBytes = Uint8List.fromList(List.generate(2048, (i) => i % 256));
      final dio = Dio()
        ..httpClientAdapter = _StubHttpAdapter((options) async {
          if (options.uri.path.endsWith('manifest.json')) {
            return _jsonBody({
              'version': '2.1.0',
              'publishedAt': '2026-12-24T06:00:00Z',
              'releaseUrl': 'https://example.com/release',
              'sidestoreSourceUrl': '',
              'files': [
                {
                  'name': 'bakabase-mobile-2.1.0-android-arm64-v8a.apk',
                  'platform': 'android-arm64-v8a',
                  'size': fakeApkBytes.length,
                  'githubUrl': 'https://example.com/github.apk',
                  'cdnUrl': 'https://example.com/cdn.apk',
                },
              ],
            });
          }
          return ResponseBody.fromBytes(
            fakeApkBytes,
            200,
            headers: {
              Headers.contentLengthHeader: ['${fakeApkBytes.length}'],
            },
          );
        });

      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.0.0',
        abiLoader: () async => const ['arm64-v8a'],
        platform: fakePlatform,
        tempDirLoader: () async => tempDir,
        isIosOverride: false,
      );

      await ctrl.checkForUpdates();
      expect(ctrl.supportsInAppInstall, isTrue);

      // First install attempt hits missing unknown-sources permission.
      final firstResult = await ctrl.downloadAndInstall();
      expect(firstResult, isFalse);
      expect(ctrl.state.downloading, isFalse);
      expect(ctrl.state.downloadedFilePath, isNotNull);
      expect(File(ctrl.state.downloadedFilePath!).existsSync(), isTrue);
      expect(ctrl.state.needsInstallPermission, isTrue);
      expect(fakePlatform.installedApks, isEmpty);

      // Once user grants permission and taps "Install now", PackageInstaller fires.
      fakePlatform.canInstall = true;
      final secondResult = await ctrl.installDownloadedApk();
      expect(secondResult, isTrue);
      expect(ctrl.state.needsInstallPermission, isFalse);
      expect(fakePlatform.installedApks, [ctrl.state.downloadedFilePath]);
    });

    testWidgets('DevicesAndSettingsPage renders in-app install controls cleanly on Android', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final tempDir = Directory.systemTemp.createTempSync('bakabase_apk_ui_');
      addTearDown(() {
        if (tempDir.existsSync()) tempDir.deleteSync(recursive: true);
      });

      final fakePlatform = _FakeNativePlatformBridge(
        isAndroid: true,
        canInstall: false,
      );
      addTearDown(fakePlatform.dispose);

      final fakeApkBytes = Uint8List.fromList([1, 2, 3, 4]);
      final dio = Dio()
        ..httpClientAdapter = _StubHttpAdapter((options) async {
          if (options.uri.path.endsWith('manifest.json')) {
            return _jsonBody({
              'version': '2.1.0',
              'publishedAt': '2026-12-24T06:00:00Z',
              'releaseUrl': 'https://example.com/release',
              'sidestoreSourceUrl': '',
              'files': [
                {
                  'name': 'bakabase-mobile-2.1.0-android-arm64-v8a.apk',
                  'platform': 'android-arm64-v8a',
                  'size': fakeApkBytes.length,
                  'githubUrl': 'https://example.com/github.apk',
                  'cdnUrl': 'https://example.com/cdn.apk',
                },
              ],
            });
          }
          return ResponseBody.fromBytes(
            fakeApkBytes,
            200,
            headers: {
              Headers.contentLengthHeader: ['${fakeApkBytes.length}'],
            },
          );
        });

      final ctrl = AppUpdateController(
        dio: dio,
        versionLoader: () async => '2.0.0',
        abiLoader: () async => const ['arm64-v8a'],
        platform: fakePlatform,
        tempDirLoader: () async => tempDir,
        isIosOverride: false,
      );
      await tester.runAsync(() => ctrl.checkForUpdates());

      await tester.pumpWidget(
        _narrowTestApp(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            appUpdateProvider.overrideWith((ref) => ctrl),
          ],
          home: const DevicesAndSettingsPage(),
        ),
      );
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('高速下载'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.ensureVisible(find.text('高速下载'));
      await tester.pumpAndSettle();

      // Run in-app download in real async IO zone and verify permission/install UI!
      await tester.runAsync(() => ctrl.downloadAndInstall());
      await tester.pumpAndSettle();

      expect(find.text('开启安装权限'), findsOneWidget);
      expect(find.text('立即安装'), findsOneWidget);

      await tester.tap(find.text('开启安装权限'));
      await tester.pumpAndSettle();
      expect(fakePlatform.openInstallSettingsCalls, 1);

      fakePlatform.canInstall = true;
      await tester.tap(find.text('立即安装'));
      await tester.pumpAndSettle();
      expect(fakePlatform.installedApks, [ctrl.state.downloadedFilePath]);
      expect(tester.takeException(), isNull);
    });
  });
}

class _FixedConnectionController extends ConnectionController {
  _FixedConnectionController(this._initial);

  final ServerConnectionState _initial;

  @override
  ServerConnectionState build() => _initial;
}
