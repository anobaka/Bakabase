import 'dart:convert';
import 'dart:io';

import 'package:archive/archive.dart';
import 'package:bakabase_mobile/core/credentials.dart';
import 'package:bakabase_mobile/core/generated/server_constants.dart';
import 'package:bakabase_mobile/core/models.dart';
import 'package:bakabase_mobile/core/request_signature.dart';
import 'package:bakabase_mobile/core/signed_media_url.dart';
import 'package:bakabase_mobile/discovery/discovery_codec.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:bakabase_mobile/peer/mobile_peer_server.dart';
import 'package:bakabase_mobile/peer/peer_device_store.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  sqfliteFfiInit();

  late Directory tempDir;
  late LocalLibraryDatabase db;
  late PeerDeviceStore store;
  late MobilePeerServer server;
  late HttpClient client;
  late String baseUrl;

  Future<({int status, String body, List<int> bytes, HttpHeaders headers})> send(
    String method,
    String pathAndQuery, {
    Object? jsonBody,
    DeviceCredentials? creds,
    Map<String, String>? extraHeaders,
    String? overrideAuthHeader,
  }) async {
    final uri = Uri.parse('$baseUrl$pathAndQuery');
    final req = await client.openUrl(method, uri);
    final bodyBytes =
        jsonBody == null ? const <int>[] : utf8.encode(jsonEncode(jsonBody));

    if (jsonBody != null) {
      req.headers.contentType = ContentType.json;
    }
    if (extraHeaders != null) {
      extraHeaders.forEach(req.headers.set);
    }

    if (overrideAuthHeader != null) {
      req.headers.set(HttpHeaders.authorizationHeader, overrideAuthHeader);
    } else if (creds != null) {
      final ts = DateTime.now().toUtc().millisecondsSinceEpoch ~/ 1000;
      final nonce = RemoteRequestSignature.newNonce();
      final bodyDigest = bodyBytes.isEmpty
          ? ''
          : RemoteRequestSignature.hashBody(bodyBytes);
      final canonical = RemoteRequestSignature.buildCanonicalString(
        deviceId: creds.deviceId,
        method: method,
        path: uri.path,
        rawQuery: uri.query,
        timestampSeconds: ts,
        nonce: nonce,
        bodyDigest: bodyDigest,
      );
      final sig = RemoteRequestSignature.sign(
        RemoteRequestSignature.fromBase64Url(creds.key),
        canonical,
      );
      req.headers.set(
        HttpHeaders.authorizationHeader,
        RemoteRequestSignature.buildHeader(creds.deviceId, ts, nonce, sig),
      );
    }

    if (bodyBytes.isNotEmpty) {
      req.add(bodyBytes);
    }

    final res = await req.close();
    final bytes = await res.fold<List<int>>(<int>[], (acc, chunk) {
      acc.addAll(chunk);
      return acc;
    });
    return (
      status: res.statusCode,
      body: utf8.decode(bytes, allowMalformed: true),
      bytes: bytes,
      headers: res.headers,
    );
  }

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('bakabase_p3_peer_');
    db = await LocalLibraryDatabase.openWithFactory(
      databaseFactoryFfiNoIsolate,
      inMemoryDatabasePath,
    );
    await db.renameDevice('Pixel Test Node');

    store = PeerDeviceStore(
      storageFile: File(p.join(tempDir.path, 'peer_managers.json')),
    );
    server = MobilePeerServer(
      db: db,
      deviceStore: store,
      enableMdns: false,
      enableUdpDiscovery: false,
    );
    await server.start(bindAddress: InternetAddress.loopbackIPv4, port: 0);
    baseUrl = 'http://127.0.0.1:${server.port}';
    client = HttpClient();
  });

  tearDown(() async {
    client.close(force: true);
    await server.stop();
    await db.close();
    if (tempDir.existsSync()) {
      tempDir.deleteSync(recursive: true);
    }
  });

  test('server-info advertises ServerKind.mobile, discovery probe round-trips, and unauthenticated requests are 401', () async {
    final infoRes = await send('GET', '/remote-access/server-info');
    expect(infoRes.status, 200);
    final infoData = (jsonDecode(infoRes.body) as Map<String, dynamic>)['data']
        as Map<String, dynamic>;
    expect(infoData['name'], 'Pixel Test Node');
    expect(infoData['kind'], ServerKind.mobile);
    expect(infoData['pairingSupported'], isTrue);
    expect(infoData['requirePairing'], isTrue);

    final unauth = await send('GET', '/management/library/info');
    expect(unauth.status, 401);

    final identity = await db.getIdentity();
    final datagram = server.buildDiscoveryProbeReply(identity, server.port!);
    final parsed = DiscoveryCodec.tryParseProbeResponse(datagram, '192.168.1.99');
    expect(parsed, isNotNull);
    expect(parsed!.id, identity.serverId);
    expect(parsed.name, 'Pixel Test Node');
    expect(parsed.port, server.port);
  });

  test('6-digit pairing code + approval flow + replay protection work end-to-end', () async {
    final issued = store.issuePairingCode();
    final qr = PeerDeviceStore.buildPairingQrPayload(
      serverId: (await db.getIdentity()).serverId,
      serverName: 'Pixel Test Node',
      code: issued.code,
      addresses: [baseUrl],
    );
    expect(qr, startsWith('bakabase://pair?v=1&'));

    // Wrong code fails with invalidCode.
    final wrong = await send(
      'POST',
      '/remote-access/pair/code',
      jsonBody: {
        'code': '000000',
        'deviceName': 'Bad PC',
        'platform': RemoteDevicePlatform.windows,
      },
    );
    expect(
      ((jsonDecode(wrong.body) as Map)['data'] as Map)['failure'],
      isNotNull,
    );

    // Valid code returns credentials and burns code.
    final ok = await send(
      'POST',
      '/remote-access/pair/code',
      jsonBody: {
        'code': issued.code,
        'deviceName': 'Home PC',
        'platform': RemoteDevicePlatform.windows,
      },
    );
    final credsJson =
        ((jsonDecode(ok.body) as Map)['data'] as Map)['credentials'] as Map;
    final creds = DeviceCredentials(
      deviceId: credsJson['deviceId'] as String,
      key: credsJson['key'] as String,
    );
    expect(creds.deviceId, isNotEmpty);

    // Reusing spent code fails.
    final reuse = await send(
      'POST',
      '/remote-access/pair/code',
      jsonBody: {
        'code': issued.code,
        'deviceName': 'Second PC',
        'platform': RemoteDevicePlatform.linux,
      },
    );
    expect(
      ((jsonDecode(reuse.body) as Map)['data'] as Map)['failure'],
      PairingFailure.codeRejected,
    );

    // Request/approve/claim flow.
    final reqRes = await send(
      'POST',
      '/remote-access/pair/request',
      jsonBody: {
        'deviceName': 'NAS Box',
        'platform': RemoteDevicePlatform.linux,
      },
    );
    final requestId =
        ((jsonDecode(reqRes.body) as Map)['data'] as Map)['requestId'] as String;
    final pendingClaim = await send(
      'POST',
      '/remote-access/pair/claim',
      jsonBody: {'requestId': requestId},
    );
    expect(
      ((jsonDecode(pendingClaim.body) as Map)['data'] as Map)['failure'],
      PairingFailure.notYetApproved,
    );

    await store.approveRequest(requestId);
    final claimed = await send(
      'POST',
      '/remote-access/pair/claim',
      jsonBody: {'requestId': requestId},
    );
    expect(
      ((jsonDecode(claimed.body) as Map)['data'] as Map)['credentials'],
      isNotNull,
    );

    // Replay nonce rejection: sending exact same signed header twice fails on 2nd.
    final uri = Uri.parse('$baseUrl/management/library/info');
    final ts = DateTime.now().toUtc().millisecondsSinceEpoch ~/ 1000;
    final fixedNonce = RemoteRequestSignature.newNonce();
    final canonical = RemoteRequestSignature.buildCanonicalString(
      deviceId: creds.deviceId,
      method: 'GET',
      path: uri.path,
      rawQuery: '',
      timestampSeconds: ts,
      nonce: fixedNonce,
      bodyDigest: '',
    );
    final authHeader = RemoteRequestSignature.buildHeader(
      creds.deviceId,
      ts,
      fixedNonce,
      RemoteRequestSignature.sign(
        RemoteRequestSignature.fromBase64Url(creds.key),
        canonical,
      ),
    );
    final first = await send(
      'GET',
      '/management/library/info',
      overrideAuthHeader: authHeader,
    );
    expect(first.status, 200);
    final second = await send(
      'GET',
      '/management/library/info',
      overrideAuthHeader: authHeader,
    );
    expect(second.status, 401);
  });

  test('MetadataSourceFeed snapshot + remote write-back + incremental delta + Range & CBZ streaming', () async {
    // Prepare local library, custom property, video file & CBZ comic.
    final lib = await db.createMediaLibrary('Phone Manga', color: '#BC9BFF');
    final tagProp = await db.createCustomProperty(
      name: 'Mood',
      type: PropertyType.tags,
      options: const [PropertyOptionItem(value: 'chill', label: 'Chill')],
    );

    final mediaDir = Directory(p.join(tempDir.path, 'library'))..createSync();
    final videoFile = File(p.join(mediaDir.path, 'clip.mp4'))
      ..writeAsBytesSync(List<int>.generate(64, (i) => i));
    final secretOutsideFile = File(p.join(tempDir.path, 'outside_secret.txt'))
      ..writeAsStringSync('top-secret');

    final cbzArchive = Archive()
      ..addFile(ArchiveFile('page1.jpg', 8, [0xFF, 0xD8, 1, 2, 3, 4, 0xFF, 0xD9]));
    final cbzPath = p.join(mediaDir.path, 'vol1.cbz');
    File(cbzPath).writeAsBytesSync(ZipEncoder().encode(cbzArchive));

    await db.importPaths([videoFile.path, cbzPath], mediaLibraryId: lib.id);

    // Pair PC manager.
    final code = store.issuePairingCode();
    final pairRes = await send(
      'POST',
      '/remote-access/pair/code',
      jsonBody: {
        'code': code.code,
        'deviceName': 'Desktop Mac',
        'platform': RemoteDevicePlatform.macOS,
      },
    );
    final credsMap =
        ((jsonDecode(pairRes.body) as Map)['data'] as Map)['credentials'] as Map;
    final creds = DeviceCredentials(
      deviceId: credsMap['deviceId'] as String,
      key: credsMap['key'] as String,
    );

    // 1. Check ManagedLibraryInfo capabilities.
    final libInfoRes = await send('GET', '/management/library/info', creds: creds);
    expect(libInfoRes.status, 200);
    final libInfo = jsonDecode(libInfoRes.body) as Map<String, dynamic>;
    expect(libInfo['kind'], ServerKind.mobile);
    expect((libInfo['capabilities'] as Map)['supportsBulkModification'], isFalse);
    expect((libInfo['capabilities'] as Map)['supportsMediaManifest'], isTrue);

    // 2. Full MetadataSourceFeed snapshot walk.
    final headRes =
        await send('GET', '/management/library/metadata/head', creds: creds);
    expect(headRes.status, 200);
    final head = jsonDecode(headRes.body) as Map<String, dynamic>;
    expect(head['contractVersion'], 1);

    var checkpoint = head['start'] as Map<String, dynamic>;
    final syncedResources = <int, Map<String, dynamic>>{};
    final syncedCatalogKinds = <String>{};

    for (var i = 0; i < 10; i++) {
      final pageRes = await send(
        'POST',
        '/management/library/metadata/page',
        creds: creds,
        jsonBody: {'checkpoint': checkpoint, 'pageSize': 20},
      );
      expect(pageRes.status, 200, reason: pageRes.body);
      final batch = jsonDecode(pageRes.body) as Map<String, dynamic>;
      for (final c in (batch['catalogUpserts'] as List)) {
        syncedCatalogKinds.add((c as Map)['kind'] as String);
      }
      for (final u in (batch['upserts'] as List)) {
        final m = u as Map<String, dynamic>;
        syncedResources[(m['resourceId'] as num).toInt()] = m;
      }
      checkpoint = batch['next'] as Map<String, dynamic>;
      if (checkpoint['complete'] == true && checkpoint['cursor'] == null) {
        break;
      }
    }

    expect(checkpoint['complete'], isTrue);
    expect(checkpoint['cursor'], isNull);
    expect(syncedCatalogKinds, containsAll(['mediaLibraries', 'customProperties']));
    expect(syncedResources.length, 2);

    // 3. Remote PC writes back likes + custom property value + pin.
    final targetId = syncedResources.keys.first;
    final likeRes =
        await send('POST', '/resource/$targetId/likes', creds: creds);
    expect(likeRes.status, 200);
    final propRes = await send(
      'PUT',
      '/resource/$targetId/property-value',
      creds: creds,
      jsonBody: {
        'propertyId': tagProp.id,
        'isCustomProperty': true,
        'value': 'chill',
      },
    );
    expect(propRes.status, 200);
    final pinRes =
        await send('PUT', '/resource/$targetId/pin?pin=true', creds: creds);
    expect(pinRes.status, 200);

    // 4. Incremental delta fetch returns ONLY the mutated resource.
    final deltaRes = await send(
      'POST',
      '/management/library/metadata/page',
      creds: creds,
      jsonBody: {'checkpoint': checkpoint, 'pageSize': 20},
    );
    expect(deltaRes.status, 200);
    final deltaBatch = jsonDecode(deltaRes.body) as Map<String, dynamic>;
    final upserts = deltaBatch['upserts'] as List;
    expect(upserts.length, 1);
    final updatedJson =
        jsonDecode((upserts.first as Map)['resourceJson'] as String)
            as Map<String, dynamic>;
    expect(updatedJson['id'], targetId);
    expect(updatedJson['likeCount'], 1);
    expect(updatedJson['pinned'], isTrue);

    // 5. HTTP Range streaming on video file via signed URL (?bkbt=).
    final videoUri = SignedMediaUrl.sign(
      Uri.parse(
        '$baseUrl/file/raw?fullname=${Uri.encodeQueryComponent(videoFile.path)}',
      ),
      credentials: creds,
      now: DateTime.now().toUtc(),
    );
    final rangeRes = await send(
      'GET',
      '${videoUri.path}?${videoUri.query}',
      extraHeaders: {'Range': 'bytes=10-19'},
    );
    expect(rangeRes.status, 206);
    expect(rangeRes.headers.value(HttpHeaders.contentRangeHeader), 'bytes 10-19/64');
    expect(rangeRes.bytes, List<int>.generate(10, (i) => 10 + i));

    // 6. CBZ entry streaming via signed URL succeeds; outside path is 403 Forbidden.
    final cbzEntryUri = SignedMediaUrl.sign(
      Uri.parse(
        '$baseUrl/tool/thumbnail?path=${Uri.encodeQueryComponent('$cbzPath!page1.jpg')}',
      ),
      credentials: creds,
      now: DateTime.now().toUtc(),
    );
    final cbzRes = await send('GET', '${cbzEntryUri.path}?${cbzEntryUri.query}');
    expect(cbzRes.status, 200);
    expect(cbzRes.bytes, [0xFF, 0xD8, 1, 2, 3, 4, 0xFF, 0xD9]);

    final forbidden = await send(
      'GET',
      '/file/raw?fullname=${Uri.encodeQueryComponent(secretOutsideFile.path)}',
      creds: creds,
    );
    expect(forbidden.status, 403);
  });

  test('S7 syncCustomPropertiesFromPeer merges remote definitions without duplicating', () async {
    await db.createCustomProperty(
      name: 'Mood',
      type: PropertyType.tags,
      options: const [PropertyOptionItem(value: 'chill', label: 'Chill')],
    );

    final first = await db.syncCustomPropertiesFromPeer(const [
      PropertyDefinition(
        pool: PropertyPool.custom,
        id: 99,
        name: 'Mood',
        type: PropertyType.tags,
        options: [
          PropertyOptionItem(value: 'r1', label: 'Chill'),
          PropertyOptionItem(value: 'r2', label: 'Action'),
        ],
      ),
      PropertyDefinition(
        pool: PropertyPool.custom,
        id: 100,
        name: 'Author',
        type: PropertyType.singleLineText,
      ),
    ]);
    expect(first.added, 1);
    expect(first.updated, 1);

    final props = await db.getPropertiesByPool(PropertyPool.custom);
    expect(props.length, 2);
    final mood = props.firstWhere((p) => p.name == 'Mood');
    expect(mood.options.map((o) => o.label), containsAll(['Chill', 'Action']));

    // Re-running is idempotent.
    final second = await db.syncCustomPropertiesFromPeer(const [
      PropertyDefinition(
        pool: PropertyPool.custom,
        id: 99,
        name: 'Mood',
        type: PropertyType.tags,
        options: [
          PropertyOptionItem(value: 'r1', label: 'Chill'),
          PropertyOptionItem(value: 'r2', label: 'Action'),
        ],
      ),
    ]);
    expect(second.added, 0);
    expect(second.updated, 0);
  });
}
