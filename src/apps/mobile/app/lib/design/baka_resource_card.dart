import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import 'baka_media_image.dart';
import 'baka_tokens.dart';
import 'baka_widgets.dart';

/// Grid density presets for [BakaResourceCard].
enum ResourceGridDensity {
  /// 3 columns on standard phones (compact cover + 1-line title).
  compact,

  /// 2 columns on standard phones (balanced cover + 2-line title + meta).
  standard,

  /// Wide list/comfortable card layout (large cover + richer metadata).
  comfortable,
}

/// BakaUI Next Resource Card (`021-A`), modeled on
/// `src/web/src/components/bakaui-next/media/ResourceCard.tsx`.
///
/// Always pass a stable [coverCacheKey] (the unsigned thumbnail URL) so
/// per-second HMAC `bkbt=` query tokens never bust `CachedNetworkImage`.
class BakaResourceCard extends StatelessWidget {
  const BakaResourceCard({
    super.key,
    required this.title,
    this.subtitle,
    this.coverImage,
    this.coverUrl,
    this.coverCacheKey,
    this.httpHeaders,
    this.rating,
    this.isLiked = false,
    this.likeCount = 0,
    this.pinned = false,
    this.isPlayed = false,
    this.progressFraction,
    this.progressLabel,
    this.badgeText,
    this.density = ResourceGridDensity.standard,
    this.selected = false,
    required this.onTap,
    this.onLongPress,
    this.onToggleLike,
  });

  final String title;
  final String? subtitle;
  final BakaImageRef? coverImage;
  final String? coverUrl;
  final String? coverCacheKey;
  final Map<String, String>? httpHeaders;
  final double? rating;
  final bool isLiked;
  final int likeCount;
  final bool pinned;
  final bool isPlayed;
  final double? progressFraction;
  final String? progressLabel;
  final String? badgeText;
  final ResourceGridDensity density;
  final bool selected;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;
  final VoidCallback? onToggleLike;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final isCompact = density == ResourceGridDensity.compact;

    return Material(
      color: t.surface,
      borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        onLongPress: onLongPress,
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
            border: Border.all(
              color: selected ? t.accent : t.line,
              width: selected ? 2 : 1,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    _buildCover(t),
                    // Subtle bottom scrim so progress & badges stay legible.
                    Positioned(
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: 36,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            colors: [
                              Colors.transparent,
                              Colors.black.withValues(alpha: 0.65),
                            ],
                          ),
                        ),
                      ),
                    ),
                    // Top-left: pinned + custom badge
                    if (pinned || badgeText != null)
                      Positioned(
                        top: 6,
                        left: 6,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (pinned)
                              _OverlayPill(
                                color: t.accent,
                                fg: t.isDark ? t.primaryCtaInk : Colors.white,
                                child: const Icon(LucideIcons.pin, size: 11),
                              ),
                            if (pinned && badgeText != null)
                              const SizedBox(width: 4),
                            if (badgeText != null)
                              _OverlayPill(
                                color: Colors.black.withValues(alpha: 0.7),
                                fg: Colors.white,
                                child: Text(
                                  badgeText!,
                                  style: const TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    // Top-right: rating pill
                    if (rating != null && rating! > 0)
                      Positioned(
                        top: 6,
                        right: 6,
                        child: _OverlayPill(
                          color: Colors.black.withValues(alpha: 0.72),
                          fg: t.warning,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(
                                Icons.star_rounded,
                                size: 12,
                                color: Color(0xFFFFCF66),
                              ),
                              const SizedBox(width: 2),
                              Text(
                                rating!.toStringAsFixed(
                                  rating! % 1 == 0 ? 0 : 1,
                                ),
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                  fontFeatures: BakaTokens.tabularFigures,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    // Bottom-right: quick like button
                    if (onToggleLike != null)
                      Positioned(
                        right: 4,
                        bottom: (progressFraction != null ? 7 : 4),
                        child: GestureDetector(
                          onTap: onToggleLike,
                          behavior: HitTestBehavior.opaque,
                          child: Container(
                            padding: const EdgeInsets.all(5),
                            decoration: BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.62),
                              borderRadius: BorderRadius.circular(
                                BakaTokens.radiusSm,
                              ),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  isLiked
                                      ? Icons.favorite_rounded
                                      : Icons.favorite_border_rounded,
                                  size: 14,
                                  color: isLiked
                                      ? const Color(0xFFFF5C8A)
                                      : Colors.white70,
                                ),
                                if (likeCount > 1 && !isCompact) ...[
                                  const SizedBox(width: 3),
                                  Text(
                                    '$likeCount',
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 10,
                                      fontWeight: FontWeight.w700,
                                      fontFeatures: BakaTokens.tabularFigures,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                    // Bottom-left: progress text label
                    if (progressLabel != null && !isCompact)
                      Positioned(
                        left: 6,
                        bottom: (progressFraction != null ? 8 : 6),
                        child: Text(
                          progressLabel!,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 10,
                            fontWeight: FontWeight.w700,
                            fontFeatures: BakaTokens.tabularFigures,
                          ),
                        ),
                      ),
                    // Bottom edge: reading/watching progress bar
                    if (progressFraction != null && progressFraction! > 0)
                      Positioned(
                        left: 0,
                        right: 0,
                        bottom: 0,
                        child: BakaProgressBar(
                          value: progressFraction!,
                          height: 3.5,
                        ),
                      ),
                    if (selected)
                      Positioned.fill(
                        child: ColoredBox(
                          color: t.accent.withValues(alpha: 0.18),
                          child: Align(
                            alignment: Alignment.topLeft,
                            child: Padding(
                              padding: const EdgeInsets.all(6),
                              child: Container(
                                width: 22,
                                height: 22,
                                decoration: BoxDecoration(
                                  color: t.accent,
                                  shape: BoxShape.circle,
                                ),
                                child: Icon(
                                  LucideIcons.check,
                                  size: 14,
                                  color: t.isDark
                                      ? t.primaryCtaInk
                                      : Colors.white,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: EdgeInsets.fromLTRB(
                  isCompact ? 7 : 9,
                  isCompact ? 6 : 8,
                  isCompact ? 7 : 9,
                  isCompact ? 7 : 9,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: isCompact ? 1 : 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: t.ink,
                        fontSize: isCompact ? 12 : 13,
                        fontWeight: FontWeight.w600,
                        height: 1.25,
                      ),
                    ),
                    if (!isCompact &&
                        subtitle != null &&
                        subtitle!.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Row(
                        children: [
                          if (isPlayed) ...[
                            Icon(
                              LucideIcons.check,
                              size: 11,
                              color: t.success,
                            ),
                            const SizedBox(width: 3),
                          ],
                          Expanded(
                            child: Text(
                              subtitle!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(color: t.muted, fontSize: 11),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildCover(BakaTokens t) {
    final effective = coverImage ??
        ((coverUrl != null && coverUrl!.isNotEmpty)
            ? BakaNetworkImageRef(
                coverUrl!,
                cacheKey: coverCacheKey,
                headers: httpHeaders,
              )
            : null);
    return BakaMediaImage(image: effective, fit: BoxFit.cover);
  }
}

class _OverlayPill extends StatelessWidget {
  const _OverlayPill({
    required this.color,
    required this.fg,
    required this.child,
  });

  final Color color;
  final Color fg;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2.5),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
      ),
      child: IconTheme(
        data: IconThemeData(color: fg, size: 12),
        child: child,
      ),
    );
  }
}
