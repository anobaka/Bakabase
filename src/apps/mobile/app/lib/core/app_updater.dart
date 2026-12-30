import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'native_platform.dart';

/// Public Aliyun CDN manifest refreshed automatically by `_mobile_distribute.yml`.
const String kMobilePublicManifestUrl =
    'https://cdn-public.anobaka.com/app/bakabase-mobile/manifest.json';

/// Single downloadable mobile package listed in [MobileReleaseManifest].
class MobileReleaseFile {
  const MobileReleaseFile({
    required this.name,
    required this.platform,
    required this.size,
    required this.githubUrl,
    required this.cdnUrl,
  });

  final String name;
  final String platform;
  final int size;
  final String githubUrl;
  final String cdnUrl;

  bool get isAndroid => platform.startsWith('android-');
  bool get isIos => platform == 'ios';

  String get abiLabel =>
      isAndroid ? platform.substring('android-'.length) : platform;

  String get formattedSize {
    if (size <= 0) return '';
    final mb = size / (1024 * 1024);
    return '${mb.toStringAsFixed(1)} MB';
  }

  factory MobileReleaseFile.fromJson(Map<String, dynamic> json) {
    return MobileReleaseFile(
      name: (json['name'] ?? '').toString(),
      platform: (json['platform'] ?? '').toString(),
      size: (json['size'] is num) ? (json['size'] as num).toInt() : 0,
      githubUrl: (json['githubUrl'] ?? '').toString(),
      cdnUrl: (json['cdnUrl'] ?? '').toString(),
    );
  }
}

/// Bilingual release-note bullets published alongside a mobile manifest.
class MobileReleaseNotes {
  const MobileReleaseNotes({
    this.zh = const [],
    this.en = const [],
  });

  final List<String> zh;
  final List<String> en;

  bool get isEmpty => zh.isEmpty && en.isEmpty;
  bool get isNotEmpty => !isEmpty;

  /// Returns items matching [languageCode], falling back to the other language
  /// when only one translation was published.
  List<String> itemsForLanguageCode(String languageCode) {
    final preferZh = languageCode.toLowerCase().startsWith('zh');
    if (preferZh) return zh.isNotEmpty ? zh : en;
    return en.isNotEmpty ? en : zh;
  }

  factory MobileReleaseNotes.fromJson(dynamic raw) {
    if (raw is! Map) return const MobileReleaseNotes();
    List<String> parseList(dynamic value) {
      if (value is! List) return const [];
      return value
          .map((item) => item.toString().trim())
          .where((item) => item.isNotEmpty)
          .toList(growable: false);
    }

    return MobileReleaseNotes(
      zh: parseList(raw['zh']),
      en: parseList(raw['en']),
    );
  }
}

/// Parsed structure of `https://cdn-public.anobaka.com/app/bakabase-mobile/manifest.json`.
class MobileReleaseManifest {
  const MobileReleaseManifest({
    required this.version,
    required this.publishedAt,
    required this.releaseUrl,
    required this.sidestoreSourceUrl,
    required this.files,
    this.notes = const MobileReleaseNotes(),
  });

  final String version;
  final DateTime? publishedAt;
  final String releaseUrl;
  final String sidestoreSourceUrl;
  final List<MobileReleaseFile> files;
  final MobileReleaseNotes notes;

  List<MobileReleaseFile> get androidFiles =>
      files.where((f) => f.isAndroid).toList(growable: false);

  MobileReleaseFile? preferredFile({
    bool? isIos,
    List<String> androidSupportedAbis = const [],
  }) {
    final targetIos = isIos ?? _defaultIsIos();
    if (targetIos) {
      for (final f in files) {
        if (f.isIos) return f;
      }
      return null;
    }

    for (final rawAbi in androidSupportedAbis) {
      final abi = rawAbi.trim().toLowerCase();
      if (abi.isEmpty) continue;
      final exact = 'android-$abi';
      for (final f in files) {
        if (f.platform.toLowerCase() == exact) return f;
      }
    }
    for (final f in files) {
      if (f.platform.toLowerCase() == 'android-arm64-v8a') return f;
    }
    for (final f in files) {
      if (f.isAndroid) return f;
    }
    return null;
  }

  static bool _defaultIsIos() {
    try {
      return Platform.isIOS;
    } on Object {
      return false;
    }
  }

  factory MobileReleaseManifest.fromJson(Map<String, dynamic> json) {
    final rawFiles = json['files'];
    final parsedFiles = <MobileReleaseFile>[];
    if (rawFiles is List) {
      for (final item in rawFiles) {
        if (item is Map<String, dynamic>) {
          parsedFiles.add(MobileReleaseFile.fromJson(item));
        } else if (item is Map) {
          parsedFiles.add(
            MobileReleaseFile.fromJson(Map<String, dynamic>.from(item)),
          );
        }
      }
    }
    return MobileReleaseManifest(
      version: (json['version'] ?? '').toString().trim(),
      publishedAt: DateTime.tryParse((json['publishedAt'] ?? '').toString()),
      releaseUrl: (json['releaseUrl'] ?? '').toString(),
      sidestoreSourceUrl: (json['sidestoreSourceUrl'] ?? '').toString(),
      files: parsedFiles,
      notes: MobileReleaseNotes.fromJson(json['notes']),
    );
  }
}

/// Compares two semantic version strings (e.g. `2.0.1` vs `2.0.0`,
/// `2.1.0` vs `2.1.0-beta.2`). Returns `> 0` when [a] is newer than [b].
int compareMobileVersions(String a, String b) {
  final pa = _ParsedVersion.parse(a);
  final pb = _ParsedVersion.parse(b);

  final maxCore = pa.core.length > pb.core.length
      ? pa.core.length
      : pb.core.length;
  for (var i = 0; i < maxCore; i++) {
    final va = i < pa.core.length ? pa.core[i] : 0;
    final vb = i < pb.core.length ? pb.core[i] : 0;
    if (va != vb) return va.compareTo(vb);
  }

  // Stable releases sort after prereleases of the same core version.
  if (pa.prerelease.isEmpty && pb.prerelease.isEmpty) return 0;
  if (pa.prerelease.isEmpty) return 1;
  if (pb.prerelease.isEmpty) return -1;

  final maxPre = pa.prerelease.length > pb.prerelease.length
      ? pa.prerelease.length
      : pb.prerelease.length;
  for (var i = 0; i < maxPre; i++) {
    if (i >= pa.prerelease.length) return -1;
    if (i >= pb.prerelease.length) return 1;
    final sa = pa.prerelease[i];
    final sb = pb.prerelease[i];
    final na = int.tryParse(sa);
    final nb = int.tryParse(sb);
    if (na != null && nb != null) {
      if (na != nb) return na.compareTo(nb);
    } else if (na != null) {
      return -1;
    } else if (nb != null) {
      return 1;
    } else {
      final cmp = sa.compareTo(sb);
      if (cmp != 0) return cmp;
    }
  }
  return 0;
}

class _ParsedVersion {
  const _ParsedVersion(this.core, this.prerelease);

  final List<int> core;
  final List<String> prerelease;

  factory _ParsedVersion.parse(String raw) {
    var s = raw.trim();
    if (s.startsWith('v') || s.startsWith('V')) s = s.substring(1);
    final plusIdx = s.indexOf('+');
    if (plusIdx >= 0) s = s.substring(0, plusIdx);

    String corePart = s;
    String prePart = '';
    final dashIdx = s.indexOf('-');
    if (dashIdx >= 0) {
      corePart = s.substring(0, dashIdx);
      prePart = s.substring(dashIdx + 1);
    }

    final core = corePart
        .split('.')
        .map((p) => int.tryParse(p.trim()) ?? 0)
        .toList(growable: false);
    final pre = prePart.isEmpty
        ? const <String>[]
        : prePart.split('.').map((p) => p.trim()).toList(growable: false);
    return _ParsedVersion(core, pre);
  }
}

class AppUpdateState {
  const AppUpdateState({
    this.currentVersion = '',
    this.supportedAbis = const [],
    this.isIosOverride,
    this.checking = false,
    this.manifest,
    this.error,
    this.lastCheckedAt,
    this.downloading = false,
    this.downloadProgress,
    this.downloadedFilePath,
    this.downloadError,
    this.needsInstallPermission = false,
  });

  final String currentVersion;
  final List<String> supportedAbis;
  final bool? isIosOverride;
  final bool checking;
  final MobileReleaseManifest? manifest;
  final String? error;
  final DateTime? lastCheckedAt;
  final bool downloading;
  final double? downloadProgress;
  final String? downloadedFilePath;
  final String? downloadError;
  final bool needsInstallPermission;

  MobileReleaseFile? get matchedFile => manifest?.preferredFile(
    isIos: isIosOverride,
    androidSupportedAbis: supportedAbis,
  );

  bool get hasUpdate =>
      manifest != null &&
      manifest!.version.isNotEmpty &&
      currentVersion.isNotEmpty &&
      matchedFile != null &&
      compareMobileVersions(manifest!.version, currentVersion) > 0;

  AppUpdateState copyWith({
    String? currentVersion,
    List<String>? supportedAbis,
    bool? checking,
    MobileReleaseManifest? manifest,
    String? error,
    bool clearError = false,
    DateTime? lastCheckedAt,
    bool? downloading,
    double? downloadProgress,
    bool clearDownloadProgress = false,
    String? downloadedFilePath,
    bool clearDownloadedFilePath = false,
    String? downloadError,
    bool clearDownloadError = false,
    bool? needsInstallPermission,
  }) {
    return AppUpdateState(
      currentVersion: currentVersion ?? this.currentVersion,
      supportedAbis: supportedAbis ?? this.supportedAbis,
      isIosOverride: isIosOverride,
      checking: checking ?? this.checking,
      manifest: manifest ?? this.manifest,
      error: clearError ? null : (error ?? this.error),
      lastCheckedAt: lastCheckedAt ?? this.lastCheckedAt,
      downloading: downloading ?? this.downloading,
      downloadProgress: clearDownloadProgress
          ? null
          : (downloadProgress ?? this.downloadProgress),
      downloadedFilePath: clearDownloadedFilePath
          ? null
          : (downloadedFilePath ?? this.downloadedFilePath),
      downloadError: clearDownloadError
          ? null
          : (downloadError ?? this.downloadError),
      needsInstallPermission:
          needsInstallPermission ?? this.needsInstallPermission,
    );
  }
}

class AppUpdateController extends StateNotifier<AppUpdateState> {
  AppUpdateController({
    Dio? dio,
    Future<String> Function()? versionLoader,
    Future<List<String>> Function()? abiLoader,
    NativePlatformBridge? platform,
    Future<Directory> Function()? tempDirLoader,
    bool? isIosOverride,
    this.manifestUrl = kMobilePublicManifestUrl,
  }) : _dio =
           dio ??
           Dio(
             BaseOptions(
               connectTimeout: const Duration(seconds: 8),
               receiveTimeout: const Duration(seconds: 8),
               responseType: ResponseType.json,
             ),
           ),
       _customDioProvided = dio != null,
       _versionLoader = versionLoader ?? _defaultVersionLoader,
       _abiLoader = abiLoader ?? _defaultAbiLoader,
       _platform = platform,
       _tempDirLoader = tempDirLoader ?? getTemporaryDirectory,
       super(AppUpdateState(isIosOverride: isIosOverride));

  static const _deviceInfoChannel = MethodChannel(
    'com.bakabase.mobile/device_info',
  );

  final Dio _dio;
  final bool _customDioProvided;
  final Future<String> Function() _versionLoader;
  final Future<List<String>> Function() _abiLoader;
  final NativePlatformBridge? _platform;
  final Future<Directory> Function() _tempDirLoader;
  final String manifestUrl;
  bool _abisLoaded = false;
  CancelToken? _downloadCancel;

  NativePlatformBridge get _nativePlatform =>
      _platform ?? NativePlatformBridge.instance;

  bool get supportsInAppInstall {
    final file = state.matchedFile;
    if (file == null || file.isIos) return false;
    return _nativePlatform.isAndroid;
  }

  static Future<String> _defaultVersionLoader() async {
    try {
      final info = await PackageInfo.fromPlatform();
      return info.version;
    } on Object {
      return '2.0.0';
    }
  }

  static Future<List<String>> _defaultAbiLoader() async {
    try {
      if (!Platform.isAndroid) return const [];
      final abis = await _deviceInfoChannel.invokeListMethod<String>(
        'supportedAbis',
      );
      return abis ?? const [];
    } on Object {
      return const [];
    }
  }

  Future<void> ensureCurrentVersionLoaded() async {
    String? ver;
    List<String>? abis;
    if (state.currentVersion.isEmpty) {
      ver = await _versionLoader();
    }
    if (!_abisLoaded) {
      abis = await _abiLoader();
      _abisLoaded = true;
    }
    if (mounted && (ver != null || abis != null)) {
      state = state.copyWith(currentVersion: ver, supportedAbis: abis);
    }
  }

  Future<void> checkForUpdates({bool silent = false}) async {
    if (state.checking) return;
    await ensureCurrentVersionLoaded();
    if (!mounted) return;

    state = state.copyWith(checking: true, clearError: true);
    try {
      final sep = manifestUrl.contains('?') ? '&' : '?';
      final url = '$manifestUrl${sep}t=${DateTime.now().millisecondsSinceEpoch}';
      final response = await _dio.get<dynamic>(url);
      final data = response.data;
      if (data is! Map) {
        throw const FormatException('Invalid manifest payload');
      }
      final manifest = MobileReleaseManifest.fromJson(
        Map<String, dynamic>.from(data),
      );
      if (!mounted) return;
      state = state.copyWith(
        checking: false,
        manifest: manifest,
        lastCheckedAt: DateTime.now(),
        clearError: true,
      );
    } on Object catch (e) {
      if (!mounted) return;
      state = state.copyWith(
        checking: false,
        error: silent ? null : e.toString(),
        clearError: silent,
      );
    }
  }

  /// Downloads the matched Android APK into `<cacheDir>/updates/` with live
  /// progress reporting and immediately hands it to Android's PackageInstaller.
  Future<bool> downloadAndInstall({bool useMirror = false}) async {
    final file = state.matchedFile;
    if (file == null || state.downloading) return false;

    final primary = useMirror ? file.githubUrl : file.cdnUrl;
    final fallback = useMirror ? file.cdnUrl : file.githubUrl;
    final url = primary.isNotEmpty ? primary : fallback;
    if (url.isEmpty) return false;

    final cancelToken = CancelToken();
    _downloadCancel = cancelToken;

    state = state.copyWith(
      downloading: true,
      downloadProgress: 0.0,
      clearDownloadError: true,
      clearDownloadedFilePath: true,
      needsInstallPermission: false,
    );

    try {
      final tempDir = await _tempDirLoader();
      final updatesDir = Directory(p.join(tempDir.path, 'updates'));
      if (!updatesDir.existsSync()) {
        await updatesDir.create(recursive: true);
      }

      final safeName = p.basename(
        file.name.isNotEmpty ? file.name : 'bakabase-update.apk',
      );
      final destPath = p.join(updatesDir.path, safeName);
      final tmpPath = '$destPath.part';

      final downloadDio = _customDioProvided
          ? _dio
          : Dio(
              BaseOptions(
                connectTimeout: const Duration(seconds: 15),
                receiveTimeout: const Duration(minutes: 5),
                followRedirects: true,
              ),
            );

      final expectedSize = file.size;
      var lastReportedPct = -1;

      await downloadDio.download(
        url,
        tmpPath,
        cancelToken: cancelToken,
        deleteOnError: true,
        onReceiveProgress: (received, total) {
          if (!mounted) return;
          final effectiveTotal = total > 0 ? total : expectedSize;
          if (effectiveTotal <= 0) return;
          final ratio = (received / effectiveTotal).clamp(0.0, 1.0);
          final pct = (ratio * 100).floor();
          if (pct != lastReportedPct) {
            lastReportedPct = pct;
            state = state.copyWith(downloadProgress: ratio);
          }
        },
      );

      final tmpFile = File(tmpPath);
      final destFile = File(destPath);
      if (destFile.existsSync()) {
        await destFile.delete();
      }
      await tmpFile.rename(destPath);

      if (!mounted) return false;
      state = state.copyWith(
        downloading: false,
        downloadProgress: 1.0,
        downloadedFilePath: destPath,
        clearDownloadError: true,
      );
      return await installDownloadedApk();
    } on DioException catch (e) {
      if (!mounted) return false;
      final cancelled = CancelToken.isCancel(e);
      state = state.copyWith(
        downloading: false,
        clearDownloadProgress: true,
        downloadError: cancelled ? null : (e.message ?? e.toString()),
        clearDownloadError: cancelled,
      );
      return false;
    } on Object catch (e) {
      if (!mounted) return false;
      state = state.copyWith(
        downloading: false,
        clearDownloadProgress: true,
        downloadError: e.toString(),
      );
      return false;
    } finally {
      if (identical(_downloadCancel, cancelToken)) {
        _downloadCancel = null;
      }
    }
  }

  void cancelDownload() {
    _downloadCancel?.cancel('user_cancelled');
    _downloadCancel = null;
    if (mounted && state.downloading) {
      state = state.copyWith(
        downloading: false,
        clearDownloadProgress: true,
        clearDownloadError: true,
      );
    }
  }

  /// Launches Android's system PackageInstaller for the already-downloaded APK,
  /// surfacing an inline permission guide when unknown-source installs are off.
  Future<bool> installDownloadedApk() async {
    final path = state.downloadedFilePath;
    if (path == null || path.isEmpty) return false;

    final allowed = await _nativePlatform.canInstallPackages();
    if (!allowed) {
      if (mounted) {
        state = state.copyWith(needsInstallPermission: true);
      }
      return false;
    }

    if (mounted && state.needsInstallPermission) {
      state = state.copyWith(needsInstallPermission: false);
    }
    return _nativePlatform.installApk(path);
  }

  Future<void> openInstallPermissionSettings() =>
      _nativePlatform.openInstallPermissionSettings();

  @override
  void dispose() {
    _downloadCancel?.cancel('disposed');
    super.dispose();
  }
}

final appUpdateProvider =
    StateNotifierProvider<AppUpdateController, AppUpdateState>(
      (ref) => AppUpdateController(),
    );
