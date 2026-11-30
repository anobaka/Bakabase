import { useSearchParams } from "react-router-dom";

import ResourceReview from "./components/ResourceReview";
import { useLocalResourceDeepLink } from "./useLocalResourceDeepLink";

import ResourcePage from "./index";

import { positiveId } from "@/pages/path-mark-config/quickImport/routes";

/** Navigation adapter; the original local resource page retains its existing stores and behavior. */
export default function ResourceEntry() {
  useLocalResourceDeepLink();

  const [params] = useSearchParams();
  const markId = positiveId(params.get("pathMarkId"));

  if (markId || params.get("filesMissing") === "1") {
    return <ResourceReview key={markId ?? "missing"} markId={markId} />;
  }

  return <ResourcePage />;
}
