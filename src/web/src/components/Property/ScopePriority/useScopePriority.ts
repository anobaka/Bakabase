import type { PropertyValueScope } from "@/sdk/constants";

import { useMemo } from "react";

import { useResourceOwner } from "@/features/management/resourceContext";
import { useOwnerResourceDisplayOptions } from "@/features/management/useOwnerResourceDisplayOptions";
import { PropertyValueScope as PropertyValueScopeEnum, propertyValueScopes } from "@/sdk/constants";
import { useResourceOptionsStore } from "@/stores/options";

export function useValueScopePriority(): PropertyValueScope[] {
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const ownerDisplayOptions = useOwnerResourceDisplayOptions();
  const propertyValueScopePriority = useResourceOptionsStore(
    (s) => s.data?.propertyValueScopePriority,
  );

  return useMemo<PropertyValueScope[]>(() => {
    const configured = isRemoteOwner
      ? ownerDisplayOptions.data?.propertyValueScopePriority
      : propertyValueScopePriority;
    const vsp =
      configured && configured.length > 0
        ? [...new Set(configured)]
        : propertyValueScopes.map((s) => s.value);

    for (const scope of propertyValueScopes) {
      if (!vsp.includes(scope.value)) {
        if (scope.value == PropertyValueScopeEnum.Manual) {
          vsp.splice(0, 0, scope.value);
        } else {
          vsp.push(scope.value);
        }
      }
    }

    return vsp;
  }, [
    propertyValueScopePriority,
    isRemoteOwner,
    ownerDisplayOptions.data?.propertyValueScopePriority,
  ]);
}
