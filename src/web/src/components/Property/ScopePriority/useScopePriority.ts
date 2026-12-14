import type { PropertyPool, PropertyValueScope } from "@/sdk/constants";

import { useMemo } from "react";

import { globalOrderFor } from "@/core/models/Resource";
import { useResourceOwner } from "@/features/management/resourceContext";
import { useOwnerResourceDisplayOptions } from "@/features/management/useOwnerResourceDisplayOptions";
import { PropertyValueScope as PropertyValueScopeEnum, propertyValueScopes } from "@/sdk/constants";
import { useResourceOptionsStore } from "@/stores/options";

export function useValueScopePriority() {
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const ownerDisplayOptions = useOwnerResourceDisplayOptions();
  const propertyValueScopePriority = useResourceOptionsStore(
    (s) => s.data?.propertyValueScopePriority,
  );

  const localRules = useResourceOptionsStore((s) => s.data?.propertyScopePriorities);
  const rules = isRemoteOwner ? ownerDisplayOptions.data?.propertyScopePriorities : localRules;

  return useMemo(() => {
    const configured = isRemoteOwner
      ? ownerDisplayOptions.data?.propertyValueScopePriority
      : propertyValueScopePriority;
    const vsp: PropertyValueScope[] =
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

    return {
      globalPriority: vsp,
      rules,
      forProperty: (pool: PropertyPool, id: number) => globalOrderFor(vsp, rules, pool, id),
    };
  }, [
    propertyValueScopePriority,
    rules,
    isRemoteOwner,
    ownerDisplayOptions.data?.propertyValueScopePriority,
  ]);
}
