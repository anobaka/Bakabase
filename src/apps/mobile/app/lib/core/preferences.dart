import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../design/baka_resource_card.dart';

/// User preferences persisted locally on the mobile device.
@immutable
class MobilePreferences {
  const MobilePreferences({
    this.themeMode = ThemeMode.dark,
    this.gridDensity = ResourceGridDensity.standard,
    this.localeCode,
    this.defaultPlayerId = 'built_in',
    this.rememberDefaultPlayer = false,
    this.defaultReaderMode = 'ltr',
    this.onboardingCompleted = false,
  });

  /// Defaults to BakaUI Next 021-A dark mode; user can switch to light or system.
  final ThemeMode themeMode;
  final ResourceGridDensity gridDensity;

  /// Null follows the system locale; `'en'` or `'zh'` forces that locale.
  final String? localeCode;

  /// `'built_in'` or an `ExternalPlayer.id` (`'vlc'`, `'infuse'`, etc.).
  final String defaultPlayerId;
  final bool rememberDefaultPlayer;

  /// `'ltr'`, `'rtl'`, or `'webtoon'`.
  final String defaultReaderMode;
  final bool onboardingCompleted;

  Locale? get locale => localeCode == null ? null : Locale(localeCode!);

  MobilePreferences copyWith({
    ThemeMode? themeMode,
    ResourceGridDensity? gridDensity,
    Object? localeCode = _sentinel,
    String? defaultPlayerId,
    bool? rememberDefaultPlayer,
    String? defaultReaderMode,
    bool? onboardingCompleted,
  }) {
    return MobilePreferences(
      themeMode: themeMode ?? this.themeMode,
      gridDensity: gridDensity ?? this.gridDensity,
      localeCode: identical(localeCode, _sentinel)
          ? this.localeCode
          : localeCode as String?,
      defaultPlayerId: defaultPlayerId ?? this.defaultPlayerId,
      rememberDefaultPlayer:
          rememberDefaultPlayer ?? this.rememberDefaultPlayer,
      defaultReaderMode: defaultReaderMode ?? this.defaultReaderMode,
      onboardingCompleted: onboardingCompleted ?? this.onboardingCompleted,
    );
  }

  static const _sentinel = Object();
}

class MobilePreferencesNotifier extends Notifier<MobilePreferences> {
  static const _themeKey = 'bakabase.prefs.themeMode';
  static const _densityKey = 'bakabase.prefs.gridDensity';
  static const _localeKey = 'bakabase.prefs.localeCode';
  static const _playerKey = 'bakabase.prefs.defaultPlayerId';
  static const _rememberPlayerKey = 'bakabase.prefs.rememberDefaultPlayer';
  static const _readerModeKey = 'bakabase.prefs.defaultReaderMode';
  static const _onboardingKey = 'bakabase.prefs.onboardingCompleted';

  bool _loaded = false;

  @override
  MobilePreferences build() {
    if (!_loaded) {
      _loaded = true;
      _load();
    }
    return const MobilePreferences();
  }

  Future<void> _load() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final themeRaw = prefs.getString(_themeKey);
      final densityRaw = prefs.getString(_densityKey);
      final localeRaw = prefs.getString(_localeKey);
      final playerRaw = prefs.getString(_playerKey);
      final rememberPlayer = prefs.getBool(_rememberPlayerKey) ?? false;
      final readerModeRaw = prefs.getString(_readerModeKey);
      final onboarding = prefs.getBool(_onboardingKey) ?? false;

      state = MobilePreferences(
        themeMode: switch (themeRaw) {
          'light' => ThemeMode.light,
          'system' => ThemeMode.system,
          _ => ThemeMode.dark,
        },
        gridDensity: switch (densityRaw) {
          'compact' => ResourceGridDensity.compact,
          'comfortable' => ResourceGridDensity.comfortable,
          _ => ResourceGridDensity.standard,
        },
        localeCode: (localeRaw == 'en' || localeRaw == 'zh') ? localeRaw : null,
        defaultPlayerId:
            (playerRaw != null && playerRaw.isNotEmpty) ? playerRaw : 'built_in',
        rememberDefaultPlayer: rememberPlayer,
        defaultReaderMode: switch (readerModeRaw) {
          'rtl' => 'rtl',
          'webtoon' => 'webtoon',
          _ => 'ltr',
        },
        onboardingCompleted: onboarding,
      );
    } on Object {
      // Keep defaults on storage failure.
    }
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    state = state.copyWith(themeMode: mode);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_themeKey, mode.name);
  }

  Future<void> setGridDensity(ResourceGridDensity density) async {
    state = state.copyWith(gridDensity: density);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_densityKey, density.name);
  }

  Future<void> setLocaleCode(String? code) async {
    state = state.copyWith(localeCode: code);
    final prefs = await SharedPreferences.getInstance();
    if (code == null) {
      await prefs.remove(_localeKey);
    } else {
      await prefs.setString(_localeKey, code);
    }
  }

  Future<void> setDefaultPlayer(
    String playerId, {
    bool? remember,
  }) async {
    state = state.copyWith(
      defaultPlayerId: playerId,
      rememberDefaultPlayer: remember ?? state.rememberDefaultPlayer,
    );
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_playerKey, playerId);
    if (remember != null) {
      await prefs.setBool(_rememberPlayerKey, remember);
    }
  }

  Future<void> setRememberDefaultPlayer(bool value) async {
    state = state.copyWith(rememberDefaultPlayer: value);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_rememberPlayerKey, value);
  }

  Future<void> setDefaultReaderMode(String mode) async {
    state = state.copyWith(defaultReaderMode: mode);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_readerModeKey, mode);
  }

  Future<void> markOnboardingCompleted() async {
    if (state.onboardingCompleted) return;
    state = state.copyWith(onboardingCompleted: true);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_onboardingKey, true);
  }
}

final mobilePreferencesProvider =
    NotifierProvider<MobilePreferencesNotifier, MobilePreferences>(
      MobilePreferencesNotifier.new,
    );
