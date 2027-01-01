import type { IProperty } from "@/components/Property/models";
import type { PropertyValueScope } from "@/sdk/constants";
import type {
  Property,
  PropertyScopePriorities,
  PropertyValueScopePreference,
  PropertyValueScopePriority,
  Resource,
} from "@/core/models/Resource";

import {
  buildEffectiveScopePriority,
  createScopePreferenceLookup,
  globalOrderFor,
  globalScopeKey,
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
export type Target = "global" | "resource" | (PropertyKey & { global?: boolean });
export type Order = PropertyValueScopePriority[];
export type PropertyRow = PropertyKey & {
  property: Property;
  override?: PropertyValueScopePreference;
};

export const keyOf = (target: Target) =>
  typeof target === "string" ? target : `${target.pool}-${target.id}`;

export const levelOf = (target: Target) =>
  typeof target === "string" ? target : target.global ? "globalProperty" : "property";

export const asOrder = (scopes: PropertyValueScope[]): Order =>
  scopes.map((scope) => ({ scope, fallbackOnEmpty: true }));

/** An instance visibility switch must not remove a saved source or reset its fallback flag. */
export function replaceVisibleSources(
  order: Order,
  next: Order,
  hiddenScopes?: ReadonlySet<PropertyValueScope>,
) {
  if (!hiddenScopes?.size) return next;
  const merged = [...next];

  order.forEach((entry, index) => {
    if (hiddenScopes.has(entry.scope)) merged.splice(index, 0, entry);
  });

  return merged;
}

export const preferenceKey = (target: Exclude<Target, "global">) =>
  target === "resource" ? resourceScopeKey : { propertyPool: target.pool, propertyId: target.id };

export function propertyRows(resource?: PreviewResource, catalog?: IProperty[]): PropertyRow[] {
  const lookup = createScopePreferenceLookup(resource?.scopePreferences);
  const rows = new Map<string, PropertyRow>();

  for (const pool of [PropertyPool.Reserved, PropertyPool.Custom]) {
    for (const [key, property] of Object.entries(resource?.properties?.[pool] ?? {})) {
      const id = Number(key);
      const preference = lookup(pool, id);

      rows.set(keyOf({ pool, id }), {
        pool,
        id,
        property,
        override: isResourceScopePreference(preference) ? undefined : preference,
      });
    }
  }
  for (const property of catalog ?? []) {
    const { pool, id } = property;

    if (pool !== PropertyPool.Reserved && pool !== PropertyPool.Custom) continue;
    if (!rows.has(keyOf(property))) rows.set(keyOf(property), { pool, id, property });
  }
  const isName = (row: PropertyRow) =>
    row.pool === PropertyPool.Reserved && row.id === ReservedProperty.Name;

  return [...rows.values()].sort(
    (a, b) => Number(isName(b)) - Number(isName(a)) || a.property.order - b.property.order,
  );
}

export const filledScopes = (property: Property) =>
  property.values
    ?.filter((v) => isNonEmptyValue(v.aliasAppliedBizValue ?? v.bizValue))
    .map((v) => v.scope) ?? [];

// Undefined leaves the saved rule alone. Null removes only the currently edited override.
export function scopeOrderState(
  resource: PreviewResource | undefined,
  global: PropertyValueScope[],
  originalRows: PropertyRow[],
  target: Target,
  draft: Order | null | undefined,
  savedRules?: PropertyScopePriorities,
  hiddenScopes?: ReadonlySet<PropertyValueScope>,
  isRegisteredScope: (scope: PropertyValueScope) => boolean = () => true,
) {
  // Deleted custom sources must not reappear in saved overrides or get
  // submitted again. Hidden sources are still registered and keep their place.
  const keepRegistered = (entry: PropertyValueScopePriority) => isRegisteredScope(entry.scope);
  const cleanPreference = (preference?: PropertyValueScopePreference) => {
    const priorities = preference?.priorities?.filter(keepRegistered);

    return preference && priorities?.length ? { ...preference, priorities } : undefined;
  };
  const rules: PropertyScopePriorities = {};

  for (const [key, savedOrder] of Object.entries(savedRules ?? {})) {
    const remaining = savedOrder.filter(keepRegistered);

    if (remaining.length) rules[key] = remaining;
  }
  const rows: PropertyRow[] = originalRows.map((row) => ({
    ...row,
    property: {
      ...row.property,
      profileScopePriority: row.property.profileScopePriority?.filter(isRegisteredScope),
    },
    override: cleanPreference(row.override),
  }));
  const level = levelOf(target);
  const selected =
    typeof target === "string" ? undefined : rows.find((r) => keyOf(r) === keyOf(target));
  const saved = cleanPreference(
    resource?.scopePreferences?.find((p) => isResourceScopePreference(p) && p.priorities?.length),
  );
  const propertyDefault = selected && rules?.[keyOf(selected)];
  const globalOrder = rules?.[globalScopeKey] ?? asOrder(global);
  // Show the whole editable order (including entries below a cutoff). Expanding a
  // legacy resource prefix is only necessary until the user saves an explicit list.
  const resourceOrder = saved?.appendUnlistedScopes
    ? asOrder(buildEffectiveScopePriority(global, saved))
    : saved?.priorities;
  const original =
    {
      global: globalOrder,
      resource: resourceOrder,
      property: selected?.override?.priorities,
      globalProperty: propertyDefault,
    }[level] ?? null;
  const current = draft === undefined ? original : (draft?.filter(keepRegistered) ?? null);
  let inherited = globalOrder;

  if (selected && level === "property") {
    const profile = selected.property.profileScopePriority;
    const baseline = propertyDefault ?? globalOrder;

    if (saved && !saved.appendUnlistedScopes) inherited = saved.priorities!;
    else if (saved || profile?.length) {
      inherited = asOrder(
        buildEffectiveScopePriority(
          globalOrderFor(global, rules, selected.pool, selected.id),
          saved,
          profile,
        ),
      );
    } else inherited = baseline;
  }
  const order = current ?? inherited;
  const dirty = JSON.stringify(current) !== JSON.stringify(original);
  const changedPreference =
    target !== "global" && resource && current
      ? { ...preferenceKey(target), resourceId: resource.id, priorities: current }
      : undefined;
  const afterRules =
    level === "global"
      ? { ...rules, [globalScopeKey]: order }
      : level === "globalProperty"
        ? { ...rules, [keyOf(target)]: current ?? globalOrder }
        : rules;
  const afterResource = level === "resource" && dirty ? changedPreference : saved;
  const shown = selected ? [selected] : rows;
  const used = new Set(shown.flatMap((r) => filledScopes(r.property)));
  const preview = shown.map((row) => {
    const { values, profileScopePriority } = row.property;
    const propertyOrder = level === "property" ? changedPreference : row.override;
    const before = resolveScopedValue(
      values,
      globalOrderFor(global, rules, row.pool, row.id),
      row.override ?? saved,
      profileScopePriority,
      hiddenScopes,
    );
    const after = resolveScopedValue(
      values,
      globalOrderFor(global, afterRules, row.pool, row.id),
      propertyOrder ?? afterResource,
      profileScopePriority,
      hiddenScopes,
    );
    const source = propertyOrder
      ? "individual"
      : afterResource
        ? "resource"
        : profileScopePriority?.length
          ? "profile"
          : afterRules?.[keyOf(row)]?.length
            ? "globalProperty"
            : "global";

    return { ...row, before, after, changed: before?.scope !== after?.scope, source };
  });
  const inheritedFrom =
    level === "globalProperty"
      ? "global"
      : saved
        ? "resource"
        : selected?.property.profileScopePriority?.length
          ? "profile"
          : propertyDefault?.length
            ? "globalProperty"
            : "global";

  return { current, order, dirty, selected, used, preview, inheritedFrom };
}

export type PreviewRow = ReturnType<typeof scopeOrderState>["preview"][number];
