import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/active_node.dart';
import '../core/connection.dart';
import '../core/generated/server_constants.dart';
import '../core/native_platform.dart';
import '../local/local_models.dart';
import 'mobile_peer_server.dart';
import 'peer_device_store.dart';

/// Immutable snapshot of this phone's foreground LAN peer sharing state.
class PeerSharingState {
  const PeerSharingState({
    this.isRunning = false,
    this.isBusy = false,
    this.port,
    this.reachableUrls = const [],
    this.identity,
    this.activeCode,
    this.qrPayload,
    this.pairedManagers = const [],
    this.pendingRequests = const [],
    this.error,
  });

  final bool isRunning;
  final bool isBusy;
  final int? port;
  final List<String> reachableUrls;
  final LocalNodeIdentity? identity;
  final ActivePairingCode? activeCode;
  final String? qrPayload;
  final List<PairedManagerDevice> pairedManagers;
  final List<PendingManagerRequest> pendingRequests;
  final String? error;

  PeerSharingState copyWith({
    bool? isRunning,
    bool? isBusy,
    int? port,
    List<String>? reachableUrls,
    LocalNodeIdentity? identity,
    ActivePairingCode? activeCode,
    bool clearCode = false,
    String? qrPayload,
    List<PairedManagerDevice>? pairedManagers,
    List<PendingManagerRequest>? pendingRequests,
    String? error,
    bool clearError = false,
  }) =>
      PeerSharingState(
        isRunning: isRunning ?? this.isRunning,
        isBusy: isBusy ?? this.isBusy,
        port: port ?? this.port,
        reachableUrls: reachableUrls ?? this.reachableUrls,
        identity: identity ?? this.identity,
        activeCode: clearCode ? null : (activeCode ?? this.activeCode),
        qrPayload: clearCode ? null : (qrPayload ?? this.qrPayload),
        pairedManagers: pairedManagers ?? this.pairedManagers,
        pendingRequests: pendingRequests ?? this.pendingRequests,
        error: clearError ? null : (error ?? this.error),
      );
}

class PeerSharingController extends ChangeNotifier {
  PeerSharingController({
    required Ref ref,
    this.enableMdns = true,
    this.enableUdpDiscovery = true,
    PeerDeviceStore? deviceStore,
  }) : _ref = ref,
       _injectedStore = deviceStore {
    _stopSub = NativePlatformBridge.instance.peerStopRequests.listen((_) {
      unawaited(stopSharing());
    });
  }

  final Ref _ref;
  final bool enableMdns;
  final bool enableUdpDiscovery;
  final PeerDeviceStore? _injectedStore;

  PeerDeviceStore? _store;
  MobilePeerServer? _server;
  StreamSubscription<void>? _stopSub;
  PeerSharingState _state = const PeerSharingState();

  PeerSharingState get state => _state;

  Future<PeerDeviceStore> _ensureStore() async {
    if (_store != null) return _store!;
    final store = _injectedStore ?? PeerDeviceStore();
    await store.load();
    store.addListener(_syncFromStore);
    _store = store;
    return store;
  }

  Future<void> initialize() async {
    final db = await _ref.read(localDatabaseProvider.future);
    final store = await _ensureStore();
    final identity = await db.getIdentity();
    _state = _state.copyWith(
      identity: identity,
      pairedManagers: store.devices,
      pendingRequests: store.pendingRequests,
      activeCode: store.activeCode,
    );
    notifyListeners();
  }

  Future<void> startSharing({int port = MobilePeerServer.defaultPort}) async {
    if (_state.isRunning || _state.isBusy) return;
    _state = _state.copyWith(isBusy: true, clearError: true);
    notifyListeners();
    try {
      final db = await _ref.read(localDatabaseProvider.future);
      final store = await _ensureStore();
      final server = MobilePeerServer(
        db: db,
        deviceStore: store,
        enableMdns: enableMdns,
        enableUdpDiscovery: enableUdpDiscovery,
        onDataMutated: () {
          _ref.read(localDataVersionProvider.notifier).state++;
        },
      );
      await server.start(port: port);
      _server = server;
      final identity = await db.getIdentity();
      final code = store.activeCode ?? store.issuePairingCode();
      final qr = PeerDeviceStore.buildPairingQrPayload(
        serverId: identity.serverId,
        serverName: identity.deviceName,
        code: code.code,
        addresses: server.reachableUrls,
      );
      _state = _state.copyWith(
        isRunning: true,
        isBusy: false,
        port: server.port,
        reachableUrls: server.reachableUrls,
        identity: identity,
        activeCode: code,
        qrPayload: qr,
        pairedManagers: store.devices,
        pendingRequests: store.pendingRequests,
      );
      unawaited(
        NativePlatformBridge.instance.startPeerKeepAlive(
          deviceName: identity.deviceName,
          url: server.reachableUrls.firstOrNull ?? '',
        ),
      );
    } on Object catch (e) {
      _state = _state.copyWith(isBusy: false, error: e.toString());
    }
    notifyListeners();
  }

  Future<void> stopSharing() async {
    if (!_state.isRunning && _server == null) return;
    _state = _state.copyWith(isBusy: true, clearError: true);
    notifyListeners();
    try {
      await _server?.stop();
    } finally {
      _server = null;
      unawaited(NativePlatformBridge.instance.stopPeerKeepAlive());
      _state = _state.copyWith(
        isRunning: false,
        isBusy: false,
        reachableUrls: const [],
        clearCode: true,
      );
      notifyListeners();
    }
  }

  Future<void> refreshPairingCode() async {
    final store = await _ensureStore();
    final db = await _ref.read(localDatabaseProvider.future);
    final identity = await db.getIdentity();
    final code = store.issuePairingCode();
    final qr = _state.reachableUrls.isEmpty
        ? null
        : PeerDeviceStore.buildPairingQrPayload(
            serverId: identity.serverId,
            serverName: identity.deviceName,
            code: code.code,
            addresses: _state.reachableUrls,
          );
    _state = _state.copyWith(
      identity: identity,
      activeCode: code,
      qrPayload: qr,
    );
    notifyListeners();
  }

  Future<void> approveRequest(String requestId) async {
    final store = await _ensureStore();
    await store.approveRequest(requestId);
    _syncFromStore();
  }

  Future<void> rejectRequest(String requestId) async {
    final store = await _ensureStore();
    store.rejectRequest(requestId);
    _syncFromStore();
  }

  Future<void> revokeManager(String deviceId) async {
    final store = await _ensureStore();
    await store.revokeDevice(deviceId);
    _syncFromStore();
  }

  /// Phase 3 (S7): Pull custom property definitions from the currently
  /// connected PC/NAS into this phone's local SQLite library.
  Future<({int added, int updated})> pullCustomPropertiesFromConnectedPeer() async {
    final conn = _ref.read(connectionProvider);
    if (conn is! Connected) {
      throw StateError('Connect to a PC or NAS first.');
    }
    final remoteProps = await conn.api.propertiesByPool(PropertyPool.custom);
    final db = await _ref.read(localDatabaseProvider.future);
    final result = await db.syncCustomPropertiesFromPeer(remoteProps);
    _ref.read(localDataVersionProvider.notifier).state++;
    final identity = await db.getIdentity();
    _state = _state.copyWith(identity: identity);
    notifyListeners();
    return result;
  }

  void _syncFromStore() {
    final store = _store;
    if (store == null) return;
    final activeCode = store.activeCode;
    final id = _state.identity;
    final qr = (activeCode != null && id != null && _state.reachableUrls.isNotEmpty)
        ? PeerDeviceStore.buildPairingQrPayload(
            serverId: id.serverId,
            serverName: id.deviceName,
            code: activeCode.code,
            addresses: _state.reachableUrls,
          )
        : null;
    _state = _state.copyWith(
      pairedManagers: store.devices,
      pendingRequests: store.pendingRequests,
      activeCode: activeCode,
      clearCode: activeCode == null,
      qrPayload: qr,
    );
    notifyListeners();
  }

  @override
  void dispose() {
    _stopSub?.cancel();
    _store?.removeListener(_syncFromStore);
    unawaited(NativePlatformBridge.instance.stopPeerKeepAlive());
    unawaited(_server?.stop());
    super.dispose();
  }
}

final peerSharingProvider = ChangeNotifierProvider<PeerSharingController>(
  (ref) => PeerSharingController(ref: ref),
);
