import type { ManagementSource } from "@/features/management/api";
import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import type {
  BakabaseAbstractionsModelsDomainExtensionGroup as ExtensionGroup,
  BakabaseAbstractionsModelsDomainPathMark as PathMark,
} from "@/sdk/Api";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { checkRemotePath, remoteErrorKey } from "../remote";

import { Button, Chip } from "@/components/bakaui-next";
import DeviceDot from "@/features/management/DeviceDot";
import { sourceKey } from "@/features/management/api";
import { createResourceApi } from "@/features/management/resourceApi";
import RuleSummary from "@/pages/path-mark-config/components/CopyMarks/RuleSummary";
import { parseMarkConfig } from "@/pages/path-mark-config/components/MarkConfigModal/utils";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

const labels = {
  [PathMarkType.Resource]: "common.label.resource",
  [PathMarkType.Property]: "common.label.property",
  [PathMarkType.MediaLibrary]: "common.label.mediaLibrary",
};

const states = {
  [PathMarkSyncStatus.Pending]: "pending",
  [PathMarkSyncStatus.Syncing]: "syncing",
  [PathMarkSyncStatus.Synced]: "synced",
  [PathMarkSyncStatus.Failed]: "failed",
  [PathMarkSyncStatus.PendingDelete]: "pendingDelete",
} as const;

export function markReferenceName(mark: PathMark) {
  if (mark.type === PathMarkType.Property) return mark.property?.name;
  if (mark.type === PathMarkType.MediaLibrary)
    return (
      mark.mediaLibraries?.map((library) => library.name).join(", ") || mark.mediaLibrary?.name
    );

  return undefined;
}

function RemotePathCheck({ owner, mark }: { owner: ManagementSource; mark: PathMark }) {
  const { t } = useTranslation();
  const active = useRef<AbortController>();
  const [result, setResult] = useState<string>();
  const [checking, setChecking] = useState(false);

  useEffect(() => () => active.current?.abort(), []);

  const check = async () => {
    active.current?.abort();
    const controller = new AbortController();

    active.current = controller;
    setChecking(true);
    setResult(undefined);
    try {
      const key = await checkRemotePath(owner, mark, controller.signal);

      if (!controller.signal.aborted) setResult(key);
    } catch (error) {
      if (!controller.signal.aborted)
        setResult(remoteErrorKey(error, "pathMarks.remote.unchecked"));
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  };

  return (
    <div className="bk-page-toolbar text-xs">
      <Button isLoading={checking} size="sm" onPress={check}>
        {t("pathMarks.remote.check")}
      </Button>
      {result && <span role="status">{t(result)}</span>}
    </div>
  );
}

export default function RemotePathInspector({
  owner,
  group,
}: {
  owner: ManagementSource;
  group: PathMarkGroup;
}) {
  const { t } = useTranslation();
  const [extensions, setExtensions] = useState<ExtensionGroup[]>([]);
  const ownerIdentity = sourceKey(owner);
  const needsExtensionGroups = group.marks.some(
    (mark) =>
      mark.type === PathMarkType.Resource &&
      parseMarkConfig(mark.configJson, mark.type).extensionGroupIds?.length,
  );

  useEffect(() => {
    setExtensions([]);
    if (!needsExtensionGroups) return;
    const controller = new AbortController();
    const { signal } = controller;

    // Resolve extension group names lazily from the selected owner's metadata replica only.
    void createResourceApi(owner)
      .extensionGroup.getAllExtensionGroups({ signal, showErrorToast: false })
      .then(({ code, data }) => {
        if (!signal.aborted && !code && Array.isArray(data)) setExtensions(data);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [ownerIdentity, needsExtensionGroups]);

  const ownerName = owner.name || owner.serverId.slice(0, 8);

  const labelOf = (mark: PathMark) => {
    const name = markReferenceName(mark);
    const type = t(labels[mark.type] ?? "pathMarkConfig.status.unknown");

    return name ? t("pathMarkConfig.inspector.badge", { type, name }) : type;
  };

  return (
    <div className="bk-mark-inspector flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <DeviceDot isSource name={owner.name} serverId={owner.serverId} />
        <span className="text-xs font-medium text-default-500">{ownerName}</span>
        <Chip tone="violet">{t("pathMarks.remote.readOnly")}</Chip>
      </div>
      <h3 className="break-all text-sm font-semibold text-[var(--bk-ink)]" dir="ltr">
        {group.path}
      </h3>
      {group.marks[0] && (
        <RemotePathCheck key={group.marks[0].id} mark={group.marks[0]} owner={owner} />
      )}
      <p className="rounded-[var(--bk-radius-sm)] bg-[var(--bk-tint)] px-3 py-2 text-xs text-[var(--bk-violet)]">
        {t("pathMarks.inline.remoteReadOnlyNote", { name: ownerName })}
      </p>
      <div className="flex flex-col gap-2">
        {group.marks.map((mark) => {
          const state = states[mark.syncStatus] ?? "unknown";

          return (
            <section
              key={mark.id}
              className="bk-mark-rule rounded-lg border border-divider bg-content1 p-2.5 text-sm"
            >
              <h4 className="break-all font-medium text-[var(--bk-ink)]">{labelOf(mark)}</h4>
              <div className="bk-rule-description my-1 text-xs text-default-600">
                <RuleSummary
                  groups={extensions}
                  path={mark.path}
                  rule={{ ...mark, relative: "" }}
                />
              </div>
              <div className="text-xs text-default-500" data-rule-status={state}>
                {t(`pathMarkConfig.status.${state}`)}
                {mark.priority > 0 && (
                  <span className="ml-2">
                    {t("common.label.priority")} {mark.priority}
                  </span>
                )}
                {mark.syncError && <p className="mt-1 text-danger">{mark.syncError}</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
