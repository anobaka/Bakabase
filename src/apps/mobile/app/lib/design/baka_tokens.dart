import 'package:flutter/material.dart';

/// BakaUI Next (`021-A · 原色掌机 / Arcade`) semantic design tokens.
///
/// Mirrors `src/web/src/components/bakaui-next/tokens.css` exactly so the
/// mobile app feels like the same product family as Bakabase Web/Desktop.
@immutable
class BakaTokens extends ThemeExtension<BakaTokens> {
  const BakaTokens({
    required this.brightness,
    required this.bg,
    required this.surface,
    required this.raised,
    required this.ink,
    required this.text,
    required this.muted,
    required this.line,
    required this.tint,
    required this.violet,
    required this.accent,
    required this.selected,
    required this.danger,
    required this.success,
    required this.warning,
    required this.focus,
    required this.track,
    required this.primaryCtaBg,
    required this.primaryCtaInk,
    required this.primaryCtaBevel,
    required this.dangerCtaBg,
    required this.dangerCtaInk,
  });

  final Brightness brightness;
  final Color bg;
  final Color surface;
  final Color raised;
  final Color ink;
  final Color text;
  final Color muted;
  final Color line;
  final Color tint;
  final Color violet;
  final Color accent;
  final Color selected;
  final Color danger;
  final Color success;
  final Color warning;
  final Color focus;
  final Color track;

  // Primary & danger CTA fills stay invariant across light & dark themes.
  final Color primaryCtaBg;
  final Color primaryCtaInk;
  final Color primaryCtaBevel;
  final Color dangerCtaBg;
  final Color dangerCtaInk;

  bool get isDark => brightness == Brightness.dark;

  // Exact BakaUI Next radii: 5 / 8 / 12.
  static const double radiusSm = 5;
  static const double radiusMd = 8;
  static const double radiusLg = 12;

  static const Duration motionDuration = Duration(milliseconds: 140);

  static Duration motion(BuildContext context) =>
      MediaQuery.disableAnimationsOf(context) ? Duration.zero : motionDuration;

  static const List<FontFeature> tabularFigures = [
    FontFeature.tabularFigures(),
  ];

  static const BakaTokens dark = BakaTokens(
    brightness: Brightness.dark,
    bg: Color(0xFF0F0D1B),
    surface: Color(0xFF161425),
    raised: Color(0xFF211E33),
    ink: Color(0xFFF8F7FF),
    text: Color(0xFFCFCCE0),
    muted: Color(0xFFABA6C2),
    line: Color(0xFF38354F),
    tint: Color(0xFF2E2647),
    violet: Color(0xFFBC9BFF),
    accent: Color(0xFFBAF600),
    selected: Color(0xFF28351C),
    danger: Color(0xFFFF8FA6),
    success: Color(0xFF58E4BD),
    warning: Color(0xFFFFCF66),
    focus: Color(0xFFC99BFF),
    track: Color(0xFF57526B),
    primaryCtaBg: Color(0xFFBAF600),
    primaryCtaInk: Color(0xFF141707),
    primaryCtaBevel: Color(0xFF84AC11),
    dangerCtaBg: Color(0xFFBB183D),
    dangerCtaInk: Color(0xFFFFFFFF),
  );

  static const BakaTokens light = BakaTokens(
    brightness: Brightness.light,
    bg: Color(0xFFF3F3FA),
    surface: Color(0xFFFFFFFF),
    raised: Color(0xFFEFEDFA),
    ink: Color(0xFF1B1932),
    text: Color(0xFF423E5A),
    muted: Color(0xFF6A6480),
    line: Color(0xFFD9D6EB),
    tint: Color(0xFFEFE5FF),
    violet: Color(0xFF6B25BE),
    accent: Color(0xFF631DB2),
    selected: Color(0xFFEDE3FF),
    danger: Color(0xFFB11844),
    success: Color(0xFF006347),
    warning: Color(0xFF905600),
    focus: Color(0xFF6C21CA),
    track: Color(0xFF827D99),
    primaryCtaBg: Color(0xFFBAF600),
    primaryCtaInk: Color(0xFF141707),
    primaryCtaBevel: Color(0xFF84AC11),
    dangerCtaBg: Color(0xFFBB183D),
    dangerCtaInk: Color(0xFFFFFFFF),
  );

  static BakaTokens of(BuildContext context) {
    final ext = Theme.of(context).extension<BakaTokens>();
    if (ext != null) return ext;
    return Theme.of(context).brightness == Brightness.dark ? dark : light;
  }

  @override
  BakaTokens copyWith({
    Brightness? brightness,
    Color? bg,
    Color? surface,
    Color? raised,
    Color? ink,
    Color? text,
    Color? muted,
    Color? line,
    Color? tint,
    Color? violet,
    Color? accent,
    Color? selected,
    Color? danger,
    Color? success,
    Color? warning,
    Color? focus,
    Color? track,
    Color? primaryCtaBg,
    Color? primaryCtaInk,
    Color? primaryCtaBevel,
    Color? dangerCtaBg,
    Color? dangerCtaInk,
  }) {
    return BakaTokens(
      brightness: brightness ?? this.brightness,
      bg: bg ?? this.bg,
      surface: surface ?? this.surface,
      raised: raised ?? this.raised,
      ink: ink ?? this.ink,
      text: text ?? this.text,
      muted: muted ?? this.muted,
      line: line ?? this.line,
      tint: tint ?? this.tint,
      violet: violet ?? this.violet,
      accent: accent ?? this.accent,
      selected: selected ?? this.selected,
      danger: danger ?? this.danger,
      success: success ?? this.success,
      warning: warning ?? this.warning,
      focus: focus ?? this.focus,
      track: track ?? this.track,
      primaryCtaBg: primaryCtaBg ?? this.primaryCtaBg,
      primaryCtaInk: primaryCtaInk ?? this.primaryCtaInk,
      primaryCtaBevel: primaryCtaBevel ?? this.primaryCtaBevel,
      dangerCtaBg: dangerCtaBg ?? this.dangerCtaBg,
      dangerCtaInk: dangerCtaInk ?? this.dangerCtaInk,
    );
  }

  @override
  BakaTokens lerp(ThemeExtension<BakaTokens>? other, double t) {
    if (other is! BakaTokens) return this;
    return BakaTokens(
      brightness: t < 0.5 ? brightness : other.brightness,
      bg: Color.lerp(bg, other.bg, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      raised: Color.lerp(raised, other.raised, t)!,
      ink: Color.lerp(ink, other.ink, t)!,
      text: Color.lerp(text, other.text, t)!,
      muted: Color.lerp(muted, other.muted, t)!,
      line: Color.lerp(line, other.line, t)!,
      tint: Color.lerp(tint, other.tint, t)!,
      violet: Color.lerp(violet, other.violet, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      selected: Color.lerp(selected, other.selected, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      success: Color.lerp(success, other.success, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      focus: Color.lerp(focus, other.focus, t)!,
      track: Color.lerp(track, other.track, t)!,
      primaryCtaBg: Color.lerp(primaryCtaBg, other.primaryCtaBg, t)!,
      primaryCtaInk: Color.lerp(primaryCtaInk, other.primaryCtaInk, t)!,
      primaryCtaBevel: Color.lerp(primaryCtaBevel, other.primaryCtaBevel, t)!,
      dangerCtaBg: Color.lerp(dangerCtaBg, other.dangerCtaBg, t)!,
      dangerCtaInk: Color.lerp(dangerCtaInk, other.dangerCtaInk, t)!,
    );
  }
}

/// Builds dark and light [ThemeData] backed by [BakaTokens].
abstract final class BakaTheme {
  static ThemeData dark() => _build(BakaTokens.dark);
  static ThemeData light() => _build(BakaTokens.light);

  static ThemeData _build(BakaTokens t) {
    final scheme = ColorScheme(
      brightness: t.brightness,
      primary: t.accent,
      onPrimary: t.isDark ? t.primaryCtaInk : Colors.white,
      primaryContainer: t.selected,
      onPrimaryContainer: t.ink,
      secondary: t.violet,
      onSecondary: t.isDark ? const Color(0xFF140E26) : Colors.white,
      secondaryContainer: t.tint,
      onSecondaryContainer: t.ink,
      tertiary: t.success,
      onTertiary: t.isDark ? const Color(0xFF071F19) : Colors.white,
      error: t.danger,
      onError: t.isDark ? const Color(0xFF2B0711) : Colors.white,
      surface: t.surface,
      onSurface: t.ink,
      surfaceContainerLowest: t.bg,
      surfaceContainerLow: t.surface,
      surfaceContainer: t.surface,
      surfaceContainerHigh: t.raised,
      surfaceContainerHighest: t.raised,
      onSurfaceVariant: t.muted,
      outline: t.line,
      outlineVariant: t.line.withValues(alpha: 0.6),
      shadow: Colors.black,
      scrim: Colors.black54,
      inverseSurface: t.ink,
      onInverseSurface: t.bg,
      inversePrimary: t.violet,
    );

    final baseText = ThemeData(brightness: t.brightness).textTheme.apply(
          bodyColor: t.text,
          displayColor: t.ink,
        );

    return ThemeData(
      useMaterial3: true,
      brightness: t.brightness,
      colorScheme: scheme,
      scaffoldBackgroundColor: t.bg,
      canvasColor: t.bg,
      cardColor: t.surface,
      dividerColor: t.line,
      extensions: [t],
      textTheme: baseText.copyWith(
        headlineSmall: baseText.headlineSmall?.copyWith(
          color: t.ink,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.3,
        ),
        titleLarge: baseText.titleLarge?.copyWith(
          color: t.ink,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.2,
        ),
        titleMedium: baseText.titleMedium?.copyWith(
          color: t.ink,
          fontWeight: FontWeight.w600,
        ),
        titleSmall: baseText.titleSmall?.copyWith(
          color: t.ink,
          fontWeight: FontWeight.w600,
        ),
        bodyLarge: baseText.bodyLarge?.copyWith(color: t.text),
        bodyMedium: baseText.bodyMedium?.copyWith(color: t.text),
        bodySmall: baseText.bodySmall?.copyWith(color: t.muted),
        labelLarge: baseText.labelLarge?.copyWith(
          color: t.ink,
          fontWeight: FontWeight.w600,
        ),
        labelMedium: baseText.labelMedium?.copyWith(color: t.muted),
        labelSmall: baseText.labelSmall?.copyWith(color: t.muted),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: t.bg,
        foregroundColor: t.ink,
        elevation: 0,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: TextStyle(
          color: t.ink,
          fontSize: 17,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.2,
        ),
        iconTheme: IconThemeData(color: t.ink, size: 22),
      ),
      dividerTheme: DividerThemeData(color: t.line, thickness: 1, space: 1),
      cardTheme: CardThemeData(
        color: t.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
          side: BorderSide(color: t.line),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: t.surface,
        hintStyle: TextStyle(color: t.muted),
        labelStyle: TextStyle(color: t.muted),
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
          borderSide: BorderSide(color: t.line),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
          borderSide: BorderSide(color: t.line),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
          borderSide: BorderSide(color: t.focus, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
          borderSide: BorderSide(color: t.danger),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: t.surface,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(BakaTokens.radiusLg),
          ),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: t.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
          side: BorderSide(color: t.line),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: t.raised,
        contentTextStyle: TextStyle(color: t.ink, fontSize: 13.5),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
          side: BorderSide(color: t.line),
        ),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) {
            return t.isDark ? t.primaryCtaInk : Colors.white;
          }
          return t.muted;
        }),
        trackColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) {
            return t.accent;
          }
          return t.raised;
        }),
        trackOutlineColor: WidgetStateProperty.all(t.line),
      ),
      sliderTheme: SliderThemeData(
        activeTrackColor: t.accent,
        inactiveTrackColor: t.track.withValues(alpha: 0.4),
        thumbColor: t.accent,
        overlayColor: t.accent.withValues(alpha: 0.16),
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(
        color: t.accent,
        linearTrackColor: t.track.withValues(alpha: 0.35),
      ),
    );
  }
}

/// Parses a `#RRGGBB` or `#RGB` hex color string from server entities
/// (SavedSearch, MediaLibrary, Collection). Returns null when absent/invalid.
Color? parseHexColor(String? raw) {
  if (raw == null || raw.isEmpty) return null;
  var hex = raw.trim();
  if (hex.startsWith('#')) hex = hex.substring(1);
  if (hex.length == 3) {
    hex = hex.split('').map((c) => '$c$c').join();
  }
  if (hex.length == 6) {
    final value = int.tryParse('FF$hex', radix: 16);
    if (value != null) return Color(value);
  }
  if (hex.length == 8) {
    final value = int.tryParse(hex, radix: 16);
    if (value != null) return Color(value);
  }
  return null;
}
