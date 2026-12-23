import 'dart:io';
import 'dart:ui' as ui;

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../local/local_media_inspector.dart';
import 'baka_tokens.dart';
import 'baka_widgets.dart';

/// Unified image descriptor bridging remote HTTP thumbnails, local plain files,
/// and local `.zip`/`.cbz` archive entries without leaking source details to UI.
@immutable
sealed class BakaImageRef {
  const BakaImageRef();

  ImageProvider toImageProvider();
}

class BakaNetworkImageRef extends BakaImageRef {
  const BakaNetworkImageRef(this.url, {this.cacheKey, this.headers});

  final String url;
  final String? cacheKey;
  final Map<String, String>? headers;

  @override
  ImageProvider toImageProvider() => CachedNetworkImageProvider(
    url,
    cacheKey: cacheKey,
    headers: headers,
  );
}

class BakaLocalFileImageRef extends BakaImageRef {
  const BakaLocalFileImageRef(this.filePath);

  final String filePath;

  @override
  ImageProvider toImageProvider() => FileImage(File(filePath));
}

class BakaLocalArchiveImageRef extends BakaImageRef {
  const BakaLocalArchiveImageRef(this.archivePath, this.entryPath);

  final String archivePath;
  final String entryPath;

  @override
  ImageProvider toImageProvider() =>
      LocalZipImageProvider(archivePath: archivePath, entryPath: entryPath);
}

/// Pure-Dart [ImageProvider] that reads a single entry from a local `.zip`/`.cbz`
/// directly into Flutter's decoded image cache without extracting to temp disk.
@immutable
class LocalZipImageProvider extends ImageProvider<LocalZipImageProvider> {
  const LocalZipImageProvider({
    required this.archivePath,
    required this.entryPath,
  });

  final String archivePath;
  final String entryPath;

  @override
  Future<LocalZipImageProvider> obtainKey(ImageConfiguration configuration) =>
      SynchronousFuture<LocalZipImageProvider>(this);

  @override
  ImageStreamCompleter loadImage(
    LocalZipImageProvider key,
    ImageDecoderCallback decode,
  ) {
    return MultiFrameImageStreamCompleter(
      codec: _loadAsync(key, decode),
      scale: 1.0,
      debugLabel: '$archivePath!$entryPath',
    );
  }

  Future<ui.Codec> _loadAsync(
    LocalZipImageProvider key,
    ImageDecoderCallback decode,
  ) async {
    final bytes = await compute(
      _readEntryWorker,
      (key.archivePath, key.entryPath),
    );
    if (bytes == null || bytes.isEmpty) {
      throw StateError(
        'Could not decode archive image: ${key.archivePath}!${key.entryPath}',
      );
    }
    final buffer = await ui.ImmutableBuffer.fromUint8List(bytes);
    return decode(buffer);
  }

  static Uint8List? _readEntryWorker((String, String) args) =>
      LocalMediaInspector.readZipEntryBytes(args.$1, args.$2);

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is LocalZipImageProvider &&
          archivePath == other.archivePath &&
          entryPath == other.entryPath;

  @override
  int get hashCode => Object.hash(archivePath, entryPath);
}

/// Displays any [BakaImageRef] (remote signed URL, local file, or local `.cbz`
/// entry) with consistent BakaUI Next placeholder & error treatment.
class BakaMediaImage extends StatelessWidget {
  const BakaMediaImage({
    super.key,
    required this.image,
    this.fit = BoxFit.cover,
    this.width,
    this.height,
    this.placeholder,
    this.errorWidget,
    this.onDecoded,
  });

  final BakaImageRef? image;
  final BoxFit fit;
  final double? width;
  final double? height;
  final Widget? placeholder;
  final Widget? errorWidget;
  final VoidCallback? onDecoded;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final ref = image;

    if (ref == null) {
      return errorWidget ??
          Container(
            width: width,
            height: height,
            color: t.raised,
            alignment: Alignment.center,
            child: const LilBakaMascot(size: 38),
          );
    }

    if (ref is BakaNetworkImageRef) {
      return CachedNetworkImage(
        imageUrl: ref.url,
        cacheKey: ref.cacheKey,
        httpHeaders: ref.headers,
        fit: fit,
        width: width,
        height: height,
        imageBuilder: onDecoded == null
            ? null
            : (context, provider) {
                onDecoded?.call();
                return Image(
                  image: provider,
                  fit: fit,
                  width: width,
                  height: height,
                );
              },
        placeholder: (context, _) =>
            placeholder ?? Container(width: width, height: height, color: t.raised),
        errorWidget: (context, _, _) =>
            errorWidget ??
            Container(
              width: width,
              height: height,
              color: t.raised,
              alignment: Alignment.center,
              child: Icon(LucideIcons.imageOff, color: t.muted, size: 22),
            ),
      );
    }

    return Image(
      image: ref.toImageProvider(),
      fit: fit,
      width: width,
      height: height,
      frameBuilder: (context, child, frame, wasSynchronouslyLoaded) {
        if (wasSynchronouslyLoaded || frame != null) {
          onDecoded?.call();
          return child;
        }
        return placeholder ??
            Container(width: width, height: height, color: t.raised);
      },
      errorBuilder: (context, _, _) =>
          errorWidget ??
          Container(
            width: width,
            height: height,
            color: t.raised,
            alignment: Alignment.center,
            child: Icon(LucideIcons.imageOff, color: t.muted, size: 22),
          ),
    );
  }
}
