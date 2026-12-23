import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/api_client.dart';
import 'package:bakabase_mobile/core/generated/server_constants.dart';
import 'package:bakabase_mobile/core/models.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/features/collab/offline_catalog_page.dart';
import 'package:bakabase_mobile/features/collab/remote_downloads_page.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this.handler);

  final Future<Object> Function(RequestOptions options, String bodyText) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final buf = <int>[];
    if (requestStream != null) {
      await for (final chunk in requestStream) {
        buf.addAll(chunk);
      }
    }
    final bodyText = utf8.decode(buf, allowMalformed: true);
    final payload = await handler(options, bodyText);
    return ResponseBody.fromString(
      jsonEncode(payload),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  sqfliteFfiInit();

  test('RemoteAcquisitionTask & RemoteDownloadTask parse server payloads accurately', () {
    final waiting = RemoteAcquisitionTask.fromJson({
      'id': 42,
      'title': 'Secret Comic Pack',
      'stage': 'attention',
      'status': 2,
      'waitReason': 3,
      'waitPromptJson': '{"field":"password"}',
      'isFinished': false,
    });
    expect(waiting.displayTitle, 'Secret Comic Pack');
    expect(waiting.needsUserInput, isTrue);

    final done = RemoteAcquisitionTask.fromJson({
      'id': 43,
      'resourceName': 'Completed Vol 1',
      'stage': 'completed',
      'isFinished': true,
    });
    expect(done.displayTitle, 'Completed Vol 1');
    expect(done.needsUserInput, isFalse);

    final dl = RemoteDownloadTask.fromJson({
      'id': 'dl-1',
      'name': 'Episode 01.mkv',
      'status': 'Running',
      'progress': 65,
    });
    expect(dl.progress, closeTo(0.65, 0.001));
  });

  test('archiveUploadLocalFile posts multipart file + mediaLibraryId and parses result', () async {
    final tempDir = await Directory.systemTemp.createTemp('bakabase_p4_up_');
    addTearDown(() => tempDir.deleteSync(recursive: true));

    final sampleFile = File(p.join(tempDir.path, 'chapter1.cbz'))
      ..writeAsBytesSync([0x50, 0x4B, 0x03, 0x04, 1, 2, 3, 4]);

    String? capturedPath;
    String? capturedBody;
    final api = BakabaseApiClient(
      'http://stub.local',
      httpClientAdapter: _StubAdapter((opts, body) async {
        capturedPath = '${opts.method} ${opts.path}';
        capturedBody = body;
        return {
          'code': 0,
          'data': {
            'resourceId': 777,
            'savedPath': '/data/mobile-inbox/comics/chapter1.cbz',
            'mediaLibraryId': 5,
          },
        };
      }),
    );

    final res = await api.archiveUploadLocalFile(
      sampleFile,
      mediaLibraryId: 5,
      subFolder: 'comics',
    );
    expect(capturedPath, 'POST /resource/archive-upload');
    expect(res.resourceId, 777);
    expect(res.mediaLibraryId, 5);
    expect(capturedBody, contains('chapter1.cbz'));
    expect(capturedBody, contains('comics'));
  });

  test('LocalLibraryDatabase saves, searches, lists, and clears offline remote catalog cache', () async {
    final db = await LocalLibraryDatabase.openWithFactory(
      databaseFactoryFfiNoIsolate,
      inMemoryDatabasePath,
    );
    addTearDown(db.close);

    await db.saveRemoteCatalogSnapshot(
      serverId: 'nas-01',
      serverName: 'Home NAS',
      resources: const [
        ResourceSummary(
          id: 10,
          path: '/nas/anime/bocchi',
          displayName: 'Bocchi the Rock!',
          pinned: true,
          likeCount: 3,
          rating: 4.5,
          mediaLibraries: [ResourceBadgeInfo(id: 1, name: 'Anime', color: '#BC9BFF')],
          properties: [
            ResourcePropertyDisplay(
              pool: PropertyPool.custom,
              propertyId: 2,
              name: 'Genre',
              type: PropertyType.tags,
              displayValues: ['Music', 'Comedy'],
            ),
          ],
        ),
        ResourceSummary(
          id: 11,
          path: '/nas/manga/frieren',
          displayName: 'Frieren Vol 1',
          mediaLibraries: [ResourceBadgeInfo(id: 2, name: 'Manga')],
        ),
      ],
    );

    final metas = await db.getRemoteCatalogMeta();
    expect(metas.length, 1);
    expect(metas.first.serverName, 'Home NAS');
    expect(metas.first.itemCount, 2);

    final all = await db.searchRemoteCatalogCache('nas-01');
    expect(all.totalCount, 2);
    expect(all.resources.first.displayName, 'Bocchi the Rock!');

    final byTag = await db.searchRemoteCatalogCache('nas-01', keyword: 'Music');
    expect(byTag.totalCount, 1);
    expect(byTag.resources.single.id, 10);

    await db.clearRemoteCatalogCache('nas-01');
    expect(await db.getRemoteCatalogMeta(), isEmpty);
  });

  testWidgets('RemoteDownloadsPage feeds URL, unlocks waiting password task, and retries downloads', (tester) async {
    final received = <String, String>{};
    final api = BakabaseApiClient(
      'http://stub.local',
      httpClientAdapter: _StubAdapter((opts, body) async {
        received['${opts.method} ${opts.path}'] = body;
        if (opts.method == 'GET' && opts.path == '/acquisition') {
          return {
            'code': 0,
            'data': [
              {
                'id': 9,
                'title': 'Encrypted Archive Vol 3',
                'stage': 'attention',
                'status': 2,
                'waitReason': 1,
                'isFinished': false,
              },
            ],
          };
        }
        if (opts.method == 'GET' && opts.path == '/download-center/tasks') {
          return {
            'code': 0,
            'data': [
              {
                'id': 'dl-99',
                'name': 'Movie_4K.mkv',
                'status': 'Failed',
                'progress': 40,
              },
            ],
          };
        }
        if (opts.method == 'POST' && opts.path == '/acquisition/from-url') {
          return {
            'code': 0,
            'data': {'id': 10, 'title': 'New Link', 'stage': 'running'},
          };
        }
        return {'code': 0};
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: BakaTheme.dark(),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        locale: const Locale('en'),
        home: RemoteDownloadsPage(api: api, serverName: 'Home NAS'),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Encrypted Archive Vol 3'), findsOneWidget);
    expect(find.text('INPUT NEEDED'), findsOneWidget);

    // 1. Feed URL.
    await tester.enterText(find.byType(TextField).first, 'https://example.com/item/1');
    await tester.tap(find.text('Send to server'));
    await tester.pumpAndSettle();
    expect(received['POST /acquisition/from-url'], contains('https://example.com/item/1'));

    // 2. Submit extraction password for waiting task.
    await tester.tap(find.text('Provide password / resume'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'baka123');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(received['POST /acquisition/9/resume'], contains('baka123'));

    // 3. Switch to Downloads tab and tap Retry.
    await tester.tap(find.text('Downloads (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Movie_4K.mkv'), findsOneWidget);
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(received.containsKey('POST /download-center/tasks/dl-99/retry'), isTrue);
  });

  testWidgets('OfflineCatalogPage renders and searches cached PC/NAS catalog offline', (tester) async {
    final db = await LocalLibraryDatabase.openWithFactory(
      databaseFactoryFfiNoIsolate,
      inMemoryDatabasePath,
    );
    addTearDown(db.close);

    await db.saveRemoteCatalogSnapshot(
      serverId: 'nas-1',
      serverName: 'Studio NAS',
      resources: const [
        ResourceSummary(id: 1, path: '/a', displayName: 'Cyberpunk Artbook'),
        ResourceSummary(id: 2, path: '/b', displayName: 'Ghibli OST'),
      ],
    );
    final meta = (await db.getRemoteCatalogMeta()).single;

    await tester.pumpWidget(
      ProviderScope(
        overrides: [localDatabaseProvider.overrideWith((ref) async => db)],
        child: MaterialApp(
          theme: BakaTheme.dark(),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          locale: const Locale('en'),
          home: OfflineCatalogPage(meta: meta),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Cyberpunk Artbook'), findsOneWidget);
    expect(find.text('Ghibli OST'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Ghibli');
    await tester.pumpAndSettle();
    expect(find.text('Ghibli OST'), findsOneWidget);
    expect(find.text('Cyberpunk Artbook'), findsNothing);
  });
}
