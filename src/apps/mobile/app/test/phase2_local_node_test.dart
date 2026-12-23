import 'dart:convert';
import 'dart:io';

import 'package:archive/archive.dart';
import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/api_client.dart';
import 'package:bakabase_mobile/core/generated/server_constants.dart';
import 'package:bakabase_mobile/core/list_string.dart';
import 'package:bakabase_mobile/core/models.dart';
import 'package:bakabase_mobile/design/baka_media_image.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/features/shell/main_shell_page.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:bakabase_mobile/local/local_media_inspector.dart';
import 'package:bakabase_mobile/local/local_models.dart';
import 'package:bakabase_mobile/local/local_node_client.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  setUpAll(() {
    sqfliteFfiInit();
  });

  group('ListString round-trip', () {
    test('serializes and deserializes escaped commas and backslashes', () {
      final items = ['tag-1', r'a,b', r'c\d', 'normal'];
      final wire = serializeListString(items);
      expect(deserializeListString(wire), items);
    });
  });

  group('LocalLibraryDatabase & LocalMediaInspector (offline first-class peer)', () {
    late LocalLibraryDatabase db;
    late Directory tempDir;

    setUp(() async {
      db = await LocalLibraryDatabase.openWithFactory(
        databaseFactoryFfiNoIsolate,
        inMemoryDatabasePath,
      );
      tempDir = Directory.systemTemp.createTempSync('bakabase_mobile_p2_');
    });

    tearDown(() async {
      await db.close();
      if (tempDir.existsSync()) {
        tempDir.deleteSync(recursive: true);
      }
    });

    File writeCbz(String filePath, Map<String, List<int>> files) {
      final archive = Archive();
      for (final entry in files.entries) {
        archive.addFile(
          ArchiveFile(entry.key, entry.value.length, entry.value),
        );
      }
      final bytes = ZipEncoder().encode(archive);
      final out = File(filePath);
      out.writeAsBytesSync(bytes);
      return out;
    }

    test('scans PathMark, reads CBZ chapters naturally, matches subtitles, and tracks journal', () async {
      // Build realistic local phone library fixture:
      // 1) A .cbz comic with out-of-order numeric pages
      // 2) An anime folder with cover.jpg, ep01.mkv, ep01.zh.srt
      // 3) A loose FLAC track
      final libRoot = Directory(p.join(tempDir.path, 'Downloads'))..createSync();
      final cbzBytesPage1 = utf8.encode('fake-jpg-page-1');
      final cbzPath = p.join(libRoot.path, 'manga_vol1.cbz');
      writeCbz(cbzPath, {
        'page10.jpg': utf8.encode('fake-jpg-page-10'),
        'page2.jpg': utf8.encode('fake-jpg-page-2'),
        'page1.jpg': cbzBytesPage1,
      });

      final animeDir = Directory(p.join(libRoot.path, 'CyberShow'))..createSync();
      File(p.join(animeDir.path, 'cover.jpg')).writeAsBytesSync([0xFF, 0xD8, 0xFF]);
      File(p.join(animeDir.path, 'ep01.mkv')).writeAsBytesSync([1, 2, 3, 4]);
      File(p.join(animeDir.path, 'ep01.zh.srt')).writeAsStringSync('1\n00:00:00,000 --> 00:00:02,000\nHi');

      File(p.join(libRoot.path, 'ost_01.flac')).writeAsBytesSync([9, 8, 7]);

      final identity0 = await db.getIdentity();
      expect(identity0.serverId, isNotEmpty);
      expect(identity0.revision, 0);

      final lib = await db.createMediaLibrary('Phone Media', color: '#BAF600');
      final mark = await db.addPathMark(
        path: libRoot.path,
        mediaLibraryId: lib.id,
        layer: LocalPathMarkLayer.children,
      );
      final scan = await db.scanPathMark(mark.id);
      expect(scan.added, 3);
      expect(scan.errors, isEmpty);

      // Metadata journal incremented for Phase 3 MetadataSourceFeed readiness.
      final identity1 = await db.getIdentity();
      expect(identity1.revision, greaterThanOrEqualTo(3));
      expect(identity1.catalogRevision, greaterThan(identity0.catalogRevision));
      final journal = await db.getJournalChanges(0);
      expect(journal.length, greaterThanOrEqualTo(3));

      // Search & verify covers + manifest inspection.
      final search = await db.searchResources(mediaLibraryId: lib.id);
      expect(search.totalCount, 3);

      final cbzRes = search.resources.firstWhere((r) => r.path == cbzPath);
      expect(cbzRes.covers.first, '$cbzPath!page1.jpg');
      expect(cbzRes.covers.length, 3);

      final client = LocalNodeClient(db, deviceName: identity1.deviceName);
      expect(
        client.resolveThumbnail(cbzRes.covers.first),
        isA<BakaLocalArchiveImageRef>(),
      );

      final cbzManifest = await client.mediaManifest(cbzRes.id);
      expect(cbzManifest.imageChapters.length, 1);
      expect(
        cbzManifest.imageChapters.single.pages.map((e) => e.displayName).toList(),
        ['page1.jpg', 'page2.jpg', 'page10.jpg'],
      );
      expect(
        LocalMediaInspector.readZipEntryBytes(cbzPath, 'page1.jpg'),
        cbzBytesPage1,
      );

      final animeRes = search.resources.firstWhere((r) => r.path == animeDir.path);
      final animeManifest = await client.mediaManifest(animeRes.id);
      expect(animeManifest.videos.length, 1);
      expect(animeManifest.videos.single.subtitles.length, 1);
      expect(animeManifest.videos.single.subtitles.single.languageHint, 'zh');
      expect(
        await client.resolvePlayableUrl(animeManifest.videos.single),
        p.join(animeDir.path, 'ep01.mkv'),
      );
    });

    test('supports custom properties, saved searches, likes, rating, playlists, collections, and progress offline', () async {
      final f1 = File(p.join(tempDir.path, 'movie_a.mp4'))..writeAsBytesSync([1, 2]);
      final f2 = File(p.join(tempDir.path, 'movie_b.mp4'))..writeAsBytesSync([3, 4]);
      final lib = await db.createMediaLibrary('Offline Clips', color: '#BC9BFF');
      await db.importPaths([f1.path, f2.path], mediaLibraryId: lib.id);

      final all = (await db.searchResources()).resources;
      expect(all.length, 2);
      final r1 = all.firstWhere((r) => r.path == f1.path);
      final r2 = all.firstWhere((r) => r.path == f2.path);

      // Custom Tags property + assignment + count + filtering.
      final tagsProp = await db.createCustomProperty(
        name: 'Mood',
        type: PropertyType.tags,
        options: const [
          PropertyOptionItem(value: 'chill', label: 'Chill'),
          PropertyOptionItem(value: 'hype', label: 'Hype'),
        ],
      );
      await db.putPropertyValue(
        r1.id,
        propertyId: tagsProp.id,
        isCustomProperty: true,
        value: serializeListString(['chill', 'hype']),
      );
      final counts = await db.getPropertyValueCounts(PropertyPool.custom, tagsProp.id);
      expect(counts['chill'], 1);
      expect(counts['hype'], 1);

      final filtered = await db.searchResources(
        propertyFilters: [
          PropertyFilterClause(
            propertyPool: PropertyPool.custom,
            propertyId: tagsProp.id,
            values: ['hype'],
          ),
        ],
      );
      expect(filtered.resources.map((r) => r.id), [r1.id]);

      // Like, rating, pin & SavedSearch.
      await db.incrementLike(r1.id);
      await db.setRating(r1.id, 4.5);
      await db.pinResource(r2.id, true);
      final ss = await db.saveSavedSearch(
        name: 'Top Liked',
        color: '#FF8FA6',
        search: {'likedOnly': true, 'minRating': 4.0},
      );
      final savedRes = await db.searchResources(savedSearch: ss.search);
      expect(savedRes.resources.map((r) => r.id), [r1.id]);

      // Playlist + BatchPlay snapshot.
      final plId = await db.addPlaylist('Commute', resourceIds: [r1.id, r2.id]);
      final snap = await db.getPlaylistBatchSnapshot(plId);
      expect(snap, isNotNull);
      expect(snap!.entries.length, 2);

      // Collection + members.
      final colId = await db.createCollection('Favorites', color: '#58E4BD');
      await db.addCollectionMembers(colId, [r1.id]);
      final cols = await db.getCollections();
      expect(cols.single.progress?.owned, 1);

      // Consumption progress + Play history.
      await db.markPlayed(r1.id, item: f1.path);
      await db.saveConsumptionProgress(
        ConsumptionProgress(
          resourceId: r1.id,
          itemKey: f1.path,
          mediaType: MediaType.video,
          positionSeconds: 120,
          durationSeconds: 600,
        ),
      );
      final inProg = await db.getInProgressConsumption();
      expect(inProg.single.resourceId, r1.id);
      final (history, histTotal) = await db.getPlayHistory();
      expect(histTotal, 1);
      expect(history.single.resourceId, r1.id);
    });

    testWidgets('MainShellPage runs completely offline on LocalNodeClient with local libraries', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      final f1 = File(p.join(tempDir.path, 'offline_ep1.mp4'))..writeAsBytesSync([0, 1]);
      final lib = await db.createMediaLibrary('Airplane Mode', color: '#BAF600');
      await db.importPaths([f1.path], mediaLibraryId: lib.id);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            localDatabaseProvider.overrideWith((ref) async => db),
          ],
          child: MaterialApp(
            theme: BakaTheme.dark(),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            locale: const Locale('en'),
            home: const MainShellPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Overview shows local library immediately offline.
      expect(find.text('Airplane Mode'), findsOneWidget);

      // Resources tab shows the indexed local file offline.
      await tester.tap(find.text('Resources').last);
      await tester.pumpAndSettle();
      expect(find.text('offline_ep1'), findsOneWidget);
    });
  });
}
