/// Typed domain/view models for Bakabase Mobile Phase 1.
/// Field names mirror the server's camelCase JSON; shared enum constants come
/// from `generated/server_constants.dart`.
library;

import 'generated/server_constants.dart';

/// `GET /remote-access/server-info` and the discovery beacon carry the same
/// facts; both are parsed into this.
class ServerInfo {
  const ServerInfo({
    required this.id,
    required this.name,
    required this.appVersion,
    required this.protocolVersion,
    this.mode,
    this.pairingSupported = false,
    this.requirePairing = false,
    this.passwordProtected = false,
    this.kind = ServerKind.unknown,
    this.platform = RemoteDevicePlatform.unknown,
    this.serverTime,
  });

  final String id;
  final String name;
  final String appVersion;
  final int protocolVersion;

  /// [RemoteAccessMode]: 0 disabled, 1 enabled, 2 unrestricted. Absent in
  /// discovery payloads.
  final int? mode;

  /// Whether this server understands device pairing.
  final bool pairingSupported;

  /// Whether pairing is enforced for non-loopback requests.
  final bool requirePairing;

  /// Whether the 2.5 instance access password gate is enabled.
  final bool passwordProtected;

  /// [ServerKind]: desktop / headless / unknown.
  final int kind;

  /// [RemoteDevicePlatform]: host OS platform.
  final int platform;

  /// The server's clock at the moment it answered, for HMAC offset measurement.
  final DateTime? serverTime;

  bool get isUnrestricted => mode == RemoteAccessMode.unrestricted;

  /// Reads the server's clock reading, which arrives as UTC without saying so.
  static DateTime? parseServerTime(String? value) {
    if (value == null || value.isEmpty) {
      return null;
    }

    final saysZone =
        value.endsWith('Z') || RegExp(r'[+-]\d{2}:?\d{2}$').hasMatch(value);

    return DateTime.tryParse(saysZone ? value : '${value}Z')?.toUtc();
  }

  static ServerInfo fromJson(Map<String, dynamic> json) => ServerInfo(
        id: json['id'] as String,
        name: json['name'] as String? ?? 'Bakabase',
        appVersion: json['appVersion'] as String? ?? '',
        protocolVersion: (json['protocolVersion'] as num?)?.toInt() ?? 0,
        mode: (json['mode'] as num?)?.toInt(),
        pairingSupported: json['pairingSupported'] as bool? ?? false,
        requirePairing: json['requirePairing'] as bool? ?? false,
        passwordProtected: json['passwordProtected'] as bool? ?? false,
        kind: (json['kind'] as num?)?.toInt() ?? ServerKind.unknown,
        platform: (json['platform'] as num?)?.toInt() ??
            RemoteDevicePlatform.unknown,
        serverTime: parseServerTime(json['serverTime'] as String?),
      );
}

class MediaLibrary {
  const MediaLibrary({
    required this.id,
    required this.name,
    required this.resourceCount,
    this.color,
  });

  final int id;
  final String name;
  final int resourceCount;
  final String? color;

  static MediaLibrary fromJson(Map<String, dynamic> json) => MediaLibrary(
        id: (json['id'] as num).toInt(),
        name: json['name'] as String? ?? '',
        resourceCount: (json['resourceCount'] as num?)?.toInt() ?? 0,
        color: json['color'] as String?,
      );
}

class DashboardOverview {
  const DashboardOverview({
    required this.totalResourceCount,
    required this.localResourceCount,
    required this.pendingResourceCount,
    required this.collectionCount,
    required this.mediaLibraryCount,
    required this.thisWeekAddedCount,
    this.mediaLibraries = const [],
  });

  final int totalResourceCount;
  final int localResourceCount;
  final int pendingResourceCount;
  final int collectionCount;
  final int mediaLibraryCount;
  final int thisWeekAddedCount;
  final List<MediaLibrary> mediaLibraries;

  static DashboardOverview fromJson(Map<String, dynamic> json) =>
      DashboardOverview(
        totalResourceCount: (json['totalResourceCount'] as num?)?.toInt() ?? 0,
        localResourceCount: (json['localResourceCount'] as num?)?.toInt() ?? 0,
        pendingResourceCount:
            (json['pendingResourceCount'] as num?)?.toInt() ?? 0,
        collectionCount: (json['collectionCount'] as num?)?.toInt() ?? 0,
        mediaLibraryCount: (json['mediaLibraryCount'] as num?)?.toInt() ?? 0,
        thisWeekAddedCount: (json['thisWeekAddedCount'] as num?)?.toInt() ?? 0,
        mediaLibraries: (json['mediaLibraries'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(MediaLibrary.fromJson)
            .toList(),
      );
}

class SavedSearchItem {
  const SavedSearchItem({
    required this.id,
    required this.name,
    this.color,
    this.search = const {},
  });

  final String id;
  final String name;
  final String? color;

  /// Raw `ResourceSearchViewModel` payload (contains `group`, `keyword`,
  /// `orders`, `tags`) forwarded back to `POST /resource/search`.
  final Map<String, dynamic> search;

  static SavedSearchItem fromJson(Map<String, dynamic> json) => SavedSearchItem(
        id: json['id'] as String? ?? '',
        name: json['name'] as String? ?? '',
        color: json['color'] as String?,
        search: (json['search'] as Map<String, dynamic>?) ?? const {},
      );
}

class ResourceBadgeInfo {
  const ResourceBadgeInfo({required this.id, required this.name, this.color});

  final int id;
  final String name;
  final String? color;

  static ResourceBadgeInfo fromJson(Map<String, dynamic> json) =>
      ResourceBadgeInfo(
        id: (json['id'] as num?)?.toInt() ?? 0,
        name: json['name'] as String? ?? '',
        color: json['color'] as String?,
      );
}

/// Flattened, user-displayable property attached to a [ResourceSummary].
class ResourcePropertyDisplay {
  const ResourcePropertyDisplay({
    required this.pool,
    required this.propertyId,
    required this.name,
    required this.type,
    required this.displayValues,
    this.rawValues = const [],
    this.order = 0,
  });

  final int pool;
  final int propertyId;
  final String name;
  final int type;
  final List<String> displayValues;
  final List<String> rawValues;
  final int order;

  bool get isCustom => pool == PropertyPool.custom;
}

class ResourceSummary {
  const ResourceSummary({
    required this.id,
    required this.path,
    this.displayName,
    this.fileName,
    this.isFile = false,
    this.hasLocalPath = true,
    this.playedAt,
    this.covers = const [],
    this.pinned = false,
    this.likeCount = 0,
    this.isLiked = false,
    this.rating,
    this.introduction,
    this.hasChildren = false,
    this.parentId,
    this.mediaLibraries = const [],
    this.collections = const [],
    this.properties = const [],
    this.preferenceScore,
    this.preferenceTier,
  });

  final int id;
  final String path;
  final String? displayName;
  final String? fileName;
  final bool isFile;
  final bool hasLocalPath;
  final String? playedAt;
  final List<String> covers;
  final bool pinned;
  final int likeCount;
  final bool isLiked;
  final double? rating;
  final String? introduction;
  final bool hasChildren;
  final int? parentId;
  final List<ResourceBadgeInfo> mediaLibraries;
  final List<ResourceBadgeInfo> collections;
  final List<ResourcePropertyDisplay> properties;
  final double? preferenceScore;
  final int? preferenceTier;

  String get title => displayName?.trim().isNotEmpty == true
      ? displayName!.trim()
      : (fileName?.trim().isNotEmpty == true ? fileName!.trim() : path);

  String? get primaryLibraryName =>
      mediaLibraries.isNotEmpty ? mediaLibraries.first.name : null;

  ResourceSummary copyWith({
    bool? pinned,
    int? likeCount,
    bool? isLiked,
    double? rating,
    bool clearRating = false,
    String? playedAt,
    bool clearPlayedAt = false,
    List<String>? covers,
    String? introduction,
    List<ResourcePropertyDisplay>? properties,
  }) {
    return ResourceSummary(
      id: id,
      path: path,
      displayName: displayName,
      fileName: fileName,
      isFile: isFile,
      hasLocalPath: hasLocalPath,
      playedAt: clearPlayedAt ? null : (playedAt ?? this.playedAt),
      covers: covers ?? this.covers,
      pinned: pinned ?? this.pinned,
      likeCount: likeCount ?? this.likeCount,
      isLiked: isLiked ?? this.isLiked,
      rating: clearRating ? null : (rating ?? this.rating),
      introduction: introduction ?? this.introduction,
      hasChildren: hasChildren,
      parentId: parentId,
      mediaLibraries: mediaLibraries,
      collections: collections,
      properties: properties ?? this.properties,
      preferenceScore: preferenceScore,
      preferenceTier: preferenceTier,
    );
  }

  static ResourceSummary fromJson(Map<String, dynamic> json) {
    final rawProps = json['properties'];
    double? rating;
    String? introduction;
    final parsedProps = <ResourcePropertyDisplay>[];

    if (rawProps is Map<String, dynamic>) {
      for (final poolEntry in rawProps.entries) {
        final pool = int.tryParse(poolEntry.key);
        if (pool == null || poolEntry.value is! Map<String, dynamic>) continue;
        final propsMap = poolEntry.value as Map<String, dynamic>;
        for (final propEntry in propsMap.entries) {
          final propId = int.tryParse(propEntry.key);
          if (propId == null || propEntry.value is! Map<String, dynamic>) {
            continue;
          }
          final propObj = propEntry.value as Map<String, dynamic>;
          final values = (propObj['values'] as List<dynamic>? ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          if (values.isEmpty) continue;

          if (pool == PropertyPool.reserved &&
              propId == ReservedProperty.rating) {
            final v = values.first['value'];
            if (v is num) rating = v.toDouble();
            continue;
          }
          if (pool == PropertyPool.reserved &&
              propId == ReservedProperty.introduction) {
            final v = values.first['aliasAppliedBizValue'] ??
                values.first['bizValue'] ??
                values.first['value'];
            if (v is String && v.trim().isNotEmpty) {
              introduction = v.trim();
            }
            continue;
          }
          if (pool == PropertyPool.reserved &&
              (propId == ReservedProperty.cover ||
                  propId == ReservedProperty.name)) {
            continue;
          }
          if (pool == PropertyPool.internal) continue;

          final displayValues = <String>[];
          final rawValues = <String>[];
          for (final item in values) {
            final raw = item['value'];
            final biz = item['aliasAppliedBizValue'] ?? item['bizValue'] ?? raw;
            _collectDisplayStrings(biz, displayValues);
            if (raw is String && raw.isNotEmpty) {
              rawValues.add(raw);
            } else if (raw is List) {
              for (final r in raw) {
                if (r != null) rawValues.add(r.toString());
              }
            }
            // Only pick highest-priority scope value (server sends them in priority order).
            if (displayValues.isNotEmpty) break;
          }

          if (displayValues.isNotEmpty) {
            parsedProps.add(
              ResourcePropertyDisplay(
                pool: pool,
                propertyId: propId,
                name: propObj['name'] as String? ?? '#$propId',
                type: (propObj['type'] as num?)?.toInt() ?? 0,
                displayValues: displayValues,
                rawValues: rawValues,
                order: (propObj['order'] as num?)?.toInt() ?? 0,
              ),
            );
          }
        }
      }
      parsedProps.sort((a, b) => a.order.compareTo(b.order));
    }

    final likeCount = (json['likeCount'] as num?)?.toInt() ?? 0;
    final path = json['path'] as String? ?? '';

    return ResourceSummary(
      id: (json['id'] as num).toInt(),
      path: path,
      displayName: json['displayName'] as String?,
      fileName: json['fileName'] as String?,
      isFile: json['isFile'] as bool? ?? false,
      hasLocalPath: json['hasLocalPath'] as bool? ?? path.isNotEmpty,
      playedAt: json['playedAt'] as String?,
      covers: (json['covers'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      pinned: json['pinned'] as bool? ?? false,
      likeCount: likeCount,
      isLiked: json['isLiked'] as bool? ?? likeCount > 0,
      rating: rating,
      introduction: introduction,
      hasChildren: json['hasChildren'] as bool? ?? false,
      parentId: (json['parentId'] as num?)?.toInt(),
      mediaLibraries: (json['mediaLibraries'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ResourceBadgeInfo.fromJson)
          .toList(),
      collections: (json['collections'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ResourceBadgeInfo.fromJson)
          .toList(),
      properties: parsedProps,
      preferenceScore: (json['preferenceScore'] as num?)?.toDouble(),
      preferenceTier: (json['preferenceTier'] as num?)?.toInt(),
    );
  }

  static void _collectDisplayStrings(Object? biz, List<String> out) {
    if (biz == null) return;
    if (biz is String) {
      final s = biz.trim();
      if (s.isNotEmpty) out.add(s);
    } else if (biz is num || biz is bool) {
      out.add(biz.toString());
    } else if (biz is List) {
      for (final item in biz) {
        if (item is List) {
          // Multilevel chain e.g. ["Group", "Sub"]
          final joined = item
              .where((e) => e != null && e.toString().trim().isNotEmpty)
              .map((e) => e.toString().trim())
              .join(' / ');
          if (joined.isNotEmpty) out.add(joined);
        } else if (item is Map) {
          final group = item['group']?.toString().trim();
          final name = item['name']?.toString().trim() ??
              item['text']?.toString().trim() ??
              item['label']?.toString().trim();
          if (name != null && name.isNotEmpty) {
            out.add(group != null && group.isNotEmpty ? '$group:$name' : name);
          }
        } else {
          _collectDisplayStrings(item, out);
        }
      }
    } else if (biz is Map) {
      final text = biz['text']?.toString().trim() ??
          biz['name']?.toString().trim() ??
          biz['url']?.toString().trim();
      if (text != null && text.isNotEmpty) out.add(text);
    }
  }
}

class SearchResult {
  const SearchResult({
    required this.resources,
    required this.totalCount,
    required this.page,
    required this.pageSize,
  });

  final List<ResourceSummary> resources;
  final int totalCount;
  final int page;
  final int pageSize;

  bool get hasMore => page * pageSize < totalCount;
}

/// S1: Unified server-side media manifest (`GET /resource/{id}/media-manifest`).
class ResourceMediaManifest {
  const ResourceMediaManifest({
    required this.resourceId,
    required this.hasLocalPath,
    this.imageChapters = const [],
    this.videos = const [],
    this.audios = const [],
    this.texts = const [],
    this.others = const [],
  });

  final int resourceId;
  final bool hasLocalPath;
  final List<ResourceMediaChapter> imageChapters;
  final List<ResourceMediaItem> videos;
  final List<ResourceMediaItem> audios;
  final List<ResourceMediaItem> texts;
  final List<ResourceMediaItem> others;

  bool get isEmpty =>
      imageChapters.isEmpty &&
      videos.isEmpty &&
      audios.isEmpty &&
      texts.isEmpty &&
      others.isEmpty;

  int get totalImagePages =>
      imageChapters.fold<int>(0, (sum, c) => sum + c.pages.length);

  Map<String, dynamic> toJson() => {
    'resourceId': resourceId,
    'hasLocalPath': hasLocalPath,
    'imageChapters': [for (final c in imageChapters) c.toJson()],
    'videos': [for (final v in videos) v.toJson()],
    'audios': [for (final a in audios) a.toJson()],
    'texts': [for (final t in texts) t.toJson()],
    'others': [for (final o in others) o.toJson()],
  };

  static ResourceMediaManifest fromJson(Map<String, dynamic> json) =>
      ResourceMediaManifest(
        resourceId: (json['resourceId'] as num?)?.toInt() ?? 0,
        hasLocalPath: json['hasLocalPath'] as bool? ?? false,
        imageChapters: (json['imageChapters'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceMediaChapter.fromJson)
            .toList(),
        videos: (json['videos'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceMediaItem.fromJson)
            .toList(),
        audios: (json['audios'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceMediaItem.fromJson)
            .toList(),
        texts: (json['texts'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceMediaItem.fromJson)
            .toList(),
        others: (json['others'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceMediaItem.fromJson)
            .toList(),
      );
}

class ResourceMediaChapter {
  const ResourceMediaChapter({
    required this.title,
    this.archivePath,
    this.pages = const [],
  });

  final String title;
  final String? archivePath;
  final List<ResourceMediaItem> pages;

  bool get isArchive => archivePath != null && archivePath!.isNotEmpty;

  Map<String, dynamic> toJson() => {
    'title': title,
    if (archivePath != null) 'archivePath': archivePath,
    'pages': [for (final p in pages) p.toJson()],
  };

  static ResourceMediaChapter fromJson(Map<String, dynamic> json) =>
      ResourceMediaChapter(
        title: json['title'] as String? ?? '',
        archivePath: json['archivePath'] as String?,
        pages: (json['pages'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceMediaItem.fromJson)
            .toList(),
      );
}

class ResourceMediaItem {
  const ResourceMediaItem({
    required this.key,
    required this.displayName,
    required this.mediaType,
    this.origin = DataOrigin.fileSystem,
    this.isArchiveEntry = false,
    this.seekable = true,
    this.delivery = 'raw',
    this.sizeBytes,
    this.subtitles = const [],
  });

  final String key;
  final String displayName;
  final int mediaType;
  final int origin;
  final bool isArchiveEntry;
  final bool seekable;
  final String delivery;
  final int? sizeBytes;
  final List<ResourceSubtitle> subtitles;

  bool get isVideo => mediaType == MediaType.video;
  bool get isAudio => mediaType == MediaType.audio;
  bool get isImage => mediaType == MediaType.image;

  Map<String, dynamic> toJson() => {
    'key': key,
    'displayName': displayName,
    'mediaType': mediaType,
    'origin': origin,
    'isArchiveEntry': isArchiveEntry,
    'seekable': seekable,
    'delivery': delivery,
    if (sizeBytes != null) 'sizeBytes': sizeBytes,
    if (subtitles.isNotEmpty)
      'subtitles': [for (final s in subtitles) s.toJson()],
  };

  static ResourceMediaItem fromJson(Map<String, dynamic> json) =>
      ResourceMediaItem(
        key: json['key'] as String? ?? '',
        displayName: json['displayName'] as String? ?? '',
        mediaType: (json['mediaType'] as num?)?.toInt() ?? MediaType.unknown,
        origin: (json['origin'] as num?)?.toInt() ?? DataOrigin.fileSystem,
        isArchiveEntry: json['isArchiveEntry'] as bool? ?? false,
        seekable: json['seekable'] as bool? ?? true,
        delivery: json['delivery'] as String? ?? 'raw',
        sizeBytes: (json['sizeBytes'] as num?)?.toInt(),
        subtitles: (json['subtitles'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceSubtitle.fromJson)
            .toList(),
      );
}

class ResourceSubtitle {
  const ResourceSubtitle({
    required this.key,
    required this.displayName,
    this.languageHint,
    this.delivery = 'raw',
  });

  final String key;
  final String displayName;
  final String? languageHint;
  final String delivery;

  Map<String, dynamic> toJson() => {
    'key': key,
    'displayName': displayName,
    if (languageHint != null) 'languageHint': languageHint,
    'delivery': delivery,
  };

  static ResourceSubtitle fromJson(Map<String, dynamic> json) =>
      ResourceSubtitle(
        key: json['key'] as String? ?? '',
        displayName: json['displayName'] as String? ?? '',
        languageHint: json['languageHint'] as String?,
        delivery: json['delivery'] as String? ?? 'raw',
      );
}

/// S2: Cross-device reading / playback consumption progress.
class ConsumptionProgress {
  const ConsumptionProgress({
    required this.resourceId,
    required this.mediaType,
    this.itemKey,
    this.positionSeconds,
    this.durationSeconds,
    this.pageIndex,
    this.totalPages,
    this.readingMode,
    this.completed = false,
    this.updatedAt,
  });

  final int resourceId;
  final int mediaType;
  final String? itemKey;
  final double? positionSeconds;
  final double? durationSeconds;
  final int? pageIndex;
  final int? totalPages;
  final String? readingMode;
  final bool completed;
  final DateTime? updatedAt;

  double? get fraction {
    if (completed) return 1.0;
    if (mediaType == MediaType.image &&
        pageIndex != null &&
        totalPages != null &&
        totalPages! > 0) {
      return ((pageIndex! + 1) / totalPages!).clamp(0.0, 1.0);
    }
    if (positionSeconds != null &&
        durationSeconds != null &&
        durationSeconds! > 0) {
      return (positionSeconds! / durationSeconds!).clamp(0.0, 1.0);
    }
    return null;
  }

  String? get shortLabel {
    if (mediaType == MediaType.image &&
        pageIndex != null &&
        totalPages != null &&
        totalPages! > 0) {
      return '${pageIndex! + 1}/$totalPages';
    }
    if (positionSeconds != null && durationSeconds != null && durationSeconds! > 0) {
      return '${formatDurationSeconds(positionSeconds!)} / ${formatDurationSeconds(durationSeconds!)}';
    }
    if (positionSeconds != null && positionSeconds! > 0) {
      return formatDurationSeconds(positionSeconds!);
    }
    return null;
  }

  static String formatDurationSeconds(double seconds) {
    final total = seconds.round().clamp(0, 86400 * 10);
    final h = total ~/ 3600;
    final m = (total % 3600) ~/ 60;
    final s = total % 60;
    if (h > 0) {
      return '$h:${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
    }
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  Map<String, dynamic> toInputJson() => {
        'itemKey': itemKey,
        'mediaType': mediaType,
        'positionSeconds': positionSeconds,
        'durationSeconds': durationSeconds,
        'pageIndex': pageIndex,
        'totalPages': totalPages,
        'readingMode': readingMode,
        'completed': completed,
      };

  static ConsumptionProgress fromJson(Map<String, dynamic> json) =>
      ConsumptionProgress(
        resourceId: (json['resourceId'] as num).toInt(),
        itemKey: json['itemKey'] as String?,
        mediaType: (json['mediaType'] as num?)?.toInt() ?? MediaType.unknown,
        positionSeconds: (json['positionSeconds'] as num?)?.toDouble(),
        durationSeconds: (json['durationSeconds'] as num?)?.toDouble(),
        pageIndex: (json['pageIndex'] as num?)?.toInt(),
        totalPages: (json['totalPages'] as num?)?.toInt(),
        readingMode: json['readingMode'] as String?,
        completed: json['completed'] as bool? ?? false,
        updatedAt: ServerInfo.parseServerTime(json['updatedAt'] as String?),
      );
}

class PlayHistoryEntry {
  const PlayHistoryEntry({required this.resourceId, this.item, this.playedAt});

  final int resourceId;
  final String? item;
  final String? playedAt;

  static PlayHistoryEntry fromJson(Map<String, dynamic> json) =>
      PlayHistoryEntry(
        resourceId: (json['resourceId'] as num).toInt(),
        item: json['item'] as String?,
        playedAt: json['playedAt'] as String?,
      );
}

class PlayableItem {
  const PlayableItem({required this.key, this.displayName});

  final String key;
  final String? displayName;

  String get title {
    if (displayName?.trim().isNotEmpty == true) {
      return displayName!.trim();
    }
    final segments = key.split(RegExp(r'[/\\]'));
    return segments.isNotEmpty ? segments.last : key;
  }

  static PlayableItem fromJson(Map<String, dynamic> json) => PlayableItem(
        key: json['key'] as String? ?? '',
        displayName: json['displayName'] as String?,
      );
}

class RandomPlayablePick {
  const RandomPlayablePick({
    required this.resourceId,
    required this.origin,
    required this.key,
  });

  final int resourceId;
  final int origin;
  final String key;

  static RandomPlayablePick? fromJson(Map<String, dynamic>? json) {
    if (json == null) return null;
    final id = (json['resourceId'] as num?)?.toInt();
    final key = json['key'] as String?;
    if (id == null || key == null) return null;
    return RandomPlayablePick(
      resourceId: id,
      origin: (json['origin'] as num?)?.toInt() ?? DataOrigin.fileSystem,
      key: key,
    );
  }
}

class ResourceAncestor {
  const ResourceAncestor({required this.id, required this.displayName});

  final int id;
  final String displayName;

  static ResourceAncestor fromJson(Map<String, dynamic> json) =>
      ResourceAncestor(
        id: (json['id'] as num).toInt(),
        displayName: json['displayName'] as String? ?? '#${json['id']}',
      );
}

class ResourceHierarchyContext {
  const ResourceHierarchyContext({
    this.ancestors = const [],
    this.childrenCount,
  });

  final List<ResourceAncestor> ancestors;
  final int? childrenCount;

  static ResourceHierarchyContext fromJson(Map<String, dynamic> json) =>
      ResourceHierarchyContext(
        ancestors: (json['ancestors'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ResourceAncestor.fromJson)
            .toList(),
        childrenCount: (json['childrenCount'] as num?)?.toInt(),
      );
}

class ResourceSourceLinkItem {
  const ResourceSourceLinkItem({
    required this.id,
    required this.resourceId,
    required this.source,
    required this.sourceKey,
  });

  final int id;
  final int resourceId;
  final int source;
  final String sourceKey;

  String get sourceName => switch (source) {
        1 => 'PathMark',
        2 => 'Steam',
        3 => 'DLsite',
        4 => 'ExHentai',
        _ => 'Source #$source',
      };

  static ResourceSourceLinkItem fromJson(Map<String, dynamic> json) =>
      ResourceSourceLinkItem(
        id: (json['id'] as num?)?.toInt() ?? 0,
        resourceId: (json['resourceId'] as num?)?.toInt() ?? 0,
        source: (json['source'] as num?)?.toInt() ?? 0,
        sourceKey: json['sourceKey'] as String? ?? '',
      );
}

class PropertyOptionItem {
  const PropertyOptionItem({
    required this.value,
    required this.label,
    this.group,
    this.color,
  });

  final String value;
  final String label;
  final String? group;
  final String? color;
}

class PropertyDefinition {
  const PropertyDefinition({
    required this.pool,
    required this.id,
    required this.name,
    required this.type,
    this.options = const [],
    this.order = 0,
  });

  final int pool;
  final int id;
  final String name;
  final int type;
  final List<PropertyOptionItem> options;
  final int order;

  bool get isChoiceLike =>
      type == PropertyType.singleChoice ||
      type == PropertyType.multipleChoice ||
      type == PropertyType.tags;

  static PropertyDefinition fromJson(Map<String, dynamic> json) {
    final options = <PropertyOptionItem>[];
    final opts = json['options'];
    if (opts is Map<String, dynamic>) {
      final choices = opts['choices'];
      if (choices is List) {
        for (final c in choices.whereType<Map<String, dynamic>>()) {
          final v = c['value']?.toString();
          final l = c['label']?.toString();
          if (v != null && l != null && l.isNotEmpty) {
            options.add(
              PropertyOptionItem(
                value: v,
                label: l,
                color: c['color'] as String?,
              ),
            );
          }
        }
      }
      final tags = opts['tags'];
      if (tags is List) {
        for (final t in tags.whereType<Map<String, dynamic>>()) {
          final v = t['value']?.toString();
          final name = t['name']?.toString();
          final group = t['group']?.toString();
          if (v != null && name != null && name.isNotEmpty) {
            options.add(
              PropertyOptionItem(
                value: v,
                label: group != null && group.isNotEmpty
                    ? '$group:$name'
                    : name,
                group: group,
              ),
            );
          }
        }
      }
    }

    return PropertyDefinition(
      pool: (json['pool'] as num?)?.toInt() ?? PropertyPool.custom,
      id: (json['id'] as num).toInt(),
      name: json['name'] as String? ?? '',
      type: (json['type'] as num?)?.toInt() ?? PropertyType.singleLineText,
      options: options,
      order: (json['order'] as num?)?.toInt() ?? 0,
    );
  }
}

class PlaylistItemModel {
  const PlaylistItemModel({
    required this.type,
    this.resourceId,
    this.file,
    this.startTime,
    this.endTime,
  });

  final int type;
  final int? resourceId;
  final String? file;
  final String? startTime;
  final String? endTime;

  bool matchesResource(int id) =>
      resourceId == id && (file == null || file!.isEmpty);

  Map<String, dynamic> toJson() => {
    'type': type,
    if (resourceId != null) 'resourceId': resourceId,
    if (file != null) 'file': file,
    if (startTime != null) 'startTime': startTime,
    if (endTime != null) 'endTime': endTime,
  };

  static PlaylistItemModel fromJson(Map<String, dynamic> json) =>
      PlaylistItemModel(
        type: (json['type'] as num?)?.toInt() ?? 1,
        resourceId: (json['resourceId'] as num?)?.toInt(),
        file: json['file'] as String?,
        startTime: json['startTime'] as String?,
        endTime: json['endTime'] as String?,
      );
}

class PlaylistSummary {
  const PlaylistSummary({
    required this.id,
    required this.name,
    this.items = const [],
    this.order = 0,
  });

  final int id;
  final String name;
  final List<PlaylistItemModel> items;
  final int order;

  bool containsResource(int resourceId) =>
      items.any((item) => item.matchesResource(resourceId));

  static PlaylistSummary fromJson(Map<String, dynamic> json) => PlaylistSummary(
        id: (json['id'] as num).toInt(),
        name: json['name'] as String? ?? '',
        items: (json['items'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(PlaylistItemModel.fromJson)
            .toList(),
        order: (json['order'] as num?)?.toInt() ?? 0,
      );
}

class BatchPlayPlaylistEntry {
  const BatchPlayPlaylistEntry({required this.path, this.resourceId});

  final String path;
  final int? resourceId;

  String get fileName {
    final segments = path.split(RegExp(r'[/\\]'));
    return segments.isNotEmpty ? segments.last : path;
  }

  static BatchPlayPlaylistEntry fromJson(Map<String, dynamic> json) =>
      BatchPlayPlaylistEntry(
        path: json['path'] as String? ?? '',
        resourceId: (json['resourceId'] as num?)?.toInt(),
      );
}

class BatchPlayPlaylistSnapshot {
  const BatchPlayPlaylistSnapshot({
    required this.name,
    this.entries = const [],
  });

  final String name;
  final List<BatchPlayPlaylistEntry> entries;

  static BatchPlayPlaylistSnapshot? fromJson(Map<String, dynamic>? json) {
    if (json == null) return null;
    return BatchPlayPlaylistSnapshot(
      name: json['name'] as String? ?? '',
      entries: (json['entries'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(BatchPlayPlaylistEntry.fromJson)
          .toList(),
    );
  }
}

class CollectionProgressModel {
  const CollectionProgressModel({
    required this.total,
    required this.owned,
    required this.acquiring,
    required this.ignored,
  });

  final int total;
  final int owned;
  final int acquiring;
  final int ignored;

  double get ratio => total == 0 ? 1.0 : (owned / total).clamp(0.0, 1.0);

  static CollectionProgressModel fromJson(Map<String, dynamic> json) =>
      CollectionProgressModel(
        total: (json['total'] as num?)?.toInt() ?? 0,
        owned: (json['owned'] as num?)?.toInt() ?? 0,
        acquiring: (json['acquiring'] as num?)?.toInt() ?? 0,
        ignored: (json['ignored'] as num?)?.toInt() ?? 0,
      );
}

class ResourceCollectionItem {
  const ResourceCollectionItem({
    required this.id,
    required this.name,
    this.description,
    this.color,
    this.coverPath,
    this.hasRule = false,
    this.progress,
  });

  final int id;
  final String name;
  final String? description;
  final String? color;
  final String? coverPath;
  final bool hasRule;
  final CollectionProgressModel? progress;

  static ResourceCollectionItem fromJson(Map<String, dynamic> json) =>
      ResourceCollectionItem(
        id: (json['id'] as num).toInt(),
        name: json['name'] as String? ?? '',
        description: json['description'] as String?,
        color: json['color'] as String?,
        coverPath: json['coverPath'] as String?,
        hasRule: json['hasRule'] as bool? ?? false,
        progress: json['progress'] is Map<String, dynamic>
            ? CollectionProgressModel.fromJson(
                json['progress'] as Map<String, dynamic>,
              )
            : null,
      );
}

class CollectionMemberPageModel {
  const CollectionMemberPageModel({
    required this.resourceIds,
    required this.totalCount,
    required this.pageIndex,
    required this.pageSize,
  });

  final List<int> resourceIds;
  final int totalCount;
  final int pageIndex;
  final int pageSize;

  static CollectionMemberPageModel fromJson(Map<String, dynamic> json) =>
      CollectionMemberPageModel(
        resourceIds: (json['resourceIds'] as List<dynamic>? ?? const [])
            .whereType<num>()
            .map((n) => n.toInt())
            .toList(),
        totalCount: (json['totalCount'] as num?)?.toInt() ?? 0,
        pageIndex: (json['pageIndex'] as num?)?.toInt() ?? 1,
        pageSize: (json['pageSize'] as num?)?.toInt() ?? 60,
      );
}

class AppNotificationItem {
  const AppNotificationItem({
    required this.id,
    required this.source,
    required this.title,
    this.body,
    this.severity = 0,
    this.createdAt,
    this.readAt,
  });

  final int id;
  final String source;
  final String title;
  final String? body;
  final int severity;
  final DateTime? createdAt;
  final DateTime? readAt;

  bool get isUnread => readAt == null;

  static AppNotificationItem fromJson(Map<String, dynamic> json) =>
      AppNotificationItem(
        id: (json['id'] as num).toInt(),
        source: json['source'] as String? ?? '',
        title: json['title'] as String? ?? '',
        body: json['body'] as String?,
        severity: (json['severity'] as num?)?.toInt() ?? 0,
        createdAt: ServerInfo.parseServerTime(json['createdAt'] as String?),
        readAt: ServerInfo.parseServerTime(json['readAt'] as String?),
      );
}

class PropertyTranslationItem {
  const PropertyTranslationItem({
    required this.propertyKey,
    required this.originalText,
    required this.translatedText,
    required this.propertyId,
    required this.propertyPool,
    this.propertyName,
  });

  final String propertyKey;
  final String originalText;
  final String translatedText;
  final int propertyId;
  final int propertyPool;
  final String? propertyName;

  static PropertyTranslationItem fromJson(Map<String, dynamic> json) =>
      PropertyTranslationItem(
        propertyKey: json['propertyKey'] as String? ?? '',
        originalText: json['originalText'] as String? ?? '',
        translatedText: json['translatedText'] as String? ?? '',
        propertyId: (json['propertyId'] as num?)?.toInt() ?? 0,
        propertyPool: (json['propertyPool'] as num?)?.toInt() ?? 0,
        propertyName: json['propertyName'] as String?,
      );
}

/// A device the server has let in.
class RemoteDevice {
  const RemoteDevice({
    required this.id,
    required this.name,
    required this.platform,
    this.createdAt,
    this.lastSeenAt,
    this.approvedByDeviceId,
  });

  final String id;
  final String name;
  final int platform;
  final DateTime? createdAt;
  final DateTime? lastSeenAt;
  final String? approvedByDeviceId;

  static RemoteDevice? fromJson(Map<String, dynamic> json) {
    final id = json['id'] as String?;

    if (id == null || id.isEmpty) {
      return null;
    }

    return RemoteDevice(
      id: id,
      name: json['name'] as String? ?? id,
      platform: (json['platform'] as num?)?.toInt() ?? 0,
      createdAt: ServerInfo.parseServerTime(json['createdAt'] as String?),
      lastSeenAt: ServerInfo.parseServerTime(json['lastSeenAt'] as String?),
      approvedByDeviceId: json['approvedByDeviceId'] as String?,
    );
  }
}

/// A device asking to be let in.
class PendingPairingRequest {
  const PendingPairingRequest({
    required this.id,
    required this.deviceName,
    required this.platform,
    this.remoteAddress,
    this.requestedAt,
    this.expiresAt,
  });

  final String id;
  final String deviceName;
  final int platform;
  final String? remoteAddress;
  final DateTime? requestedAt;
  final DateTime? expiresAt;

  static PendingPairingRequest? fromJson(Map<String, dynamic> json) {
    final id = json['id'] as String?;

    if (id == null || id.isEmpty) {
      return null;
    }

    return PendingPairingRequest(
      id: id,
      deviceName: json['deviceName'] as String? ?? '',
      platform: (json['platform'] as num?)?.toInt() ?? 0,
      remoteAddress: json['remoteAddress'] as String?,
      requestedAt: ServerInfo.parseServerTime(json['requestedAt'] as String?),
      expiresAt: ServerInfo.parseServerTime(json['expiresAt'] as String?),
    );
  }
}

// -----------------------------------------------------------------------------
// Phase 4: Remote Acquisition, Download Center, Archive Upload & Offline Cache
// -----------------------------------------------------------------------------

class RemoteAcquisitionTask {
  const RemoteAcquisitionTask({
    required this.id,
    this.title,
    this.resourceName,
    this.stage = '',
    this.status = 0,
    this.waitReason,
    this.waitPromptJson,
    this.error,
    this.leadValue,
    this.targetDirectory,
    this.isFinished = false,
    this.createdAt,
    this.updatedAt,
  });

  final int id;
  final String? title;
  final String? resourceName;
  final String stage;
  final int status;
  final int? waitReason;
  final String? waitPromptJson;
  final String? error;
  final String? leadValue;
  final String? targetDirectory;
  final bool isFinished;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  String get displayTitle =>
      (title != null && title!.trim().isNotEmpty)
          ? title!.trim()
          : (resourceName != null && resourceName!.trim().isNotEmpty)
              ? resourceName!.trim()
              : (leadValue != null && leadValue!.trim().isNotEmpty)
                  ? leadValue!.trim()
                  : 'Task #$id';

  bool get needsUserInput =>
      !isFinished &&
      (stage == 'attention' ||
          waitReason != null ||
          (waitPromptJson != null && waitPromptJson!.isNotEmpty));

  static RemoteAcquisitionTask fromJson(Map<String, dynamic> json) =>
      RemoteAcquisitionTask(
        id: (json['id'] as num?)?.toInt() ?? 0,
        title: json['title'] as String?,
        resourceName: json['resourceName'] as String?,
        stage: json['stage'] as String? ?? '',
        status: (json['status'] as num?)?.toInt() ?? 0,
        waitReason: (json['waitReason'] as num?)?.toInt(),
        waitPromptJson: json['waitPromptJson'] as String?,
        error: json['error'] as String?,
        leadValue: json['leadValue'] as String?,
        targetDirectory: json['targetDirectory'] as String?,
        isFinished: json['isFinished'] as bool? ?? false,
        createdAt: ServerInfo.parseServerTime(json['createdAt'] as String?),
        updatedAt: ServerInfo.parseServerTime(json['updatedAt'] as String?),
      );
}

class RemoteDownloadTask {
  const RemoteDownloadTask({
    required this.id,
    required this.name,
    this.status = '',
    this.progress = 0,
    this.speedBytesPerSec,
    this.totalBytes,
    this.downloadedBytes,
    this.error,
    this.outputDirectory,
  });

  final String id;
  final String name;
  final String status;
  final double progress;
  final int? speedBytesPerSec;
  final int? totalBytes;
  final int? downloadedBytes;
  final String? error;
  final String? outputDirectory;

  static RemoteDownloadTask fromJson(Map<String, dynamic> json) {
    final rawStatus = json['status'];
    final statusStr = rawStatus is String
        ? rawStatus
        : rawStatus is num
            ? '$rawStatus'
            : (json['state']?.toString() ?? '');
    final rawProgress = (json['progress'] as num?)?.toDouble() ?? 0;
    final normalizedProgress =
        rawProgress > 1.0 ? (rawProgress / 100.0).clamp(0.0, 1.0) : rawProgress.clamp(0.0, 1.0);
    return RemoteDownloadTask(
      id: json['id']?.toString() ?? '',
      name: (json['name'] as String?) ??
          (json['displayName'] as String?) ??
          (json['url'] as String?) ??
          json['id']?.toString() ??
          'Download',
      status: statusStr,
      progress: normalizedProgress,
      speedBytesPerSec: (json['downloadSpeed'] as num?)?.toInt() ??
          (json['speed'] as num?)?.toInt(),
      totalBytes: (json['totalLength'] as num?)?.toInt() ??
          (json['totalBytes'] as num?)?.toInt(),
      downloadedBytes: (json['completedLength'] as num?)?.toInt() ??
          (json['downloadedBytes'] as num?)?.toInt(),
      error: (json['error'] as String?) ?? (json['message'] as String?),
      outputDirectory: json['outputDirectory'] as String? ??
          json['downloadPath'] as String?,
    );
  }
}

class ArchiveUploadResult {
  const ArchiveUploadResult({
    required this.resourceId,
    required this.savedPath,
    this.mediaLibraryId,
  });

  final int resourceId;
  final String savedPath;
  final int? mediaLibraryId;

  static ArchiveUploadResult fromJson(Map<String, dynamic> json) =>
      ArchiveUploadResult(
        resourceId: (json['resourceId'] as num?)?.toInt() ?? 0,
        savedPath: json['savedPath'] as String? ?? '',
        mediaLibraryId: (json['mediaLibraryId'] as num?)?.toInt(),
      );
}

class OfflineCatalogMeta {
  const OfflineCatalogMeta({
    required this.serverId,
    required this.serverName,
    required this.itemCount,
    required this.syncedAt,
  });

  final String serverId;
  final String serverName;
  final int itemCount;
  final DateTime syncedAt;
}

// -----------------------------------------------------------------------------
// P2 (C3): Preference Engine View Models
// -----------------------------------------------------------------------------

class PreferenceProfileItem {
  const PreferenceProfileItem({
    required this.id,
    required this.name,
    this.enabled = true,
    this.positiveSampleCount = 0,
    this.negativeSampleCount = 0,
  });

  final int id;
  final String name;
  final bool enabled;
  final int positiveSampleCount;
  final int negativeSampleCount;

  static PreferenceProfileItem fromJson(Map<String, dynamic> json) =>
      PreferenceProfileItem(
        id: (json['id'] as num?)?.toInt() ?? 0,
        name: json['name'] as String? ?? '',
        enabled: json['enabled'] as bool? ?? true,
        positiveSampleCount:
            (json['positiveSampleCount'] as num?)?.toInt() ?? 0,
        negativeSampleCount:
            (json['negativeSampleCount'] as num?)?.toInt() ?? 0,
      );
}

class ResourcePreferenceDiagnosis {
  const ResourcePreferenceDiagnosis({
    required this.profileId,
    required this.profileName,
    required this.score,
    required this.tier,
    this.feedbackVerdict,
    this.reasons = const [],
  });

  final int profileId;
  final String profileName;
  final double score;
  final int tier;
  final int? feedbackVerdict;
  final List<String> reasons;

  int get scorePercent =>
      (score <= 1.0 ? score * 100.0 : score).round().clamp(0, 100);

  static ResourcePreferenceDiagnosis fromJson(Map<String, dynamic> json) {
    final rawReasons = json['reasons'];
    final reasons = <String>[];
    if (rawReasons is List) {
      for (final item in rawReasons) {
        if (item is Map) {
          final label =
              item['label']?.toString() ??
              item['description']?.toString() ??
              item['feature']?.toString() ??
              item['text']?.toString();
          if (label != null && label.trim().isNotEmpty) {
            reasons.add(label.trim());
          }
        } else if (item is String && item.trim().isNotEmpty) {
          reasons.add(item.trim());
        }
      }
    }
    return ResourcePreferenceDiagnosis(
      profileId: (json['profileId'] as num?)?.toInt() ?? 0,
      profileName: json['profileName'] as String? ?? '',
      score: (json['score'] as num?)?.toDouble() ?? 0.0,
      tier: (json['tier'] as num?)?.toInt() ?? 0,
      feedbackVerdict: (json['feedbackVerdict'] as num?)?.toInt(),
      reasons: reasons,
    );
  }
}

class SimilarResourceItem {
  const SimilarResourceItem({
    required this.resourceId,
    required this.similarity,
    this.preferenceScore,
    this.preferenceTier,
    this.relationHint = '',
  });

  final int resourceId;
  final double similarity;
  final double? preferenceScore;
  final int? preferenceTier;
  final String relationHint;

  static SimilarResourceItem fromJson(Map<String, dynamic> json) =>
      SimilarResourceItem(
        resourceId: (json['resourceId'] as num?)?.toInt() ?? 0,
        similarity: (json['similarity'] as num?)?.toDouble() ?? 0.0,
        preferenceScore: (json['preferenceScore'] as num?)?.toDouble(),
        preferenceTier: (json['preferenceTier'] as num?)?.toInt(),
        relationHint: json['relationHint'] as String? ?? '',
      );
}

class PathMarkSyncStatusModel {
  const PathMarkSyncStatusModel({
    this.pendingCount = 0,
    this.syncingCount = 0,
    this.failedCount = 0,
  });

  final int pendingCount;
  final int syncingCount;
  final int failedCount;

  bool get isBusy => pendingCount > 0 || syncingCount > 0 || failedCount > 0;

  static PathMarkSyncStatusModel fromJson(Map<String, dynamic> json) =>
      PathMarkSyncStatusModel(
        pendingCount: (json['pendingCount'] as num?)?.toInt() ?? 0,
        syncingCount: (json['syncingCount'] as num?)?.toInt() ?? 0,
        failedCount: (json['failedCount'] as num?)?.toInt() ?? 0,
      );
}

class AppStorageCategoryModel {
  const AppStorageCategoryModel({
    required this.id,
    required this.bytes,
    required this.fileCount,
    this.path,
    this.partial = false,
  });

  final String id;
  final int bytes;
  final int fileCount;
  final String? path;
  final bool partial;

  static AppStorageCategoryModel fromJson(Map<String, dynamic> json) =>
      AppStorageCategoryModel(
        id: json['id'] as String? ?? '',
        bytes: (json['bytes'] as num?)?.toInt() ?? 0,
        fileCount: (json['fileCount'] as num?)?.toInt() ?? 0,
        path: json['path'] as String?,
        partial: json['partial'] as bool? ?? false,
      );
}

class AppStorageUsageModel {
  const AppStorageUsageModel({
    required this.rootPath,
    required this.totalBytes,
    required this.fileCount,
    this.scannedAt,
    this.fromCache = false,
    this.partial = false,
    this.categories = const [],
  });

  final String rootPath;
  final int totalBytes;
  final int fileCount;
  final DateTime? scannedAt;
  final bool fromCache;
  final bool partial;
  final List<AppStorageCategoryModel> categories;

  static AppStorageUsageModel fromJson(Map<String, dynamic> json) =>
      AppStorageUsageModel(
        rootPath: json['rootPath'] as String? ?? '',
        totalBytes: (json['totalBytes'] as num?)?.toInt() ?? 0,
        fileCount: (json['fileCount'] as num?)?.toInt() ?? 0,
        scannedAt: ServerInfo.parseServerTime(json['scannedAt'] as String?),
        fromCache: json['fromCache'] as bool? ?? false,
        partial: json['partial'] as bool? ?? false,
        categories: (json['categories'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(AppStorageCategoryModel.fromJson)
            .toList(),
      );
}
