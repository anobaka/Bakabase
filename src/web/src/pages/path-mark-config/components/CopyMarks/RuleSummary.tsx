import type { Rule } from "./model";
import type { BakabaseAbstractionsModelsDomainExtensionGroup as Group } from "@/sdk/Api";

import { useTranslation } from "react-i18next";

import { parseMarkConfig } from "../MarkConfigModal/utils";
import { asQuickMatch } from "../MarkConfigModal/guided";
import { describeRule } from "../MarkConfigModal/components/GuidedPreview/describe";
import MarkDescription from "../MarkDescription";

import {
  PathMarkType,
  PathMarkValueBasePath,
  PropertyValueType,
  PathMatchMode,
} from "@/sdk/constants";

export default function RuleSummary({
  rule,
  path,
  groups,
}: {
  rule: Rule;
  path: string;
  groups: Group[];
}) {
  const { t } = useTranslation();
  const cfg = parseMarkConfig(rule.configJson, rule.type);
  const quick = asQuickMatch(cfg, rule.type);
  const fallback = <MarkDescription mark={rule} />;

  if (!quick || cfg.unreadable) return fallback;
  if (rule.type === PathMarkType.Resource) {
    if (!Array.isArray(cfg.extensionGroupIds) || !Array.isArray(cfg.extensions)) return fallback;

    return <span>{describeRule(path, rule.type, cfg, groups, t)}</span>;
  }
  const scope =
    quick.level === "all"
      ? t("pathMarkCopy.scope.all")
      : quick.level === 0
        ? t("pathMarkCopy.scope.current")
        : t("pathMarkCopy.scope.level", { level: quick.level });

  if (
    rule.type === PathMarkType.MediaLibrary &&
    cfg.mediaLibraryValueType === PropertyValueType.Fixed
  )
    return <span>{scope}</span>;
  if (rule.type === PathMarkType.Property) {
    if (cfg.valueType === PropertyValueType.Fixed && typeof cfg.fixedValue === "string") {
      return <span>{t("pathMarkCopy.fixed", { scope, value: cfg.fixedValue })}</span>;
    }
    if (
      cfg.valueType === PropertyValueType.Dynamic &&
      cfg.valueMatchMode === PathMatchMode.Layer &&
      ((cfg.valueBasePath === PathMarkValueBasePath.ResourcePath &&
        [0, -1].includes(cfg.valueLayer ?? 1)) ||
        (cfg.valueBasePath === PathMarkValueBasePath.MarkPath && (cfg.valueLayer ?? 0) > 0))
    ) {
      return (
        <span>
          {t("pathMarkCopy.dynamic", {
            scope,
            summary: describeRule(path, rule.type, cfg, groups, t),
          })}
        </span>
      );
    }
  }

  return fallback;
}
