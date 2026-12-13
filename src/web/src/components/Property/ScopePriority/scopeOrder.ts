import type { PropertyValueScope } from "@/sdk/constants";
import type {
  Property,
  PropertyValueScopePreference,
  PropertyValueScopePriority,
  Resource,
} from "@/core/models/Resource";

import {
  buildEffectiveScopePriority,
  createScopePreferenceLookup,
  isNonEmptyValue,
  isResourceScopePreference,
  resolveScopedValue,
  resourceScopeKey,
} from "@/core/models/Resource";
import { PropertyPool, ReservedProperty } from "@/sdk/constants";

export type PreviewResource = Pick<
  Resource,
  "id" | "displayName" | "scopePreferences" | "properties"
>;
export type PropertyKey = { pool: PropertyPool; id: number };
export type Target = "global" | "resource" | PropertyKey;
export type Order = PropertyValueScopePriority[];
export type PropertyRow = PropertyKey & {
  property: Property;
  override?: PropertyValueScopePreference;
};

export const keyOf = (target: Target) =>
  typeof target === "string" ? target : `${target.pool}-${target.id}`;

export const asOrder = (scopes: PropertyValueScope[]): Order =>
  scopes.map((scope) => ({ scope, fallbackOnEmpty: true }));

export const preferenceKey = (target: Exclude<Target, "global">) =>
  target === "resource" ? resourceScopeKey : { propertyPool: target.pool, propertyId: target.id };

export function propertyRows(resource?: PreviewResource): PropertyRow[] {
  const lookup = createScopePreferenceLookup(resource?.scopePreferences);
  const rows = [PropertyPool.Reserved, PropertyPool.Custom].flatMap((pool) =>
    Object.entries(resource?.properties?.[pool] ?? {}).map(([key, property]) => {
      const id = Number(key);
      const preference = lookup(pool, id);

      return {
        pool,
        id,
        property,
        override: isResourceScopePreference(preference) ? undefined : preference,
      };
    }),
  );
  const isName = (row: PropertyRow) =>
    row.pool === PropertyPool.Reserved && row.id === ReservedProperty.Name;

  return rows.sort(
    (a, b) => Number(isName(b)) - Number(isName(a)) || a.property.order - b.property.order,
  );
}

export const filledScopes = (property: Property) =>
  property.values
    ?.filter((v) => isNonEmptyValue(v.aliasAppliedBizValue ?? v.bizValue))
    .map((v) => v.scope) ?? [];

// A null draft removes just this override. Build the preview with the same resolver used
// by cards and details, including unlisted sources and the property's fallback cutoff.
export function scopeOrderState(
  resource: PreviewResource | undefined,
  global: PropertyValueScope[],
  rows: PropertyRow[],
  target: Target,
  draft: Order | null | undefined,
) {
  const selected =
    typeof target === "string" ? undefined : rows.find((r) => keyOf(r) === keyOf(target));
  const saved = resource?.scopePreferences?.find(
    (p) => isResourceScopePreference(p) && p.priorities?.length,
  );
  const original =
    target === "global"
      ? asOrder(global)
      : ((target === "resource" ? saved : selected?.override)?.priorities ?? null);
  const current = draft === undefined ? original : draft;
  const inherited = selected
    ? buildEffectiveScopePriority(global, saved, selected.property.profileScopePriority)
    : global;
  const order = current
    ? selected
      ? current
      : asOrder([...new Set([...current.map((p) => p.scope), ...global])])
    : asOrder(inherited);
  const dirty = JSON.stringify(current) !== JSON.stringify(original);
  const scopes = order.map((p) => p.scope);
  const changedPreference =
    target !== "global" && resource && current
      ? { ...preferenceKey(target), resourceId: resource.id, priorities: current }
      : undefined;
  const afterGlobal = target === "global" ? scopes : global;
  const resourceOrder = target === "resource" ? changedPreference : saved;
  const used = new Set((selected ? [selected] : rows).flatMap((r) => filledScopes(r.property)));
  const preview = (selected ? [selected] : rows).map((row) => {
    const { values, profileScopePriority } = row.property;
    const propertyOrder = selected ? changedPreference : row.override;
    const before = resolveScopedValue(values, global, row.override ?? saved, profileScopePriority);
    const after = resolveScopedValue(
      values,
      afterGlobal,
      propertyOrder ?? resourceOrder,
      profileScopePriority,
    );

    return {
      ...row,
      before,
      after,
      changed: before?.scope !== after?.scope,
      viaResource: !!resourceOrder && !propertyOrder,
    };
  });

  return { current, order, dirty, selected, used, preview, saved };
}

export type PreviewRow = ReturnType<typeof scopeOrderState>["preview"][number];
