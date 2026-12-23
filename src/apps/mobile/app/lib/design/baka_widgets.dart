import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import 'baka_tokens.dart';

/// 20-point stepped pixel-cut corner clip matching `--bk-pixel-cut` in
/// `src/web/src/components/bakaui-next/tokens.css`.
class BakaPixelCutClipper extends CustomClipper<Path> {
  const BakaPixelCutClipper({this.step = 2.0});

  /// Size of each pixel step (`--bk-px`, 2px by default).
  final double step;

  @override
  Path getClip(Size size) {
    final w = size.width;
    final h = size.height;
    final s = step;
    final s2 = s * 2;
    return Path()
      ..moveTo(s2, 0)
      ..lineTo(w - s2, 0)
      ..lineTo(w - s2, s)
      ..lineTo(w - s, s)
      ..lineTo(w - s, s2)
      ..lineTo(w, s2)
      ..lineTo(w, h - s2)
      ..lineTo(w - s, h - s2)
      ..lineTo(w - s, h - s)
      ..lineTo(w - s2, h - s)
      ..lineTo(w - s2, h)
      ..lineTo(s2, h)
      ..lineTo(s2, h - s)
      ..lineTo(s, h - s)
      ..lineTo(s, h - s2)
      ..lineTo(0, h - s2)
      ..lineTo(0, s2)
      ..lineTo(s, s2)
      ..lineTo(s, s)
      ..lineTo(s2, s)
      ..close();
  }

  @override
  bool shouldReclip(covariant BakaPixelCutClipper oldClipper) =>
      oldClipper.step != step;
}

enum BakaButtonIntent { primary, secondary, ghost, danger }

enum BakaButtonSize { sm, md, lg }

/// BakaUI Next button.
///
/// [BakaButtonIntent.primary] renders the signature Arcade `#BAF600` fill,
/// `#141707` ink, 20-point pixel-cut silhouette, and 3px `#84AC11` bottom bevel.
class BakaButton extends StatefulWidget {
  const BakaButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.intent = BakaButtonIntent.primary,
    this.size = BakaButtonSize.md,
    this.icon,
    this.loading = false,
    this.expanded = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final BakaButtonIntent intent;
  final BakaButtonSize size;
  final IconData? icon;
  final bool loading;
  final bool expanded;

  @override
  State<BakaButton> createState() => _BakaButtonState();
}

class _BakaButtonState extends State<BakaButton> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final enabled = widget.onPressed != null && !widget.loading;
    final minHeight = switch (widget.size) {
      BakaButtonSize.sm => 36.0,
      BakaButtonSize.md => 44.0,
      BakaButtonSize.lg => 48.0,
    };
    final hPad = switch (widget.size) {
      BakaButtonSize.sm => 12.0,
      BakaButtonSize.md => 16.0,
      BakaButtonSize.lg => 20.0,
    };
    final fontSize = switch (widget.size) {
      BakaButtonSize.sm => 13.0,
      BakaButtonSize.md => 14.0,
      BakaButtonSize.lg => 15.0,
    };

    final (bg, fg, borderColor) = switch (widget.intent) {
      BakaButtonIntent.primary => (t.primaryCtaBg, t.primaryCtaInk, null),
      BakaButtonIntent.secondary => (t.surface, t.ink, t.line),
      BakaButtonIntent.ghost => (Colors.transparent, t.text, null),
      BakaButtonIntent.danger => (t.dangerCtaBg, t.dangerCtaInk, null),
    };

    final content = Row(
      mainAxisSize: widget.expanded ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (widget.loading) ...[
          SizedBox(
            width: 15,
            height: 15,
            child: CircularProgressIndicator(
              strokeWidth: 2,
              valueColor: AlwaysStoppedAnimation<Color>(fg),
            ),
          ),
          const SizedBox(width: 8),
        ] else if (widget.icon != null) ...[
          Icon(widget.icon, size: fontSize + 2, color: fg),
          const SizedBox(width: 7),
        ],
        Flexible(
          child: Text(
            widget.label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: fg,
              fontSize: fontSize,
              fontWeight: widget.intent == BakaButtonIntent.primary
                  ? FontWeight.w700
                  : FontWeight.w600,
              letterSpacing: -0.1,
            ),
          ),
        ),
      ],
    );

    if (widget.intent == BakaButtonIntent.primary) {
      return Opacity(
        opacity: enabled ? 1.0 : 0.45,
        child: GestureDetector(
          onTapDown: enabled ? (_) => setState(() => _pressed = true) : null,
          onTapUp: enabled ? (_) => setState(() => _pressed = false) : null,
          onTapCancel: enabled ? () => setState(() => _pressed = false) : null,
          onTap: enabled ? widget.onPressed : null,
          child: Semantics(
            button: true,
            enabled: enabled,
            label: widget.label,
            child: AnimatedSlide(
              offset: _pressed ? const Offset(0, 0.04) : Offset.zero,
              duration: BakaTokens.motion(context),
              child: ClipPath(
                clipper: const BakaPixelCutClipper(step: 2),
                child: Container(
                  constraints: BoxConstraints(
                    minHeight: minHeight,
                    minWidth: widget.expanded ? double.infinity : 0,
                  ),
                  decoration: BoxDecoration(
                    color: bg,
                    border: Border(
                      bottom: BorderSide(
                        color: t.primaryCtaBevel,
                        width: _pressed ? 1 : 3,
                      ),
                    ),
                  ),
                  padding: EdgeInsets.symmetric(horizontal: hPad, vertical: 8),
                  alignment: Alignment.center,
                  child: content,
                ),
              ),
            ),
          ),
        ),
      );
    }

    return Opacity(
      opacity: enabled ? 1.0 : 0.45,
      child: Material(
        color: bg,
        borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: enabled ? widget.onPressed : null,
          splashColor: t.tint.withValues(alpha: 0.4),
          child: Container(
            constraints: BoxConstraints(
              minHeight: minHeight,
              minWidth: widget.expanded ? double.infinity : 0,
            ),
            decoration: borderColor != null
                ? BoxDecoration(
                    border: Border.all(color: borderColor),
                    borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                  )
                : null,
            padding: EdgeInsets.symmetric(horizontal: hPad, vertical: 8),
            alignment: Alignment.center,
            child: content,
          ),
        ),
      ),
    );
  }
}

/// Neutral bordered card/panel surface matching BakaUI Next `--bk-surface`.
class BakaSurface extends StatelessWidget {
  const BakaSurface({
    super.key,
    required this.child,
    this.padding,
    this.raised = false,
    this.selected = false,
    this.radius = BakaTokens.radiusLg,
    this.onTap,
    this.borderColor,
  });

  final Widget child;
  final EdgeInsetsGeometry? padding;
  final bool raised;
  final bool selected;
  final double radius;
  final VoidCallback? onTap;
  final Color? borderColor;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final bg = selected ? t.selected : (raised ? t.raised : t.surface);
    final border = borderColor ?? (selected ? t.accent : t.line);

    final inner = Container(
      padding: padding,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: border),
      ),
      child: child,
    );

    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(radius),
      clipBehavior: Clip.antiAlias,
      child: onTap != null ? InkWell(onTap: onTap, child: inner) : inner,
    );
  }
}

/// Pill chip for saved searches, filter facets, and tags.
class BakaChip extends StatelessWidget {
  const BakaChip({
    super.key,
    required this.label,
    this.selected = false,
    this.onTap,
    this.onDelete,
    this.dotColor,
    this.icon,
    this.count,
  });

  final String label;
  final bool selected;
  final VoidCallback? onTap;
  final VoidCallback? onDelete;
  final Color? dotColor;
  final IconData? icon;
  final int? count;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final bg = selected ? t.selected : t.surface;
    final border = selected ? t.accent : t.line;
    final fg = selected ? t.ink : t.text;

    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 34),
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
            border: Border.all(color: border),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (dotColor != null) ...[
                Container(
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(
                    color: dotColor,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
                const SizedBox(width: 6),
              ] else if (icon != null) ...[
                Icon(icon, size: 14, color: selected ? t.accent : t.muted),
                const SizedBox(width: 5),
              ],
              Text(
                label,
                style: TextStyle(
                  color: fg,
                  fontSize: 12.5,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                ),
              ),
              if (count != null) ...[
                const SizedBox(width: 5),
                Text(
                  '$count',
                  style: TextStyle(
                    color: t.muted,
                    fontSize: 11.5,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
              ],
              if (onDelete != null) ...[
                const SizedBox(width: 4),
                GestureDetector(
                  onTap: onDelete,
                  child: Icon(Icons.close, size: 14, color: t.muted),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Segmented tab control matching BakaUI Next workspace controls.
class BakaSegmentedControl<T> extends StatelessWidget {
  const BakaSegmentedControl({
    super.key,
    required this.segments,
    required this.value,
    required this.onChanged,
  });

  final List<(T value, String label)> segments;
  final T value;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: t.surface,
        borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
        border: Border.all(color: t.line),
      ),
      child: Row(
        children: [
          for (final (item, label) in segments)
            Expanded(
              child: GestureDetector(
                onTap: () => onChanged(item),
                child: AnimatedContainer(
                  duration: BakaTokens.motion(context),
                  padding: const EdgeInsets.symmetric(
                    vertical: 8,
                    horizontal: 6,
                  ),
                  decoration: BoxDecoration(
                    color: item == value ? t.selected : Colors.transparent,
                    borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                    border: Border.all(
                      color: item == value
                          ? t.accent.withValues(alpha: 0.7)
                          : Colors.transparent,
                    ),
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: item == value ? t.ink : t.muted,
                      fontSize: 13,
                      fontWeight: item == value
                          ? FontWeight.w700
                          : FontWeight.w500,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Crisp 3px reading/watching progress bar (`--bk-accent` over `--bk-track`).
class BakaProgressBar extends StatelessWidget {
  const BakaProgressBar({
    super.key,
    required this.value,
    this.height = 3.5,
    this.color,
  });

  /// Fraction in `[0.0, 1.0]`.
  final double value;
  final double height;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final clamped = value.clamp(0.0, 1.0);
    return ClipRRect(
      borderRadius: BorderRadius.circular(height),
      child: Container(
        height: height,
        width: double.infinity,
        color: t.track.withValues(alpha: 0.4),
        alignment: Alignment.centerLeft,
        child: FractionallySizedBox(
          widthFactor: clamped,
          child: Container(color: color ?? t.accent),
        ),
      ),
    );
  }
}

/// Section heading with optional count pill and trailing action.
class BakaSectionHeader extends StatelessWidget {
  const BakaSectionHeader({
    super.key,
    required this.title,
    this.count,
    this.actionLabel,
    this.onAction,
  });

  final String title;
  final int? count;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return Row(
      children: [
        Expanded(
          child: Row(
            children: [
              Flexible(
                child: Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    letterSpacing: -0.1,
                  ),
                ),
              ),
              if (count != null) ...[
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 7,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: t.raised,
                    borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                    border: Border.all(color: t.line),
                  ),
                  child: Text(
                    '$count',
                    style: TextStyle(
                      color: t.muted,
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      fontFeatures: BakaTokens.tabularFigures,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        if (actionLabel != null && onAction != null)
          TextButton(
            onPressed: onAction,
            style: TextButton.styleFrom(
              foregroundColor: t.violet,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              minimumSize: const Size(0, 32),
            ),
            child: Text(
              actionLabel!,
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
            ),
          ),
      ],
    );
  }
}

/// Renders the exact 021-A Bakabase SVG wordmark, auto-switching for dark/light.
class BakaBrandWordmark extends StatelessWidget {
  const BakaBrandWordmark({super.key, this.height = 24});

  final double height;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final asset = t.isDark
        ? 'assets/brand/wordmark.svg'
        : 'assets/brand/wordmark-light.svg';
    return SvgPicture.asset(
      asset,
      height: height,
      fit: BoxFit.contain,
      semanticsLabel: 'Bakabase',
    );
  }
}

/// Renders the 021-A Bakabase `stack.svg` pixel B-D-pad brand mark.
class BakaBrandMark extends StatelessWidget {
  const BakaBrandMark({super.key, this.size = 32});

  final double size;

  @override
  Widget build(BuildContext context) {
    return SvgPicture.asset(
      'assets/brand/stack.svg',
      width: size,
      height: size,
      fit: BoxFit.contain,
      semanticsLabel: 'Bakabase',
    );
  }
}

/// Renders one of the official 24x24 BakaUI Next pixel icons (`assets/brand/pixel/{name}.svg`).
class BakaPixelIcon extends StatelessWidget {
  const BakaPixelIcon(
    this.name, {
    super.key,
    this.size = 22,
    this.dimmed = false,
  });

  final String name;
  final double size;
  final bool dimmed;

  @override
  Widget build(BuildContext context) {
    return Opacity(
      opacity: dimmed ? 0.55 : 1.0,
      child: SvgPicture.asset(
        'assets/brand/pixel/$name.svg',
        width: size,
        height: size,
        fit: BoxFit.contain,
      ),
    );
  }
}

/// 13px violet pixel-plus emblem used in BakaUI Next modal headers.
class BakaPixelPlusMark extends StatelessWidget {
  const BakaPixelPlusMark({super.key, this.size = 13});

  final double size;

  @override
  Widget build(BuildContext context) {
    final color = BakaTokens.of(context).violet;
    return CustomPaint(
      size: Size.square(size),
      painter: _PixelPlusPainter(color),
    );
  }
}

class _PixelPlusPainter extends CustomPainter {
  const _PixelPlusPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = color;
    final u = size.width / 5;
    // Center vertical + horizontal bars of a crisp 5x5 pixel plus.
    canvas.drawRect(Rect.fromLTWH(u * 2, 0, u, size.height), paint);
    canvas.drawRect(Rect.fromLTWH(0, u * 2, size.width, u), paint);
  }

  @override
  bool shouldRepaint(covariant _PixelPlusPainter oldDelegate) =>
      oldDelegate.color != color;
}

/// Minimal geometric pixel Lil' Baka mascot for empty states and onboarding.
class LilBakaMascot extends StatelessWidget {
  const LilBakaMascot({super.key, this.size = 64});

  final double size;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return CustomPaint(
      size: Size.square(size),
      painter: _LilBakaPainter(
        outline: const Color(0xFF070709),
        lime: t.primaryCtaBg,
        violet: t.violet,
        eye: Colors.white,
        blush: t.danger,
      ),
    );
  }
}

class _LilBakaPainter extends CustomPainter {
  const _LilBakaPainter({
    required this.outline,
    required this.lime,
    required this.violet,
    required this.eye,
    required this.blush,
  });

  final Color outline;
  final Color lime;
  final Color violet;
  final Color eye;
  final Color blush;

  @override
  void paint(Canvas canvas, Size size) {
    final u = size.width / 16;
    void px(int x, int y, int w, int h, Color c) {
      canvas.drawRect(
        Rect.fromLTWH(x * u, y * u, w * u, h * u),
        Paint()..color = c,
      );
    }

    // Little pixel ears / antenna
    px(4, 1, 2, 2, outline);
    px(10, 1, 2, 2, outline);
    px(4, 2, 2, 1, violet);
    px(10, 2, 2, 1, violet);

    // Body silhouette (pixel handheld buddy)
    px(3, 3, 10, 11, outline);
    px(2, 4, 12, 9, outline);
    px(4, 4, 8, 9, lime);
    px(3, 5, 10, 7, lime);

    // Visor screen
    px(4, 5, 8, 5, outline);
    px(5, 6, 6, 3, violet);

    // Happy pixel eyes
    px(6, 7, 1, 2, eye);
    px(9, 7, 1, 2, eye);

    // Mini D-pad / smile
    px(7, 11, 2, 1, outline);
    // Feet
    px(4, 14, 3, 1, outline);
    px(9, 14, 3, 1, outline);
  }

  @override
  bool shouldRepaint(covariant _LilBakaPainter oldDelegate) => false;
}

/// Standardized empty / error / offline state with Lil' Baka mascot.
class BakaEmptyState extends StatelessWidget {
  const BakaEmptyState({
    super.key,
    required this.title,
    this.subtitle,
    this.actionLabel,
    this.onAction,
    this.secondaryLabel,
    this.onSecondary,
    this.icon,
  });

  final String title;
  final String? subtitle;
  final String? actionLabel;
  final VoidCallback? onAction;
  final String? secondaryLabel;
  final VoidCallback? onSecondary;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 32),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 340),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null)
                Container(
                  width: 56,
                  height: 56,
                  decoration: BoxDecoration(
                    color: t.tint,
                    borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
                    border: Border.all(color: t.line),
                  ),
                  child: Icon(icon, color: t.violet, size: 28),
                )
              else
                const LilBakaMascot(size: 64),
              const SizedBox(height: 16),
              Text(
                title,
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: t.ink,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (subtitle != null && subtitle!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  subtitle!,
                  textAlign: TextAlign.center,
                  style: TextStyle(color: t.muted, fontSize: 13.5, height: 1.4),
                ),
              ],
              if (actionLabel != null && onAction != null) ...[
                const SizedBox(height: 18),
                BakaButton(label: actionLabel!, onPressed: onAction),
              ],
              if (secondaryLabel != null && onSecondary != null) ...[
                const SizedBox(height: 8),
                BakaButton(
                  label: secondaryLabel!,
                  onPressed: onSecondary,
                  intent: BakaButtonIntent.ghost,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Shows a BakaUI Next bottom sheet with handle bar, optional title, and safe padding.
Future<T?> showBakaSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  String? title,
  Widget? trailing,
  bool isScrollControlled = true,
}) {
  final t = BakaTokens.of(context);
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: isScrollControlled,
    backgroundColor: t.surface,
    barrierColor: Colors.black.withValues(alpha: 0.62),
    shape: RoundedRectangleBorder(
      borderRadius: const BorderRadius.vertical(
        top: Radius.circular(BakaTokens.radiusLg),
      ),
      side: BorderSide(color: t.line),
    ),
    builder: (sheetContext) {
      final bottomInset = MediaQuery.viewInsetsOf(sheetContext).bottom;
      return SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.only(bottom: bottomInset),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 10),
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: t.line,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              if (title != null) ...[
                Padding(
                  padding: const EdgeInsets.fromLTRB(18, 12, 12, 8),
                  child: Row(
                    children: [
                      const BakaPixelPlusMark(size: 13),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          title,
                          style: TextStyle(
                            color: t.ink,
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      ?trailing,
                    ],
                  ),
                ),
                Divider(height: 1, color: t.line),
              ],
              Flexible(child: builder(sheetContext)),
            ],
          ),
        ),
      );
    },
  );
}

/// Shows a BakaUI Next dialog featuring the signature 13px violet pixel-plus header.
Future<T?> showBakaModal<T>({
  required BuildContext context,
  required String title,
  required Widget content,
  List<Widget>? actions,
}) {
  final t = BakaTokens.of(context);
  return showDialog<T>(
    context: context,
    barrierColor: Colors.black.withValues(alpha: 0.65),
    builder: (dialogContext) => AlertDialog(
      backgroundColor: t.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
        side: BorderSide(color: t.line),
      ),
      titlePadding: const EdgeInsets.fromLTRB(20, 18, 20, 10),
      contentPadding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
      actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      title: Row(
        children: [
          const BakaPixelPlusMark(size: 13),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              title,
              style: TextStyle(
                color: t.ink,
                fontSize: 16,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
      content: content,
      actions: actions,
    ),
  );
}
