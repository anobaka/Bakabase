import { forwardRef } from "react";
import { useTranslation } from "react-i18next";
import { LuSparkles } from "react-icons/lu";

import { Chip } from "@/components/bakaui";
import { PreferenceTier } from "@/sdk/constants";

export type PreferenceBadgeMode = "tier" | "precise";
export type PreferenceChipColor = "secondary" | "primary" | "success" | "default" | "danger";

export const getPreferenceTierLabelKey = (
  tier: PreferenceTier | null | undefined,
  dismissed?: boolean,
): string | null => {
  if (dismissed) return "preference.tier.dismissed";
  switch (tier) {
    case PreferenceTier.StronglyRecommended:
      return "preference.tier.stronglyRecommended";
    case PreferenceTier.Recommended:
      return "preference.tier.recommended";
    case PreferenceTier.Maybe:
      return "preference.tier.maybe";
    case PreferenceTier.Low:
      return "preference.tier.low";
    default:
      return null;
  }
};

export const getPreferenceChipColor = (
  tier: PreferenceTier | null | undefined,
  dismissed?: boolean,
): PreferenceChipColor => {
  if (dismissed) return "danger";
  switch (tier) {
    case PreferenceTier.StronglyRecommended:
      return "secondary";
    case PreferenceTier.Recommended:
      return "primary";
    case PreferenceTier.Maybe:
      return "success";
    default:
      return "default";
  }
};

interface Props {
  tier?: PreferenceTier | null;
  score?: number | null;
  dismissed?: boolean;
  /**
   * "tier" (default): pure non-anxious discrete labels ("强烈推荐" / "推荐" / "可能喜欢") without percentages.
   * "precise": appends the percentage ("强烈推荐 · 94%") for triage & comparison views.
   */
  mode?: PreferenceBadgeMode;
  /** When false (default in browsing mode), Low-tier items render no badge so covers stay clean. */
  showLow?: boolean;
  showIcon?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
  size?: "sm" | "md" | "lg";
}

export const PreferenceBadge = forwardRef<HTMLDivElement, Props>(
  (
    {
      tier,
      score,
      dismissed = false,
      mode = "tier",
      showLow = false,
      showIcon = true,
      onClick,
      className,
      size = "sm",
    },
    ref,
  ) => {
    const { t } = useTranslation();

    if (!dismissed && (tier == null || (tier === PreferenceTier.Low && !showLow && mode === "tier"))) {
      return null;
    }

    const labelKey = getPreferenceTierLabelKey(tier, dismissed);
    if (!labelKey) return null;

    const tierLabel = t<string>(labelKey);
    const displayLabel =
      mode === "precise" && score != null && !dismissed
        ? `${tierLabel} · ${Math.round(score)}%`
        : tierLabel;

    return (
      <Chip
        ref={ref}
        className={`${onClick ? "cursor-pointer" : ""} ${className ?? ""}`.trim()}
        color={getPreferenceChipColor(tier, dismissed)}
        radius="sm"
        size={size}
        variant="flat"
        onClick={onClick}
      >
        <div className="flex items-center gap-1">
          {showIcon && !dismissed && tier === PreferenceTier.StronglyRecommended && <LuSparkles />}
          <span>{displayLabel}</span>
        </div>
      </Chip>
    );
  },
);

PreferenceBadge.displayName = "PreferenceBadge";

export default PreferenceBadge;
