import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { ManagementSource } from "@/features/management/api";
import type { ResourceSelectionKey } from "@/features/management/resourceIdentity";
import type { OwnerResourceSelection } from "@/features/management/resourceSelection";

export type TooltipPlacement =
  | "top"
  | "bottom"
  | "right"
  | "left"
  | "top-start"
  | "top-end"
  | "bottom-start"
  | "bottom-end"
  | "left-start"
  | "left-end"
  | "right-start"
  | "right-end";

export type ResourceSliceProps = {
  resourceKey?: ResourceSelectionKey;
  fallbackResource?: ResourceModel;
};

/**
 * Stable selection/mutation context passed via ref from `ResourceTabContent` so
 * `ResourceCard` never receives fresh array props or per-card inline callbacks on
 * selection changes or grid renders. Read lazily when the context menu opens or
 * a card action completes.
 */
export type ResourceCardSelectionContext = {
  getSelectionGroups: () => OwnerResourceSelection[];
  onResourcesDeleted: (owner: ManagementSource | undefined, ids: number[]) => any;
  onSelectedResourcesChanged: (owner: ManagementSource | undefined, ids: number[]) => any;
  onSelectedResourceGroupChanged: (owner: ManagementSource | undefined, ids: number[]) => any;
  onResourceGroupDeleted: (owner: ManagementSource | undefined, ids: number[]) => any;
};
