import type { ManagementSource } from "@/features/management/api";
import type {
  DataOrigin,
  DataStatus,
  PreferenceTier,
  PropertyType,
  PropertyValueScope,
  ResourceDataType,
  ResourceSource,
  ResourceStatus,
  ResourceTag,
  StandardValueType,
} from "@/sdk/constants";

import { PropertyPool } from "@/sdk/constants";

export type Value = {
  scope: PropertyValueScope;
  value?: any;
  bizValue?: any;
  aliasAppliedBizValue?: any;
};

/**
 * Whether a scope's resolved value actually holds content. Plain truthiness is wrong here: an
 * empty array is truthy but empty, while 0 and false are falsy but valid. Used to skip empty
 * scopes when resolving a property's multi-scope values down to one displayed value.
 */
export const isNonEmptyValue = (value: any): boolean => {
  if (value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value.trim().length > 0;

  return true;
};

export type Property = {
  name?: string;
  type: PropertyType;
  dbValueType: StandardValueType;
  bizValueType: StandardValueType;
  values?: Value[];
  visible?: boolean;
  order: number;
  /** Derived profile order for this property; resource-specific preferences still take precedence. */
  profileScopePriority?: PropertyValueScope[] | null;
};

export type PlayableItem = {
  origin: DataOrigin;
  key: string;
  displayName?: string;
};

export type ResourceDataState = {
  resourceId: number;
  dataType: ResourceDataType;
  origin: DataOrigin;
  status: DataStatus;
};

export type PropertyValueScopePriority = {
  scope: PropertyValueScope;
  /** When this scope is empty, whether to continue with the next scope or stop and render blank. Ignored on the last entry. */
  fallbackOnEmpty: boolean;
};

export type PropertyValueScopePreference = {
  resourceId: number;
  propertyPool: PropertyPool;
  propertyId: number;
  /** Only legacy resource-wide orders inherit unlisted sources. */
  appendUnlistedScopes?: boolean;
  /** Empty priorities inherit the next applicable rule. */
  priorities?: PropertyValueScopePriority[];
};

/** One resource default in the existing preference collection, separate from all real properties. */
export const resourceScopeKey = { propertyPool: PropertyPool.All, propertyId: 0 } as const;

/** All properties use the same key in the global rules dictionary and on each resource. */
export const globalScopeKey = `${resourceScopeKey.propertyPool}-${resourceScopeKey.propertyId}`;

export const isResourceScopePreference = (p?: PropertyValueScopePreference) =>
  p?.propertyPool === resourceScopeKey.propertyPool && p.propertyId === resourceScopeKey.propertyId;

export const createScopePreferenceLookup = (preferences?: PropertyValueScopePreference[]) => {
  const byProperty = new Map<string, PropertyValueScopePreference>();
  let resourceDefault: PropertyValueScopePreference | undefined;

  for (const p of preferences ?? []) {
    if (!p.priorities?.length) continue;
    if (isResourceScopePreference(p)) resourceDefault = p;
    else byProperty.set(`${p.propertyPool}-${p.propertyId}`, p);
  }

  return (pool: PropertyPool, id: number) =>
    pool === PropertyPool.Custom || pool === PropertyPool.Reserved
      ? (byProperty.get(`${pool}-${id}`) ?? resourceDefault)
      : undefined;
};

export type PropertyScopePriorities = Record<string, PropertyValueScopePriority[]>;

function propertyChain(priorities: PropertyValueScopePriority[]) {
  const chain: PropertyValueScope[] = [];

  for (const p of priorities) {
    chain.push(p.scope);
    if (!p.fallbackOnEmpty) break;
  }

  return chain;
}

/** Global baseline for this property. Profile and resource rules take precedence. */
export function globalOrderFor(
  global: PropertyValueScope[],
  rules: PropertyScopePriorities | undefined,
  pool: PropertyPool,
  id: number,
) {
  const order = rules?.[`${pool}-${id}`] ?? rules?.[globalScopeKey];

  return order?.length ? propertyChain(order) : global;
}

/**
 * Every explicit order uses only its listed sources. Older resource-wide orders
 * were prefixes of the profile and global priorities.
 */
export const buildEffectiveScopePriority = (
  globalPriority: PropertyValueScope[],
  preference?: PropertyValueScopePreference,
  profilePriority?: PropertyValueScope[] | null,
  hiddenScopes?: ReadonlySet<PropertyValueScope>,
): PropertyValueScope[] => {
  // Match the server: the fallback cutoff applies before visibility. Never let
  // a saved profile or resource override put a hidden source back on a card.
  let order = globalPriority;

  if (preference?.priorities?.length && !preference.appendUnlistedScopes) {
    order = propertyChain(preference.priorities);
  } else if (preference?.priorities?.length || profilePriority?.length) {
    order = [
      ...new Set([
        ...(preference?.priorities?.map((p) => p.scope) ?? []),
        ...(profilePriority ?? []),
        ...globalPriority,
      ]),
    ];
  }

  return hiddenScopes?.size ? order.filter((scope) => !hiddenScopes.has(scope)) : order;
};

/** Walk `effectivePriority` and return the first scope that holds a non-empty value. */
export const selectScopedValue = (
  values: Value[] | undefined,
  effectivePriority: PropertyValueScope[],
): Value | undefined => {
  for (const scope of effectivePriority) {
    const value = values?.find((v) => v.scope == scope);

    if (value && isNonEmptyValue(value.aliasAppliedBizValue ?? value.bizValue)) {
      return value;
    }
  }

  return undefined;
};

/** Resolve a property's per-scope values down to the single value to display. */
export const resolveScopedValue = (
  values: Value[] | undefined,
  globalPriority: PropertyValueScope[],
  preference?: PropertyValueScopePreference,
  profilePriority?: PropertyValueScope[] | null,
  hiddenScopes?: ReadonlySet<PropertyValueScope>,
): Value | undefined =>
  selectScopedValue(
    values,
    buildEffectiveScopePriority(globalPriority, preference, profilePriority, hiddenScopes),
  );

export type ResourceSourceLink = {
  id: number;
  resourceId: number;
  source: ResourceSource;
  sourceKey: string;
  coverUrls?: string[];
  localCoverPaths?: string[];
};

export type Resource = {
  /** Immutable owner for a resource loaded in the unified library. IDs remain owner-local. */
  owner?: ManagementSource;
  id: number;
  mediaLibraryId: number;
  /** Legacy category metadata, when supplied by the server. */
  categoryId?: number;
  status: ResourceStatus;
  sourceLinks?: ResourceSourceLink[];
  fileName?: string;
  directory?: string;
  displayName?: string;
  path?: string;
  /**
   * Whether the resource currently has local files. False means Bakabase knows the
   * resource but it is not materialized on disk yet — an uninstalled Steam game, a work
   * the user intends to acquire.
   */
  hasLocalPath: boolean;
  /** The last successful scan confirmed this path-mark resource was absent. */
  filesMissing?: boolean;
  parentId?: number;
  hasChildren: boolean;
  isFile: boolean;
  createdAt: string;
  updatedAt: string;
  fileCreatedAt: string;
  fileModifiedAt: string;
  parent?: Resource;
  properties?: { [key in PropertyPool]?: Record<number, Property> };
  /** @deprecated */
  mediaLibraryName?: string;
  /** @deprecated */
  mediaLibraryColor?: string;
  mediaLibraries?: { id: number; name: string; color?: string }[];
  /** Which collections this belongs to — written-down memberships and rule matches alike. */
  collections?: { id: number; name: string; color?: string }[];
  /** @deprecated */
  category?: { id: number; name: string };
  pinned: boolean;
  tags: ResourceTag[];
  playedAt?: string;
  likeCount?: number;
  seenInList?: boolean;
  /** Aggregated health score; null when no profile has scored this resource. */
  healthScore?: number;
  /** Aggregated preference score (0..100) and calibrated recommendation tier. */
  preferenceScore?: number;
  preferenceTier?: PreferenceTier;
  preferenceDismissed?: boolean;
  preferenceInnerDivergence?: boolean;
  dataStates?: ResourceDataState[];

  /** Final resolved cover paths, populated by backend using priority-based selection */
  covers?: string[];
  /** Final resolved playable items from all sources */
  playableItems?: PlayableItem[];

  /** Resource default and individual property overrides. */
  scopePreferences?: PropertyValueScopePreference[];

  /**
   * Client-only token, bumped when this resource is reloaded after a backend cache
   * refresh. Forces dependent UI to re-resolve from the fresh data even when a path is
   * unchanged: the cover thumbnail URL appends it to bypass the browser image cache,
   * and playable-item resolution treats a bump like a new resource so stale SSE
   * discovery results don't mask the rebuilt cache. Not sent by the backend.
   */
  reloadToken?: number;
};
