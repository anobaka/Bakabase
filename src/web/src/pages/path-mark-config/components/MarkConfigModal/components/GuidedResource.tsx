import type { BakabaseAbstractionsModelsDomainExtensionGroup as Group } from "@/sdk/Api";
import type { MarkConfig } from "../types";

import { useTranslation } from "react-i18next";

import GuidedSection from "./GuidedSection";
import ResourceMarkConfig from "./ResourceMarkConfig";

import { Button } from "@/components/bakaui";
import { extensionGroupName } from "@/components/ExtensionGroupSelect/displayName";
import { PathFilterFsType } from "@/sdk/constants";

type Props = {
  config: MarkConfig;
  updateConfig: (updates: Partial<MarkConfig>) => void;
  groups: Group[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
};
export default function GuidedResource({
  config,
  updateConfig,
  groups,
  loading,
  failed,
  retry,
}: Props) {
  const { t } = useTranslation();
  const ids = config.extensionGroupIds ?? [];
  const manual = config.extensions ?? [];
  const missing = ids.filter((id) => !groups.some((g) => g.id === id));
  const custom =
    ids.length > 1 ||
    manual.length > 0 ||
    (!loading && !!missing.length) ||
    (config.fsTypeFilter === PathFilterFsType.Directory && !!ids.length);
  const summary = [
    ...ids.map((id) => {
      const found = groups.find((g) => g.id === id);

      return found ? extensionGroupName(found.name, t) : t("pathMarkGuide.unknownGroup", { id });
    }),
    ...manual,
  ].join(", ");
  const clear = () => updateConfig({ extensions: [], extensionGroupIds: [] });
  const groupPicker = (
    <div className="flex flex-wrap gap-1.5">
      <Button
        aria-pressed={!ids.length}
        color={!ids.length ? "primary" : "default"}
        size="sm"
        variant="flat"
        onPress={clear}
      >
        {t("pathMarkGuide.noLimit")}
      </Button>
      {groups.map((g) => (
        <Button
          key={g.id}
          aria-pressed={ids.includes(g.id)}
          className="h-auto min-h-8 min-w-0 max-w-full break-all px-3 py-1 whitespace-normal"
          color={ids.includes(g.id) ? "primary" : "default"}
          size="sm"
          title={g.extensions?.join(" ")}
          variant="flat"
          onPress={() => updateConfig({ extensionGroupIds: [g.id], extensions: [] })}
        >
          {extensionGroupName(g.name, t)}
        </Button>
      ))}
    </div>
  );

  return (
    <GuidedSection
      advanced={
        <>
          <ResourceMarkConfig config={config} groups={groups} t={t} updateConfig={updateConfig} />
          {!!missing.length && !loading && !failed && (
            <div className="text-xs text-warning-700">
              {t("pathMarkGuide.unavailableGroups", { ids: missing.join(", ") })}
              <Button
                color="warning"
                size="sm"
                variant="light"
                onPress={() =>
                  updateConfig({ extensionGroupIds: ids.filter((id) => !missing.includes(id)) })
                }
              >
                {t("pathMarkGuide.removeUnknown")}
              </Button>
            </div>
          )}
          {failed && (
            <Button size="sm" variant="light" onPress={retry}>
              {t("common.action.retry")}
            </Button>
          )}
        </>
      }
      custom={custom}
      summary={summary}
      title={t("pathMarkGuide.what")}
      onReplace={clear}
    >
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["folder", PathFilterFsType.Directory],
            ["file", PathFilterFsType.File],
            ["both", undefined],
          ] as const
        ).map(([name, fsTypeFilter]) => (
          <Button
            key={name}
            aria-pressed={config.fsTypeFilter === fsTypeFilter}
            color={config.fsTypeFilter === fsTypeFilter ? "primary" : "default"}
            size="sm"
            variant="flat"
            onPress={() =>
              updateConfig({
                fsTypeFilter,
                ...(fsTypeFilter === PathFilterFsType.Directory
                  ? { extensions: [], extensionGroupIds: [] }
                  : {}),
              })
            }
          >
            {t("pathMarkGuide." + name)}
          </Button>
        ))}
      </div>
      {config.fsTypeFilter !== PathFilterFsType.Directory && (
        <>
          {groupPicker}
          {failed ? (
            <Button size="sm" variant="light" onPress={retry}>
              {t("pathMarkGuide.retryGroups")}
            </Button>
          ) : (
            !groups.length &&
            !loading && (
              <div className="text-xs text-default-500">{t("pathMarkGuide.emptyGroups")}</div>
            )
          )}
        </>
      )}
    </GuidedSection>
  );
}
