import type { ThirdPartyId } from "@/sdk/constants";

import { sitePresentation } from "@/components/PluginHost/contributions";

export const isThirdPartyDeveloping = (thirdPartyId: ThirdPartyId): boolean =>
  sitePresentation(thirdPartyId).developing === true;
