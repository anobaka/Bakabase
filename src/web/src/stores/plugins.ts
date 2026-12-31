import type { TFunction } from "i18next";
import type {
  BakabaseModulesPluginHostAbstractionsModelsPlatformHoldingViewModel,
  BakabaseModulesPluginHostAbstractionsModelsPluginFeedIndex,
  BakabaseModulesPluginHostAbstractionsModelsPluginFeedPackageEntry,
  BakabaseModulesPluginHostAbstractionsModelsPluginFeedSource,
  BakabaseModulesPluginHostAbstractionsModelsPluginLoadState,
  BakabaseModulesPluginHostAbstractionsModelsPluginSlotBindingSummary,
  BakabaseModulesPluginHostAbstractionsModelsPluginStatusSummary,
  BakabaseModulesPluginHostAbstractionsModelsPluginUiDescriptor,
  BakabaseModulesPluginHostAbstractionsModelsProviderSlotEntry,
  BakabasePluginAbstractionsSchemaPluginFormFieldSchema,
  BakabasePluginAbstractionsSchemaPluginFormSchema,
  BakabasePluginAbstractionsSchemaPluginHoldingColumnSchema,
  BakabasePluginAbstractionsSchemaPluginHoldingRowActionSchema,
  BakabasePluginAbstractionsSchemaPluginHoldingTableSchema,
  BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  BakabasePluginAbstractionsSchemaPluginSelectOption,
  BakabasePluginAbstractionsSlotsProviderSlotKind,
} from "@/sdk/Api";

import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";

import BApi from "@/sdk/BApi";
import {
  type PropertyValueScope,
  PropertyValueScope as PropertyValueScopeEnum,
  PropertyValueScopeLabel,
  propertyValueScopes,
} from "@/sdk/constants";

export type PluginUiDescriptor = BakabaseModulesPluginHostAbstractionsModelsPluginUiDescriptor;
export type PluginStatusSummary = BakabaseModulesPluginHostAbstractionsModelsPluginStatusSummary;
export type ProviderSlotEntry = BakabaseModulesPluginHostAbstractionsModelsProviderSlotEntry;
export type PluginSlotBindingSummary =
  BakabaseModulesPluginHostAbstractionsModelsPluginSlotBindingSummary;
export type PluginFormSchema = BakabasePluginAbstractionsSchemaPluginFormSchema;
export type PluginFormFieldSchema = BakabasePluginAbstractionsSchemaPluginFormFieldSchema;
export type PluginSelectOption = BakabasePluginAbstractionsSchemaPluginSelectOption;
export type PluginHoldingTableSchema = BakabasePluginAbstractionsSchemaPluginHoldingTableSchema;
export type PluginHoldingColumnSchema = BakabasePluginAbstractionsSchemaPluginHoldingColumnSchema;
export type PluginHoldingRowActionSchema =
  BakabasePluginAbstractionsSchemaPluginHoldingRowActionSchema;
export type PlatformHoldingViewModel =
  BakabaseModulesPluginHostAbstractionsModelsPlatformHoldingViewModel;
export type PluginFeedSource = BakabaseModulesPluginHostAbstractionsModelsPluginFeedSource;
export type PluginFeedPackageEntry =
  BakabaseModulesPluginHostAbstractionsModelsPluginFeedPackageEntry;
export type PluginFeedIndex = BakabaseModulesPluginHostAbstractionsModelsPluginFeedIndex;

export const PluginSchemaFieldKind = {
  Text: 1 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  Secret: 2 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  Number: 3 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  Boolean: 4 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  Select: 5 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  MultiSelect: 6 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  CookieCapture: 7 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  NamingTemplate: 8 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
  RemoteSelect: 9 as BakabasePluginAbstractionsSchemaPluginSchemaFieldKind,
} as const;

export const PluginLoadState = {
  Loaded: 1 as BakabaseModulesPluginHostAbstractionsModelsPluginLoadState,
  Disabled: 2 as BakabaseModulesPluginHostAbstractionsModelsPluginLoadState,
  Failed: 3 as BakabaseModulesPluginHostAbstractionsModelsPluginLoadState,
  StagedForInstall: 4 as BakabaseModulesPluginHostAbstractionsModelsPluginLoadState,
  StagedForUninstall: 5 as BakabaseModulesPluginHostAbstractionsModelsPluginLoadState,
} as const;

export const ProviderSlotKind = {
  PropertyValueScope: 1 as BakabasePluginAbstractionsSlotsProviderSlotKind,
  Enhancer: 2 as BakabasePluginAbstractionsSlotsProviderSlotKind,
  ResourceSource: 3 as BakabasePluginAbstractionsSlotsProviderSlotKind,
  ThirdParty: 4 as BakabasePluginAbstractionsSlotsProviderSlotKind,
} as const;

export const PluginRuntimeKind = {
  DotNetAssembly: 1,
  JavaScriptRule: 2,
} as const;

export const PluginCapabilityFlags = {
  None: 0,
  AuthHttp: 1 << 0,
  Enhancer: 1 << 1,
  PlatformHoldings: 1 << 2,
  Downloader: 1 << 3,
  Subscription: 1 << 4,
  PostParser: 1 << 5,
  Userscript: 1 << 6,
  Actions: 1 << 7,
  IdentityLookup: 1 << 8,
  Workflow: 1 << 9,
} as const;

interface PluginsStoreState {
  descriptors: PluginUiDescriptor[];
  descriptorsLoaded: boolean;
  descriptorsLoading: boolean;
  valueScopes: ProviderSlotEntry[];
  valueScopesLoaded: boolean;
  valueScopesLoading: boolean;
  setValueScopes: (entries: ProviderSlotEntry[]) => void;
  setDescriptors: (entries: PluginUiDescriptor[]) => void;
  refreshDescriptors: (locale?: string) => Promise<PluginUiDescriptor[]>;
  refreshValueScopes: () => Promise<ProviderSlotEntry[]>;
  ensureValueScopesLoaded: () => void;
  ensureDescriptorsLoaded: (locale?: string) => void;
}

let inFlightScopes: Promise<ProviderSlotEntry[]> | null = null;
let inFlightDescriptors: Promise<PluginUiDescriptor[]> | null = null;

export const usePluginsStore = create<PluginsStoreState>((set, get) => ({
  descriptors: [],
  descriptorsLoaded: false,
  descriptorsLoading: false,
  valueScopes: [],
  valueScopesLoaded: false,
  valueScopesLoading: false,
  setValueScopes: (entries) =>
    set({ valueScopes: entries, valueScopesLoaded: true, valueScopesLoading: false }),
  setDescriptors: (entries) =>
    set({ descriptors: entries, descriptorsLoaded: true, descriptorsLoading: false }),
  refreshDescriptors: async (locale?: string) => {
    set({ descriptorsLoading: true });
    try {
      const rsp = await BApi.plugins?.getPluginUiDescriptors?.(locale ? { locale } : undefined);
      const next = Array.isArray(rsp?.data) ? rsp.data : [];

      if (rsp && !rsp.code && Array.isArray(rsp.data)) {
        set({ descriptors: next, descriptorsLoaded: true });
      }

      return next;
    } catch {
      return get().descriptors;
    } finally {
      set({ descriptorsLoading: false });
    }
  },
  refreshValueScopes: async () => {
    set({ valueScopesLoading: true });
    try {
      const rsp = await BApi.plugins?.getInstanceValueScopes?.();
      const next = Array.isArray(rsp?.data) ? rsp.data : [];

      if (rsp && !rsp.code && Array.isArray(rsp.data)) {
        set({ valueScopes: next, valueScopesLoaded: true });
      }

      return next;
    } catch {
      return get().valueScopes;
    } finally {
      set({ valueScopesLoading: false });
    }
  },
  ensureValueScopesLoaded: () => {
    const state = get();

    if (state.valueScopesLoaded || state.valueScopesLoading || inFlightScopes) return;
    inFlightScopes = state.refreshValueScopes().finally(() => {
      inFlightScopes = null;
    });
  },
  ensureDescriptorsLoaded: (locale?: string) => {
    const state = get();

    if (state.descriptorsLoaded || state.descriptorsLoading || inFlightDescriptors) return;
    inFlightDescriptors = state.refreshDescriptors(locale).finally(() => {
      inFlightDescriptors = null;
    });
  },
}));

/**
 * Resolves a localized display name for any PropertyValueScope integer slot ID:
 * - Known built-in enum slots use their translated `PropertyValueScope.<Label>` key.
 * - Dynamic plugin slots (>= 10000), user-created custom scopes (`user.scope-*`), and
 *   unbound historical slots use the slot registry's `effectiveDisplayName`.
 */
export function resolveDynamicScopeLabel(
  scope: PropertyValueScope | number,
  t: TFunction,
  valueScopes?: readonly ProviderSlotEntry[],
): string {
  const knownLabel = PropertyValueScopeLabel[scope as PropertyValueScope];

  if (knownLabel) {
    return t<string>(`PropertyValueScope.${knownLabel}`);
  }

  const entries = valueScopes ?? usePluginsStore.getState().valueScopes;
  const entry = entries.find((s) => s.slotId === scope);

  if (entry) {
    const name = entry.effectiveDisplayName || entry.displayName;

    if (entry.isUnboundLegacy && name && !name.includes(`#${entry.slotId}`)) {
      return `${name} (#${entry.slotId})`;
    }

    if (name) return name;
  }

  return t<string>("resourceProfile.scopePriority.unknownScope", { id: scope });
}

/**
 * Checks whether a plugin-backed integer slot is currently active according to loaded UI descriptors.
 * Falls back to `true` before descriptors have finished loading so initial paint and legacy unit tests
 * without a mocked plugin endpoint do not flicker or drop routes unexpectedly.
 */
export function isPluginSlotActiveInDescriptors(
  descriptors: readonly PluginUiDescriptor[],
  descriptorsLoaded: boolean,
  kind: number,
  slotId: number,
): boolean {
  if (!descriptorsLoaded) return true;

  return descriptors.some((d) =>
    d.slotBindings.some((b) => b.kind === kind && b.slotId === slotId),
  );
}

export interface AvailableValueScopeOption {
  value: PropertyValueScope;
  label: string;
  isBuiltin: boolean;
  isUserCustom: boolean;
  isUnboundLegacy: boolean;
}

/**
 * Returns the list of PropertyValueScope layers enabled on this Bakabase instance,
 * automatically falling back to compile-time `propertyValueScopes` before runtime
 * slot metadata arrives so synchronous renders and legacy tests remain deterministic.
 */
export function useAvailableValueScopes(): AvailableValueScopeOption[] {
  const { t } = useTranslation();
  const valueScopes = usePluginsStore((s) => s.valueScopes);
  const valueScopesLoaded = usePluginsStore((s) => s.valueScopesLoaded);
  const ensureValueScopesLoaded = usePluginsStore((s) => s.ensureValueScopesLoaded);

  useEffect(() => {
    ensureValueScopesLoaded();
  }, [ensureValueScopesLoaded]);

  return useMemo(() => {
    if (!valueScopesLoaded || valueScopes.length === 0) {
      return propertyValueScopes.map((s) => ({
        value: s.value,
        label: t<string>(`PropertyValueScope.${s.label}`),
        isBuiltin: true,
        isUserCustom: false,
        isUnboundLegacy: false,
      }));
    }

    return valueScopes
      .filter((s) => s.slotId === PropertyValueScopeEnum.Manual || s.isEnabled !== false)
      .map((s) => ({
        value: s.slotId as PropertyValueScope,
        label: resolveDynamicScopeLabel(s.slotId, t, valueScopes),
        isBuiltin: s.isBuiltin,
        isUserCustom: s.isUserCustom,
        isUnboundLegacy: s.isUnboundLegacy,
      }));
  }, [t, valueScopes, valueScopesLoaded]);
}
