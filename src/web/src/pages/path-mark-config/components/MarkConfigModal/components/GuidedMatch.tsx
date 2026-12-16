import type { MarkConfig, QuickMatch } from "../types";

import { useTranslation } from "react-i18next";

import { applyQuickMatch, asQuickMatch, quickNeedsText } from "../guided";

import GuidedSection from "./GuidedSection";
import MatchModeSelector from "./MatchModeSelector";

import { Button, Input } from "@/components/bakaui";
import { PathFilterFsType, PathMarkApplyScope, PathMarkType, PathMatchMode } from "@/sdk/constants";

type Props = {
  markType: PathMarkType;
  config: MarkConfig;
  updateConfig: (updates: Partial<MarkConfig>) => void;
};
const nameModes = ["any", "equals", "contains", "excludes", "starts", "ends", "digits"] as const;
const levels = [0, 1, 2, 3, "all"] as const;

export default function GuidedMatch({ config, updateConfig, markType }: Props) {
  const { t } = useTranslation();
  const quick = asQuickMatch(config, markType);
  const values = markType !== PathMarkType.Resource;
  const file = markType === PathMarkType.Resource && config.fsTypeFilter === PathFilterFsType.File;
  const all =
    markType !== PathMarkType.Resource
      ? "allResources"
      : file
        ? "allFiles"
        : config.fsTypeFilter === PathFilterFsType.Directory
          ? "allFolders"
          : "allEntries";
  const apply = (next: QuickMatch) => updateConfig(applyQuickMatch(config, next, markType));
  const summary =
    config.matchMode === PathMatchMode.Regex
      ? t("pathMarkGuide.regexSummary", { pattern: config.regex })
      : t("pathMarkGuide.layerSummary", { level: config.layer });

  return (
    <GuidedSection
      advanced={
        <MatchModeSelector
          config={config}
          markType={markType}
          t={t}
          updateConfig={(patch) => updateConfig({ ...patch, quick: undefined })}
        />
      }
      custom={!quick}
      summary={
        summary +
        " · " +
        t(
          config.applyScope === PathMarkApplyScope.MatchedAndSubdirectories
            ? "pathMarkConfig.label.matchedAndSubdirectories"
            : "pathMarkConfig.label.matchedOnly",
        )
      }
      title={t("pathMarkGuide.where")}
      onReplace={() => apply({ level: 1, nameMode: "any", text: "" })}
    >
      {quick && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {values && (
              <Button
                aria-pressed={!!quick.includeChildren}
                color={quick.includeChildren ? "primary" : "default"}
                size="sm"
                variant="flat"
                onPress={() =>
                  apply({ level: 0, includeChildren: true, nameMode: "any", text: "" })
                }
              >
                {t("pathMarkGuide.includeRoot")}
              </Button>
            )}
            {levels.map((level) => (
              <Button
                key={level}
                aria-pressed={!quick.includeChildren && quick.level === level}
                color={!quick.includeChildren && quick.level === level ? "primary" : "default"}
                size="sm"
                variant="flat"
                onPress={() =>
                  apply(
                    level === 0
                      ? { level, nameMode: "any", text: "" }
                      : { ...quick, level, includeChildren: false },
                  )
                }
              >
                {t(
                  level === "all"
                    ? "pathMarkGuide." + all
                    : level === 0
                      ? "pathMarkGuide.self"
                      : level === 1
                        ? "pathMarkGuide.next"
                        : "pathMarkGuide.level",
                  { level },
                )}
              </Button>
            ))}
          </div>
          <p className="text-xs leading-5 text-default-500">
            {quick.includeChildren
              ? t("pathMarkGuide.rootHint")
              : quick.level === "all"
                ? t(file ? "pathMarkGuide.everyFile" : "pathMarkGuide.everyChild")
                : quick.level === 0
                  ? t("pathMarkGuide.onlySelf")
                  : t("pathMarkGuide.exactLevel", { level: quick.level })}
          </p>
          {quick.level !== 0 && (
            <>
              <h3 className="mt-2 border-t border-divider pt-3 text-sm font-semibold">
                {t("pathMarkGuide.name")}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {nameModes.map((nameMode) => (
                  <Button
                    key={nameMode}
                    aria-pressed={quick.nameMode === nameMode}
                    color={quick.nameMode === nameMode ? "primary" : "default"}
                    size="sm"
                    variant="flat"
                    onPress={() => apply({ ...quick, nameMode })}
                  >
                    {t("pathMarkGuide.name." + nameMode)}
                  </Button>
                ))}
              </div>
              {quickNeedsText(quick) && (
                <Input
                  autoComplete="off"
                  label={t<string>("pathMarkGuide.keyword")}
                  size="sm"
                  value={quick.text}
                  onValueChange={(text) => apply({ ...quick, text })}
                />
              )}
              <p className="text-xs leading-5 text-default-500">
                {t(file ? "pathMarkGuide.nameOnly" : "pathMarkGuide.wholeName")}
              </p>
            </>
          )}
        </>
      )}
    </GuidedSection>
  );
}
