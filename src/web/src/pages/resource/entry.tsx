import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

import ResourceReview from "./components/ResourceReview";
import { useLocalResourceDeepLink } from "./useLocalResourceDeepLink";
import { resourceStatusOptions, setRootStatus } from "./utils/resourceStatusFilters";
import ResourcePage from "./index";

import { positiveId } from "@/pages/path-mark-config/quickImport/routes";
import { usePendingSearchStore } from "@/stores/pendingSearch";

export default function ResourceEntry() {
  useLocalResourceDeepLink();
  const [params, setParams] = useSearchParams();
  const markId = positiveId(params.get("pathMarkId"));
  const openMissing = !markId && params.get("filesMissing") === "1";

  useEffect(() => {
    if (!openMissing) return;
    usePendingSearchStore.getState().setPendingSearch({
      page: 1,
      pageSize: 50,
      group: setRootStatus(undefined, resourceStatusOptions[0], true),
    });
    const next = new URLSearchParams(params);
    next.delete("filesMissing");
    setParams(next, { replace: true });
  }, [openMissing, params, setParams]);

  if (markId) return <ResourceReview key={markId} markId={markId} />;
  return openMissing ? null : <ResourcePage />;
}
