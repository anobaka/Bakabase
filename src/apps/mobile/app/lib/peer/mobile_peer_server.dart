import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:bonsoir/bonsoir.dart';
import 'package:path/path.dart' as p;

import '../core/generated/server_constants.dart';
import '../core/models.dart';
import '../core/request_signature.dart';
import '../core/signed_media_url.dart';
import '../discovery/discovery_codec.dart';
import '../local/local_library_db.dart';
import '../local/local_media_inspector.dart';
import '../local/local_models.dart';
import 'peer_device_store.dart';

/// Embedded lightweight HTTP + LAN Discovery server allowing a paired PC/NAS
/// (or another Bakabase peer) to manage this mobile device's local library on
/// demand while foreground LAN sharing is active.
///
/// Protocol compliance:
/// - `GET /remote-access/server-info` (`kind: ServerKind.mobile`)
/// - `POST /remote-access/pair/code|request|claim`
/// - `GET/DELETE/PUT /remote-access/devices`
/// - `GET/PUT /management/device-name`
/// - `GET /management/library/info` (`ManagedLibraryCapabilities` mobile subset)
/// - `GET /management/library/metadata/head` & `POST /management/library/metadata/page`
///   (full `MetadataSourceFeed` contract emitting `MetadataSourceManifest` & `ReplicaBatch`)
/// - `GET /management/library/resources/{id}/cover|covers|browser-files|media`
/// - `GET /tool/thumbnail`, `GET /file/raw`, `GET /file/play` (HTTP Range + CBZ entry streaming)
/// - `GET/POST/PUT/PATCH/DELETE /media-library-v2`
/// - `GET /property/pool/{pool}`, `GET/POST/PUT/DELETE /custom-property`
/// - `POST /resource/search`, `GET /resource/keys`, `GET /resource/{id}/media-manifest`
/// - `PUT /resource/{id}/property-value`, `PUT /resource/media-libraries`,
///   `POST/DELETE /resource/{id}/likes`, `PUT /resource/{id}/pin`,
///   `POST/DELETE /resource/{id}/played-at`, `PUT /resource/{id}/cover/from-file`
class MobilePeerServer {
  MobilePeerServer({
    required this.db,
    required this.deviceStore,
    this.appVersion = '2.0.0',
    this.enableMdns = true,
    this.enableUdpDiscovery = true,
    this.onDataMutated,
    DateTime Function()? clock,
  }) : _clock = clock ?? (() => DateTime.now().toUtc());

  static const int defaultPort = 34568;
  static const int protocolVersion = 1;

  final LocalLibraryDatabase db;
  final PeerDeviceStore deviceStore;
  final String appVersion;
  final bool enableMdns;
  final bool enableUdpDiscovery;
  final void Function()? onDataMutated;
  final DateTime Function() _clock;

  HttpServer? _httpServer;
  RawDatagramSocket? _udpSocket;
  BonsoirBroadcast? _mdnsBroadcast;
  final Map<String, DateTime> _seenNonces = {};
  List<String> _reachableUrls = const [];

  bool get isRunning => _httpServer != null;
  int? get port => _httpServer?.port;
  List<String> get reachableUrls => List.unmodifiable(_reachableUrls);

  static int get currentPlatformEnum => Platform.isIOS
      ? RemoteDevicePlatform.ios
      : Platform.isAndroid
          ? RemoteDevicePlatform.android
          : Platform.isMacOS
              ? RemoteDevicePlatform.macOS
              : Platform.isWindows
                  ? RemoteDevicePlatform.windows
                  : Platform.isLinux
                      ? RemoteDevicePlatform.linux
                      : RemoteDevicePlatform.unknown;

  static String get currentPlatformWord => Platform.isIOS
      ? 'ios'
      : Platform.isAndroid
          ? 'android'
          : Platform.isMacOS
              ? 'macos'
              : Platform.isWindows
                  ? 'windows'
                  : Platform.isLinux
                      ? 'linux'
                      : 'unknown';

  static Map<String, dynamic> get mobileCapabilitiesJson => const {
        'supportsEnhancer': false,
        'supportsBulkModification': false,
        'supportsWorkflow': false,
        'supportsSubscription': false,
        'supportsPathMarkConfig': false,
        'supportsTranscode': false,
        'supportsSummaryEdits': false,
        'supportsMediaManifest': true,
      };

  /// Starts the embedded HTTP server on [bindAddress]:[port] (falling back to
  /// an ephemeral port if [defaultPort] is busy) and begins LAN discovery.
  Future<void> start({
    InternetAddress? bindAddress,
    int port = defaultPort,
  }) async {
    if (_httpServer != null) return;
    final addr = bindAddress ?? InternetAddress.anyIPv4;
    try {
      _httpServer = await HttpServer.bind(addr, port, shared: false);
    } on SocketException {
      _httpServer = await HttpServer.bind(addr, 0, shared: false);
    }

    _httpServer!.listen(
      _handleRequest,
      onError: (_) {},
      cancelOnError: false,
    );

    _reachableUrls = await _discoverReachableUrls(_httpServer!.port);

    if (enableUdpDiscovery) {
      await _startUdpResponder(_httpServer!.port);
    }
    if (enableMdns) {
      await _startMdns(_httpServer!.port);
    }
  }

  Future<void> stop() async {
    final mdns = _mdnsBroadcast;
    _mdnsBroadcast = null;
    if (mdns != null) {
      try {
        await mdns.stop();
      } on Object {
        // Best effort.
      }
    }

    final udp = _udpSocket;
    _udpSocket = null;
    udp?.close();

    final server = _httpServer;
    _httpServer = null;
    if (server != null) {
      await server.close(force: true);
    }
    _reachableUrls = const [];
    _seenNonces.clear();
  }

  Future<List<String>> _discoverReachableUrls(int listenPort) async {
    final urls = <String>[];
    try {
      final interfaces = await NetworkInterface.list(
        type: InternetAddressType.IPv4,
        includeLoopback: false,
      );
      for (final iface in interfaces) {
        for (final addr in iface.addresses) {
          if (!addr.isLoopback && !addr.address.startsWith('169.254.')) {
            urls.add('http://${addr.address}:$listenPort');
          }
        }
      }
    } on Object {
      // Fallback to loopback below.
    }
    if (urls.isEmpty) {
      urls.add('http://127.0.0.1:$listenPort');
    }
    return urls;
  }

  Future<void> _startUdpResponder(int listenPort) async {
    try {
      final socket = await RawDatagramSocket.bind(
        InternetAddress.anyIPv4,
        DiscoveryCodec.probePort,
        reuseAddress: true,
      );
      _udpSocket = socket;
      socket.listen((event) async {
        if (event != RawSocketEvent.read) return;
        final dg = socket.receive();
        if (dg == null) return;
        final text = utf8.decode(dg.data, allowMalformed: true).trim();
        if (text != DiscoveryCodec.probeRequest) return;
        final identity = await db.getIdentity();
        final payload = buildDiscoveryProbeReply(identity, listenPort);
        try {
          socket.send(payload, dg.address, dg.port);
        } on Object {
          // Ignore send errors.
        }
      }, onError: (_) {});
    } on Object {
      // Port 33333 may be held by another local server (e.g. desktop on same machine).
    }
  }

  Future<void> _startMdns(int listenPort) async {
    try {
      final identity = await db.getIdentity();
      final service = BonsoirService(
        name: identity.deviceName,
        type: DiscoveryCodec.mdnsServiceType,
        port: listenPort,
        attributes: {
          'id': identity.serverId,
          'name': identity.deviceName,
          'port': '$listenPort',
          'ver': appVersion,
          'proto': '$protocolVersion',
          'kind': 'mobile',
          'os': currentPlatformWord,
        },
      );
      final broadcast = BonsoirBroadcast(service: service, printLogs: false);
      await broadcast.ready;
      await broadcast.start();
      _mdnsBroadcast = broadcast;
    } on Object {
      // mDNS unavailable in headless/unit-test environments.
    }
  }

  /// Pure wire encoder matching C# `DiscoveryProtocol.BuildProbeResponse`.
  List<int> buildDiscoveryProbeReply(LocalNodeIdentity identity, int listenPort) {
    final facts = <String, dynamic>{
      'id': identity.serverId,
      'name': identity.deviceName,
      'port': listenPort,
      'ver': appVersion,
      'proto': protocolVersion,
      'kind': 'mobile',
      'os': currentPlatformWord,
    };
    return utf8.encode('${DiscoveryCodec.probeResponsePrefix}${jsonEncode(facts)}');
  }

  // ---------------------------------------------------------------------------
  // HTTP Dispatch & Auth
  // ---------------------------------------------------------------------------

  Future<void> _handleRequest(HttpRequest req) async {
    final res = req.response;
    res.headers.set('X-Content-Type-Options', 'nosniff');
    res.headers.set('Cache-Control', 'no-store');

    try {
      final path = req.uri.path;
      final method = req.method.toUpperCase();

      // Public unauthenticated endpoints (discovery + pairing handshake only).
      if (method == 'GET' && path == '/remote-access/server-info') {
        await _handleServerInfo(res);
        return;
      }
      if (method == 'POST' && path == '/remote-access/pair/code') {
        final body = await _readJsonBody(req);
        await _handlePairWithCode(body, res);
        return;
      }
      if (method == 'POST' && path == '/remote-access/pair/request') {
        final body = await _readJsonBody(req);
        await _handlePairRequest(req, body, res);
        return;
      }
      if (method == 'POST' && path == '/remote-access/pair/claim') {
        final body = await _readJsonBody(req);
        await _handlePairClaim(body, res);
        return;
      }

      // Buffer body once so HMAC verification and handlers share exact bytes.
      final bodyBytes = (method == 'GET' || method == 'HEAD')
          ? const <int>[]
          : await _readBodyBytes(req);

      final device = _authenticateRequest(req, bodyBytes);
      if (device == null) {
        await _sendJson(
          res,
          {
            'code': 401,
            'message': 'This mobile node requires device pairing.',
          },
          status: HttpStatus.unauthorized,
        );
        return;
      }
      deviceStore.touchLastSeen(device.id);

      await _routeAuthenticated(req, res, method, path, bodyBytes);
    } on Object catch (e) {
      await _sendJson(
        res,
        {'code': 500, 'message': e.toString()},
        status: HttpStatus.internalServerError,
      );
    } finally {
      try {
        await res.close();
      } on Object {
        // Already closed.
      }
    }
  }

  PairedManagerDevice? _authenticateRequest(
    HttpRequest req,
    List<int> bodyBytes,
  ) {
    final nowSec = _clock().millisecondsSinceEpoch ~/ 1000;

    // 1. Header signature: Authorization: Bakabase-Device <id>:<ts>:<nonce>:<sig>
    final authHeader = req.headers.value(HttpHeaders.authorizationHeader);
    final parsed = RemoteRequestSignature.tryParseHeader(authHeader);
    if (parsed != null) {
      final device = deviceStore.findDeviceById(parsed.deviceId);
      if (device == null) return null;

      if ((nowSec - parsed.timestampSeconds).abs() >
          RemoteRequestSignature.maxClockSkew.inSeconds) {
        return null;
      }

      _pruneExpiredNonces();
      final nonceKey = '${device.id}:${parsed.nonce}';
      if (_seenNonces.containsKey(nonceKey)) return null;

      final bodyDigest = bodyBytes.isNotEmpty &&
              bodyBytes.length <= RemoteRequestSignature.maxHashedBodyBytes
          ? RemoteRequestSignature.hashBody(bodyBytes)
          : '';
      final canonical = RemoteRequestSignature.buildCanonicalString(
        deviceId: parsed.deviceId,
        method: req.method,
        path: req.uri.path,
        rawQuery: req.uri.query,
        timestampSeconds: parsed.timestampSeconds,
        nonce: parsed.nonce,
        bodyDigest: bodyDigest,
      );
      final keyBytes = RemoteRequestSignature.fromBase64Url(device.key);
      if (!RemoteRequestSignature.verify(keyBytes, canonical, parsed.signature)) {
        return null;
      }
      _seenNonces[nonceKey] = _clock().add(RemoteRequestSignature.maxClockSkew);
      return device;
    }

    // 2. Signed Media URL token (?bkbt=...) for GET/HEAD media requests.
    final method = req.method.toUpperCase();
    if (method == 'GET' || method == 'HEAD') {
      final rawQuery = req.uri.query;
      final tokenMatch = _extractBkbtToken(rawQuery);
      if (tokenMatch != null) {
        final (token, strippedQuery) = tokenMatch;
        final parts = token.split('.');
        if (parts.length == 4 && parts[0] == SignedMediaUrl.version) {
          final deviceId = parts[1];
          final expiry = int.tryParse(parts[2]);
          final sig = parts[3];
          final device = deviceStore.findDeviceById(deviceId);
          if (device != null &&
              expiry != null &&
              expiry >= nowSec &&
              expiry <= nowSec + SignedMediaUrl.maxLifetime.inSeconds + 60) {
            final canonical = SignedMediaUrl.buildCanonicalString(
              deviceId: deviceId,
              method: 'GET',
              path: req.uri.path,
              rawQuery: strippedQuery,
              expiresAtSeconds: expiry,
            );
            final keyBytes = RemoteRequestSignature.fromBase64Url(device.key);
            if (RemoteRequestSignature.verify(keyBytes, canonical, sig)) {
              return device;
            }
          }
        }
      }
    }

    return null;
  }

  /// Extracts `bkbt=<token>` from [rawQuery] while preserving exact raw encoding
  /// and ordering of all other parameters.
  (String, String)? _extractBkbtToken(String rawQuery) {
    if (rawQuery.isEmpty) return null;
    final segments = rawQuery.split('&');
    String? token;
    final kept = <String>[];
    for (final seg in segments) {
      if (seg.startsWith('${SignedMediaUrl.queryKey}=')) {
        token = seg.substring(SignedMediaUrl.queryKey.length + 1);
      } else {
        kept.add(seg);
      }
    }
    if (token == null || token.isEmpty) return null;
    return (token, kept.join('&'));
  }

  void _pruneExpiredNonces() {
    if (_seenNonces.length < 64) return;
    final now = _clock();
    _seenNonces.removeWhere((_, exp) => now.isAfter(exp));
  }

  Future<void> _routeAuthenticated(
    HttpRequest req,
    HttpResponse res,
    String method,
    String path,
    List<int> bodyBytes,
  ) async {
    Map<String, dynamic> jsonBody() {
      if (bodyBytes.isEmpty) return const {};
      final decoded = jsonDecode(utf8.decode(bodyBytes));
      return decoded is Map<String, dynamic> ? decoded : const {};
    }

    // --- Remote Access Devices ---
    if (method == 'GET' && path == '/remote-access/devices') {
      await _sendJson(res, {
        'code': 0,
        'data': deviceStore.devices.map((d) => d.toPublicJson()).toList(),
      });
      return;
    }
    final devDeleteMatch = RegExp(r'^/remote-access/devices/([^/]+)$').firstMatch(path);
    if (method == 'DELETE' && devDeleteMatch != null) {
      await deviceStore.revokeDevice(Uri.decodeComponent(devDeleteMatch.group(1)!));
      await _sendJson(res, {'code': 0});
      return;
    }
    final devRenameMatch = RegExp(r'^/remote-access/devices/([^/]+)/name$').firstMatch(path);
    if (method == 'PUT' && devRenameMatch != null) {
      final body = jsonBody();
      final ok = await deviceStore.renameDevice(
        Uri.decodeComponent(devRenameMatch.group(1)!),
        body['name']?.toString() ?? '',
      );
      await _sendJson(
        res,
        ok ? {'code': 0} : {'code': 404, 'message': 'Device not found.'},
        status: ok ? HttpStatus.ok : HttpStatus.notFound,
      );
      return;
    }

    // --- Management Device Name ---
    if (path == '/management/device-name') {
      final identity = await db.getIdentity();
      if (method == 'GET') {
        await _sendJson(res, {
          'name': identity.deviceName,
          'libraryEpoch': identity.libraryEpoch,
          'environmentControlled': false,
        });
        return;
      }
      if (method == 'PUT') {
        final body = jsonBody();
        final expectedName = body['expectedName']?.toString() ?? '';
        final epoch = body['libraryEpoch']?.toString() ?? '';
        final nextName = body['name']?.toString().trim();
        if (epoch != identity.libraryEpoch || expectedName != identity.deviceName) {
          await _sendJson(
            res,
            {'code': 'DeviceNameConflict', 'message': 'Device name or epoch changed.'},
            status: HttpStatus.conflict,
          );
          return;
        }
        if (nextName != null && nextName.isNotEmpty) {
          await db.renameDevice(nextName);
          onDataMutated?.call();
        }
        final updated = await db.getIdentity();
        await _sendJson(res, {
          'name': updated.deviceName,
          'libraryEpoch': updated.libraryEpoch,
          'environmentControlled': false,
        });
        return;
      }
    }

    // --- Managed Library Info (S6 capabilities) ---
    if (method == 'GET' && path == '/management/library/info') {
      final identity = await db.getIdentity();
      await _sendJson(res, {
        'serverId': identity.serverId,
        'name': identity.deviceName,
        'libraryEpoch': identity.libraryEpoch,
        'contractVersion': 1,
        'summaryEditorVersion': null,
        'kind': ServerKind.mobile,
        'capabilities': mobileCapabilitiesJson,
      });
      return;
    }

    // --- Resource display options (used by Web ResourceEditor) ---
    if (method == 'GET' &&
        path == '/federation/local/management/resource-display-options') {
      await _sendJson(res, {
        'code': 0,
        'data': {
          'uiResource': <String, dynamic>{},
          'propertyValueScopePriority': [PropertyValueScope.manual],
          'propertyScopePriorities': <String, dynamic>{},
        },
      });
      return;
    }

    // --- MetadataSourceFeed (Phase 3 core protocol!) ---
    if (method == 'GET' && path == '/management/library/metadata/head') {
      await _handleMetadataHead(res);
      return;
    }
    if (method == 'POST' && path == '/management/library/metadata/page') {
      await _handleMetadataPage(jsonBody(), res);
      return;
    }

    // --- Managed Resource Assets & Media ---
    final managedResMatch =
        RegExp(r'^/management/library/resources/(\d+)/(covers|cover|browser-files|media)$')
            .firstMatch(path);
    if ((method == 'GET' || method == 'HEAD') && managedResMatch != null) {
      final resId = int.parse(managedResMatch.group(1)!);
      final action = managedResMatch.group(2)!;
      switch (action) {
        case 'covers':
          final resource = await db.getResourceById(resId);
          if (resource == null) {
            await _sendJson(res, {'code': 'ResourceNotFound'}, status: HttpStatus.notFound);
            return;
          }
          await _sendJson(res, {'code': 0, 'data': resource.covers});
          return;
        case 'cover':
          final resource = await db.getResourceById(resId);
          if (resource == null) {
            await _sendJson(res, {'code': 'ResourceNotFound'}, status: HttpStatus.notFound);
            return;
          }
          final idx = int.tryParse(req.uri.queryParameters['index'] ?? '0') ?? 0;
          final coverPath = (idx >= 0 && idx < resource.covers.length)
              ? resource.covers[idx]
              : (idx == 0 && resource.hasLocalPath ? resource.path : null);
          if (coverPath == null || coverPath.isEmpty) {
            await _sendJson(res, {'code': 'ResourceCoverNotFound'}, status: HttpStatus.notFound);
            return;
          }
          await _streamLocalOrArchiveFile(req, res, coverPath, headOnly: method == 'HEAD');
          return;
        case 'browser-files':
          final resource = await db.getResourceById(resId);
          if (resource == null) {
            await _sendJson(res, {'code': 'ResourceNotFound'}, status: HttpStatus.notFound);
            return;
          }
          final offset = int.tryParse(req.uri.queryParameters['offset'] ?? '0') ?? 0;
          final pageSize = (int.tryParse(req.uri.queryParameters['pageSize'] ?? '100') ?? 100)
              .clamp(1, 100);
          final manifest = LocalMediaInspector.inspectResource(resId, resource.path);
          final allItems = [
            for (final ch in manifest.imageChapters)
              for (final item in ch.pages)
                {
                  'origin': item.origin,
                  'key': item.key,
                  'displayName': item.displayName,
                },
            for (final item in [
              ...manifest.videos,
              ...manifest.audios,
              ...manifest.texts,
              ...manifest.others,
            ])
              {
                'origin': item.origin,
                'key': item.key,
                'displayName': item.displayName,
              },
          ];
          final slice = allItems.skip(offset).take(pageSize).toList();
          final hasMore = offset + slice.length < allItems.length;
          await _sendJson(res, {
            'code': 0,
            'data': {
              'items': slice,
              'offset': offset,
              'nextOffset': hasMore ? offset + slice.length : null,
              'hasMore': hasMore,
              'totalKnown': true,
            },
          });
          return;
        case 'media':
          final key = req.uri.queryParameters['key'] ?? '';
          final resource = await db.getResourceById(resId);
          if (resource == null) {
            await _sendJson(res, {'code': 'ResourceNotFound'}, status: HttpStatus.notFound);
            return;
          }
          if (key.isEmpty || !(await _isKeyWithinResource(resource, key))) {
            await _sendJson(res, {'code': 'PlayableItemChanged'}, status: HttpStatus.conflict);
            return;
          }
          await _streamLocalOrArchiveFile(req, res, key, headOnly: method == 'HEAD');
          return;
      }
    }

    // --- Thumbnail & Raw/Play File Streaming (guarded to library paths only!) ---
    if ((method == 'GET' || method == 'HEAD') && path == '/tool/thumbnail') {
      final target = req.uri.queryParameters['path'] ?? '';
      if (target.isEmpty || !(await db.isPathServedByLocalLibrary(target))) {
        await _sendJson(res, {'code': 403, 'message': 'Path outside mobile library.'},
            status: HttpStatus.forbidden);
        return;
      }
      await _streamLocalOrArchiveFile(req, res, target, headOnly: method == 'HEAD');
      return;
    }

    if ((method == 'GET' || method == 'HEAD') &&
        (path == '/file/raw' || path == '/file/play')) {
      final target = req.uri.queryParameters['fullname'] ?? '';
      if (target.isEmpty || !(await db.isPathServedByLocalLibrary(target))) {
        await _sendJson(res, {'code': 403, 'message': 'Path outside mobile library.'},
            status: HttpStatus.forbidden);
        return;
      }
      await _streamLocalOrArchiveFile(req, res, target, headOnly: method == 'HEAD');
      return;
    }

    // --- Media Libraries V2 ---
    if (path == '/media-library-v2') {
      if (method == 'GET') {
        final libs = await db.getMediaLibraries();
        await _sendJson(res, {
          'code': 0,
          'data': libs.map(_serializeMediaLibrary).toList(),
        });
        return;
      }
      if (method == 'POST') {
        final body = jsonBody();
        final name = body['name']?.toString().trim() ?? '';
        if (name.isEmpty) {
          await _sendJson(res, {'code': 400, 'message': 'Name required.'},
              status: HttpStatus.badRequest);
          return;
        }
        final created = await db.createMediaLibrary(name, color: body['color'] as String?);
        onDataMutated?.call();
        await _sendJson(res, {'code': 0, 'data': _serializeMediaLibrary(created)});
        return;
      }
    }
    final libIdMatch = RegExp(r'^/media-library-v2/(\d+)$').firstMatch(path);
    if (libIdMatch != null) {
      final libId = int.parse(libIdMatch.group(1)!);
      if (method == 'PUT' || method == 'PATCH') {
        final body = jsonBody();
        final updated = await db.updateMediaLibrary(
          libId,
          name: body['name'] as String?,
          color: body['color'] as String?,
        );
        onDataMutated?.call();
        await _sendJson(
          res,
          updated == null
              ? {'code': 404, 'message': 'Library not found.'}
              : {'code': 0, 'data': _serializeMediaLibrary(updated)},
          status: updated == null ? HttpStatus.notFound : HttpStatus.ok,
        );
        return;
      }
      if (method == 'DELETE') {
        await db.deleteMediaLibrary(libId);
        onDataMutated?.call();
        await _sendJson(res, {'code': 0});
        return;
      }
    }

    // --- Properties & Custom Properties ---
    final propPoolMatch = RegExp(r'^/property/pool/(\d+)$').firstMatch(path);
    if (method == 'GET' && propPoolMatch != null) {
      final pool = int.parse(propPoolMatch.group(1)!);
      final props = await db.getPropertiesByPool(pool);
      await _sendJson(res, {
        'code': 0,
        'data': props.map(_serializeProperty).toList(),
      });
      return;
    }
    if (method == 'GET' && path == '/custom-property/all') {
      final props = await db.getPropertiesByPool(PropertyPool.custom);
      await _sendJson(res, {
        'code': 0,
        'data': props.map(_serializeProperty).toList(),
      });
      return;
    }
    if (method == 'POST' && path == '/custom-property') {
      final body = jsonBody();
      final name = body['name']?.toString().trim() ?? '';
      final type = (body['type'] as num?)?.toInt() ?? PropertyType.singleLineText;
      if (name.isEmpty) {
        await _sendJson(res, {'code': 400, 'message': 'Name required.'},
            status: HttpStatus.badRequest);
        return;
      }
      final created = await db.createCustomProperty(
        name: name,
        type: type,
        options: _parseOptionsFromInput(body['options']),
      );
      onDataMutated?.call();
      await _sendJson(res, {'code': 0, 'data': _serializeProperty(created)});
      return;
    }
    final cpIdMatch = RegExp(r'^/custom-property/(\d+)$').firstMatch(path);
    if (cpIdMatch != null) {
      final cpId = int.parse(cpIdMatch.group(1)!);
      if (method == 'PUT') {
        final body = jsonBody();
        final updated = await db.updateCustomProperty(
          cpId,
          name: body['name']?.toString() ?? '',
          type: (body['type'] as num?)?.toInt() ?? PropertyType.singleLineText,
          options: _parseOptionsFromInput(body['options']),
        );
        onDataMutated?.call();
        await _sendJson(
          res,
          updated == null
              ? {'code': 404, 'message': 'Property not found.'}
              : {'code': 0, 'data': _serializeProperty(updated)},
          status: updated == null ? HttpStatus.notFound : HttpStatus.ok,
        );
        return;
      }
      if (method == 'DELETE') {
        await db.deleteCustomProperty(cpId);
        onDataMutated?.call();
        await _sendJson(res, {'code': 0});
        return;
      }
    }

    // --- Resources Search / Keys / Media Manifest / Mutations ---
    if (method == 'POST' && path == '/resource/search') {
      final body = jsonBody();
      final page = ((body['page'] as num?)?.toInt() ?? 1).clamp(1, 1000000);
      final pageSize = ((body['pageSize'] as num?)?.toInt() ?? 30).clamp(1, 100);
      final keyword = body['keyword'] as String?;
      final result = await db.searchResources(
        keyword: keyword,
        page: page,
        pageSize: pageSize,
      );
      await _sendJson(res, {
        'code': 0,
        'data': result.resources.map(_serializeResource).toList(),
        'totalCount': result.totalCount,
        'pageIndex': result.page,
        'pageSize': result.pageSize,
      });
      return;
    }

    if (method == 'GET' && path == '/resource/keys') {
      final idStrings = req.uri.queryParametersAll['ids'] ?? const [];
      final ids = idStrings.map(int.tryParse).whereType<int>().toList();
      final list = await db.getResourcesByIds(ids);
      await _sendJson(res, {
        'code': 0,
        'data': list.map(_serializeResource).toList(),
      });
      return;
    }

    if (method == 'PUT' && path == '/resource/media-libraries') {
      final body = jsonBody();
      final ids = ((body['ids'] as List<dynamic>?) ?? const [])
          .whereType<num>()
          .map((n) => n.toInt())
          .toList();
      final libIds = ((body['mediaLibraryIds'] as List<dynamic>?) ?? const [])
          .whereType<num>()
          .map((n) => n.toInt())
          .toList();
      await db.setResourceMediaLibraries(ids, libIds);
      onDataMutated?.call();
      await _sendJson(res, {'code': 0});
      return;
    }

    final resActionMatch = RegExp(
      r'^/resource/(\d+)/(media-manifest|property-value|likes|pin|played-at|cover/from-file)$',
    ).firstMatch(path);
    if (resActionMatch != null) {
      final resId = int.parse(resActionMatch.group(1)!);
      final action = resActionMatch.group(2)!;
      switch (action) {
        case 'media-manifest':
          if (method == 'GET') {
            final resource = await db.getResourceById(resId);
            if (resource == null) {
              await _sendJson(res, {'code': 404, 'message': 'Resource not found.'},
                  status: HttpStatus.notFound);
              return;
            }
            final manifest = LocalMediaInspector.inspectResource(resId, resource.path);
            await _sendJson(res, {
              'code': 0,
              'data': _serializeMediaManifest(manifest),
            });
            return;
          }
        case 'property-value':
          if (method == 'PUT') {
            final body = jsonBody();
            final propertyId = (body['propertyId'] as num?)?.toInt();
            if (propertyId == null) {
              await _sendJson(res, {'code': 400, 'message': 'propertyId required.'},
                  status: HttpStatus.badRequest);
              return;
            }
            await db.putPropertyValue(
              resId,
              propertyId: propertyId,
              isCustomProperty: body['isCustomProperty'] == true,
              value: body['value']?.toString(),
            );
            onDataMutated?.call();
            await _sendJson(res, {'code': 0});
            return;
          }
        case 'likes':
          if (method == 'POST') {
            final count = await db.incrementLike(resId);
            onDataMutated?.call();
            await _sendJson(res, {'code': 0, 'data': count});
            return;
          }
          if (method == 'DELETE') {
            await db.resetLike(resId);
            onDataMutated?.call();
            await _sendJson(res, {'code': 0, 'data': 0});
            return;
          }
        case 'pin':
          if (method == 'PUT') {
            final pin = req.uri.queryParameters['pin']?.toLowerCase() == 'true';
            await db.pinResource(resId, pin);
            onDataMutated?.call();
            await _sendJson(res, {'code': 0});
            return;
          }
        case 'played-at':
          if (method == 'POST') {
            await db.markPlayed(resId, item: req.uri.queryParameters['item']);
            onDataMutated?.call();
            await _sendJson(res, {'code': 0});
            return;
          }
          if (method == 'DELETE') {
            await db.unmarkPlayed(resId);
            onDataMutated?.call();
            await _sendJson(res, {'code': 0});
            return;
          }
        case 'cover/from-file':
          if (method == 'PUT') {
            final body = jsonBody();
            final fp = body['filePath']?.toString() ?? '';
            if (fp.isEmpty) {
              await _sendJson(res, {'code': 400, 'message': 'filePath required.'},
                  status: HttpStatus.badRequest);
              return;
            }
            await db.setCoverFromFile(resId, fp);
            onDataMutated?.call();
            await _sendJson(res, {'code': 0});
            return;
          }
      }
    }

    await _sendJson(
      res,
      {'code': 404, 'message': 'Endpoint not supported by mobile peer node.'},
      status: HttpStatus.notFound,
    );
  }

  // ---------------------------------------------------------------------------
  // Public Handshake & Pairing Handlers
  // ---------------------------------------------------------------------------

  Future<void> _handleServerInfo(HttpResponse res) async {
    final identity = await db.getIdentity();
    await _sendJson(res, {
      'code': 0,
      'data': {
        'id': identity.serverId,
        'name': identity.deviceName,
        'appVersion': appVersion,
        'protocolVersion': protocolVersion,
        'mode': RemoteAccessMode.enabled,
        'pairingSupported': true,
        'requirePairing': true,
        'passwordProtected': false,
        'serverTime': _clock().toIso8601String(),
        'kind': ServerKind.mobile,
        'platform': currentPlatformEnum,
      },
    });
  }

  Future<void> _handlePairWithCode(
    Map<String, dynamic> body,
    HttpResponse res,
  ) async {
    final code = body['code']?.toString() ?? '';
    final deviceName = body['deviceName']?.toString() ?? '';
    final platform =
        (body['platform'] as num?)?.toInt() ?? RemoteDevicePlatform.unknown;
    final outcome = await deviceStore.pairWithCode(
      code: code,
      deviceName: deviceName,
      platform: platform,
    );
    await _sendPairOutcome(outcome, res);
  }

  Future<void> _handlePairRequest(
    HttpRequest req,
    Map<String, dynamic> body,
    HttpResponse res,
  ) async {
    final deviceName = body['deviceName']?.toString() ?? '';
    final platform =
        (body['platform'] as num?)?.toInt() ?? RemoteDevicePlatform.unknown;
    final remoteIp = req.connectionInfo?.remoteAddress.address;
    final created = deviceStore.createPairingRequest(
      deviceName: deviceName,
      platform: platform,
      remoteAddress: remoteIp,
    );
    await _sendJson(res, {
      'code': 0,
      'data': {
        'requestId': created.id,
        'expiresAt': created.expiresAt.toIso8601String(),
      },
    });
  }

  Future<void> _handlePairClaim(
    Map<String, dynamic> body,
    HttpResponse res,
  ) async {
    final requestId = body['requestId']?.toString() ?? '';
    final outcome = deviceStore.claimPairing(requestId);
    await _sendPairOutcome(outcome, res);
  }

  Future<void> _sendPairOutcome(PeerPairOutcome outcome, HttpResponse res) async {
    if (!outcome.succeeded) {
      await _sendJson(res, {
        'code': 0,
        'data': {'failure': outcome.failure ?? PairingFailure.codeRejected},
      });
      return;
    }
    final identity = await db.getIdentity();
    await _sendJson(res, {
      'code': 0,
      'data': {
        'credentials': {
          'deviceId': outcome.deviceId,
          'key': outcome.key,
          'serverId': identity.serverId,
        },
      },
    });
  }

  // ---------------------------------------------------------------------------
  // MetadataSourceFeed Implementation (1:1 with C# MetadataReplicaContracts.cs)
  // ---------------------------------------------------------------------------

  Future<void> _handleMetadataHead(HttpResponse res) async {
    final identity = await db.getIdentity();
    final startCursor = _encodeCursor({
      'phase': 'catalog',
      'offset': 0,
      'through': 0,
      'catalogRevision': identity.catalogRevision,
    });
    await _sendJson(res, {
      'identity': {
        'serverId': identity.serverId,
        'libraryEpoch': identity.libraryEpoch,
      },
      'start': {
        'generation': identity.generation,
        'sequence': identity.revision,
        'cursor': startCursor,
        'complete': false,
        'catalogRevision': identity.catalogRevision,
      },
      'name': identity.deviceName,
      'contractVersion': 1,
    });
  }

  Future<void> _handleMetadataPage(
    Map<String, dynamic> body,
    HttpResponse res,
  ) async {
    final cpRaw = body['checkpoint'];
    final pageSize = (body['pageSize'] as num?)?.toInt() ?? 50;
    if (cpRaw is! Map<String, dynamic> || pageSize < 1 || pageSize > 100) {
      await _sendJson(
        res,
        {'code': 'InvalidMetadataCursor', 'message': 'Invalid metadata page request.'},
        status: HttpStatus.badRequest,
      );
      return;
    }

    final expectedGen = cpRaw['generation']?.toString() ?? '';
    final expectedSeq = (cpRaw['sequence'] as num?)?.toInt() ?? -1;
    final expectedCatRev = (cpRaw['catalogRevision'] as num?)?.toInt() ?? -1;
    final expectedComplete = cpRaw['complete'] == true;
    final expectedCursor = cpRaw['cursor'] as String?;

    final head = await db.getIdentity();
    if (expectedGen != head.generation ||
        expectedSeq < 0 ||
        expectedSeq > head.revision ||
        expectedCatRev < 0 ||
        expectedCatRev > head.catalogRevision) {
      await _sendJson(
        res,
        {
          'code': 'MetadataGenerationChanged',
          'message': 'This library metadata definition changed. Resume with a new snapshot.',
        },
        status: HttpStatus.conflict,
      );
      return;
    }

    final pos = _decodeCursor(expectedComplete, expectedCursor);
    if (pos == null) {
      await _sendJson(
        res,
        {'code': 'InvalidMetadataCursor', 'message': 'Malformed cursor.'},
        status: HttpStatus.badRequest,
      );
      return;
    }

    final phase = pos['phase'] as String;
    var offset = (pos['offset'] as num?)?.toInt() ?? 0;
    final through = (pos['through'] as num?)?.toInt() ?? 0;
    var posCatRev = (pos['catalogRevision'] as num?)?.toInt() ?? head.catalogRevision;
    final afterCatalog = pos['afterCatalog'] as String?;

    var catalogUpserts = <Map<String, dynamic>>[];
    final catalogDeletes = <Map<String, dynamic>>[];
    var resourceUpserts = <Map<String, dynamic>>[];
    var resourceDeletes = <int>[];
    late Map<String, dynamic> nextCheckpoint;

    if (phase == 'catalog') {
      if (posCatRev != head.catalogRevision) {
        offset = 0;
        posCatRev = head.catalogRevision;
      }
      final allCatalog = await _buildCatalogEntries();
      final slice = allCatalog.skip(offset).take(pageSize).toList();
      final exhausted = offset + slice.length >= allCatalog.length;
      catalogUpserts = slice;
      nextCheckpoint = {
        'generation': expectedGen,
        'sequence': expectedSeq,
        'catalogRevision': exhausted ? posCatRev : expectedCatRev,
        'complete': expectedComplete || (exhausted && afterCatalog == 'complete'),
        'cursor': !exhausted
            ? _encodeCursor({
                'phase': 'catalog',
                'offset': offset + slice.length,
                'through': 0,
                'catalogRevision': posCatRev,
                'afterCatalog': ?afterCatalog,
              })
            : afterCatalog == 'complete'
                ? null
                : _encodeCursor({'phase': 'resources', 'offset': 0, 'through': 0}),
      };
    } else if (phase == 'resources') {
      final ids = await db.getResourceIdsAfter(offset, pageSize);
      resourceUpserts = await _projectReplicaResources(ids);
      final exhausted = ids.length < pageSize;
      nextCheckpoint = {
        'generation': expectedGen,
        'sequence': expectedSeq,
        'catalogRevision': expectedCatRev,
        'complete': expectedComplete,
        'cursor': _encodeCursor(
          exhausted
              ? {'phase': 'catchup', 'offset': 0, 'through': head.revision}
              : {'phase': 'resources', 'offset': ids.last, 'through': 0},
        ),
      };
    } else {
      // 'catchup' or 'delta'
      final targetThrough = expectedComplete ? head.revision : through;
      if (targetThrough < expectedSeq || targetThrough > head.revision) {
        await _sendJson(
          res,
          {'code': 'InvalidMetadataCursor', 'message': 'Cursor revision out of range.'},
          status: HttpStatus.conflict,
        );
        return;
      }
      final changes = await db.getJournalChangesRange(
        expectedSeq,
        targetThrough,
        limit: pageSize,
      );
      final changedIds = changes
          .where((c) => c.summaryKind == null)
          .map((c) => c.resourceId)
          .toSet()
          .toList();
      resourceUpserts = await _projectReplicaResources(changedIds);
      final existingIdSet = {
        for (final r in resourceUpserts) (r['resourceId'] as num).toInt(),
      };
      resourceDeletes = [
        for (final id in changedIds) if (!existingIdSet.contains(id)) id,
      ];
      final exhausted = changes.length < pageSize;
      final nextSeq = exhausted ? targetThrough : changes.last.revision;
      final refreshCatalog = exhausted && head.catalogRevision > expectedCatRev;
      nextCheckpoint = {
        'generation': expectedGen,
        'sequence': nextSeq,
        'catalogRevision': expectedCatRev,
        'complete': expectedComplete || (exhausted && !refreshCatalog),
        'cursor': refreshCatalog
            ? _encodeCursor({
                'phase': 'catalog',
                'offset': 0,
                'through': 0,
                'catalogRevision': head.catalogRevision,
                'afterCatalog': 'complete',
              })
            : exhausted
                ? null
                : _encodeCursor(pos),
      };
    }

    await _sendJson(res, {
      'expected': cpRaw,
      'next': nextCheckpoint,
      'upserts': resourceUpserts,
      'deletes': resourceDeletes,
      'catalogUpserts': catalogUpserts,
      'catalogDeletes': catalogDeletes,
    });
  }

  Future<List<Map<String, dynamic>>> _buildCatalogEntries() async {
    final entries = <Map<String, dynamic>>[
      {
        'kind': 'resourceOptions',
        'key': 'default',
        'json': jsonEncode({
          'propertyValueScopePriority': [PropertyValueScope.manual],
          'propertyScopePriorities': <String, dynamic>{},
        }),
      },
    ];

    final props = await db.getPropertiesByPool(PropertyPool.custom);
    for (final prop in props) {
      final serialized = jsonEncode(_serializeProperty(prop));
      entries.add({
        'kind': 'properties',
        'key': '${prop.pool}:${prop.id}',
        'json': serialized,
      });
      entries.add({
        'kind': 'customProperties',
        'key': '${prop.id}',
        'json': serialized,
      });
    }

    final libs = await db.getMediaLibraries();
    for (final lib in libs) {
      entries.add({
        'kind': 'mediaLibraries',
        'key': '${lib.id}',
        'json': jsonEncode(_serializeMediaLibrary(lib)),
      });
    }

    final cols = await db.getCollections();
    for (final col in cols) {
      entries.add({
        'kind': 'collections',
        'key': '${col.id}',
        'json': jsonEncode({
          'id': col.id,
          'name': col.name,
          'description': col.description,
          'color': col.color,
          'coverPath': col.coverPath,
          'hasRule': false,
        }),
      });
    }

    return entries;
  }

  Future<List<Map<String, dynamic>>> _projectReplicaResources(
    List<int> ids,
  ) async {
    if (ids.isEmpty) return const [];
    final resources = await db.getResourcesByIds(ids);
    final revisions = await db.getLatestRevisionsForResources(ids);
    final timestamps = await db.getRawResourceTimestamps(ids);

    final out = <Map<String, dynamic>>[];
    for (final r in resources) {
      final ts = timestamps[r.id];
      final nowIso = DateTime.now().toUtc().toIso8601String();
      final createdAt = (ts?['created_at'] as String?) ?? nowIso;
      final modifiedAt = (ts?['file_modified_at'] as String?) ?? createdAt;

      final postings = <Map<String, dynamic>>[];
      for (final lib in r.mediaLibraries) {
        postings.add({
          'pool': PropertyPool.internal,
          'propertyId': InternalProperty.mediaLibraryV2Multi,
          'valueKey': '${lib.id}',
          'rangeValue': null,
        });
      }
      for (final prop in r.properties) {
        for (final val in prop.rawValues) {
          postings.add({
            'pool': prop.pool,
            'propertyId': prop.propertyId,
            'valueKey': val,
            'rangeValue': null,
          });
        }
      }

      out.add({
        'resourceId': r.id,
        'revision': revisions[r.id] ?? 0,
        'resourceJson': jsonEncode(_serializeResource(r)),
        'sort': {
          'path': r.path,
          'fileName': r.fileName ?? p.basename(r.path),
          'createDt': createdAt,
          'fileCreateDt': createdAt,
          'fileModifyDt': modifiedAt,
          'playedAt': r.playedAt,
          'tags': r.pinned ? 1 : 0,
          'healthScore': null,
        },
        'postings': postings,
      });
    }
    return out;
  }

  String _encodeCursor(Map<String, dynamic> map) =>
      base64Encode(utf8.encode(jsonEncode(map)));

  Map<String, dynamic>? _decodeCursor(bool complete, String? cursor) {
    if (complete && cursor == null) return {'phase': 'delta'};
    if (cursor == null || cursor.isEmpty || cursor.length > 1024) return null;
    try {
      final decoded = jsonDecode(utf8.decode(base64Decode(cursor)));
      if (decoded is! Map<String, dynamic>) return null;
      final phase = decoded['phase'];
      if (phase is! String ||
          !const {'catalog', 'resources', 'catchup', 'delta'}.contains(phase)) {
        return null;
      }
      return decoded;
    } on Object {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // File & Archive Streaming with HTTP Byte Range Support
  // ---------------------------------------------------------------------------

  Future<bool> _isKeyWithinResource(ResourceSummary resource, String key) async {
    final baseKey = LocalMediaInspector.splitArchiveEntry(key)?.$1 ?? key;
    final normKey = p.normalize(baseKey);
    final normRes = p.normalize(resource.path);
    if (normKey == normRes) return true;
    if (!resource.isFile && p.isWithin(normRes, normKey)) return true;
    return resource.covers.any((c) {
      final baseC = LocalMediaInspector.splitArchiveEntry(c)?.$1 ?? c;
      return p.normalize(baseC) == normKey;
    });
  }

  Future<void> _streamLocalOrArchiveFile(
    HttpRequest req,
    HttpResponse res,
    String fileOrArchivePath, {
    bool headOnly = false,
  }) async {
    final archiveParts = LocalMediaInspector.splitArchiveEntry(fileOrArchivePath);
    if (archiveParts != null) {
      final (archivePath, entryName) = archiveParts;
      final bytes = LocalMediaInspector.readZipEntryBytes(archivePath, entryName);
      if (bytes == null) {
        await _sendJson(res, {'code': 404, 'message': 'Archive entry not found.'},
            status: HttpStatus.notFound);
        return;
      }
      await _serveBytesWithRange(
        req,
        res,
        bytes,
        _mimeTypeFor(entryName),
        headOnly: headOnly,
      );
      return;
    }

    final file = File(fileOrArchivePath);
    if (!file.existsSync()) {
      await _sendJson(res, {'code': 404, 'message': 'File not found.'},
          status: HttpStatus.notFound);
      return;
    }

    final length = file.lengthSync();
    final mime = _mimeTypeFor(fileOrArchivePath);
    res.headers.set(HttpHeaders.acceptRangesHeader, 'bytes');
    res.headers.contentType = ContentType.parse(mime);

    final rangeHeader = req.headers.value(HttpHeaders.rangeHeader);
    if (rangeHeader != null && rangeHeader.startsWith('bytes=')) {
      final parsed = _parseSingleRange(rangeHeader, length);
      if (parsed == null) {
        res.statusCode = HttpStatus.requestedRangeNotSatisfiable;
        res.headers.set(HttpHeaders.contentRangeHeader, 'bytes */$length');
        return;
      }
      final (start, end) = parsed;
      final chunkLen = end - start + 1;
      res.statusCode = HttpStatus.partialContent;
      res.headers.set(HttpHeaders.contentRangeHeader, 'bytes $start-$end/$length');
      res.headers.contentLength = chunkLen;
      if (!headOnly) {
        await res.addStream(file.openRead(start, end + 1));
      }
      return;
    }

    res.statusCode = HttpStatus.ok;
    res.headers.contentLength = length;
    if (!headOnly) {
      await res.addStream(file.openRead());
    }
  }

  Future<void> _serveBytesWithRange(
    HttpRequest req,
    HttpResponse res,
    Uint8List bytes,
    String mime, {
    bool headOnly = false,
  }) async {
    final length = bytes.length;
    res.headers.set(HttpHeaders.acceptRangesHeader, 'bytes');
    res.headers.contentType = ContentType.parse(mime);

    final rangeHeader = req.headers.value(HttpHeaders.rangeHeader);
    if (rangeHeader != null && rangeHeader.startsWith('bytes=')) {
      final parsed = _parseSingleRange(rangeHeader, length);
      if (parsed == null) {
        res.statusCode = HttpStatus.requestedRangeNotSatisfiable;
        res.headers.set(HttpHeaders.contentRangeHeader, 'bytes */$length');
        return;
      }
      final (start, end) = parsed;
      res.statusCode = HttpStatus.partialContent;
      res.headers.set(HttpHeaders.contentRangeHeader, 'bytes $start-$end/$length');
      res.headers.contentLength = end - start + 1;
      if (!headOnly) {
        res.add(Uint8List.sublistView(bytes, start, end + 1));
      }
      return;
    }

    res.statusCode = HttpStatus.ok;
    res.headers.contentLength = length;
    if (!headOnly) {
      res.add(bytes);
    }
  }

  (int, int)? _parseSingleRange(String header, int totalLength) {
    if (totalLength <= 0) return null;
    final spec = header.substring('bytes='.length).trim();
    if (spec.contains(',')) return null;
    final dash = spec.indexOf('-');
    if (dash < 0) return null;
    final startStr = spec.substring(0, dash).trim();
    final endStr = spec.substring(dash + 1).trim();
    int start;
    int end;
    if (startStr.isEmpty) {
      final suffix = int.tryParse(endStr);
      if (suffix == null || suffix <= 0) return null;
      start = (totalLength - suffix).clamp(0, totalLength - 1);
      end = totalLength - 1;
    } else {
      final s = int.tryParse(startStr);
      if (s == null || s < 0 || s >= totalLength) return null;
      start = s;
      if (endStr.isEmpty) {
        end = totalLength - 1;
      } else {
        final e = int.tryParse(endStr);
        if (e == null || e < start) return null;
        end = e >= totalLength ? totalLength - 1 : e;
      }
    }
    return (start, end);
  }

  String _mimeTypeFor(String fileName) {
    final ext = p.extension(fileName).toLowerCase();
    return switch (ext) {
      '.jpg' || '.jpeg' => 'image/jpeg',
      '.png' => 'image/png',
      '.webp' => 'image/webp',
      '.gif' => 'image/gif',
      '.bmp' => 'image/bmp',
      '.avif' => 'image/avif',
      '.mp4' || '.m4v' => 'video/mp4',
      '.webm' => 'video/webm',
      '.mkv' => 'video/x-matroska',
      '.mov' => 'video/quicktime',
      '.mp3' => 'audio/mpeg',
      '.flac' => 'audio/flac',
      '.m4a' || '.aac' => 'audio/mp4',
      '.ogg' || '.opus' => 'audio/ogg',
      '.wav' => 'audio/wav',
      '.txt' || '.lrc' || '.srt' || '.vtt' => 'text/plain; charset=utf-8',
      '.json' => 'application/json; charset=utf-8',
      '.pdf' => 'application/pdf',
      _ => 'application/octet-stream',
    };
  }

  // ---------------------------------------------------------------------------
  // DTO Serializers (exact Bakabase camelCase server wire format)
  // ---------------------------------------------------------------------------

  Map<String, dynamic> _serializeMediaLibrary(MediaLibrary lib) => {
        'id': lib.id,
        'name': lib.name,
        'color': lib.color,
        'resourceCount': lib.resourceCount,
      };

  Map<String, dynamic> _serializeProperty(PropertyDefinition prop) => {
        'pool': prop.pool,
        'id': prop.id,
        'name': prop.name,
        'type': prop.type,
        'order': prop.order,
        'options': prop.options.isEmpty
            ? null
            : {
                if (prop.type == PropertyType.tags)
                  'tags': [
                    for (final o in prop.options)
                      {
                        'value': o.value,
                        'name': o.label,
                        if (o.group != null) 'group': o.group,
                        if (o.color != null) 'color': o.color,
                      },
                  ]
                else
                  'choices': [
                    for (final o in prop.options)
                      {
                        'value': o.value,
                        'label': o.label,
                        if (o.color != null) 'color': o.color,
                      },
                  ],
              },
      };

  List<PropertyOptionItem> _parseOptionsFromInput(dynamic rawOptions) {
    if (rawOptions is! Map<String, dynamic>) return const [];
    final list = (rawOptions['choices'] ?? rawOptions['tags']) as List<dynamic>?;
    if (list == null) return const [];
    return [
      for (final item in list.whereType<Map<String, dynamic>>())
        PropertyOptionItem(
          value: item['value']?.toString() ?? '',
          label: (item['label'] ?? item['name'])?.toString() ?? '',
          group: item['group'] as String?,
          color: item['color'] as String?,
        ),
    ];
  }

  Map<String, dynamic> _serializeResource(ResourceSummary r) {
    final propertiesMap = <String, Map<String, dynamic>>{};
    if (r.properties.isNotEmpty) {
      final customMap = <String, dynamic>{};
      for (final prop in r.properties) {
        customMap['${prop.propertyId}'] = {
          'pool': prop.pool,
          'id': prop.propertyId,
          'name': prop.name,
          'type': prop.type,
          'order': prop.order,
          'values': [
            {
              'scope': PropertyValueScope.manual,
              'value': prop.rawValues.join(','),
              'bizValue': prop.displayValues.join(', '),
              'aliasAppliedBizValue': prop.displayValues.join(', '),
            },
          ],
        };
      }
      propertiesMap['${PropertyPool.custom}'] = customMap;
    }

    return {
      'id': r.id,
      'path': r.path,
      'displayName': r.displayName,
      'fileName': r.fileName,
      'isFile': r.isFile,
      'hasLocalPath': r.hasLocalPath,
      'playedAt': r.playedAt,
      'covers': r.covers,
      'pinned': r.pinned,
      'likeCount': r.likeCount,
      'isLiked': r.isLiked,
      'hasChildren': r.hasChildren,
      'parentId': r.parentId,
      'mediaLibraries': [
        for (final lib in r.mediaLibraries)
          {'id': lib.id, 'name': lib.name, 'color': lib.color},
      ],
      'collections': [
        for (final col in r.collections)
          {'id': col.id, 'name': col.name, 'color': col.color},
      ],
      'properties': propertiesMap,
    };
  }

  Map<String, dynamic> _serializeMediaManifest(ResourceMediaManifest m) {
    Map<String, dynamic> serItem(ResourceMediaItem item) => {
          'key': item.key,
          'displayName': item.displayName,
          'mediaType': item.mediaType,
          'origin': item.origin,
          'isArchiveEntry': item.isArchiveEntry,
          'seekable': item.seekable,
          'delivery': item.delivery,
          'sizeBytes': item.sizeBytes,
          'subtitles': [
            for (final sub in item.subtitles)
              {
                'key': sub.key,
                'displayName': sub.displayName,
                'languageHint': sub.languageHint,
                'delivery': sub.delivery,
              },
          ],
        };
    return {
      'resourceId': m.resourceId,
      'hasLocalPath': m.hasLocalPath,
      'imageChapters': [
        for (final ch in m.imageChapters)
          {
            'title': ch.title,
            'archivePath': ch.archivePath,
            'pages': ch.pages.map(serItem).toList(),
          },
      ],
      'videos': m.videos.map(serItem).toList(),
      'audios': m.audios.map(serItem).toList(),
      'texts': m.texts.map(serItem).toList(),
      'others': m.others.map(serItem).toList(),
    };
  }

  Future<List<int>> _readBodyBytes(HttpRequest req) async {
    final builder = BytesBuilder(copy: false);
    await for (final chunk in req) {
      builder.add(chunk);
      if (builder.length > 16 * 1024 * 1024) {
        throw const HttpException('Request body too large.');
      }
    }
    return builder.takeBytes();
  }

  Future<Map<String, dynamic>> _readJsonBody(HttpRequest req) async {
    final bytes = await _readBodyBytes(req);
    if (bytes.isEmpty) return const {};
    final decoded = jsonDecode(utf8.decode(bytes));
    return decoded is Map<String, dynamic> ? decoded : const {};
  }

  Future<void> _sendJson(
    HttpResponse res,
    Object payload, {
    int status = HttpStatus.ok,
  }) async {
    res.statusCode = status;
    res.headers.contentType = ContentType.json;
    res.write(jsonEncode(payload));
  }
}
