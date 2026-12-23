import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

import '../core/generated/server_constants.dart';
import '../core/request_signature.dart';

/// A PC, NAS, or other Bakabase node that has been paired to manage this mobile
/// device's local library over LAN.
class PairedManagerDevice {
  const PairedManagerDevice({
    required this.id,
    required this.name,
    required this.platform,
    required this.key,
    required this.createdAt,
    required this.lastSeenAt,
    this.approvedByDeviceId,
  });

  final String id;
  final String name;
  final int platform;
  final String key; // base64url-encoded 32-byte HMAC secret (never exposed via API)
  final DateTime createdAt;
  final DateTime lastSeenAt;
  final String? approvedByDeviceId;

  PairedManagerDevice copyWith({
    String? name,
    DateTime? lastSeenAt,
  }) =>
      PairedManagerDevice(
        id: id,
        name: name ?? this.name,
        platform: platform,
        key: key,
        createdAt: createdAt,
        lastSeenAt: lastSeenAt ?? this.lastSeenAt,
        approvedByDeviceId: approvedByDeviceId,
      );

  /// Public view serialized by `GET /remote-access/devices` (never includes key).
  Map<String, dynamic> toPublicJson() => {
        'id': id,
        'name': name,
        'platform': platform,
        'createdAt': createdAt.toUtc().toIso8601String(),
        'lastSeenAt': lastSeenAt.toUtc().toIso8601String(),
        'approvedByDeviceId': approvedByDeviceId,
      };

  Map<String, dynamic> toStorageJson() => {
        ...toPublicJson(),
        'key': key,
      };

  factory PairedManagerDevice.fromStorageJson(Map<String, dynamic> json) =>
      PairedManagerDevice(
        id: json['id'] as String? ?? '',
        name: json['name'] as String? ?? 'Device',
        platform: (json['platform'] as num?)?.toInt() ?? RemoteDevicePlatform.unknown,
        key: json['key'] as String? ?? '',
        createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '')?.toUtc() ??
            DateTime.now().toUtc(),
        lastSeenAt: DateTime.tryParse(json['lastSeenAt'] as String? ?? '')?.toUtc() ??
            DateTime.now().toUtc(),
        approvedByDeviceId: json['approvedByDeviceId'] as String?,
      );
}

class ActivePairingCode {
  ActivePairingCode({
    required this.code,
    required this.expiresAt,
    this.remainingAttempts = 5,
  });

  final String code;
  final DateTime expiresAt;
  int remainingAttempts;

  bool isExpired(DateTime now) => now.isAfter(expiresAt) || remainingAttempts <= 0;
}

enum PendingManagerRequestStatus { pending, approved, rejected, claimed }

class PendingManagerRequest {
  PendingManagerRequest({
    required this.id,
    required this.deviceName,
    required this.platform,
    required this.remoteAddress,
    required this.requestedAt,
    required this.expiresAt,
    this.status = PendingManagerRequestStatus.pending,
    this.issuedDeviceId,
    this.issuedKey,
  });

  final String id;
  final String deviceName;
  final int platform;
  final String? remoteAddress;
  final DateTime requestedAt;
  final DateTime expiresAt;
  PendingManagerRequestStatus status;
  String? issuedDeviceId;
  String? issuedKey;

  bool isExpired(DateTime now) => now.isAfter(expiresAt);

  Map<String, dynamic> toPublicJson() => {
        'id': id,
        'deviceName': deviceName,
        'platform': platform,
        'remoteAddress': remoteAddress,
        'requestedAt': requestedAt.toUtc().toIso8601String(),
        'expiresAt': expiresAt.toUtc().toIso8601String(),
      };
}

class PeerPairOutcome {
  const PeerPairOutcome({
    this.deviceId,
    this.key,
    this.failure,
  });

  final String? deviceId;
  final String? key;
  final int? failure;

  bool get succeeded => deviceId != null && key != null && failure == null;
}

/// Manages paired managers, active 6-digit pairing codes, and pending manager
/// requests for this mobile peer node's embedded LAN server.
class PeerDeviceStore extends ChangeNotifier {
  PeerDeviceStore({File? storageFile, DateTime Function()? clock})
      : _storageFile = storageFile,
        _clock = clock ?? (() => DateTime.now().toUtc());

  static const Uuid _uuid = Uuid();
  static final Random _random = Random.secure();

  File? _storageFile;
  final DateTime Function() _clock;
  final Map<String, PairedManagerDevice> _devices = {};
  final Map<String, PendingManagerRequest> _requests = {};
  ActivePairingCode? _activeCode;

  List<PairedManagerDevice> get devices =>
      _devices.values.toList()..sort((a, b) => b.createdAt.compareTo(a.createdAt));

  List<PendingManagerRequest> get pendingRequests {
    final now = _clock();
    return _requests.values
        .where((r) => r.status == PendingManagerRequestStatus.pending && !r.isExpired(now))
        .toList()
      ..sort((a, b) => b.requestedAt.compareTo(a.requestedAt));
  }

  ActivePairingCode? get activeCode {
    final c = _activeCode;
    if (c == null || c.isExpired(_clock())) return null;
    return c;
  }

  Future<void> load() async {
    _storageFile ??= File(
      p.join((await getApplicationSupportDirectory()).path, 'peer_managers.json'),
    );
    final file = _storageFile!;
    if (!file.existsSync()) return;
    try {
      final raw = jsonDecode(await file.readAsString());
      if (raw is List) {
        _devices.clear();
        for (final item in raw.whereType<Map<String, dynamic>>()) {
          final device = PairedManagerDevice.fromStorageJson(item);
          if (device.id.isNotEmpty && device.key.isNotEmpty) {
            _devices[device.id] = device;
          }
        }
        notifyListeners();
      }
    } on Object {
      // Ignore corrupt file and start fresh.
    }
  }

  Future<void> _persist() async {
    final file = _storageFile;
    if (file == null) return;
    try {
      await file.parent.create(recursive: true);
      final encoded = jsonEncode(_devices.values.map((d) => d.toStorageJson()).toList());
      await file.writeAsString(encoded, flush: true);
    } on Object {
      // Best-effort persistence.
    }
  }

  /// Issues a fresh 6-digit pairing code valid for [ttl] (default 5 minutes).
  ActivePairingCode issuePairingCode({Duration ttl = const Duration(minutes: 5)}) {
    final digits = List.generate(6, (_) => _random.nextInt(10)).join();
    final code = ActivePairingCode(
      code: digits,
      expiresAt: _clock().add(ttl),
      remainingAttempts: 5,
    );
    _activeCode = code;
    notifyListeners();
    return code;
  }

  /// Builds the standard `bakabase://pair?v=1&...` QR payload matching the
  /// C# `RemoteAccessController.BuildPairingQrPayload` contract.
  static String buildPairingQrPayload({
    required String serverId,
    required String serverName,
    required String code,
    required List<String> addresses,
  }) {
    final parts = <String>[
      'v=1',
      'serverId=${Uri.encodeQueryComponent(serverId)}',
      'name=${Uri.encodeQueryComponent(serverName)}',
      'code=${Uri.encodeQueryComponent(code)}',
      for (final addr in addresses.take(6))
        'url=${Uri.encodeQueryComponent(addr)}',
    ];
    return 'bakabase://pair?${parts.join('&')}';
  }

  Future<PeerPairOutcome> pairWithCode({
    required String code,
    required String deviceName,
    required int platform,
  }) async {
    final now = _clock();
    final active = _activeCode;
    if (active == null || active.isExpired(now)) {
      _activeCode = null;
      return const PeerPairOutcome(failure: PairingFailure.codeRejected);
    }

    final trimmed = code.trim();
    if (!_constantTimeEquals(active.code, trimmed)) {
      active.remainingAttempts--;
      if (active.remainingAttempts <= 0) {
        _activeCode = null;
        notifyListeners();
        return const PeerPairOutcome(failure: PairingFailure.tooManyAttempts);
      }
      notifyListeners();
      return const PeerPairOutcome(failure: PairingFailure.codeRejected);
    }

    // Spend the one-time code immediately.
    _activeCode = null;
    final device = _createDevice(
      name: deviceName,
      platform: platform,
      now: now,
    );
    _devices[device.id] = device;
    await _persist();
    notifyListeners();
    return PeerPairOutcome(deviceId: device.id, key: device.key);
  }

  PendingManagerRequest createPairingRequest({
    required String deviceName,
    required int platform,
    String? remoteAddress,
    Duration ttl = const Duration(minutes: 5),
  }) {
    final now = _clock();
    final req = PendingManagerRequest(
      id: _uuid.v4(),
      deviceName: deviceName.trim().isEmpty ? 'Unknown Device' : deviceName.trim(),
      platform: platform,
      remoteAddress: remoteAddress,
      requestedAt: now,
      expiresAt: now.add(ttl),
    );
    _requests[req.id] = req;
    notifyListeners();
    return req;
  }

  Future<String?> approveRequest(String requestId, {String approverId = 'host'}) async {
    final now = _clock();
    final req = _requests[requestId];
    if (req == null ||
        req.status != PendingManagerRequestStatus.pending ||
        req.isExpired(now)) {
      return null;
    }

    final device = _createDevice(
      name: req.deviceName,
      platform: req.platform,
      now: now,
      approvedByDeviceId: approverId,
    );
    _devices[device.id] = device;
    req.status = PendingManagerRequestStatus.approved;
    req.issuedDeviceId = device.id;
    req.issuedKey = device.key;
    await _persist();
    notifyListeners();
    return device.id;
  }

  void rejectRequest(String requestId) {
    final req = _requests[requestId];
    if (req == null) return;
    req.status = PendingManagerRequestStatus.rejected;
    req.issuedKey = null;
    notifyListeners();
  }

  PeerPairOutcome claimPairing(String requestId) {
    final now = _clock();
    final req = _requests[requestId];
    if (req == null) {
      return const PeerPairOutcome(failure: PairingFailure.requestRejected);
    }
    if (req.status == PendingManagerRequestStatus.rejected) {
      return const PeerPairOutcome(failure: PairingFailure.requestRejected);
    }
    if (req.status == PendingManagerRequestStatus.claimed) {
      return const PeerPairOutcome(failure: PairingFailure.requestRejected);
    }
    if (req.isExpired(now)) {
      return const PeerPairOutcome(failure: PairingFailure.requestRejected);
    }
    if (req.status == PendingManagerRequestStatus.pending) {
      return const PeerPairOutcome(failure: PairingFailure.notYetApproved);
    }

    final deviceId = req.issuedDeviceId;
    final key = req.issuedKey;
    req.status = PendingManagerRequestStatus.claimed;
    req.issuedKey = null; // One-time secret delivery.
    notifyListeners();
    if (deviceId == null || key == null) {
      return const PeerPairOutcome(failure: PairingFailure.requestRejected);
    }
    return PeerPairOutcome(deviceId: deviceId, key: key);
  }

  PairedManagerDevice? findDeviceById(String id) => _devices[id];

  void touchLastSeen(String id) {
    final existing = _devices[id];
    if (existing == null) return;
    _devices[id] = existing.copyWith(lastSeenAt: _clock());
  }

  Future<bool> renameDevice(String id, String name) async {
    final existing = _devices[id];
    if (existing == null) return false;
    final trimmed = name.trim();
    if (trimmed.isEmpty) return false;
    _devices[id] = existing.copyWith(name: trimmed);
    await _persist();
    notifyListeners();
    return true;
  }

  Future<void> revokeDevice(String id) async {
    if (_devices.remove(id) != null) {
      await _persist();
      notifyListeners();
    }
  }

  PairedManagerDevice _createDevice({
    required String name,
    required int platform,
    required DateTime now,
    String? approvedByDeviceId,
  }) {
    final keyBytes = List<int>.generate(32, (_) => _random.nextInt(256));
    return PairedManagerDevice(
      id: _uuid.v4(),
      name: name.trim().isEmpty ? 'Bakabase Peer' : name.trim(),
      platform: platform,
      key: RemoteRequestSignature.toBase64Url(keyBytes),
      createdAt: now,
      lastSeenAt: now,
      approvedByDeviceId: approvedByDeviceId,
    );
  }

  static bool _constantTimeEquals(String a, String b) {
    final ab = utf8.encode(a);
    final bb = utf8.encode(b);
    var diff = ab.length ^ bb.length;
    for (var i = 0; i < ab.length; i++) {
      diff |= ab[i] ^ (i < bb.length ? bb[i] : 0);
    }
    return diff == 0;
  }
}
