import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/api_client.dart';
import 'package:bakabase_mobile/core/credentials.dart';
import 'package:bakabase_mobile/core/generated/server_constants.dart';
import 'package:bakabase_mobile/core/models.dart';
import 'package:bakabase_mobile/core/pairing_qr.dart';
import 'package:bakabase_mobile/design/baka_resource_card.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/design/baka_widgets.dart';
import 'package:bakabase_mobile/features/shell/main_shell_page.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  group('PairingQrPayload', () {
    test('parses valid multi-URL pairing QR URI', () {
      const raw =
          'bakabase://pair?v=1&serverId=srv-1&name=My%20NAS&code=482910&url=http%3A%2F%2F192.168.1.5%3A34567&url=http%3A%2F%2F10.0.0.2%3A34567%2F';
      final parsed = PairingQrPayload.tryParse(raw);
      expect(parsed, isNotNull);
      expect(parsed!.version, 1);
      expect(parsed.serverId, 'srv-1');
      expect(parsed.serverName, 'My NAS');
      expect(parsed.code, '482910');
      expect(parsed.urls, [
        'http://192.168.1.5:34567',
        'http://10.0.0.2:34567',
      ]);
    });

    test('rejects invalid schemes or missing code/url', () {
      expect(PairingQrPayload.tryParse('https://example.com'), isNull);
      expect(PairingQrPayload.tryParse('bakabase://pair?code=123456'), isNull);
      expect(
        PairingQrPayload.tryParse('bakabase://pair?url=http://192.168.1.2:1'),
        isNull,
      );
    });
  });

  group('Generated Server Constants & Models', () {
    test('server constants match Bakabase server enums', () {
      expect(ResourceAdditionalItem.all, 117600);
      expect(PropertyPool.reserved, 2);
      expect(ReservedProperty.rating, 13);
      expect(MediaType.video, 3);
      expect(ServerProtocolConstants.archiveEntrySeparator, '!');
    });

    test('ResourceMediaManifest parses nested chapters and sidecar subtitles', () {
      final manifest = ResourceMediaManifest.fromJson({
        'resourceId': 7,
        'hasLocalPath': true,
        'imageChapters': [
          {
            'title': 'vol1.cbz',
            'archivePath': '/comic/vol1.cbz',
            'pages': [
              {
                'key': '/comic/vol1.cbz!01.jpg',
                'displayName': '01.jpg',
                'mediaType': MediaType.image,
                'isArchiveEntry': true,
                'seekable': false,
                'delivery': 'play',
              },
            ],
          },
        ],
        'videos': [
          {
            'key': '/anime/ep01.mkv',
            'displayName': 'ep01.mkv',
            'mediaType': MediaType.video,
            'seekable': true,
            'delivery': 'raw',
            'subtitles': [
              {
                'key': '/anime/ep01.zh.srt',
                'displayName': 'ep01.zh.srt',
                'languageHint': 'zh',
                'delivery': 'raw',
              },
            ],
          },
        ],
        'audios': [
          {
            'key': '/ost/01.flac',
            'displayName': '01.flac',
            'mediaType': MediaType.audio,
          },
        ],
      });

      expect(manifest.totalImagePages, 1);
      expect(manifest.imageChapters.single.isArchive, isTrue);
      expect(manifest.videos.single.subtitles.single.languageHint, 'zh');
      expect(manifest.audios.single.isAudio, isTrue);
    });

    test('ConsumptionProgress computes fraction and formatted labels', () {
      const video = ConsumptionProgress(
        resourceId: 1,
        mediaType: MediaType.video,
        positionSeconds: 320,
        durationSeconds: 1600,
      );
      expect(video.fraction, closeTo(0.2, 0.001));
      expect(video.shortLabel, '05:20 / 26:40');

      const comic = ConsumptionProgress(
        resourceId: 2,
        mediaType: MediaType.image,
        pageIndex: 9,
        totalPages: 20,
        readingMode: 'rtl',
      );
      expect(comic.fraction, closeTo(0.5, 0.001));
      expect(comic.shortLabel, '10/20');
      expect(comic.toInputJson()['readingMode'], 'rtl');
    });
  });

  group('Cache key stability & PasswordRequired denial', () {
    test('thumbnailCacheKey and streamCacheKey omit rotating bkbt tokens', () {
      const creds = DeviceCredentials(
        deviceId: 'dev-1',
        key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      );
      final api = BakabaseApiClient(
        'http://192.168.1.9:34567',
        credentials: creds,
      );

      final signedUrl = api.thumbnailUrl('/a/cover.jpg', width: 400);
      final cacheKey = api.thumbnailCacheKey('/a/cover.jpg', width: 400);
      expect(signedUrl, contains('bkbt='));
      expect(cacheKey, isNot(contains('bkbt=')));
      expect(cacheKey, api.thumbnailCacheKey('/a/cover.jpg', width: 400));

      final streamKey = api.streamCacheKey('/a/vol.cbz!01.jpg');
      expect(streamKey, contains('/file/play'));
      expect(streamKey, isNot(contains('bkbt=')));
    });

    test('parseDenial recognizes PasswordRequired', () {
      expect(
        BakabaseApiClient.parseDenial('PasswordRequired'),
        RemoteAccessDenial.passwordRequired,
      );
    });

    test('buildSearchBody supports liked, unplayed, minRating, and saved search', () {
      final body = BakabaseApiClient.buildSearchBody(
        likedOnly: true,
        unplayedOnly: true,
        minRating: 4.0,
        propertyFilters: const [
          PropertyFilterClause(
            propertyPool: PropertyPool.custom,
            propertyId: 9,
            values: ['tag-a', 'tag-b'],
          ),
        ],
      );

      final filters = (body['group']['filters'] as List)
          .cast<Map<String, dynamic>>();
      expect(filters.length, 4);
      expect(
        filters.any(
          (f) =>
              f['propertyId'] == InternalProperty.isLiked &&
              f['dbValue'] == 'true',
        ),
        isTrue,
      );
      expect(
        filters.any(
          (f) =>
              f['propertyId'] == InternalProperty.playedAt &&
              f['operation'] == SearchOperation.isNull,
        ),
        isTrue,
      );
      expect(
        filters.any(
          (f) =>
              f['propertyId'] == ReservedProperty.rating &&
              f['dbValue'] == '4.0',
        ),
        isTrue,
      );
    });
  });

  group('BakaUI Next widget smoke tests', () {
    setUp(() {
      SharedPreferences.setMockInitialValues({});
    });

    testWidgets('BakaTheme dark/light, BakaButton, and BakaResourceCard render', (
      tester,
    ) async {
      var tapped = false;
      var liked = false;

      await tester.pumpWidget(
        MaterialApp(
          theme: BakaTheme.dark(),
          home: Scaffold(
            body: Column(
              children: [
                BakaButton(
                  label: 'Play now',
                  onPressed: () => tapped = true,
                ),
                SizedBox(
                  width: 180,
                  height: 260,
                  child: BakaResourceCard(
                    title: 'Sample Anime',
                    subtitle: 'Anime',
                    rating: 4.5,
                    pinned: true,
                    progressFraction: 0.4,
                    progressLabel: '08:00 / 20:00',
                    onTap: () {},
                    onToggleLike: () => liked = true,
                  ),
                ),
              ],
            ),
          ),
        ),
      );

      await tester.tap(find.text('Play now'));
      expect(tapped, isTrue);

      await tester.tap(find.byIcon(Icons.favorite_border_rounded));
      expect(liked, isTrue);
      expect(find.text('Sample Anime'), findsOneWidget);
      expect(find.text('4.5'), findsOneWidget);
    });

    testWidgets('MainShellPage renders 4 tabs and switches cleanly', (
      tester,
    ) async {
      sqfliteFfiInit();
      final db = await LocalLibraryDatabase.openWithFactory(
        databaseFactoryFfiNoIsolate,
        inMemoryDatabasePath,
      );
      addTearDown(db.close);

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

      expect(find.text('Overview'), findsOneWidget);
      expect(find.text('Resources'), findsOneWidget);
      expect(find.text('Collections'), findsOneWidget);
      expect(find.text('Devices'), findsOneWidget);

      await tester.tap(find.text('Devices'));
      await tester.pumpAndSettle();
      expect(find.text('Manage local library'), findsOneWidget);
      expect(find.text('LAN peer sharing'), findsOneWidget);
      await tester.drag(find.byType(ListView).first, const Offset(0, -400));
      await tester.pumpAndSettle();
      expect(find.text('Preferences'), findsOneWidget);
    });
  });
}
