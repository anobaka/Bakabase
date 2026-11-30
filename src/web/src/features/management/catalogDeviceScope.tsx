import type { ManagementSource } from "./api";

import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import DeviceDot from "./DeviceDot";

import { Button } from "@/components/bakaui";

/** A scoped dashboard link must never fall back to matching an ID in another library. */
export function useCatalogDeviceScope(sources: ManagementSource[]) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const params = new URLSearchParams(location.search);
  const serverId = params.get("serverId");
  const epoch = params.get("libraryEpoch");
  const scoped = serverId !== null || epoch !== null;
  const matches = (source?: ManagementSource) =>
    !scoped ||
    (!!serverId && !!epoch && source?.serverId === serverId && source.libraryEpoch === epoch);
  const selected = scoped ? sources.find(matches) : undefined;
  const indicator = scoped && (
    <div className="flex items-center gap-2 text-sm">
      {selected ? (
        <>
          <DeviceDot isSource name={selected.name} serverId={selected.serverId} />
          {selected.isLocal ? t("federation.thisDevice") : selected.name}
        </>
      ) : (
        <span>{t("management.unavailableDevice", { id: serverId?.slice(0, 8) })}</span>
      )}
      <Button
        size="sm"
        variant="light"
        onPress={() => {
          params.delete("serverId");
          params.delete("libraryEpoch");
          // Object links carry owner-local IDs. Clearing the owner must also clear its target.
          params.delete("taskId");
          params.delete("targetId");
          navigate({ pathname: location.pathname, search: params.toString() });
        }}
      >
        {t("management.allDevices")}
      </Button>
    </div>
  );

  return { matches, indicator, canCreateLocally: !scoped || !!selected?.isLocal };
}
