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
    if (!isRemoteOwner) ensureValueScopesLoaded();
  }, [ensureValueScopesLoaded, isRemoteOwner]);

  const localRules = useResourceOptionsStore((s) => s.data?.propertyScopePriorities);
  const rules = isRemoteOwner ? ownerDisplayOptions.data?.propertyScopePriorities : localRules;

  return useMemo(() => {
    // A managed resource has its own registry. Never apply the viewing server's
    // custom sources or visibility switches to another owner's metadata.
    const registry = !isRemoteOwner && valueScopesLoaded ? valueScopes : [];
    const defaultPriority = registry.length
      ? registry.map((s) => s.slotId as PropertyValueScope)
      : propertyValueScopes.map((s) => s.value);
    // Historical sources can be missing from the registry until a plugin claims
    // them. Only a loaded local registry can tell us a dynamic source was deleted.
    const registered = new Set(defaultPriority);
    const isRegisteredScope = (scope: PropertyValueScope) =>
      !registry.length || scope < 10000 || registered.has(scope);
    const hiddenScopes = new Set(
      registry
        .filter((s) => s.slotId !== PropertyValueScopeEnum.Manual && s.isEnabled === false)
        .map((s) => s.slotId as PropertyValueScope),
    );

    const configured = isRemoteOwner
      ? ownerDisplayOptions.data?.propertyValueScopePriority
      : propertyValueScopePriority;
    // Keep the saved positions of hidden sources for editing and re-enabling.
    const fullPriority = [...new Set(configured ?? defaultPriority)].filter(isRegisteredScope);

    for (const scopeVal of defaultPriority) {
      if (!fullPriority.includes(scopeVal)) {
        if (scopeVal == PropertyValueScopeEnum.Manual) {
          fullPriority.unshift(scopeVal);
        } else {
          fullPriority.push(scopeVal);
        }
      }
    }

    const visible = (scope: PropertyValueScope) =>
      isRegisteredScope(scope) && !hiddenScopes.has(scope);

    return {
      fullPriority,
      defaultPriority,
      globalPriority: fullPriority.filter(visible),
      hiddenScopes,
      isRegisteredScope,
      rules,
      forProperty: (pool: PropertyPool, id: number) =>
        globalOrderFor(fullPriority, rules, pool, id).filter(visible),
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
