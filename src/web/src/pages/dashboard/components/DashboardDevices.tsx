import { useTranslation } from "react-i18next";

import type { dashboardScope } from "../dashboardScope";
import { sourceKey, type ManagementSource } from "@/features/management/api";
import DeviceDot from "@/features/management/DeviceDot";
import { Button } from "@/components/bakaui";
import { parseServerTime } from "@/core/serverTime";

function sourceStatus(owner: ManagementSource) {
  const sync = owner.metadata?.sync;
  if (owner.metadata?.denied) return "management.metadata.denied";
  const errorCode = owner.errorCode || sync?.errorCode;
  if (errorCode === "ManagementUpdateRequired" || errorCode === "MetadataContractChanged")
    return "management.metadata.updateRequired";
  if (!owner.available || sync?.isOffline) return "management.metadata.offline";
  if (sync?.paused) return "management.metadata.paused";
  if (errorCode === "MetadataRefreshPending" || sync?.refreshPending)
    return "management.metadata.updating";
  if ((errorCode && errorCode !== "MetadataSyncPending") || sync?.error)
    return "management.metadata.failed";
  if (owner.metadata?.data.activeGeneration) return "management.metadata.updating";
  return "management.metadata.initial";
}

export default function DashboardDevices({
  scope,
  selectedKey,
  setSelectedKey,
}: {
  scope: ReturnType<typeof dashboardScope>;
  selectedKey: string;
  setSelectedKey: (key: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const missing = selectedKey !== "all" && !scope.selected;
  return (
    <>
      <div
        aria-label={t<string>("dashboard.scope.label")}
        role="group"
        className="flex flex-wrap items-center gap-1.5"
      >
        <Button
          size="sm"
          aria-pressed={selectedKey === "all"}
          variant={selectedKey === "all" ? "solid" : "flat"}
          color={selectedKey === "all" ? "primary" : "default"}
          onPress={() => setSelectedKey("all")}
        >
          {t<string>("dashboard.scope.all")}
        </Button>
        {scope.entries.map(({ owner }) => {
          const key = sourceKey(owner);
          return (
            <Button
              key={key}
              isDisabled={!owner.libraryEpoch}
              size="sm"
              aria-pressed={key === selectedKey}
              variant={key === selectedKey ? "solid" : "flat"}
              color={key === selectedKey ? "primary" : "default"}
              onPress={() => setSelectedKey(key)}
            >
              {!owner.isLocal && <DeviceDot name={owner.name} serverId={owner.serverId} />}
              {owner.isLocal ? t<string>("dashboard.scope.here") : owner.name}
            </Button>
          );
        })}
      </div>
      {missing && (
        <p role="status" className="text-sm text-default-500">
          {t<string>("dashboard.scope.removed")}
        </p>
      )}
      {scope.inScope.map(({ owner, overview }) => {
        const sync = owner.metadata?.sync;
        if (
          owner.isLocal ||
          (overview && owner.available && !sync?.isOffline && !sync?.error && !sync?.paused)
        )
          return null;
        const reason = sourceStatus(owner);
        const time = parseServerTime(sync?.lastSyncedAtUtc);
        return (
          <p
            key={sourceKey(owner)}
            role="status"
            className="flex flex-wrap items-center gap-2 text-xs text-default-500"
          >
            <DeviceDot name={owner.name} serverId={owner.serverId} /> {owner.name} ·{" "}
            {t<string>(reason)}
            <span>
              {t<string>(overview ? "dashboard.scope.cached" : "dashboard.scope.excluded")}
            </span>
            {overview && time && (
              <span>
                {t<string>("management.metadata.lastSync", {
                  time: time.toLocaleString(i18n.language),
                })}
              </span>
            )}
          </p>
        );
      })}
    </>
  );
}
