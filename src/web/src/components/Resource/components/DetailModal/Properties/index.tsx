"use client";

import type { Property, Resource } from "@/core/models/Resource";
import type { PropertyContainerProps } from "@/components/Resource/components/DetailModal/Properties/PropertyContainer";
import type { IProperty } from "@/components/Property/models";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useUpdate } from "react-use";

import { PropertyPool, PropertyValueScope, propertyValueScopes } from "@/sdk/constants";
import { useResourceOptionsStore, useUiOptionsStore } from "@/stores/options";
import PropertyContainer from "@/components/Resource/components/DetailModal/Properties/PropertyContainer";
import { buildEffectiveScopePriority, isNonEmptyValue, selectScopedValue } from "@/core/models/Resource";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { useOwnerResourceDisplayOptions } from "@/features/management/useOwnerResourceDisplayOptions";
import { buildLogger } from "@/components/utils";
import { deserializeStandardValue } from "@/components/StandardValue/helpers";
import { Divider, Masonry } from "@/components/bakaui";

type ColumnCount = 1 | 2 | 3;
const COLUMN_GAP = 24;

type Props = {
  resource: Resource;
  reload: () => Promise<any>;
  className?: string;
  restrictedPropertyPool?: PropertyPool;
  restrictedPropertyIds?: number[];
  propertyInnerDirection?: "hoz" | "ver";
  hidePropertyName?: boolean;
  propertyClassNames?: PropertyContainerProps["classNames"];
  noPropertyContent?: any;
  sortable?: boolean;
  columns?: ColumnCount;
  /** Render each property inside a card surface. */
  card?: boolean;
  /** Group empty bound properties into a compact collapsible strip below filled properties. */
  collapseEmpty?: boolean;
  /** Controlled expanded state for empty bound properties when `collapseEmpty` is enabled. */
  showEmpty?: boolean;
  onShowEmptyChange?: (show: boolean) => void;
};

type PropertyRenderContext = {
  property: IProperty;
  propertyValues: Property;
  propertyPool: PropertyPool;
  visible: boolean;
  order: number;
};

export type RenderContext = PropertyRenderContext[];

const log = buildLogger("Properties");
const Properties = (props: Props) => {
  const BApi = useResourceApi();
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const ownerDisplayOptions = useOwnerResourceDisplayOptions();
  const {
    resource,
    className,
    reload,
    restrictedPropertyPool,
    restrictedPropertyIds,
    propertyInnerDirection = "hoz",
    hidePropertyName = false,
    propertyClassNames,
    noPropertyContent,
    sortable = false,
    columns = 2,
    card = false,
    collapseEmpty = false,
    showEmpty: controlledShowEmpty,
    onShowEmptyChange,
  } = props;
  const { t } = useTranslation();
  const forceUpdate = useUpdate();
  const [internalShowEmpty, setInternalShowEmpty] = useState(false);
  const [pinnedEmptyKeys, setPinnedEmptyKeys] = useState<Set<string>>(() => new Set());
  const showEmpty = controlledShowEmpty ?? internalShowEmpty;
  const setShowEmpty = (next: boolean) => {
    if (controlledShowEmpty === undefined) setInternalShowEmpty(next);
    onShowEmptyChange?.(next);
  };
  const cps = resource.properties;
  const resourceOptions = useResourceOptionsStore((state) => state.data);
  const [valueScopePriority, setValueScopePriority] = useState<PropertyValueScope[]>([]);
  const [builtinPropertyMap, setBuiltinPropertyMap] = useState<Record<number, IProperty>>({});
  const [customPropertyMap, setCustomPropertyMap] = useState<Record<number, IProperty>>({});

  useEffect(() => {
    const c = isRemoteOwner
      ? ownerDisplayOptions.data?.propertyValueScopePriority
      : resourceOptions.propertyValueScopePriority;
    const vsp = c && c.length > 0 ? c.slice() : propertyValueScopes.map((s) => s.value);

    for (const scope of propertyValueScopes) {
      if (!vsp.includes(scope.value)) {
        if (scope.value == PropertyValueScope.Manual) {
          vsp.splice(0, 0, scope.value);
        } else {
          vsp.push(scope.value);
        }
      }
    }
    // console.log(vsp);
    setValueScopePriority(vsp);
  }, [resourceOptions.propertyValueScopePriority, isRemoteOwner, ownerDisplayOptions.data]);

  useEffect(() => {
    // @ts-ignore
    BApi.property.getPropertiesByPool(PropertyPool.Reserved | PropertyPool.Internal).then((r) => {
      const ps = r.data || [];

      setBuiltinPropertyMap(
        ps.reduce<Record<number, IProperty>>((s, t) => {
          // @ts-ignore
          s[t.id!] = t;

          return s;
        }, {}),
      );
    });

    if (restrictedPropertyPool == undefined || restrictedPropertyPool == PropertyPool.Custom) {
      const customPropertyMap = resource.properties?.[PropertyPool.Custom] || {};
      const customPropertyIds = Object.keys(customPropertyMap).map((x) => parseInt(x, 10));

      if (customPropertyIds.length > 0) {
        BApi.customProperty.getCustomPropertyByKeys({ ids: customPropertyIds }).then((r) => {
          const ps = r.data || [];

          setCustomPropertyMap(
            ps.reduce<Record<number, IProperty>>((s, t) => {
              // @ts-ignore
              s[t.id!] = t;

              return s;
            }, {}),
          );
        });
      }
    }
  }, []);

  const uiOptionsStore = useUiOptionsStore();

  const preferenceMap = React.useMemo(() => {
    const map = new Map<string, NonNullable<Resource["scopePreferences"]>[number]>();

    for (const p of resource.scopePreferences ?? []) {
      map.set(`${p.propertyPool}-${p.propertyId}`, p);
    }

    return map;
  }, [resource.scopePreferences]);

  if (!cps || Object.keys(cps).length == 0) {
    return (
      noPropertyContent ?? (
        <div className={"opacity-60"}>
          {t<string>(
            "There is no property bound yet, you can bind properties in resource profile.",
          )}
        </div>
      )
    );
  }

  const onValueChange = async (propertyId: number, isCustomProperty: boolean, value?: string) => {
    await BApi.resource.putResourcePropertyValue(resource.id, {
      value,
      isCustomProperty,
      propertyId,
    });
    reload();

    // Auto-add to quick-set context menu config if enabled
    const resourceUiOptions = uiOptionsStore.data?.resource;

    if (!isRemoteOwner && resourceUiOptions?.autoAddRecentPropertyValues && value) {
      const pool = isCustomProperty ? PropertyPool.Custom : PropertyPool.Reserved;
      const items = [...(resourceUiOptions.customContextMenuItems ?? [])];
      const itemKey = `${pool}-${propertyId}`;
      let itemIndex = items.findIndex(
        (i: any) => `${i.property?.pool}-${i.property?.id}` === itemKey,
      );

      if (itemIndex === -1) {
        // Property not in config yet, add it
        items.push({ property: { pool, id: propertyId }, presetValues: [value] });
      } else {
        // Property exists, add value if not already present
        const existing = items[itemIndex];
        const presets = existing.presetValues ?? [];

        if (!presets.includes(value)) {
          items[itemIndex] = { ...existing, presetValues: [...presets, value] };
        } else {
          return; // Already present, nothing to do
        }
      }

      await uiOptionsStore.patch({
        resource: { ...resourceUiOptions, customContextMenuItems: items },
      });
    }
  };

  log(props, "reserved property map", builtinPropertyMap);

  const buildRenderContext = () => {
    const renderContext: RenderContext = [];

    Object.keys(resource.properties ?? {}).forEach((propertyPoolStr) => {
      const pp = parseInt(propertyPoolStr, 10) as PropertyPool;

      if (restrictedPropertyPool != undefined && restrictedPropertyPool != pp) {
        return;
      }
      const propertyMap = resource.properties?.[pp] ?? {};

      Object.keys(propertyMap).forEach((idStr) => {
        const pId = parseInt(idStr, 10);

        if (restrictedPropertyIds != undefined && !restrictedPropertyIds.includes(pId)) {
          return;
        }

        const sp = propertyMap[pId];
        let property: IProperty | undefined;

        switch (pp) {
          case PropertyPool.Internal:
            break;
          case PropertyPool.Reserved:
            property = builtinPropertyMap[pId];
            break;
          case PropertyPool.Custom: {
            const p = customPropertyMap?.[pId];

            property = p;
            break;
          }
        }

        if (property) {
          renderContext.push({
            property,
            propertyPool: pp,
            propertyValues: sp!,
            visible: sp!.visible ?? false,
            order: sp!.order,
          });
        }
      });
    });

    return renderContext.sort((a, b) => a.order - b.order);
  };

  const resolveEffectivePriority = (pCtx: PropertyRenderContext) => {
    const preference = preferenceMap.get(`${pCtx.propertyPool}-${pCtx.property.id}`);

    return {
      preference,
      effectivePriority: buildEffectiveScopePriority(
        valueScopePriority,
        preference,
        pCtx.propertyValues.profileScopePriority,
      ),
    };
  };

  const hasPropertyValue = (pCtx: PropertyRenderContext) => {
    const { effectivePriority } = resolveEffectivePriority(pCtx);
    const selected = selectScopedValue(pCtx.propertyValues.values, effectivePriority);

    return isNonEmptyValue(selected?.aliasAppliedBizValue ?? selected?.bizValue);
  };

  const renderProperty = (pCtx: PropertyRenderContext, dashed = false) => {
    const { property, propertyValues, propertyPool } = pCtx;
    const { preference, effectivePriority } = resolveEffectivePriority(pCtx);

    // log(pCtx);
    return (
      <PropertyContainer
        key={`${propertyPool}-${property.id}`}
        card={card}
        categoryId={resource.categoryId}
        classNames={propertyClassNames}
        dashed={dashed}
        hidePropertyName={hidePropertyName}
        isLinked={pCtx.visible}
        layout="vertical"
        property={property}
        propertyPool={propertyPool}
        resourceId={resource.id}
        scopePreference={preference}
        valueScopePriority={effectivePriority}
        values={propertyValues.values}
        onValueChange={(sdv, sbv) => {
          const dv = deserializeStandardValue(sdv ?? null, property!.dbValueType!);
          const bv = deserializeStandardValue(sbv ?? null, property!.bizValueType!);

          log("OnValueChange", "dv", dv, "bv", bv, "sdv", sdv, "sbv", sbv, property);

          let manualValue = propertyValues.values?.find(
            (v) => v.scope == PropertyValueScope.Manual,
          );

          if (!manualValue) {
            manualValue = {
              scope: PropertyValueScope.Manual,
            };
            (propertyValues.values ??= []).push(manualValue);
          }
          manualValue.bizValue = bv;
          manualValue.aliasAppliedBizValue = bv;
          manualValue.value = dv;
          forceUpdate();

          onValueChange(property.id, property!.pool == PropertyPool.Custom, sdv);
        }}
        onValueScopePriorityChange={reload}
      />
    );
  };

  const renderContext = buildRenderContext();
  const visibleProperties = renderContext.filter((x) => x.visible);
  const invisibleProperties = renderContext.filter((x) => !x.visible);

  const filledVisibleProperties = collapseEmpty
    ? visibleProperties.filter(
        (p) => hasPropertyValue(p) || pinnedEmptyKeys.has(`${p.propertyPool}-${p.property.id}`),
      )
    : visibleProperties;
  const collapsedEmptyProperties = collapseEmpty
    ? visibleProperties.filter(
        (p) => !hasPropertyValue(p) && !pinnedEmptyKeys.has(`${p.propertyPool}-${p.property.id}`),
      )
    : [];

  const gridColumnGap = card ? "10px" : `${COLUMN_GAP}px`;
  const gridRowGap = card ? "10px" : "0.5rem";

  return (
    <div className="min-w-0">
      {propertyInnerDirection == "hoz" ? (
        <>
          {filledVisibleProperties.length > 0 && (
            <Masonry
              className={`${className ?? ""} min-w-0 overflow-visible`}
              columnGap={gridColumnGap}
              columns={Math.max(1, Math.min(columns, filledVisibleProperties.length))}
              rowGap={gridRowGap}
            >
              {filledVisibleProperties.map((pCtx) => (
                <div key={`${pCtx.propertyPool}-${pCtx.property.id}`}>
                  {renderProperty(pCtx, collapseEmpty && !hasPropertyValue(pCtx))}
                </div>
              ))}
            </Masonry>
          )}
          {collapseEmpty && collapsedEmptyProperties.length > 0 && (
            <div
              className={`${filledVisibleProperties.length > 0 ? "mt-3" : ""} rounded-xl border border-dashed border-default-300/70 bg-default-50/30 p-3`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-default-500">
                <span>
                  {t("resource.detail.emptyPropertiesSummary", {
                    count: collapsedEmptyProperties.length,
                  })}
                </span>
                <button
                  className="cursor-pointer font-medium text-primary hover:underline"
                  type="button"
                  onClick={() => setShowEmpty(!showEmpty)}
                >
                  {t(
                    showEmpty
                      ? "resource.detail.collapseEmptyProperties"
                      : "resource.detail.expandEmptyProperties",
                  )}
                </button>
              </div>
              {showEmpty ? (
                <div className="mt-2.5">
                  <Masonry
                    className={`${className ?? ""} min-w-0 overflow-visible`}
                    columnGap={gridColumnGap}
                    columns={Math.max(1, Math.min(columns, collapsedEmptyProperties.length))}
                    rowGap={gridRowGap}
                  >
                    {collapsedEmptyProperties.map((pCtx) => (
                      <div key={`${pCtx.propertyPool}-${pCtx.property.id}`}>
                        {renderProperty(pCtx, true)}
                      </div>
                    ))}
                  </Masonry>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {collapsedEmptyProperties.map((pCtx) => {
                    const key = `${pCtx.propertyPool}-${pCtx.property.id}`;

                    return (
                      <button
                        key={key}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-default-200/80 bg-default-50/70 px-2.5 py-1 text-xs text-default-600 transition-colors hover:border-primary/60 hover:bg-primary/10 hover:text-primary"
                        type="button"
                        onClick={() =>
                          setPinnedEmptyKeys((prev) => {
                            const next = new Set(prev);

                            next.add(key);

                            return next;
                          })
                        }
                      >
                        <span aria-hidden className="opacity-60">+</span>
                        <span>{pCtx.property.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {invisibleProperties.length > 0 && (
            <>
              <div className="my-3 flex items-center gap-2">
                {(filledVisibleProperties.length > 0 || collapsedEmptyProperties.length > 0) && (
                  <Divider className="flex-1" />
                )}
                <span className="min-w-0 text-xs leading-relaxed text-default-500">
                  {t("The following properties are not bound to resource profiles")}
                </span>
                {(filledVisibleProperties.length > 0 || collapsedEmptyProperties.length > 0) && (
                  <Divider className="flex-1" />
                )}
              </div>
              <Masonry
                className={`${className ?? ""} min-w-0 overflow-visible`}
                columnGap={gridColumnGap}
                columns={Math.max(1, Math.min(columns, invisibleProperties.length))}
                rowGap={gridRowGap}
              >
                {invisibleProperties.map((pCtx) => (
                  <div key={`${pCtx.propertyPool}-${pCtx.property.id}`}>{renderProperty(pCtx)}</div>
                ))}
              </Masonry>
            </>
          )}
        </>
      ) : (
        <div className={"flex flex-col gap-4"}>
          {visibleProperties.map((pCtx) => (
            <div key={`${pCtx.propertyPool}-${pCtx.property.id}`} className={"flex flex-col gap-2"}>
              {renderProperty(pCtx)}
            </div>
          ))}
          {invisibleProperties.length > 0 && (
            <>
              <div className="my-1 flex items-center gap-2">
                {visibleProperties.length > 0 && <Divider className="flex-1" />}
                <span className="min-w-0 text-xs leading-relaxed text-default-500">
                  {t("The following properties are not bound to resource profiles")}
                </span>
                {visibleProperties.length > 0 && <Divider className="flex-1" />}
              </div>
              {invisibleProperties.map((pCtx) => (
                <div
                  key={`${pCtx.propertyPool}-${pCtx.property.id}`}
                  className={"flex flex-col gap-2"}
                >
                  {renderProperty(pCtx)}
                </div>
              ))}
            </>
          )}
        </div>
      )}
      {renderContext.length == 0 ? noPropertyContent : null}
    </div>
  );
};

Properties.displayName = "Properties";

export default Properties;
