import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'analytics.dart';
import 'api_client.dart';
import 'credentials.dart';
import 'models.dart';
import 'pairing.dart';
import 'pairing_qr.dart';
import 'server_profiles.dart';

/// Protocol versions this build of the app can talk to. Compared against the
/// server's protocolVersion during the handshake.
const int minSupportedProtocol = 1;
const int maxSupportedProtocol = 1;

sealed class ServerConnectionState {
  const ServerConnectionState();
}

class Disconnected extends ServerConnectionState {
  const Disconnected();
}

class Connecting extends ServerConnectionState {
  const Connecting(this.baseUrl);

  final String baseUrl;
}

class Connected extends ServerConnectionState {
  const Connected(this.api, this.server, {this.clockOffset = Duration.zero});

  final BakabaseApiClient api;
  final ServerInfo server;
  final Duration clockOffset;
}

/// Server has 2.5 instance access password enabled and this device is unpaired.
/// User can either enter the instance password or pair this device (paired
/// devices automatically bypass instance password lock).
class NeedsPassword extends ServerConnectionState {
  const NeedsPassword(this.baseUrl, this.server, this.clockOffset);

  final String baseUrl;
  final ServerInfo server;
  final Duration clockOffset;
}

/// Reached and understood, and this device is about to ask for a pairing key.
class NeedsPairing extends ServerConnectionState {
  const NeedsPairing(
    this.baseUrl,
    this.server,
    this.clockOffset, {
    this.resumeTo,
    this.initialCode,
  });

  final String baseUrl;
  final ServerInfo server;
  final Duration clockOffset;

  /// Where backing out lands. Null when this device cannot use the server at all
  /// without pairing.
  final Connected? resumeTo;

  /// Optional prefilled 6-digit code (e.g., from a QR payload).
  final String? initialCode;
}

enum ConnectionFailureKind { network, protocolTooNew, protocolTooOld }

class ConnectionFailed extends ServerConnectionState {
  const ConnectionFailed(this.baseUrl, this.kind, this.detail, {this.denial});

  final String baseUrl;
  final ConnectionFailureKind kind;
  final String detail;
  final RemoteAccessDenial? denial;
}

typedef ApiClientFactory =
    BakabaseApiClient Function(
      String baseUrl, {
      DeviceCredentials? credentials,
      Duration clockOffset,
      String? accessSessionCookie,
      void Function(RemoteAccessDenial denial)? onDenied,
      Duration connectTimeout,
    });

BakabaseApiClient _defaultApiClientFactory(
  String baseUrl, {
  DeviceCredentials? credentials,
  Duration clockOffset = Duration.zero,
  String? accessSessionCookie,
  void Function(RemoteAccessDenial denial)? onDenied,
  Duration connectTimeout = const Duration(seconds: 6),
}) => BakabaseApiClient(
  baseUrl,
  credentials: credentials,
  clockOffset: clockOffset,
  accessSessionCookie: accessSessionCookie,
  onDenied: onDenied,
  connectTimeout: connectTimeout,
);

/// Overrideable API client builder for testing failover without live sockets.
final apiClientFactoryProvider = Provider<ApiClientFactory>(
  (_) => _defaultApiClientFactory,
);

class ConnectionController extends Notifier<ServerConnectionState> {
  final ServerProfileStore _profiles = ServerProfileStore();
  final CredentialStore _credentials = CredentialStore();
  int _analyticsRequest = 0;
  int _recoveryAttempts = 0;

  static const int _maxRecoveryAttempts = 2;
  static const Duration _lanProbeTimeout = Duration(milliseconds: 2200);

  BakabaseApiClient _createClient(
    String baseUrl, {
    DeviceCredentials? credentials,
    Duration clockOffset = Duration.zero,
    String? accessSessionCookie,
    void Function(RemoteAccessDenial denial)? onDenied,
    Duration connectTimeout = const Duration(seconds: 6),
  }) => ref.read(apiClientFactoryProvider)(
    baseUrl,
    credentials: credentials,
    clockOffset: clockOffset,
    accessSessionCookie: accessSessionCookie,
    onDenied: onDenied,
    connectTimeout: connectTimeout,
  );

  @override
  ServerConnectionState build() => const Disconnected();

  void suspendAnalytics() {
    _analyticsRequest++;
    ref.read(mobileAnalyticsProvider).clearContext();
  }

  Future<void> refreshAnalytics({
    bool newSession = false,
    bool connected = false,
    String? pairingMethod,
  }) async {
    final request = ++_analyticsRequest;
    final analytics = ref.read(mobileAnalyticsProvider);
    analytics.clearContext(keepSession: !newSession);
    final current = state;
    if (current is! Connected) return;
    current.api.analytics = null;
    await analytics.initialize();
    if (!analytics.localEnabled || request != _analyticsRequest) return;
    try {
      final config = await current.api.analyticsInfo();
      if (request != _analyticsRequest || !identical(state, current)) return;
      final binding = analytics.configure(
        config,
        current.api.baseUrl,
        current.server.protocolVersion,
        newSession: newSession,
      );
      current.api.analytics = binding;
      if (connected) {
        binding?.capture('server_connection_result', {'outcome': 'success'});
      }
      if (pairingMethod != null) {
        binding?.capture('pairing_result', {
          'outcome': 'success',
          'method': pairingMethod,
        });
      }
    } on Object {
      // Old servers and refused/offline config leave capture disabled.
    }
  }

  Future<void> resumeLastServer() async {
    if (state is! Disconnected) return;
    final profiles = await _profiles.load();
    if (profiles.isEmpty || state is! Disconnected) return;
    await connectProfile(profiles.first, userInitiated: false);
  }

  /// Connects to a remembered [ServerProfile], trying its LAN endpoint(s)
  /// first with a short timeout and automatically failing over to configured
  /// public/VPN fallback addresses when away from home.
  Future<void> connectProfile(
    ServerProfile profile, {
    bool userInitiated = true,
  }) async {
    final candidates = profile.failoverOrder;
    if (candidates.length <= 1) {
      await connect(profile.baseUrl, userInitiated: userInitiated);
      return;
    }

    suspendAnalytics();
    if (userInitiated) {
      _recoveryAttempts = 0;
    }

    ApiException? lastError;
    String lastUrl = candidates.first;

    for (var i = 0; i < candidates.length; i++) {
      final candidate = candidates[i];
      lastUrl = candidate;
      state = Connecting(candidate);

      final isLast = i == candidates.length - 1;
      final timeout = !isLast && ServerProfile.isLikelyLanUrl(candidate)
          ? _lanProbeTimeout
          : const Duration(seconds: 6);
      final sentAt = DateTime.now().toUtc();
      ServerInfo info;
      try {
        info = await _createClient(
          candidate,
          connectTimeout: timeout,
        ).serverInfo();
      } on ApiException catch (e) {
        lastError = e;
        continue;
      }

      // Guard against another server reusing an old LAN IP.
      if (info.id != profile.id) {
        lastError = ApiException(
          'Reached a different server (${info.name}) at $candidate.',
        );
        continue;
      }

      await _finishConnect(
        normalized: candidate,
        info: info,
        sentAt: sentAt,
      );
      return;
    }

    state = ConnectionFailed(
      lastUrl,
      ConnectionFailureKind.network,
      lastError?.message ?? 'Could not reach any configured address.',
      denial: lastError?.denial,
    );
  }

  /// Updates the fallback addresses for a remembered server and refreshes
  /// [serverProfilesProvider].
  Future<void> updateProfileAlternateUrls(
    String serverId,
    List<String> alternateUrls,
  ) async {
    await _profiles.setAlternateUrls(serverId, alternateUrls);
    ref.read(serverProfilesRevisionProvider.notifier).state++;
  }

  /// Connects and immediately pairs using a scanned/pasted QR URI payload.
  /// Tries each candidate URL in order until one responds to `server-info`.
  Future<PairingOutcome> connectWithQrPayload(
    PairingQrPayload qr,
    String deviceName,
  ) async {
    suspendAnalytics();
    _recoveryAttempts = 0;

    for (final candidateUrl in qr.urls) {
      state = Connecting(candidateUrl);
      final sentAt = DateTime.now().toUtc();
      ServerInfo info;
      try {
        info = await BakabaseApiClient(candidateUrl).serverInfo();
      } on ApiException {
        continue;
      }

      if (qr.serverId != null && info.id != qr.serverId) {
        continue;
      }

      if (info.protocolVersion > maxSupportedProtocol) {
        state = ConnectionFailed(
          candidateUrl,
          ConnectionFailureKind.protocolTooNew,
          '${info.protocolVersion}',
        );
        return PairingOutcome.unsupported;
      }
      if (info.protocolVersion < minSupportedProtocol) {
        state = ConnectionFailed(
          candidateUrl,
          ConnectionFailureKind.protocolTooOld,
          '${info.protocolVersion}',
        );
        return PairingOutcome.unsupported;
      }

      final offset = _measureOffset(info.serverTime, sentAt);
      final pairing = PairingService(candidateUrl);
      final result = await pairing.pairWithCode(qr.code, deviceName);

      if (result.outcome == PairingOutcome.paired &&
          result.credentials != null) {
        await completePairing(
          candidateUrl,
          info,
          offset,
          result.credentials!,
          method: 'code',
        );
        return PairingOutcome.paired;
      }

      // Reached the right server but the QR code expired/was rejected -> open PairPage.
      state = NeedsPairing(
        candidateUrl,
        info,
        offset,
        initialCode: qr.code,
      );
      return result.outcome;
    }

    state = ConnectionFailed(
      qr.urls.first,
      ConnectionFailureKind.network,
      'Could not reach any address from QR code.',
    );
    return PairingOutcome.unreachable;
  }

  Future<void> connect(
    String baseUrl, {
    bool userInitiated = true,
    String? accessSessionCookie,
  }) async {
    suspendAnalytics();
    if (userInitiated) {
      _recoveryAttempts = 0;
    }

    final normalized = baseUrl.trim().replaceFirst(RegExp(r'/+$'), '');
    state = Connecting(normalized);

    final sentAt = DateTime.now().toUtc();
    final ServerInfo info;
    try {
      info = await _createClient(normalized).serverInfo();
    } on ApiException catch (e) {
      state = ConnectionFailed(
        normalized,
        ConnectionFailureKind.network,
        e.message,
        denial: e.denial,
      );
      return;
    }

    await _finishConnect(
      normalized: normalized,
      info: info,
      sentAt: sentAt,
      accessSessionCookie: accessSessionCookie,
    );
  }

  Future<void> _finishConnect({
    required String normalized,
    required ServerInfo info,
    required DateTime sentAt,
    String? accessSessionCookie,
  }) async {
    if (info.protocolVersion > maxSupportedProtocol) {
      state = ConnectionFailed(
        normalized,
        ConnectionFailureKind.protocolTooNew,
        '${info.protocolVersion}',
      );
      return;
    }
    if (info.protocolVersion < minSupportedProtocol) {
      state = ConnectionFailed(
        normalized,
        ConnectionFailureKind.protocolTooOld,
        '${info.protocolVersion}',
      );
      return;
    }

    final offset = _measureOffset(info.serverTime, sentAt);
    final credentials = await _credentials.read(info.id);

    await _profiles.save(
      ServerProfile(
        id: info.id,
        name: info.name,
        baseUrl: normalized,
        lastConnectedAt: DateTime.now(),
        paired: credentials != null,
      ),
    );
    ref.read(serverProfilesRevisionProvider.notifier).state++;

    final api = _createClient(
      normalized,
      credentials: credentials,
      clockOffset: offset,
      accessSessionCookie: accessSessionCookie,
      onDenied: _onDenied,
    );

    // Unpaired devices on a password-protected or pairing-required server probe
    // a real endpoint so we route cleanly to NeedsPassword or NeedsPairing.
    if (credentials == null) {
      if (info.requirePairing && !info.isUnrestricted && info.pairingSupported) {
        state = NeedsPairing(normalized, info, offset);
        return;
      }

      if (info.passwordProtected && accessSessionCookie == null) {
        state = NeedsPassword(normalized, info, offset);
        return;
      }

      try {
        await api.mediaLibraries();
      } on ApiException catch (e) {
        if (e.denial == RemoteAccessDenial.passwordRequired) {
          state = NeedsPassword(normalized, info, offset);
          return;
        }
        if (e.denial == RemoteAccessDenial.unauthenticated &&
            info.pairingSupported) {
          state = NeedsPairing(normalized, info, offset);
          return;
        }
      }
    }

    state = Connected(api, info, clockOffset: offset);
    unawaited(refreshAnalytics(newSession: true, connected: true));
  }

  /// Unlocks a 2.5 password-protected server from [NeedsPassword].
  Future<void> unlockWithPassword(String password) async {
    final current = state;
    if (current is! NeedsPassword) return;

    final api = BakabaseApiClient(
      current.baseUrl,
      clockOffset: current.clockOffset,
      onDenied: _onDenied,
    );
    final cookie = await api.unlockPassword(password);

    // Check if pairing is also required after unlocking the instance password.
    try {
      await api.mediaLibraries();
    } on ApiException catch (e) {
      if (e.denial == RemoteAccessDenial.unauthenticated &&
          current.server.pairingSupported) {
        state = NeedsPairing(
          current.baseUrl,
          current.server,
          current.clockOffset,
        );
        return;
      }
      rethrow;
    }

    state = Connected(
      BakabaseApiClient(
        current.baseUrl,
        clockOffset: current.clockOffset,
        accessSessionCookie: cookie,
        onDenied: _onDenied,
      ),
      current.server,
      clockOffset: current.clockOffset,
    );
    unawaited(refreshAnalytics(newSession: true, connected: true));
  }

  void startPairing() {
    switch (state) {
      case final Connected current:
        state = NeedsPairing(
          current.api.baseUrl,
          current.server,
          current.clockOffset,
          resumeTo: current,
        );
      case final NeedsPassword locked:
        state = NeedsPairing(
          locked.baseUrl,
          locked.server,
          locked.clockOffset,
        );
      default:
        return;
    }
  }

  void cancelPairing() {
    if (state case NeedsPairing(resumeTo: final resume)) {
      if (resume == null) suspendAnalytics();
      state = resume ?? const Disconnected();
    }
  }

  void cancelPassword() {
    if (state is NeedsPassword) {
      suspendAnalytics();
      state = const Disconnected();
    }
  }

  Future<void> completePairing(
    String baseUrl,
    ServerInfo server,
    Duration clockOffset,
    DeviceCredentials credentials, {
    String method = 'code',
  }) async {
    suspendAnalytics();
    await _credentials.write(server.id, credentials);
    await _profiles.save(
      ServerProfile(
        id: server.id,
        name: server.name,
        baseUrl: baseUrl,
        lastConnectedAt: DateTime.now(),
        paired: true,
      ),
    );
    _recoveryAttempts = 0;

    state = Connected(
      BakabaseApiClient(
        baseUrl,
        credentials: credentials,
        clockOffset: clockOffset,
        onDenied: _onDenied,
      ),
      server,
      clockOffset: clockOffset,
    );
    unawaited(
      refreshAnalytics(
        newSession: true,
        connected: true,
        pairingMethod: method,
      ),
    );
  }

  void _onDenied(RemoteAccessDenial denial) {
    if (_recoveryAttempts >= _maxRecoveryAttempts || state is! Connected) {
      return;
    }
    _recoveryAttempts++;
    unawaited(_recover(denial));
  }

  Future<void> _recover(RemoteAccessDenial denial) async {
    if (state case final Connected current) {
      switch (denial) {
        case RemoteAccessDenial.deviceRevoked:
          await _credentials.delete(current.server.id);
          await _profiles.setPaired(current.server.id, false);
          if (state case Connected(server: final s)
              when s.id == current.server.id) {
            suspendAnalytics();
            state = NeedsPairing(
              current.api.baseUrl,
              current.server,
              current.clockOffset,
            );
          }
        case RemoteAccessDenial.passwordRequired:
          suspendAnalytics();
          state = NeedsPassword(
            current.api.baseUrl,
            current.server,
            current.clockOffset,
          );
        case RemoteAccessDenial.signatureExpired:
          await connect(current.api.baseUrl, userInitiated: false);
        default:
          return;
      }
    }
  }

  Future<void> forget(String serverId) async {
    await _credentials.delete(serverId);
    await _profiles.remove(serverId);
    if (state case Connected(server: final s) when s.id == serverId) {
      suspendAnalytics();
      state = const Disconnected();
    }
  }

  static Duration _measureOffset(DateTime? serverTime, DateTime sentAt) {
    if (serverTime == null) return Duration.zero;
    final roundTrip = DateTime.now().toUtc().difference(sentAt);
    if (roundTrip.isNegative) return Duration.zero;
    return serverTime.difference(sentAt.add(roundTrip ~/ 2));
  }

  void disconnect() {
    suspendAnalytics();
    state = const Disconnected();
  }
}

final connectionProvider =
    NotifierProvider<ConnectionController, ServerConnectionState>(
      ConnectionController.new,
    );

final serverProfilesRevisionProvider = StateProvider<int>((_) => 0);

final serverProfilesProvider = FutureProvider<List<ServerProfile>>((ref) {
  ref.watch(connectionProvider);
  ref.watch(serverProfilesRevisionProvider);
  return ServerProfileStore().load();
});
