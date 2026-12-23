import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive_io.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../core/generated/server_constants.dart';
import '../core/models.dart';

/// Pure-Dart media inspector & random-access `.zip`/`.cbz` reader for the
/// **local mobile node** only (remote PC/NAS resources always use server S1
/// `GET /resource/{id}/media-manifest`).
class LocalMediaInspector {
  LocalMediaInspector._();

  static const Set<String> imageExtensions = {
    '.jpg',
    '.jpeg',
    '.png',
    '.webp',
    '.gif',
    '.bmp',
    '.avif',
    '.heic',
    '.heif',
  };

  static const Set<String> videoExtensions = {
    '.mp4',
    '.mkv',
    '.webm',
    '.mov',
    '.avi',
    '.m4v',
    '.ts',
    '.m2ts',
    '.flv',
    '.wmv',
    '.mpg',
    '.mpeg',
  };

  static const Set<String> audioExtensions = {
    '.mp3',
    '.flac',
    '.m4a',
    '.aac',
    '.ogg',
    '.opus',
    '.wav',
    '.wma',
    '.alac',
  };

  static const Set<String> textExtensions = {
    '.txt',
    '.md',
    '.epub',
    '.pdf',
    '.json',
    '.nfo',
  };

  static const Set<String> subtitleExtensions = {
    '.srt',
    '.ass',
    '.ssa',
    '.vtt',
    '.sub',
    '.sup',
    '.lrc',
  };

  /// Pure-Dart supported archive containers on mobile.
  static const Set<String> zipArchiveExtensions = {'.zip', '.cbz'};

  static String extensionOf(String path) => p.extension(path).toLowerCase();

  static bool isZipArchive(String path) =>
      zipArchiveExtensions.contains(extensionOf(path));

  static bool isArchiveEntryKey(String key) =>
      key.contains(ServerProtocolConstants.archiveEntrySeparator);

  static (String archivePath, String entryPath)? splitArchiveEntry(String key) {
    final sep = ServerProtocolConstants.archiveEntrySeparator;
    final idx = key.indexOf(sep);
    if (idx <= 0 || idx >= key.length - 1) return null;
    return (key.substring(0, idx), key.substring(idx + 1));
  }

  static int classifyMediaType(String path) {
    final ext = extensionOf(path);
    if (imageExtensions.contains(ext)) return MediaType.image;
    if (videoExtensions.contains(ext)) return MediaType.video;
    if (audioExtensions.contains(ext)) return MediaType.audio;
    if (textExtensions.contains(ext)) return MediaType.text;
    return MediaType.unknown;
  }

  static bool isSupportedMediaOrArchive(String path) {
    final ext = extensionOf(path);
    return imageExtensions.contains(ext) ||
        videoExtensions.contains(ext) ||
        audioExtensions.contains(ext) ||
        textExtensions.contains(ext) ||
        zipArchiveExtensions.contains(ext);
  }

  /// Natural filename comparison (`page2.jpg` < `page10.jpg`).
  static int naturalCompare(String a, String b) {
    final segsA = _splitNatural(a.toLowerCase());
    final segsB = _splitNatural(b.toLowerCase());
    final len = segsA.length < segsB.length ? segsA.length : segsB.length;
    for (var i = 0; i < len; i++) {
      final sa = segsA[i];
      final sb = segsB[i];
      if (sa == sb) continue;
      final na = int.tryParse(sa);
      final nb = int.tryParse(sb);
      if (na != null && nb != null) {
        final cmp = na.compareTo(nb);
        if (cmp != 0) return cmp;
      }
      final cmp = sa.compareTo(sb);
      if (cmp != 0) return cmp;
    }
    return segsA.length.compareTo(segsB.length);
  }

  static final RegExp _naturalToken = RegExp(r'\d+|\D+');
  static List<String> _splitNatural(String s) =>
      _naturalToken.allMatches(s).map((m) => m.group(0)!).toList();

  /// Lists non-directory entry names inside a `.zip`/`.cbz` using streaming
  /// central-directory decoding so the entire archive is not buffered into RAM.
  static List<String> listZipEntries(String zipPath) {
    final file = File(zipPath);
    if (!file.existsSync()) return const [];
    final input = InputFileStream(zipPath);
    try {
      final archive = ZipDecoder().decodeStream(input);
      final entries = <String>[];
      for (final entry in archive.files) {
        if (entry.isFile && !_isIgnoredEntry(entry.name)) {
          entries.add(entry.name);
        }
      }
      entries.sort(naturalCompare);
      return entries;
    } on Object {
      return const [];
    } finally {
      input.closeSync();
    }
  }

  /// Reads raw bytes of a single entry from a `.zip`/`.cbz` file.
  static Uint8List? readZipEntryBytes(String zipPath, String entryName) {
    final file = File(zipPath);
    if (!file.existsSync()) return null;
    final input = InputFileStream(zipPath);
    try {
      final archive = ZipDecoder().decodeStream(input);
      for (final entry in archive.files) {
        if (entry.isFile && entry.name == entryName) {
          return Uint8List.fromList(entry.content);
        }
      }
      return null;
    } on Object {
      return null;
    } finally {
      input.closeSync();
    }
  }

  /// Extracts a single archive entry (e.g. a video/audio track inside a zip)
  /// into a temporary file so `media_kit` can play it natively with seeking.
  static Future<String?> extractZipEntryToTemp(
    String zipPath,
    String entryName,
  ) async {
    final bytes = readZipEntryBytes(zipPath, entryName);
    if (bytes == null) return null;
    final dir = await getTemporaryDirectory();
    final cacheDir = Directory(p.join(dir.path, 'bakabase_zip_cache'));
    if (!cacheDir.existsSync()) {
      cacheDir.createSync(recursive: true);
    }
    final safeName = '${zipPath.hashCode}_${entryName.hashCode}_${p.basename(entryName)}';
    final outFile = File(p.join(cacheDir.path, safeName));
    if (!outFile.existsSync() || outFile.lengthSync() != bytes.length) {
      await outFile.writeAsBytes(bytes, flush: true);
    }
    return outFile.path;
  }

  /// Builds a server-identical [ResourceMediaManifest] for a local resource path.
  static ResourceMediaManifest inspectResource(int resourceId, String path) {
    final isFile = FileSystemEntity.isFileSync(path);
    final isDir = FileSystemEntity.isDirectorySync(path);
    if (!isFile && !isDir) {
      return ResourceMediaManifest(resourceId: resourceId, hasLocalPath: false);
    }

    final chapters = <ResourceMediaChapter>[];
    final videos = <ResourceMediaItem>[];
    final audios = <ResourceMediaItem>[];
    final texts = <ResourceMediaItem>[];
    final others = <ResourceMediaItem>[];

    if (isFile) {
      if (isZipArchive(path)) {
        _collectArchive(path, chapters, videos, audios, texts, others);
      } else {
        final parentSubtitles = _siblingSubtitles(path);
        _classifySingleFile(
          path,
          parentSubtitles,
          chapters,
          videos,
          audios,
          texts,
          others,
        );
      }
    } else {
      final allFiles = _enumerateDirectoryFiles(path);
      final subtitlesByDir = <String, List<String>>{};
      for (final f in allFiles) {
        if (subtitleExtensions.contains(extensionOf(f))) {
          subtitlesByDir.putIfAbsent(p.dirname(f), () => []).add(f);
        }
      }

      final looseImages = <ResourceMediaItem>[];
      final archivePaths = <String>[];

      for (final f in allFiles) {
        final ext = extensionOf(f);
        if (subtitleExtensions.contains(ext)) continue;
        if (zipArchiveExtensions.contains(ext)) {
          archivePaths.add(f);
          continue;
        }
        final type = classifyMediaType(f);
        final statSize = _safeFileSize(f);
        final name = p.basename(f);
        switch (type) {
          case MediaType.image:
            looseImages.add(
              ResourceMediaItem(
                key: f,
                displayName: name,
                mediaType: MediaType.image,
                sizeBytes: statSize,
              ),
            );
          case MediaType.video:
            videos.add(
              ResourceMediaItem(
                key: f,
                displayName: name,
                mediaType: MediaType.video,
                sizeBytes: statSize,
                subtitles: _matchSubtitles(
                  f,
                  subtitlesByDir[p.dirname(f)] ?? const [],
                ),
              ),
            );
          case MediaType.audio:
            audios.add(
              ResourceMediaItem(
                key: f,
                displayName: name,
                mediaType: MediaType.audio,
                sizeBytes: statSize,
              ),
            );
          case MediaType.text:
            texts.add(
              ResourceMediaItem(
                key: f,
                displayName: name,
                mediaType: MediaType.text,
                sizeBytes: statSize,
              ),
            );
          default:
            others.add(
              ResourceMediaItem(
                key: f,
                displayName: name,
                mediaType: MediaType.unknown,
                sizeBytes: statSize,
              ),
            );
        }
      }

      if (looseImages.isNotEmpty) {
        chapters.add(
          ResourceMediaChapter(
            title: p.basename(path),
            pages: looseImages,
          ),
        );
      }

      archivePaths.sort(naturalCompare);
      for (final zip in archivePaths) {
        _collectArchive(zip, chapters, videos, audios, texts, others);
      }
    }

    return ResourceMediaManifest(
      resourceId: resourceId,
      hasLocalPath: true,
      imageChapters: chapters,
      videos: videos,
      audios: audios,
      texts: texts,
      others: others,
    );
  }

  /// Auto-discovers cover path(s) for a local resource (supports plain images
  /// and `archive.cbz!entry.jpg` archive entries!).
  static List<String> discoverCovers(String path, {int maxCount = 5}) {
    if (FileSystemEntity.isFileSync(path)) {
      if (imageExtensions.contains(extensionOf(path))) {
        return [path];
      }
      if (isZipArchive(path)) {
        final entries = listZipEntries(path)
            .where((e) => imageExtensions.contains(extensionOf(e)))
            .take(maxCount)
            .map((e) => '$path${ServerProtocolConstants.archiveEntrySeparator}$e')
            .toList();
        return entries;
      }
      return const [];
    }

    if (!FileSystemEntity.isDirectorySync(path)) return const [];

    final files = _enumerateDirectoryFiles(path);
    final images = files.where((f) => imageExtensions.contains(extensionOf(f))).toList();
    if (images.isNotEmpty) {
      // Prefer files named cover/folder/poster first.
      images.sort((a, b) {
        final pa = _coverPriority(a);
        final pb = _coverPriority(b);
        if (pa != pb) return pa.compareTo(pb);
        return naturalCompare(a, b);
      });
      return images.take(maxCount).toList();
    }

    // Fallback: first image inside the first .zip/.cbz archive.
    final archives = files.where(isZipArchive).toList()..sort(naturalCompare);
    for (final zip in archives) {
      final found = discoverCovers(zip, maxCount: maxCount);
      if (found.isNotEmpty) return found;
    }
    return const [];
  }

  /// Lists all candidate image files for the Cover Picker sheet.
  static List<String> coverCandidates(String path) {
    if (FileSystemEntity.isFileSync(path)) {
      return discoverCovers(path, maxCount: 60);
    }
    if (!FileSystemEntity.isDirectorySync(path)) return const [];
    final files = _enumerateDirectoryFiles(path);
    final images = files.where((f) => imageExtensions.contains(extensionOf(f))).toList();
    if (images.isNotEmpty) return images.take(200).toList();
    final archives = files.where(isZipArchive).toList()..sort(naturalCompare);
    if (archives.isNotEmpty) {
      return discoverCovers(archives.first, maxCount: 60);
    }
    return const [];
  }

  static void _collectArchive(
    String zipPath,
    List<ResourceMediaChapter> chapters,
    List<ResourceMediaItem> videos,
    List<ResourceMediaItem> audios,
    List<ResourceMediaItem> texts,
    List<ResourceMediaItem> others,
  ) {
    final entries = listZipEntries(zipPath);
    final pages = <ResourceMediaItem>[];
    final sep = ServerProtocolConstants.archiveEntrySeparator;

    for (final inner in entries) {
      final key = '$zipPath$sep$inner';
      final name = p.basename(inner);
      final type = classifyMediaType(inner);
      final item = ResourceMediaItem(
        key: key,
        displayName: name,
        mediaType: type,
        isArchiveEntry: true,
        seekable: false,
        delivery: 'play',
      );
      switch (type) {
        case MediaType.image:
          pages.add(item);
        case MediaType.video:
          videos.add(item);
        case MediaType.audio:
          audios.add(item);
        case MediaType.text:
          texts.add(item);
        default:
          others.add(item);
      }
    }

    if (pages.isNotEmpty) {
      chapters.add(
        ResourceMediaChapter(
          title: p.basename(zipPath),
          archivePath: zipPath,
          pages: pages,
        ),
      );
    }
  }

  static void _classifySingleFile(
    String filePath,
    List<String> siblingSubs,
    List<ResourceMediaChapter> chapters,
    List<ResourceMediaItem> videos,
    List<ResourceMediaItem> audios,
    List<ResourceMediaItem> texts,
    List<ResourceMediaItem> others,
  ) {
    final type = classifyMediaType(filePath);
    final name = p.basename(filePath);
    final size = _safeFileSize(filePath);
    final item = ResourceMediaItem(
      key: filePath,
      displayName: name,
      mediaType: type,
      sizeBytes: size,
      subtitles: type == MediaType.video
          ? _matchSubtitles(filePath, siblingSubs)
          : const [],
    );

    switch (type) {
      case MediaType.image:
        chapters.add(ResourceMediaChapter(title: name, pages: [item]));
      case MediaType.video:
        videos.add(item);
      case MediaType.audio:
        audios.add(item);
      case MediaType.text:
        texts.add(item);
      default:
        others.add(item);
    }
  }

  static List<String> _enumerateDirectoryFiles(String dirPath) {
    final dir = Directory(dirPath);
    if (!dir.existsSync()) return const [];
    final results = <String>[];
    try {
      for (final entity in dir.listSync(recursive: true, followLinks: false)) {
        if (entity is File && !_isIgnoredEntry(entity.path)) {
          results.add(entity.path);
        }
      }
    } on Object {
      // Ignore permission errors on individual unreadable subdirectories.
    }
    results.sort(naturalCompare);
    return results;
  }

  static List<String> _siblingSubtitles(String filePath) {
    final dir = Directory(p.dirname(filePath));
    if (!dir.existsSync()) return const [];
    final subs = <String>[];
    try {
      for (final entity in dir.listSync(followLinks: false)) {
        if (entity is File && subtitleExtensions.contains(extensionOf(entity.path))) {
          subs.add(entity.path);
        }
      }
    } on Object {
      // Ignore unreadable parent directory.
    }
    return subs;
  }

  static List<ResourceSubtitle> _matchSubtitles(
    String videoPath,
    List<String> candidates,
  ) {
    if (candidates.isEmpty) return const [];
    final stem = p.basenameWithoutExtension(videoPath).toLowerCase();
    final matched = <ResourceSubtitle>[];
    for (final subPath in candidates) {
      final subStem = p.basenameWithoutExtension(subPath).toLowerCase();
      if (subStem == stem || subStem.startsWith('$stem.')) {
        String? lang;
        if (subStem.length > stem.length + 1) {
          lang = p.basenameWithoutExtension(subPath).substring(stem.length + 1);
        }
        matched.add(
          ResourceSubtitle(
            key: subPath,
            displayName: p.basename(subPath),
            languageHint: lang,
          ),
        );
      }
    }
    matched.sort((a, b) => naturalCompare(a.displayName, b.displayName));
    return matched;
  }

  static bool _isIgnoredEntry(String path) {
    final parts = p.split(path);
    for (final part in parts) {
      if (part == '__MACOSX' || part.startsWith('._') || part == '.DS_Store') {
        return true;
      }
    }
    return false;
  }

  static int _coverPriority(String filePath) {
    final stem = p.basenameWithoutExtension(filePath).toLowerCase();
    if (stem == 'cover' || stem == 'folder' || stem == 'poster') return 0;
    if (stem.contains('cover') || stem.contains('thumb')) return 1;
    return 2;
  }

  static int? _safeFileSize(String path) {
    try {
      return File(path).lengthSync();
    } on Object {
      return null;
    }
  }
}
