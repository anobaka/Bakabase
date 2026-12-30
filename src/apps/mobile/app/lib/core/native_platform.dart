import 'dart:async';
import 'dart:io';
import 'dart:math';

import 'package:flutter/services.dart';

/// Android local file-access status for on-device PathMark folder scanning.
enum StoragePermissionStatus { granted, denied, notRequired }

/// Metadata & transport state published to Android's Foreground Audio Service
/// and MediaSession for lock-screen / notification / headset controls.
class AudioSessionState {
  const AudioSessionState({
    required this.title,
    required this.subtitle,
    required this.playing,
    required this.positionMs,
    required this.durationMs,
    this.hasPrev = false,
    this.hasNext = false,
  });

  final String title;
  final String subtitle;
  final bool playing;
  final int positionMs;
  final int durationMs;
  final bool hasPrev;
  final bool hasNext;

  Map<String, dynamic> toMap() => {
    'title': title,
    'subtitle': subtitle,
    'playing': playing,
    'positionMs': positionMs,
    'durationMs': durationMs,
    'hasPrev': hasPrev,
    'hasNext': hasNext,
  };
}

enum AudioRemoteAction { play, pause, next, previous, stop, seek }

class AudioRemoteCommand {
  const AudioRemoteCommand(this.action, {this.positionMs});

  final AudioRemoteAction action;
  final int? positionMs;

  static AudioRemoteCommand? fromMap(Map<dynamic, dynamic> map) {
    final raw = map['action']?.toString();
    final pos = (map['positionMs'] as num?)?.toInt();
    return switch (raw) {
      'play' => const AudioRemoteCommand(AudioRemoteAction.play),
      'pause' => const AudioRemoteCommand(AudioRemoteAction.pause),
      'next' => const AudioRemoteCommand(AudioRemoteAction.next),
      'previous' => const AudioRemoteCommand(AudioRemoteAction.previous),
      'stop' => const AudioRemoteCommand(AudioRemoteAction.stop),
      'seek' => AudioRemoteCommand(AudioRemoteAction.seek, positionMs: pos),
      _ => null,
    };
  }
}

/// Pure helper to pull clean HTTP(S) URLs out of noisy Android Share Sheet text
/// (e.g., Chrome/X/Pixiv/Bilibili shares containing titles and trailing
/// Chinese/English punctuation).
List<String> extractSharedUrls(String rawText) {
  final matches = RegExp(
    r'https?://[^\s<>"\u3000]+',
    caseSensitive: false,
  ).allMatches(rawText);

  final seen = <String>{};
  final urls = <String>[];
  const trailingJunk = '.,;:!?)]}》」』】）”。，；！？\'"';

  for (final match in matches) {
    var candidate = match.group(0) ?? '';
    while (candidate.isNotEmpty &&
        trailingJunk.contains(candidate[candidate.length - 1])) {
      // Keep balanced closing parens/brackets inside URLs (e.g. Wikipedia).
      final last = candidate[candidate.length - 1];
      if (last == ')' &&
          '('.allMatches(candidate).length >=
              ')'.allMatches(candidate).length) {
        break;
      }
      if (last == ']' &&
          '['.allMatches(candidate).length >=
              ']'.allMatches(candidate).length) {
        break;
      }
      candidate = candidate.substring(0, candidate.length - 1);
    }
    final uri = Uri.tryParse(candidate);
    if (uri != null &&
        (uri.scheme == 'http' || uri.scheme == 'https') &&
        uri.host.isNotEmpty &&
        seen.add(candidate)) {
      urls.add(candidate);
    }
  }
  return urls;
}

/// Pure gesture math for mobile video playback (brightness, volume, seek).
class PlayerGestureMath {
  static double applyVerticalDelta({
    required double startValue,
    required double totalDy,
    required double surfaceHeight,
    double min = 0.0,
    double max = 1.0,
  }) {
    final effectiveHeight = (surfaceHeight * 0.65).clamp(120.0, 1200.0);
    // Dragging upward (negative dy) increases brightness/volume.
    final delta = -totalDy / effectiveHeight;
    return (startValue + delta).clamp(min, max);
  }

  static Duration computeSeekTarget({
    required Duration startPosition,
    required Duration duration,
    required double totalDx,
    required double surfaceWidth,
  }) {
    final effectiveWidth = surfaceWidth.clamp(200.0, 1600.0);
    // A full-width swipe covers up to 180s (or half the clip if shorter,
    // floor 60s for comfortable fine seeking).
    final maxSpanSec = duration.inSeconds > 0
        ? (duration.inSeconds * 0.5).clamp(30.0, 180.0)
        : 90.0;
    final deltaSec = (totalDx / effectiveWidth) * maxSpanSec;
    final rawMs = startPosition.inMilliseconds + (deltaSec * 1000).round();
    final maxMs = duration.inMilliseconds > 0
        ? duration.inMilliseconds
        : (startPosition.inMilliseconds + 180000);
    return Duration(milliseconds: rawMs.clamp(0, maxMs));
  }

  static String formatSignedDelta(Duration delta) {
    final sign = delta.isNegative ? '-' : '+';
    final absSec = delta.inSeconds.abs();
    final m = absSec ~/ 60;
    final s = absSec % 60;
    return '$sign${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }
}

enum VolumeKeyDirection { up, down }

/// Queue playback loop & shuffle mode shared by video and audio [PlayerPage].
enum PlaybackRepeatMode { off, all, one, shuffle }

/// Pure index navigation helper for multi-item playback queues.
class PlaybackQueueNavigator {
  static PlaybackRepeatMode cycle(PlaybackRepeatMode current) => switch (current) {
    PlaybackRepeatMode.off => PlaybackRepeatMode.all,
    PlaybackRepeatMode.all => PlaybackRepeatMode.one,
    PlaybackRepeatMode.one => PlaybackRepeatMode.shuffle,
    PlaybackRepeatMode.shuffle => PlaybackRepeatMode.off,
  };

  /// Computes the next index when an item finishes or the user taps Next.
  /// Returns `null` when playback should stop at the end of the queue.
  static int? nextIndex({
    required int currentIndex,
    required int length,
    required PlaybackRepeatMode mode,
    required bool userInitiated,
    Random? random,
  }) {
    if (length <= 0) return null;
    if (!userInitiated && mode == PlaybackRepeatMode.one) {
      return currentIndex.clamp(0, length - 1);
    }
    if (mode == PlaybackRepeatMode.shuffle && length > 1) {
      final rng = random ?? Random();
      var candidate = rng.nextInt(length);
      if (candidate == currentIndex) {
        candidate = (currentIndex + 1) % length;
      }
      return candidate;
    }
    if (currentIndex + 1 < length) {
      return currentIndex + 1;
    }
    if (mode == PlaybackRepeatMode.all || (userInitiated && mode == PlaybackRepeatMode.one)) {
      return 0;
    }
    return null;
  }

  /// Computes the previous index when the user taps Previous.
  static int? previousIndex({
    required int currentIndex,
    required int length,
    required PlaybackRepeatMode mode,
  }) {
    if (length <= 0) return null;
    if (currentIndex > 0) return currentIndex - 1;
    if (mode == PlaybackRepeatMode.all || mode == PlaybackRepeatMode.shuffle) {
      return length - 1;
    }
    return null;
  }
}

/// Pure double-page spread layout builder for [ReaderPage].
class ReaderSpreadLayout {
  /// Groups `0..pageCount-1` into single-page or double-page spreads.
  /// When [doublePage] is true and [coverSingle] is true, page 0 stays alone as
  /// the cover, followed by `[1, 2]`, `[3, 4]`, etc.
  static List<List<int>> buildSpreads(
    int pageCount, {
    required bool doublePage,
    bool coverSingle = true,
  }) {
    if (pageCount <= 0) return const [];
    if (!doublePage || pageCount == 1) {
      return [
        for (var i = 0; i < pageCount; i++) [i],
      ];
    }
    final spreads = <List<int>>[];
    var i = 0;
    if (coverSingle) {
      spreads.add([0]);
      i = 1;
    }
    while (i < pageCount) {
      if (i + 1 < pageCount) {
        spreads.add([i, i + 1]);
        i += 2;
      } else {
        spreads.add([i]);
        i += 1;
      }
    }
    return spreads;
  }

  /// Finds the spread index that contains [pageIndex].
  static int spreadIndexForPage(List<List<int>> spreads, int pageIndex) {
    for (var s = 0; s < spreads.length; s++) {
      if (spreads[s].contains(pageIndex)) return s;
    }
    return 0;
  }
}

/// Abstraction over platform-native Android/iOS capabilities so every feature
/// degrades safely on non-mobile targets and can be unit-tested cleanly.
abstract class NativePlatformBridge {
  static NativePlatformBridge instance = MethodChannelNativePlatformBridge();

  bool get isAndroid;

  Future<void> setWakelock(bool enabled);
  Future<double?> getBrightness();
  Future<void> setBrightness(double value);
  Future<void> resetBrightness();
  Future<double?> getVolume();
  Future<void> setVolume(double value);

  Future<StoragePermissionStatus> checkStoragePermission();
  Future<StoragePermissionStatus> requestStoragePermission();
  Future<void> openAllFilesAccessSettings();

  Future<String?> getInitialSharedText();
  Stream<String> get sharedTextStream;

  Future<bool> canInstallPackages();
  Future<void> openInstallPermissionSettings();
  Future<bool> installApk(String filePath);

  Future<void> updateAudioSession(AudioSessionState state);
  Future<void> stopAudioSession();
  Stream<AudioRemoteCommand> get audioRemoteCommands;

  Future<void> setVolumeKeyPaging(bool enabled);
  Stream<VolumeKeyDirection> get volumeKeyEvents;

  Future<void> startPeerKeepAlive({
    required String deviceName,
    required String url,
  });
  Future<void> stopPeerKeepAlive();
  Stream<void> get peerStopRequests;

  Future<bool> enterPictureInPicture({
    int aspectWidth = 16,
    int aspectHeight = 9,
  });
  Stream<bool> get pipModeEvents;

  Future<void> setSecureScreen(bool enabled);
  Future<bool> canAuthenticateDeviceCredential();
  Future<bool> authenticateDeviceCredential({
    required String title,
    required String description,
  });
}

class MethodChannelNativePlatformBridge implements NativePlatformBridge {
  MethodChannelNativePlatformBridge() {
    _audioChannel.setMethodCallHandler(_handleAudioCall);
    _peerChannel.setMethodCallHandler(_handlePeerCall);
  }

  static const _platformChannel = MethodChannel('com.bakabase.mobile/platform');
  static const _shareEventChannel = EventChannel(
    'com.bakabase.mobile/share_events',
  );
  static const _volumeKeyEventChannel = EventChannel(
    'com.bakabase.mobile/volume_keys',
  );
  static const _pipEventChannel = EventChannel(
    'com.bakabase.mobile/pip_events',
  );
  static const _audioChannel = MethodChannel(
    'com.bakabase.mobile/audio_session',
  );
  static const _peerChannel = MethodChannel(
    'com.bakabase.mobile/peer_service',
  );

  final StreamController<AudioRemoteCommand> _audioCommandsCtrl =
      StreamController<AudioRemoteCommand>.broadcast();
  final StreamController<void> _peerStopCtrl =
      StreamController<void>.broadcast();
  Stream<String>? _cachedShareStream;
  Stream<VolumeKeyDirection>? _cachedVolumeStream;
  Stream<bool>? _cachedPipStream;

  @override
  bool get isAndroid {
    try {
      return Platform.isAndroid;
    } on Object {
      return false;
    }
  }

  bool get _isMobile {
    try {
      return Platform.isAndroid || Platform.isIOS;
    } on Object {
      return false;
    }
  }

  Future<dynamic> _handleAudioCall(MethodCall call) async {
    if (call.method == 'onAction' && call.arguments is Map) {
      final cmd = AudioRemoteCommand.fromMap(
        call.arguments as Map<dynamic, dynamic>,
      );
      if (cmd != null) {
        _audioCommandsCtrl.add(cmd);
      }
    }
  }

  Future<dynamic> _handlePeerCall(MethodCall call) async {
    if (call.method == 'onStopRequested') {
      _peerStopCtrl.add(null);
    }
  }

  @override
  Future<void> setWakelock(bool enabled) async {
    if (!_isMobile) return;
    try {
      await _platformChannel.invokeMethod<void>('setWakelock', {
        'enabled': enabled,
      });
    } on Object {
      // Ignore on unsupported hosts / unit test bindings.
    }
  }

  @override
  Future<double?> getBrightness() async {
    if (!_isMobile) return null;
    try {
      final value = await _platformChannel.invokeMethod<num>('getBrightness');
      return value?.toDouble().clamp(0.0, 1.0);
    } on Object {
      return null;
    }
  }

  @override
  Future<void> setBrightness(double value) async {
    if (!_isMobile) return;
    try {
      await _platformChannel.invokeMethod<void>('setBrightness', {
        'value': value.clamp(0.01, 1.0),
      });
    } on Object {
      // Ignore.
    }
  }

  @override
  Future<void> resetBrightness() async {
    if (!_isMobile) return;
    try {
      await _platformChannel.invokeMethod<void>('resetBrightness');
    } on Object {
      // Ignore.
    }
  }

  @override
  Future<double?> getVolume() async {
    if (!isAndroid) return null;
    try {
      final value = await _platformChannel.invokeMethod<num>('getVolume');
      return value?.toDouble().clamp(0.0, 1.0);
    } on Object {
      return null;
    }
  }

  @override
  Future<void> setVolume(double value) async {
    if (!isAndroid) return;
    try {
      await _platformChannel.invokeMethod<void>('setVolume', {
        'value': value.clamp(0.0, 1.0),
      });
    } on Object {
      // Ignore.
    }
  }

  static StoragePermissionStatus _parsePermissionStatus(String? raw) =>
      switch (raw) {
        'granted' => StoragePermissionStatus.granted,
        'denied' => StoragePermissionStatus.denied,
        _ => StoragePermissionStatus.notRequired,
      };

  @override
  Future<StoragePermissionStatus> checkStoragePermission() async {
    if (!isAndroid) return StoragePermissionStatus.notRequired;
    try {
      final raw = await _platformChannel.invokeMethod<String>(
        'checkStoragePermission',
      );
      return _parsePermissionStatus(raw);
    } on Object {
      return StoragePermissionStatus.notRequired;
    }
  }

  @override
  Future<StoragePermissionStatus> requestStoragePermission() async {
    if (!isAndroid) return StoragePermissionStatus.notRequired;
    try {
      final raw = await _platformChannel.invokeMethod<String>(
        'requestStoragePermission',
      );
      return _parsePermissionStatus(raw);
    } on Object {
      return StoragePermissionStatus.notRequired;
    }
  }

  @override
  Future<void> openAllFilesAccessSettings() async {
    if (!isAndroid) return;
    try {
      await _platformChannel.invokeMethod<void>('openAllFilesAccessSettings');
    } on Object {
      // Ignore.
    }
  }

  @override
  Future<String?> getInitialSharedText() async {
    if (!isAndroid) return null;
    try {
      final raw = await _platformChannel.invokeMethod<String>(
        'getInitialSharedText',
      );
      return raw?.trim().isNotEmpty == true ? raw!.trim() : null;
    } on Object {
      return null;
    }
  }

  @override
  Stream<String> get sharedTextStream {
    if (!isAndroid) return const Stream<String>.empty();
    _cachedShareStream ??= _shareEventChannel
        .receiveBroadcastStream()
        .where((event) => event is String && event.trim().isNotEmpty)
        .map((event) => (event as String).trim())
        .handleError((_) {});
    return _cachedShareStream!;
  }

  @override
  Future<bool> canInstallPackages() async {
    if (!isAndroid) return false;
    try {
      return await _platformChannel.invokeMethod<bool>('canInstallPackages') ??
          false;
    } on Object {
      return false;
    }
  }

  @override
  Future<void> openInstallPermissionSettings() async {
    if (!isAndroid) return;
    try {
      await _platformChannel.invokeMethod<void>(
        'openInstallPermissionSettings',
      );
    } on Object {
      // Ignore.
    }
  }

  @override
  Future<bool> installApk(String filePath) async {
    if (!isAndroid) return false;
    try {
      return await _platformChannel.invokeMethod<bool>('installApk', {
            'filePath': filePath,
          }) ??
          false;
    } on Object {
      return false;
    }
  }

  @override
  Future<void> updateAudioSession(AudioSessionState state) async {
    if (!isAndroid) return;
    try {
      await _audioChannel.invokeMethod<void>('startOrUpdate', state.toMap());
    } on Object {
      // Ignore on unsupported hosts.
    }
  }

  @override
  Future<void> stopAudioSession() async {
    if (!isAndroid) return;
    try {
      await _audioChannel.invokeMethod<void>('stop');
    } on Object {
      // Ignore.
    }
  }

  @override
  Stream<AudioRemoteCommand> get audioRemoteCommands =>
      _audioCommandsCtrl.stream;

  @override
  Future<void> setVolumeKeyPaging(bool enabled) async {
    if (!isAndroid) return;
    try {
      await _platformChannel.invokeMethod<void>('setVolumeKeyPaging', {
        'enabled': enabled,
      });
    } on Object {
      // Ignore.
    }
  }

  @override
  Stream<VolumeKeyDirection> get volumeKeyEvents {
    if (!isAndroid) return const Stream<VolumeKeyDirection>.empty();
    _cachedVolumeStream ??= _volumeKeyEventChannel
        .receiveBroadcastStream()
        .map(
          (event) => event == 'up'
              ? VolumeKeyDirection.up
              : VolumeKeyDirection.down,
        )
        .handleError((_) {});
    return _cachedVolumeStream!;
  }

  @override
  Future<void> startPeerKeepAlive({
    required String deviceName,
    required String url,
  }) async {
    if (!isAndroid) return;
    try {
      await _peerChannel.invokeMethod<void>('start', {
        'deviceName': deviceName,
        'url': url,
      });
    } on Object {
      // Ignore.
    }
  }

  @override
  Future<void> stopPeerKeepAlive() async {
    if (!isAndroid) return;
    try {
      await _peerChannel.invokeMethod<void>('stop');
    } on Object {
      // Ignore.
    }
  }

  @override
  Stream<void> get peerStopRequests => _peerStopCtrl.stream;

  @override
  Future<bool> enterPictureInPicture({
    int aspectWidth = 16,
    int aspectHeight = 9,
  }) async {
    if (!isAndroid) return false;
    try {
      return await _platformChannel.invokeMethod<bool>('enterPipMode', {
            'aspectWidth': aspectWidth,
            'aspectHeight': aspectHeight,
          }) ??
          false;
    } on Object {
      return false;
    }
  }

  @override
  Stream<bool> get pipModeEvents {
    if (!isAndroid) return const Stream<bool>.empty();
    _cachedPipStream ??= _pipEventChannel
        .receiveBroadcastStream()
        .map((event) => event == true)
        .handleError((_) {});
    return _cachedPipStream!;
  }

  @override
  Future<void> setSecureScreen(bool enabled) async {
    if (!isAndroid) return;
    try {
      await _platformChannel.invokeMethod<void>('setSecureScreen', {
        'enabled': enabled,
      });
    } on Object {
      // Ignore on unsupported hosts.
    }
  }

  @override
  Future<bool> canAuthenticateDeviceCredential() async {
    if (!isAndroid) return false;
    try {
      return await _platformChannel.invokeMethod<bool>(
            'canAuthenticateDeviceCredential',
          ) ??
          false;
    } on Object {
      return false;
    }
  }

  @override
  Future<bool> authenticateDeviceCredential({
    required String title,
    required String description,
  }) async {
    if (!isAndroid) return false;
    try {
      return await _platformChannel.invokeMethod<bool>(
            'authenticateDeviceCredential',
            {'title': title, 'description': description},
          ) ??
          false;
    } on Object {
      return false;
    }
  }
}
