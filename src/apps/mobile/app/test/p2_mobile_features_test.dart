import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/api_client.dart';
import 'package:bakabase_mobile/core/connection.dart';
import 'package:bakabase_mobile/core/credentials.dart';
import 'package:bakabase_mobile/core/federated_search.dart';
import 'package:bakabase_mobile/core/generated/server_constants.dart';
import 'package:bakabase_mobile/core/models.dart';
import 'package:bakabase_mobile/core/native_platform.dart';
import 'package:bakabase_mobile/core/node_client.dart';
import 'package:bakabase_mobile/core/offline_media_manager.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/features/collab/offline_media_page.dart';
import 'package:bakabase_mobile/features/library/resources_page.dart';
import 'package:bakabase_mobile/features/preference/preference_triage_page.dart';
import 'package:bakabase_mobile/features/reader/reader_page.dart';
import 'package:bakabase_mobile/features/resource/resource_page.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:bakabase_mobile/local/local_node_client.dart';
import 'package:bakabase_mobile/peer/peer_device_store.dart';
import 'package:bakabase_mobile/peer/peer_sharing_controller.dart';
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

class _P2FakePlatform implements NativePlatformBridge {
  @override
  bool isAndroid = true;

  bool volumeKeyPaging = false;
  final List<String> peerKeepAliveStarts = [];
  int peerKeepAliveStops = 0;

  final StreamController<VolumeKeyDirection> volumeCtrl =
      StreamController<VolumeKeyDirection>.broadcast();
  final StreamController<void> peerStopCtrl = StreamController<void>.broadcast();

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
  Future<void> setVolumeKeyPaging(bool enabled) async {
    volumeKeyPaging = enabled;
  }

  @override
  Stream<VolumeKeyDirection> get volumeKeyEvents => volumeCtrl.stream;

  @override
  Future<void> startPeerKeepAlive({
    required String deviceName,
    required String url,
  }) async {
    peerKeepAliveStarts.add('$deviceName|$url');
  }

  @override
  Future<void> stopPeerKeepAlive() async {
    peerKeepAliveStops++;
  }

  @override
  Stream<void> get peerStopRequests => peerStopCtrl.stream;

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
    volumeCtrl.close();
    peerStopCtrl.close();
  }
}

Widget _app({required Widget home, List<Override> overrides = const []}) {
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

  group('A3: ReaderSpreadLayout & ReaderPage advanced controls', () {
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

    test('builds single & double-page spreads and maps page indices accurately', () {
      expect(
        ReaderSpreadLayout.buildSpreads(5, doublePage: false),
        [[0], [1], [2], [3], [4]],
      );
      final spreads = ReaderSpreadLayout.buildSpreads(5, doublePage: true);
      expect(spreads, [[0], [1, 2], [3, 4]]);
      expect(ReaderSpreadLayout.spreadIndexForPage(spreads, 0), 0);
      expect(ReaderSpreadLayout.spreadIndexForPage(spreads, 2), 1);
      expect(ReaderSpreadLayout.spreadIndexForPage(spreads, 4), 2);
    });

    testWidgets('ReaderPage supports 3-zone tap, volume-key paging, and spread toggle', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(400, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final fakePlatform = _P2FakePlatform();
      addTearDown(fakePlatform.dispose);
      NativePlatformBridge.instance = fakePlatform;

      final tmpDir = Directory.systemTemp.createTempSync('bakabase_reader_a3_');
      addTearDown(() {
        if (tmpDir.existsSync()) tmpDir.deleteSync(recursive: true);
      });
      // Minimal valid 1x1 transparent PNG so FileImage decodes cleanly in tests.
      final tinyPng = Uint8List.fromList([
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
        0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00,
        0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
        0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
      ]);

      final node = LocalNodeClient(db, deviceName: 'My Phone');
      final pages = [
        for (var i = 1; i <= 4; i++)
          () {
            final f = File(p.join(tmpDir.path, 'page_$i.png'))
              ..writeAsBytesSync(tinyPng);
            return ResourceMediaItem(
              key: f.path,
              displayName: 'page_$i.png',
              mediaType: MediaType.image,
            );
          }(),
      ];

      await tester.pumpWidget(
        _app(
          home: ReaderPage(
            node: node,
            resourceId: 1,
            title: 'Comic Vol 1',
            pages: pages,
            initialReadingMode: 'ltr',
          ),
        ),
      );
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 50)),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(fakePlatform.volumeKeyPaging, isTrue);
      expect(find.text('1 / 4'), findsOneWidget);

      // Volume down advances to page 2.
      fakePlatform.volumeCtrl.add(VolumeKeyDirection.down);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));
      expect(find.text('2 / 4'), findsOneWidget);

      // Toggle double-page spread: page 2 lives in spread [1, 2] -> "2-3 / 4".
      await tester.tap(find.byTooltip('单页'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('2-3 / 4'), findsOneWidget);

      // Volume up returns to cover page 1.
      fakePlatform.volumeCtrl.add(VolumeKeyDirection.up);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));
      expect(find.text('1 / 4'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('B1: OfflineMediaController & OfflineCachedNodeClient', () {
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

    test('downloads remote media locally, tracks offline progress, and syncs on reconnect', () async {
      final storageDir = await Directory.systemTemp.createTemp(
        'bakabase_offline_b1_',
      );
      addTearDown(() => storageDir.delete(recursive: true));

      final syncedPayloads = <Map<String, dynamic>>[];
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        httpClientAdapter: _StubAdapter((options) async {
          if (options.method == 'PUT' &&
              options.path.startsWith('/play-history/progress/')) {
            syncedPayloads.add(Map<String, dynamic>.from(options.data as Map));
            return _json({
              'code': 0,
              'data': {
                'resourceId': 77,
                'mediaType': MediaType.image,
                'pageIndex': 1,
                'totalPages': 2,
              },
            });
          }
          return _json({'code': 0, 'data': null});
        }),
      );
      const server = ServerInfo(
        id: 'srv-nas',
        name: 'Home NAS',
        appVersion: '2.5.0',
        protocolVersion: 1,
      );
      final remote = RemoteNodeClient(api: api, server: server);

      final fakeImageBytes = Uint8List.fromList([10, 20, 30, 40, 50]);
      final downloadDio = Dio()
        ..httpClientAdapter = _StubAdapter(
          (_) async => ResponseBody.fromBytes(fakeImageBytes, 200),
        );

      final ctrl = OfflineMediaController(
        dbLoader: () async => db,
        dio: downloadDio,
        storageDirLoader: () async => storageDir,
      );

      const resource = ResourceSummary(
        id: 77,
        path: '/nas/comics/vol1',
        displayName: 'Vol 1',
        covers: ['/nas/comics/vol1/cover.jpg'],
      );
      const manifest = ResourceMediaManifest(
        resourceId: 77,
        hasLocalPath: true,
        imageChapters: [
          ResourceMediaChapter(
            title: 'Ch 1',
            pages: [
              ResourceMediaItem(
                key: '/nas/comics/vol1/01.jpg',
                displayName: '01.jpg',
                mediaType: MediaType.image,
              ),
              ResourceMediaItem(
                key: '/nas/comics/vol1/02.jpg',
                displayName: '02.jpg',
                mediaType: MediaType.image,
              ),
            ],
          ),
        ],
      );

      final pkg = await ctrl.downloadResource(
        remote: remote,
        resource: resource,
        manifest: manifest,
      );
      expect(pkg, isNotNull);
      expect(pkg!.manifest.totalImagePages, 2);
      expect(
        File(pkg.manifest.imageChapters.first.pages.first.key).existsSync(),
        isTrue,
      );
      expect(ctrl.state.packages, hasLength(1));

      // Read completely offline and persist progress to outbox.
      final offlineNode = OfflineCachedNodeClient(package: pkg, db: db);
      await offlineNode.saveConsumptionProgress(
        const ConsumptionProgress(
          resourceId: 77,
          itemKey: 'ch1',
          mediaType: MediaType.image,
          pageIndex: 1,
          totalPages: 2,
          readingMode: 'ltr',
          completed: true,
        ),
      );
      await ctrl.refresh();
      expect(ctrl.state.pendingProgressCount, 1);

      // Reconnect -> flush outbox back to server!
      final synced = await ctrl.flushProgressOutbox(Connected(api, server));
      expect(synced, 1);
      expect(syncedPayloads, hasLength(1));
      expect(syncedPayloads.first['pageIndex'], 1);
      expect(ctrl.state.pendingProgressCount, 0);
    });

    testWidgets('OfflineMediaPage renders cached works & pending sync cleanly at 360dp', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.runAsync(
        () => db.saveOfflineMediaPackage(
          serverId: 'srv-1',
          resourceId: 5,
          serverName: 'NAS',
          title: 'Offline Manga Vol.1',
          manifestJson: jsonEncode(
            const ResourceMediaManifest(
              resourceId: 5,
              hasLocalPath: true,
            ).toJson(),
          ),
          totalBytes: 12 * 1024 * 1024,
        ),
      );
      await tester.runAsync(
        () => db.enqueueOfflineProgress(
          'srv-1',
          const ConsumptionProgress(
            resourceId: 5,
            mediaType: MediaType.image,
            pageIndex: 3,
            totalPages: 20,
          ),
        ),
      );

      final ctrl = OfflineMediaController(dbLoader: () async => db);
      await tester.runAsync(() => ctrl.refresh());

      await tester.pumpWidget(
        _app(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            offlineMediaProvider.overrideWith((ref) => ctrl),
          ],
          home: const OfflineMediaPage(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Offline Manga Vol.1'), findsOneWidget);
      expect(find.textContaining('12.0 MB'), findsOneWidget);
      expect(find.text('1 条离线进度待同步'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('C3: Preference APIs & PreferenceTriagePage', () {
    testWidgets('triages recommended cards, submits Like, and supports Undo', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final recordedVerdicts = <(int, int)>[];
      final revokedIds = <int>[];

      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        httpClientAdapter: _StubAdapter((options) async {
          if (options.path == '/resource/search') {
            return _json({
              'code': 0,
              'totalCount': 2,
              'pageIndex': 1,
              'pageSize': 24,
              'data': [
                {
                  'id': 101,
                  'path': '/a',
                  'displayName': 'Top Pick Alpha',
                  'preferenceScore': 0.92,
                  'preferenceTier': 4,
                },
                {
                  'id': 102,
                  'path': '/b',
                  'displayName': 'Second Pick Beta',
                  'preferenceScore': 0.78,
                  'preferenceTier': 3,
                },
              ],
            });
          }
          if (options.path == '/preference/resource/101/diagnosis') {
            return _json({
              'code': 0,
              'data': [
                {
                  'profileId': 1,
                  'profileName': 'Main',
                  'score': 0.92,
                  'tier': 4,
                  'reasons': [
                    {'label': 'Favorite artist'},
                    {'label': 'High-rated tag'},
                  ],
                },
              ],
            });
          }
          if (options.path == '/preference/feedback') {
            final body = options.data as Map;
            recordedVerdicts.add(
              ((body['resourceId'] as num).toInt(), (body['verdict'] as num).toInt()),
            );
            return _json({'code': 0, 'data': {}});
          }
          if (options.path == '/preference/feedback/revoke-target') {
            final body = options.data as Map;
            revokedIds.add((body['resourceId'] as num).toInt());
            return _json({'code': 0});
          }
          if (options.path == '/resource/101/likes') {
            return _json({'code': 0, 'data': 1});
          }
          return _json({'code': 0, 'data': []});
        }),
      );
      const server = ServerInfo(
        id: 'srv-1',
        name: 'Home NAS',
        appVersion: '2.5.0',
        protocolVersion: 1,
      );
      final remote = RemoteNodeClient(api: api, server: server);

      await tester.pumpWidget(
        _app(home: PreferenceTriagePage(node: remote)),
      );
      await tester.pumpAndSettle();

      expect(find.text('Top Pick Alpha'), findsOneWidget);
      expect(find.text('偏好匹配 92%'), findsOneWidget);
      expect(find.text('Favorite artist'), findsOneWidget);

      await tester.tap(find.text('喜欢'));
      await tester.pumpAndSettle();

      expect(recordedVerdicts, [(101, 1)]);
      expect(find.text('Second Pick Beta'), findsOneWidget);

      await tester.tap(find.byTooltip('撤销'));
      await tester.pumpAndSettle();

      expect(revokedIds, [101]);
      expect(find.text('Top Pick Alpha'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('C4: Bulk operations, detail re-enhance & delete', () {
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

    test('remote API sends bulk-delete, bulk property-value, and re-enhance requests', () async {
      final calls = <String>[];
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        httpClientAdapter: _StubAdapter((options) async {
          calls.add('${options.method} ${options.path}');
          return _json({'code': 0});
        }),
      );

      await api.bulkPutPropertyValue(
        [1, 2],
        propertyId: 9,
        isCustomProperty: true,
        value: 'v1',
      );
      await api.reEnhanceResources([1, 2]);
      await api.bulkDeleteResources([1, 2], deleteFiles: true);

      expect(calls, [
        'PUT /resource/bulk/property-value',
        'DELETE /resources/enhancements',
        'POST /resource/bulk-delete',
      ]);
    });

    test('local DB deletes resource record and source file cleanly', () async {
      final tmp = await Directory.systemTemp.createTemp('bakabase_del_c4_');
      addTearDown(() {
        if (tmp.existsSync()) tmp.deleteSync(recursive: true);
      });
      final sampleFile = File(p.join(tmp.path, 'ep01.mp4'))
        ..writeAsBytesSync([1, 2, 3]);
      final lib = await db.createMediaLibrary('Local');
      await db.importPaths([sampleFile.path], mediaLibraryId: lib.id);
      final id = (await db.searchResources()).resources.single.id;

      await db.deleteLocalResources([id], deleteFiles: true);
      expect((await db.searchResources()).resources, isEmpty);
      expect(sampleFile.existsSync(), isFalse);
    });

    testWidgets('ResourcesPage enters multi-select on long-press and marks played in bulk', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final tmp = Directory.systemTemp.createTempSync('bakabase_bulk_ui_');
      addTearDown(() {
        if (tmp.existsSync()) tmp.deleteSync(recursive: true);
      });
      final f1 = File(p.join(tmp.path, 'work_alpha.cbz'))
        ..writeAsBytesSync([1, 2]);
      final lib = await tester.runAsync(() => db.createMediaLibrary('Local'));
      await tester.runAsync(
        () => db.importPaths([f1.path], mediaLibraryId: lib!.id),
      );
      final localNode = LocalNodeClient(db, deviceName: 'My Phone');

      await tester.pumpWidget(
        _app(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
            localNodeClientProvider.overrideWith((ref) async => localNode),
            activeNodeClientProvider.overrideWith((ref) => localNode),
          ],
          home: const ResourcesPage(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('work_alpha'), findsOneWidget);
      await tester.longPress(find.text('work_alpha'));
      await tester.pumpAndSettle();

      expect(find.text('已选 1 项'), findsOneWidget);
      expect(find.text('属性'), findsOneWidget);
      expect(find.text('片单'), findsOneWidget);
      expect(find.text('已播'), findsOneWidget);
      expect(find.text('删除'), findsOneWidget);

      await tester.tap(find.text('已播'));
      await tester.pumpAndSettle();

      final refreshed = (await tester.runAsync(() => db.searchResources()))!;
      expect(refreshed.resources.single.playedAt, isNotNull);
      expect(find.text('已选 1 项'), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('ResourcePage overflow menu triggers re-enhance on paired remote node', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      var reEnhanceCalled = false;
      final api = BakabaseApiClient(
        'http://192.168.1.5:34567',
        credentials: DeviceCredentials(
          deviceId: 'dev-1',
          key: base64UrlEncode(List.filled(32, 7)).replaceAll('=', ''),
        ),
        httpClientAdapter: _StubAdapter((options) async {
          if (options.method == 'DELETE' &&
              options.path == '/resources/enhancements') {
            reEnhanceCalled = true;
            return _json({'code': 0});
          }
          if (options.path.endsWith('/media-manifest')) {
            return _json({
              'code': 0,
              'data': {'resourceId': 55, 'hasLocalPath': true},
            });
          }
          return _json({'code': 0, 'data': null});
        }),
      );
      const server = ServerInfo(
        id: 'srv-1',
        name: 'NAS',
        appVersion: '2.5.0',
        protocolVersion: 1,
      );
      final node = RemoteNodeClient(api: api, server: server);
      const res = ResourceSummary(
        id: 55,
        path: '/nas/item',
        displayName: 'Paired Item',
      );

      await tester.pumpWidget(
        _app(
          home: ResourcePage(node: node, resource: res),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byType(PopupMenuButton<String>));
      await tester.pumpAndSettle();
      expect(find.text('重新刮削'), findsOneWidget);
      expect(find.text('删除资源'), findsOneWidget);

      await tester.tap(find.text('重新刮削'));
      await tester.pumpAndSettle();
      expect(reEnhanceCalled, isTrue);
      expect(tester.takeException(), isNull);
    });
  });

  group('D3: Background peer sharing keep-alive & D4: Federated search', () {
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

    test('PeerSharingController binds Android foreground keep-alive service lifecycle', () async {
      SharedPreferences.setMockInitialValues({});
      final fake = _P2FakePlatform();
      addTearDown(fake.dispose);
      NativePlatformBridge.instance = fake;

      final tmp = await Directory.systemTemp.createTemp('bakabase_peer_d3_');
      addTearDown(() {
        if (tmp.existsSync()) tmp.deleteSync(recursive: true);
      });
      final store = PeerDeviceStore(
        storageFile: File(p.join(tmp.path, 'peer_managers.json')),
      );

      final container = ProviderContainer(
        overrides: [
          localDatabaseProvider.overrideWith((ref) async => db),
          peerSharingProvider.overrideWith(
            (ref) => PeerSharingController(
              ref: ref,
              enableMdns: false,
              enableUdpDiscovery: false,
              deviceStore: store,
            ),
          ),
        ],
      );
      addTearDown(container.dispose);

      final ctrl = container.read(peerSharingProvider);
      await ctrl.startSharing(port: 0);
      expect(ctrl.state.isRunning, isTrue);
      expect(fake.peerKeepAliveStarts, hasLength(1));

      // Notification "Stop" action stops the peer server cleanly.
      fake.peerStopCtrl.add(null);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(ctrl.state.isRunning, isFalse);
      expect(fake.peerKeepAliveStops, greaterThanOrEqualTo(1));
    });

    test('FederatedSearchEngine merges local + remote hits and isolates node failures', () async {
      final tmp = await Directory.systemTemp.createTemp('bakabase_fed_d4_');
      addTearDown(() => tmp.delete(recursive: true));
      final f1 = File(p.join(tmp.path, 'Local Anime.mkv'))
        ..writeAsBytesSync([1]);
      final lib = await db.createMediaLibrary('Phone');
      await db.importPaths([f1.path], mediaLibraryId: lib.id);
      final localNode = LocalNodeClient(db, deviceName: 'My Phone');

      final remoteOkApi = BakabaseApiClient(
        'http://192.168.1.5:34567',
        httpClientAdapter: _StubAdapter((options) async {
          return _json({
            'code': 0,
            'totalCount': 1,
            'pageIndex': 1,
            'pageSize': 40,
            'data': [
              {
                'id': 900,
                'path': '/nas/Remote Anime.mkv',
                'displayName': 'Remote Anime',
                'likeCount': 10,
              },
            ],
          });
        }),
      );
      final remoteFailApi = BakabaseApiClient(
        'http://192.168.1.9:34567',
        httpClientAdapter: _StubAdapter((options) async {
          throw DioException(
            requestOptions: options,
            message: 'Offline server',
          );
        }),
      );

      final result = await FederatedSearchEngine.search(
        nodes: [
          RemoteNodeClient(
            api: remoteOkApi,
            server: const ServerInfo(
              id: 's1',
              name: 'Home NAS',
              appVersion: '2.5.0',
              protocolVersion: 1,
            ),
          ),
          localNode,
          RemoteNodeClient(
            api: remoteFailApi,
            server: const ServerInfo(
              id: 's2',
              name: 'Offline PC',
              appVersion: '2.5.0',
              protocolVersion: 1,
            ),
          ),
        ],
        keyword: 'Anime',
        localLabel: '本机',
      );

      expect(result.hits, hasLength(2));
      expect(result.hits.map((h) => h.sourceLabel).toSet(), {'Home NAS', '本机'});
      expect(result.failedNodeNames, ['Offline PC']);
    });
  });
}
