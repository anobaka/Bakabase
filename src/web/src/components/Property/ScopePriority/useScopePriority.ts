import type { PropertyPool, PropertyValueScope } from "@/sdk/constants";

import { useEffect, useMemo } from "react";

import { globalOrderFor } from "@/core/models/Resource";
import { useResourceOwner } from "@/features/management/resourceContext";
import { useOwnerResourceDisplayOptions } from "@/features/management/useOwnerResourceDisplayOptions";
import { PropertyValueScope as PropertyValueScopeEnum, propertyValueScopes } from "@/sdk/constants";
import { useResourceOptionsStore } from "@/stores/options";
import { usePluginsStore } from "@/stores/plugins";

export function useValueScopePriority() {
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const ownerDisplayOptions = useOwnerResourceDisplayOptions();
  const propertyValueScopePriority = useResourceOptionsStore(
    (s) => s.data?.propertyValueScopePriority,
  );
  const valueScopes = usePluginsStore((s) => s.valueScopes);
  const valueScopesLoaded = usePluginsStore((s) => s.valueScopesLoaded);
  const ensureValueScopesLoaded = usePluginsStore((s) => s.ensureValueScopesLoaded);

  useEffect(() => {
    ensureValueScopesLoaded();
  }, [ensureValueScopesLoaded]);

  const localRules = useResourceOptionsStore((s) => s.data?.propertyScopePriorities);
  const rules = isRemoteOwner ? ownerDisplayOptions.data?.propertyScopePriorities : localRules;

  return useMemo(() => {
    const activeScopeValues: PropertyValueScope[] =
      valueScopesLoaded && valueScopes.length > 0
        ? valueScopes
            .filter((s) => s.slotId === PropertyValueScopeEnum.Manual || s.isEnabled !== false)
            .map((s) => s.slotId as PropertyValueScope)
        : propertyValueScopes.map((s) => s.value);
    const hiddenSet =
      valueScopesLoaded && valueScopes.length > 0
        ? new Set(
            valueScopes
              .filter((s) => s.slotId !== PropertyValueScopeEnum.Manual && s.isEnabled === false)
              .map((s) => s.slotId as PropertyValueScope),
          )
        : new Set<PropertyValueScope>();

    const configured = isRemoteOwner
      ? ownerDisplayOptions.data?.propertyValueScopePriority
      : propertyValueScopePriority;
    const vsp: PropertyValueScope[] =
      configured && configured.length > 0
        ? [...new Set(configured)].filter((s) => !hiddenSet.has(s))
        : [...activeScopeValues];

    for (const scopeVal of activeScopeValues) {
      if (!vsp.includes(scopeVal)) {
        if (scopeVal == PropertyValueScopeEnum.Manual) {
          vsp.splice(0, 0, scopeVal);
        } else {
          vsp.push(scopeVal);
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
    valueScopes,
    valueScopesLoaded,
  ]);
}
