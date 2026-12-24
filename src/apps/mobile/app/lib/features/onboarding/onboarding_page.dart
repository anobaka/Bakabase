import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Non-blocking first-launch welcome screen styled in BakaUI Next 021-A with
/// dual First-Class Peer entry points: Connect PC/NAS OR Manage local files.
class OnboardingPage extends StatelessWidget {
  const OnboardingPage({
    super.key,
    required this.onConnect,
    required this.onManageLocal,
    required this.onSkip,
  });

  final VoidCallback onConnect;
  final VoidCallback onManageLocal;
  final VoidCallback onSkip;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                minHeight: (constraints.maxHeight - 40).clamp(0, double.infinity),
              ),
              child: IntrinsicHeight(
                child: Column(
                  children: [
                    const SizedBox(height: 12),
                    const BakaBrandWordmark(height: 26),
                    const Spacer(),
                    const SizedBox(height: 16),
                    Container(
                      width: 112,
                      height: 112,
                      decoration: BoxDecoration(
                        color: t.surface,
                        borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
                        border: Border.all(color: t.line),
                      ),
                      alignment: Alignment.center,
                      child: const LilBakaMascot(size: 76),
                    ),
                    const SizedBox(height: 24),
                    Text(
                      l10n.onboardingHeadline,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: t.ink,
                        fontSize: 24,
                        fontWeight: FontWeight.w800,
                        letterSpacing: -0.4,
                      ),
                    ),
                    const SizedBox(height: 12),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 340),
                      child: Text(
                        l10n.onboardingSubtitle,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: t.muted,
                          fontSize: 14.5,
                          height: 1.5,
                        ),
                      ),
                    ),
                    const Spacer(),
                    const SizedBox(height: 20),
                    BakaButton(
                      label: l10n.onboardingConnectCta,
                      icon: LucideIcons.qrCode,
                      size: BakaButtonSize.lg,
                      expanded: true,
                      onPressed: onConnect,
                    ),
                    const SizedBox(height: 10),
                    BakaButton(
                      label: l10n.onboardingManageLocalCta,
                      icon: LucideIcons.smartphone,
                      intent: BakaButtonIntent.secondary,
                      size: BakaButtonSize.md,
                      expanded: true,
                      onPressed: onManageLocal,
                    ),
                    const SizedBox(height: 8),
                    BakaButton(
                      label: l10n.onboardingExploreLater,
                      intent: BakaButtonIntent.ghost,
                      size: BakaButtonSize.sm,
                      expanded: true,
                      onPressed: onSkip,
                    ),
                    const SizedBox(height: 6),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
