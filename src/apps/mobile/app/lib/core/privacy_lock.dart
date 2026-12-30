import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'native_platform.dart';

/// Minimal key-value storage abstraction for the PIN secret so privacy lock
/// logic can be tested purely in memory without platform secure-storage calls.
abstract class PrivacySecretStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecurePrivacySecretStore implements PrivacySecretStore {
  SecurePrivacySecretStore([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

@immutable
class AppPrivacyLockState {
  const AppPrivacyLockState({
    this.initialized = false,
    this.lockEnabled = false,
    this.biometricEnabled = false,
    this.privacyCurtainEnabled = false,
    this.isLocked = false,
    this.isCurtainVisible = false,
    this.deviceAuthAvailable = false,
  });

  final bool initialized;
  final bool lockEnabled;
  final bool biometricEnabled;
  final bool privacyCurtainEnabled;
  final bool isLocked;
  final bool isCurtainVisible;
  final bool deviceAuthAvailable;

  AppPrivacyLockState copyWith({
    bool? initialized,
    bool? lockEnabled,
    bool? biometricEnabled,
    bool? privacyCurtainEnabled,
    bool? isLocked,
    bool? isCurtainVisible,
    bool? deviceAuthAvailable,
  }) =>
      AppPrivacyLockState(
        initialized: initialized ?? this.initialized,
        lockEnabled: lockEnabled ?? this.lockEnabled,
        biometricEnabled: biometricEnabled ?? this.biometricEnabled,
        privacyCurtainEnabled:
            privacyCurtainEnabled ?? this.privacyCurtainEnabled,
        isLocked: isLocked ?? this.isLocked,
        isCurtainVisible: isCurtainVisible ?? this.isCurtainVisible,
        deviceAuthAvailable: deviceAuthAvailable ?? this.deviceAuthAvailable,
      );
}

class AppPrivacyLockController extends StateNotifier<AppPrivacyLockState> {
  AppPrivacyLockController({PrivacySecretStore? secretStore})
      : _secretStore = secretStore ?? SecurePrivacySecretStore(),
        super(const AppPrivacyLockState());

  static const _lockEnabledKey = 'bakabase.privacy.lockEnabled';
  static const _biometricKey = 'bakabase.privacy.biometricEnabled';
  static const _curtainKey = 'bakabase.privacy.curtainEnabled';
  static const _pinHashSecretKey = 'bakabase.privacy.pinHashV1';

  final PrivacySecretStore _secretStore;
  String? _cachedPinRecord;
  bool _authenticatingExternally = false;
  DateTime? _backgroundedAt;

  /// Salted SHA-256 hash format: `v1:<saltHex>:<sha256Hex>`.
  static String hashPin(String pin, {String? salt}) {
    final effectiveSalt = salt ?? _randomSaltHex();
    final digest = sha256.convert(utf8.encode('$effectiveSalt:$pin')).toString();
    return 'v1:$effectiveSalt:$digest';
  }

  static bool verifyPinHash(String pin, String record) {
    final parts = record.split(':');
    if (parts.length != 3 || parts[0] != 'v1') return false;
    final expected = hashPin(pin, salt: parts[1]);
    if (expected.length != record.length) return false;
    var diff = 0;
    for (var i = 0; i < expected.length; i++) {
      diff |= expected.codeUnitAt(i) ^ record.codeUnitAt(i);
    }
    return diff == 0;
  }

  static String _randomSaltHex() {
    final rng = Random.secure();
    final bytes = List<int>.generate(16, (_) => rng.nextInt(256));
    return bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  }

  Future<void> initialize() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final lockEnabled = prefs.getBool(_lockEnabledKey) ?? false;
      final biometricEnabled = prefs.getBool(_biometricKey) ?? false;
      final curtainEnabled = prefs.getBool(_curtainKey) ?? false;
      final record = lockEnabled
          ? await _secretStore.read(_pinHashSecretKey)
          : null;
      _cachedPinRecord = record;
      final effectiveLock = lockEnabled && record != null && record.isNotEmpty;
      final deviceAuth =
          await NativePlatformBridge.instance.canAuthenticateDeviceCredential();

      state = AppPrivacyLockState(
        initialized: true,
        lockEnabled: effectiveLock,
        biometricEnabled: biometricEnabled && deviceAuth,
        privacyCurtainEnabled: curtainEnabled,
        isLocked: effectiveLock,
        isCurtainVisible: false,
        deviceAuthAvailable: deviceAuth,
      );
      unawaited(
        NativePlatformBridge.instance.setSecureScreen(curtainEnabled),
      );
    } on Object {
      state = state.copyWith(initialized: true);
    }
  }

  Future<void> enableWithPin(String pin) async {
    final record = hashPin(pin);
    await _secretStore.write(_pinHashSecretKey, record);
    _cachedPinRecord = record;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_lockEnabledKey, true);
    final deviceAuth =
        await NativePlatformBridge.instance.canAuthenticateDeviceCredential();
    state = state.copyWith(
      initialized: true,
      lockEnabled: true,
      isLocked: false,
      deviceAuthAvailable: deviceAuth,
    );
  }

  Future<void> disableLock() async {
    await _secretStore.delete(_pinHashSecretKey);
    _cachedPinRecord = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_lockEnabledKey, false);
    await prefs.setBool(_biometricKey, false);
    state = state.copyWith(
      lockEnabled: false,
      biometricEnabled: false,
      isLocked: false,
    );
  }

  Future<void> setBiometricEnabled(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_biometricKey, enabled);
    state = state.copyWith(biometricEnabled: enabled);
  }

  Future<void> setPrivacyCurtainEnabled(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_curtainKey, enabled);
    state = state.copyWith(privacyCurtainEnabled: enabled);
    unawaited(NativePlatformBridge.instance.setSecureScreen(enabled));
  }

  Future<bool> verifyAndUnlock(String pin) async {
    final record =
        _cachedPinRecord ?? await _secretStore.read(_pinHashSecretKey);
    _cachedPinRecord = record;
    if (record == null || record.isEmpty) {
      state = state.copyWith(isLocked: false);
      return true;
    }
    if (verifyPinHash(pin, record)) {
      state = state.copyWith(isLocked: false);
      return true;
    }
    return false;
  }

  Future<bool> unlockWithDeviceCredential({
    required String title,
    required String description,
  }) async {
    if (!state.deviceAuthAvailable) return false;
    _authenticatingExternally = true;
    try {
      final ok = await NativePlatformBridge.instance
          .authenticateDeviceCredential(title: title, description: description);
      if (ok) {
        state = state.copyWith(isLocked: false, isCurtainVisible: false);
      }
      return ok;
    } finally {
      _authenticatingExternally = false;
    }
  }

  void lockNow() {
    if (state.lockEnabled) {
      state = state.copyWith(isLocked: true);
    }
  }

  /// Called by [BakabaseApp.didChangeAppLifecycleState] to show the privacy
  /// curtain while inactive/backgrounded and re-lock when resuming.
  void handleLifecycleInactiveOrPaused({required bool paused}) {
    if (_authenticatingExternally) return;
    if (paused) {
      _backgroundedAt ??= DateTime.now();
    }
    if (state.privacyCurtainEnabled || state.lockEnabled) {
      state = state.copyWith(isCurtainVisible: true);
    }
  }

  void handleLifecycleResumed({Duration gracePeriod = const Duration(seconds: 3)}) {
    if (_authenticatingExternally) return;
    final bgAt = _backgroundedAt;
    _backgroundedAt = null;
    final shouldRelock =
        state.lockEnabled &&
        bgAt != null &&
        DateTime.now().difference(bgAt) >= gracePeriod;
    state = state.copyWith(
      isCurtainVisible: false,
      isLocked: state.isLocked || shouldRelock,
    );
  }
}

final appPrivacyLockProvider =
    StateNotifierProvider<AppPrivacyLockController, AppPrivacyLockState>(
      (ref) => AppPrivacyLockController(),
    );
