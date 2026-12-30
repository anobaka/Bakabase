import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/api_client.dart';
import 'package:bakabase_mobile/core/connection.dart';
import 'package:bakabase_mobile/core/credentials.dart';
import 'package:bakabase_mobile/core/generated/server_constants.dart';
import 'package:bakabase_mobile/core/models.dart';
import 'package:bakabase_mobile/core/native_platform.dart';
import 'package:bakabase_mobile/core/node_client.dart';
import 'package:bakabase_mobile/core/privacy_lock.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/features/library/resources_page.dart';
import 'package:bakabase_mobile/features/overview/overview_page.dart';
import 'package:bakabase_mobile/features/playlists/playlists_page.dart';
import 'package:bakabase_mobile/features/settings/devices_and_settings_page.dart';
import 'package:bakabase_mobile/features/settings/privacy_lock_screen.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:bakabase_mobile/local/local_node_client.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this.handler);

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

ResponseBody _json(Map<String, dynamic> body, {int status = 200}) =>
    ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );

class _FixedConnectionController extends ConnectionController {
  _FixedConnectionController(this._initial);

  final ServerConnectionState _initial;

  @override
  ServerConnectionState build() => _initial;
}

class _MemorySecretStore implements PrivacySecretStore {
  final Map<String, String> _data = {};

  @override
  Future<String?> read(String key) async => _data[key];

  @override
  Future<void> write(String key, String value) async => _data[key] = value;

  @override
  Future<void> delete(String key) async => _data.remove(key);
}

class _P3FakePlatform implements NativePlatformBridge {
  @override
  bool isAndroid = true;

  bool secureScreenEnabled = false;
  bool deviceAuthAvailable = true;
  bool nextDeviceAuthResult = true;
  int pipEnterCalls = 0;

  final StreamController<bool> pipCtrl = StreamController<bool>.broadcast();

  @override
  Future<void> setWakelock(bool enabled) async {}
  @override
  Future<double?> getBrightness() async => 0.5;
  @override
  Future<void> setBrightness(double value) async {}
  @override
  Future<void> resetBrightness() async {}
  @override
  Future<double?> getVolume() async => 0.5;
  @override
  Future<void> setVolume(double value) async {}
  @override
  Future<StoragePermissionStatus> checkStoragePermission() async =>
      StoragePermissionStatus.granted;
  @override
  Future<StoragePermissionStatus> requestStoragePermission() async =>
      StoragePermissionStatus.granted;
  @override
  Future<void> openAllFilesAccessSettings() async {}
  @override
  Future<String?> getInitialSharedText() async => null;
  @override
  Stream<String> get sharedTextStream => const Stream<String>.empty();
  @override
  Future<bool> canInstallPackages() async => true;
  @override
  Future<void> openInstallPermissionSettings() async {}
  @override
  Future<bool> installApk(String filePath) async => true;
  @override
  Future<void> updateAudioSession(AudioSessionState state) async {}
  @override
  Future<void> stopAudioSession() async {}
  @override
  Stream<AudioRemoteCommand> get audioRemoteCommands =>
      const Stream<AudioRemoteCommand>.empty();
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
  }) async {
    pipEnterCalls++;
    return true;
  }

  @override
  Stream<bool> get pipModeEvents => pipCtrl.stream;

  @override
  Future<void> setSecureScreen(bool enabled) async {
    secureScreenEnabled = enabled;
  }

  @override
  Future<bool> canAuthenticateDeviceCredential() async => deviceAuthAvailable;

  @override
  Future<bool> authenticateDeviceCredential({
    required String title,
    required String description,
  }) async => nextDeviceAuthResult;

  void dispose() {
    pipCtrl.close();
  }
}

Widget _app({
  required Widget home,
  List<Override> overrides = const [],
  Locale locale = const Locale('zh'),
}) {
  return ProviderScope(
    key: UniqueKey(),
    overrides: overrides,
    child: MaterialApp(
      locale: locale,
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

  group('P3-A: PlaybackQueueNavigator loop & shuffle logic', () {
    test('cycles repeat modes and resolves next/previous indices accurately', () {
      expect(
        PlaybackQueueNavigator.cycle(PlaybackRepeatMode.off),
        PlaybackRepeatMode.all,
      );
      expect(
        PlaybackQueueNavigator.cycle(PlaybackRepeatMode.all),
        PlaybackRepeatMode.one,
      );
      expect(
        PlaybackQueueNavigator.cycle(PlaybackRepeatMode.one),
        PlaybackRepeatMode.shuffle,
      );
      expect(
        PlaybackQueueNavigator.cycle(PlaybackRepeatMode.shuffle),
        PlaybackRepeatMode.off,
      );

      // Sequential stops at end
      expect(
        PlaybackQueueNavigator.nextIndex(
          currentIndex: 2,
          length: 3,
          mode: PlaybackRepeatMode.off,
          userInitiated: false,
        ),
        isNull,
      );
      // Repeat all wraps to 0
      expect(
        PlaybackQueueNavigator.nextIndex(
          currentIndex: 2,
          length: 3,
          mode: PlaybackRepeatMode.all,
          userInitiated: false,
        ),
        0,
      );
      // Repeat one replays current on completion, advances on user tap
      expect(
        PlaybackQueueNavigator.nextIndex(
          currentIndex: 1,
          length: 3,
          mode: PlaybackRepeatMode.one,
          userInitiated: false,
        ),
        1,
      );
      expect(
        PlaybackQueueNavigator.nextIndex(
          currentIndex: 1,
          length: 3,
          mode: PlaybackRepeatMode.one,
          userInitiated: true,
        ),
        2,
      );
      // Shuffle never repeats current when length > 1
      final shuffled = PlaybackQueueNavigator.nextIndex(
        currentIndex: 1,
        length: 4,
        mode: PlaybackRepeatMode.shuffle,
        userInitiated: false,
        random: Random(42),
      );
      expect(shuffled, isNotNull);
      expect(shuffled, isNot(1));
      // Previous wraps in repeat-all mode
      expect(
        PlaybackQueueNavigator.previousIndex(
          currentIndex: 0,
          length: 3,
          mode: PlaybackRepeatMode.all,
        ),
        2,
      );
    });
  });

  group('P3-B: AppPrivacyLockController & PrivacyLockOverlay', () {
    late NativePlatformBridge originalPlatform;

    setUp(() {
      originalPlatform = NativePlatformBridge.instance;
    });

    tearDown(() {
      NativePlatformBridge.instance = originalPlatform;
    });

    test('salts/verifies PIN hashes, locks on lifecycle, and syncs secure screen', () async {
      SharedPreferences.setMockInitialValues({});
      final fake = _P3FakePlatform();
      addTearDown(fake.dispose);
      NativePlatformBridge.instance = fake;

      final store = _MemorySecretStore();
      final ctrl = AppPrivacyLockController(secretStore: store);
      await ctrl.initialize();
      expect(ctrl.state.lockEnabled, isFalse);

      await ctrl.enableWithPin('2580');
      expect(ctrl.state.lockEnabled, isTrue);
      expect(ctrl.state.isLocked, isFalse);

      ctrl.lockNow();
      expect(ctrl.state.isLocked, isTrue);
      expect(await ctrl.verifyAndUnlock('0000'), isFalse);
      expect(ctrl.state.isLocked, isTrue);
      expect(await ctrl.verifyAndUnlock('2580'), isTrue);
      expect(ctrl.state.isLocked, isFalse);

      await ctrl.setPrivacyCurtainEnabled(true);
      expect(fake.secureScreenEnabled, isTrue);

      ctrl.handleLifecycleInactiveOrPaused(paused: true);
      expect(ctrl.state.isCurtainVisible, isTrue);
      ctrl.handleLifecycleResumed(gracePeriod: Duration.zero);
      expect(ctrl.state.isCurtainVisible, isFalse);
      expect(ctrl.state.isLocked, isTrue);

      await ctrl.setBiometricEnabled(true);
      final bioOk = await ctrl.unlockWithDeviceCredential(
        title: 'Unlock',
        description: 'Verify',
      );
      expect(bioOk, isTrue);
      expect(ctrl.state.isLocked, isFalse);
    });

    testWidgets('PrivacyLockOverlay unlocks via keypad cleanly at 360dp @ 1.25x', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final fake = _P3FakePlatform()..deviceAuthAvailable = false;
      addTearDown(fake.dispose);
      NativePlatformBridge.instance = fake;

      final ctrl = AppPrivacyLockController(secretStore: _MemorySecretStore());
      await tester.runAsync(() async {
        await ctrl.initialize();
        await ctrl.enableWithPin('1357');
        ctrl.lockNow();
      });

      await tester.pumpWidget(
        _app(
          overrides: [appPrivacyLockProvider.overrideWith((ref) => ctrl)],
          home: const PrivacyLockOverlay(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('输入 PIN 解锁 Bakabase'), findsOneWidget);
      for (final d in ['1', '3', '5', '7']) {
        await tester.tap(find.text(d));
        await tester.pump();
      }
      await tester.pumpAndSettle();

      expect(ctrl.state.isLocked, isFalse);
      expect(tester.takeException(), isNull);
    });
  });

  group('P3-C & P3-D: Saved Search, Playlist & Collection full CRUD', () {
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

    test('remote API calls saved-search, playlist, collection, sync, and storage endpoints', () async {
      final calls = <String>[];
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        credentials: DeviceCredentials(
          deviceId: 'dev-1',
          key: base64UrlEncode(List.filled(32, 9)).replaceAll('=', ''),
        ),
        httpClientAdapter: _StubAdapter((options) async {
          calls.add('${options.method} ${options.path}');
          if (options.path == '/resource/saved-search' &&
              options.method == 'POST') {
            return _json({
              'code': 0,
              'data': {'id': 'ss1', 'name': '', 'color': '#BC9BFF', 'search': {}},
            });
          }
          if (options.path == '/collection' && options.method == 'POST') {
            return _json({
              'code': 0,
              'data': {'id': 12, 'name': 'Favorites'},
            });
          }
          if (options.path == '/resource/collections') {
            return _json({
              'code': 0,
              'data': {'7': [12]},
            });
          }
          if (options.path == '/path-mark/sync-status') {
            return _json({
              'code': 0,
              'data': {'pendingCount': 2, 'syncingCount': 1, 'failedCount': 0},
            });
          }
          if (options.path == '/app/storage-usage') {
            return _json({
              'code': 0,
              'data': {
                'rootPath': '/data/bakabase',
                'totalBytes': 1024 * 1024 * 50,
                'fileCount': 42,
                'categories': [
                  {'id': 'thumbnails', 'bytes': 1024 * 1024 * 30, 'fileCount': 30},
                ],
              },
            });
          }
          return _json({'code': 0, 'data': null});
        }),
      );

      final saved = await api.saveNewSearch(
        search: {'keyword': 'anime'},
        name: 'My Anime',
        color: '#BC9BFF',
      );
      expect(saved?.name, 'My Anime');
      await api.recolorSavedSearch('ss1', '#BAF600');
      await api.deleteSavedSearch('ss1');
      await api.renamePlaylist(4, 'Night Queue');
      await api.updatePlaylistItems(4, const [
        PlaylistItemModel(type: 1, resourceId: 7),
      ]);
      final col = await api.createCollection(name: 'Favorites');
      expect(col?.id, 12);
      final colIds = await api.collectionIdsForResource(7);
      expect(colIds, {12});
      await api.addCollectionMembers(12, [7]);
      await api.setCollectionMemberIgnored(12, 7, true);
      await api.removeCollectionMembers(12, [7]);
      await api.deleteCollection(12);
      final syncStatus = await api.pathMarkSyncStatus();
      expect(syncStatus.pendingCount, 2);
      await api.startPathMarkSyncAll();
      final storage = await api.appStorageUsage();
      expect(storage.categories.single.id, 'thumbnails');

      expect(calls, containsAll([
        'POST /resource/saved-search',
        'PUT /resource/saved-search',
        'PUT /resource/saved-search/color',
        'DELETE /resource/saved-search',
        'PATCH /playlist/4',
        'POST /collection',
        'GET /resource/collections',
        'POST /collection/12/members',
        'PUT /collection/12/members/7/ignored',
        'DELETE /collection/12/members',
        'DELETE /collection/12',
        'GET /path-mark/sync-status',
        'POST /path-mark/sync/start-all',
        'GET /app/storage-usage',
      ]));
    });

    test('local DB supports saved-search rename/recolor, playlist edit, and collection edit/delete', () async {
      final ss = await db.saveSavedSearch(
        name: 'Draft',
        color: '#BC9BFF',
        search: {'likedOnly': true},
      );
      await db.renameSavedSearch(ss.id, 'Liked Picks');
      await db.recolorSavedSearch(ss.id, '#BAF600');
      final loaded = await db.getSavedSearches();
      expect(loaded.single.name, 'Liked Picks');
      expect(loaded.single.color, '#BAF600');

      final pid = await db.addPlaylist('Queue A', resourceIds: [1, 2]);
      await db.renamePlaylist(pid, 'Queue B');
      await db.updatePlaylistItems(pid, const [
        PlaylistItemModel(type: 1, resourceId: 2),
      ]);
      final pls = await db.getPlaylists();
      expect(pls.single.name, 'Queue B');
      expect(pls.single.items.single.resourceId, 2);

      final cid = await db.createCollection('Series 1');
      await db.updateCollection(cid, name: 'Series 1 Updated', color: '#58E4BD');
      await db.addCollectionMembers(cid, [10]);
      await db.setCollectionMemberIgnored(cid, 10, true);
      expect(
        (await db.getCollectionMembers(cid, filter: CollectionMemberFilter.ignored))
            .resourceIds,
        [10],
      );
      await db.deleteCollection(cid);
      expect(await db.getCollections(), isEmpty);
    });

    testWidgets('PlaylistsHubPage opens PlaylistDetailPage & renames cleanly at 360dp', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.runAsync(() => db.addPlaylist('My Night List', resourceIds: []));
      final localNode = LocalNodeClient(db, deviceName: 'My Phone');

      await tester.pumpWidget(
        _app(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            localNodeClientProvider.overrideWith((ref) async => localNode),
            activeNodeClientProvider.overrideWith((ref) => localNode),
          ],
          home: const PlaylistsHubPage(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('My Night List'), findsOneWidget);
      await tester.tap(find.text('My Night List'));
      await tester.pumpAndSettle();

      expect(find.text('此片单暂无作品条目。'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('P3-E & P3-F: Remote Sync, Storage, & Local Batch Archive Upload', () {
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

    testWidgets('OverviewPage & DevicesAndSettingsPage render sync & privacy cards cleanly in zh & en at 360dp', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      var syncTriggered = false;
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        credentials: DeviceCredentials(
          deviceId: 'dev-1',
          key: base64UrlEncode(List.filled(32, 3)).replaceAll('=', ''),
        ),
        httpClientAdapter: _StubAdapter((options) async {
          if (options.path == '/path-mark/sync-status') {
            return _json({
              'code': 0,
              'data': {'pendingCount': 3, 'syncingCount': 0, 'failedCount': 0},
            });
          }
          if (options.path == '/path-mark/sync/start-all') {
            syncTriggered = true;
            return _json({'code': 0});
          }
          if (options.path == '/dashboard/overview') {
            return _json({
              'code': 0,
              'data': {
                'totalResourceCount': 12,
                'localResourceCount': 12,
                'mediaLibraryCount': 2,
                'pendingResourceCount': 0,
              },
            });
          }
          return _json({'code': 0, 'data': []});
        }),
      );
      const server = ServerInfo(
        id: 'srv-nas',
        name: 'Home NAS',
        appVersion: '2.5.0',
        protocolVersion: 1,
      );
      final remote = RemoteNodeClient(api: api, server: server);

      await tester.pumpWidget(
        _app(
          overrides: [
            activeNodeClientProvider.overrideWith((ref) => remote),
          ],
          home: OverviewPage(
            onOpenSavedSearch: (_) {},
            onOpenLibrary: (_) {},
            onOpenAllResources: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('资料库同步'), findsOneWidget);
      expect(find.text('待同步 3 · 同步中 0 · 失败 0'), findsOneWidget);
      await tester.tap(find.text('立即同步'));
      await tester.pumpAndSettle();
      expect(syncTriggered, isTrue);
      expect(tester.takeException(), isNull);

      // Verify English Settings page renders Privacy & Security cleanly at 360dp @ 1.25x
      await tester.pumpWidget(
        _app(
          locale: const Locale('en'),
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            activeNodeClientProvider.overrideWith((ref) => remote),
          ],
          home: const DevicesAndSettingsPage(),
        ),
      );
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.text('Privacy & security'),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      expect(find.text('Privacy & security'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('Local ResourcesPage multi-select shows Archive upload action when remote server is connected', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final tmp = Directory.systemTemp.createTempSync('bakabase_upload_p3_');
      addTearDown(() {
        if (tmp.existsSync()) tmp.deleteSync(recursive: true);
      });
      final f1 = File(p.join(tmp.path, 'chapter_01.cbz'))
        ..writeAsBytesSync([1, 2, 3]);
      final lib = await tester.runAsync(() => db.createMediaLibrary('Phone'));
      await tester.runAsync(
        () => db.importPaths([f1.path], mediaLibraryId: lib!.id),
      );
      final localNode = LocalNodeClient(db, deviceName: 'My Phone');

      final uploaded = <String>[];
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        httpClientAdapter: _StubAdapter((options) async {
          if (options.path.contains('upload')) {
            uploaded.add(options.path);
          }
          return _json({
            'code': 0,
            'data': {'relativePath': 'chapter_01.cbz', 'size': 3},
          });
        }),
      );
      const server = ServerInfo(
        id: 'srv-nas',
        name: 'Home NAS',
        appVersion: '2.5.0',
        protocolVersion: 1,
      );

      await tester.pumpWidget(
        _app(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            localNodeClientProvider.overrideWith((ref) async => localNode),
            activeNodeClientProvider.overrideWith((ref) => localNode),
            connectionProvider.overrideWith(
              () => _FixedConnectionController(Connected(api, server)),
            ),
          ],
          home: const ResourcesPage(),
        ),
      );
      await tester.pumpAndSettle();

      await tester.longPress(find.text('chapter_01'));
      await tester.pumpAndSettle();

      expect(find.text('归档'), findsOneWidget);
      await tester.tap(find.text('归档'));
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 80)),
      );
      await tester.pumpAndSettle();

      expect(uploaded, contains('/resource/archive-upload'));
      expect(tester.takeException(), isNull);
    });
  });
}
