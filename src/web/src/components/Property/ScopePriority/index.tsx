"use client";

import type { IProperty } from "@/components/Property/models";
import type { DestroyableProps } from "@/components/bakaui/types";
import type { Order, PreviewResource, Target } from "./scopeOrder";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineArrowLeft, AiOutlineEye, AiOutlineGlobal, AiOutlineUndo } from "react-icons/ai";
import { MdOutlineArticle, MdOutlineLabel } from "react-icons/md";

import { useValueScopePriority } from "./useScopePriority";
import {
  asOrder,
  keyOf,
  levelOf,
  preferenceKey,
  propertyRows,
  replaceVisibleSources,
  scopeOrderState,
} from "./scopeOrder";
import OrderEditor from "./OrderEditor";
import Preview from "./Preview";
import ScopeValues from "./ScopeValues";
import PropertyPicker from "./PropertyPicker";

import { globalScopeKey, resourceScopeKey } from "@/core/models/Resource";
import { Button, Modal } from "@/components/bakaui";
import { Button as NextButton } from "@/components/bakaui-next";
import InstanceValueScopesPanel from "@/components/PluginHost/InstanceValueScopesPanel";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { patchOwnerResourceScopePriority } from "@/features/management/useOwnerResourceDisplayOptions";
import { PropertyPool } from "@/sdk/constants";
import { useResourceOptionsStore } from "@/stores/options";
import { refreshScopeDisplays } from "@/stores/resourceEntities";

type Props = DestroyableProps & {
  resource?: PreviewResource;
  properties?: IProperty[];
  initialTarget?: Target;
  onSaved?: () => Promise<void>;
};

const levels = [
  { id: "global", icon: AiOutlineGlobal },
  { id: "globalProperty", icon: MdOutlineLabel },
  { id: "resource", icon: MdOutlineArticle },
  { id: "property", icon: MdOutlineLabel },
] as const;

export default function ScopePriorityModal({
  resource,
  properties,
  initialTarget,
  onSaved,
  onDestroyed,
}: Props) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const owner = useResourceOwner();
  const updateOptions = useResourceOptionsStore((s) => s.update);
  const { fullPriority, defaultPriority, rules, hiddenScopes, isRegisteredScope } =
    useValueScopePriority();
  const [catalog, setCatalog] = useState(properties);
  const [target, setTarget] = useState<Target>(resource ? (initialTarget ?? "resource") : "global");
  const level = levelOf(target);
  const globalProperty = level === "globalProperty";
  const isGlobal = level === "global";
  const isProperty = typeof target !== "string";
  const [lastProperty, setLastProperty] = useState(
    typeof initialTarget === "object" ? initialTarget : undefined,
  );
  const resourceRows = useMemo(() => propertyRows(resource), [resource]);
  const allRows = useMemo(() => propertyRows(resource, catalog), [resource, catalog]);
  const rows = globalProperty ? allRows : resourceRows;

  useEffect(() => {
    if (!globalProperty || catalog) return;
    let active = true;

    // A global rule may target a property that has no values on the sample resource.
    api.property
      .getPropertiesByPool(PropertyPool.All)
      .then((response) => {
        if (active && response.data) setCatalog(response.data as IProperty[]);
      })
      .catch(() => {
        /* The owner SDK reports the error. The resource's own rows remain usable. */
      });

    return () => {
      active = false;
    };
  }, [globalProperty, catalog, api]);

  const [pending, setPending] = useState<Target | "sources">();
  const [showSources, setShowSources] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<Order | null>();
  const { current, order, dirty, selected, used, preview, inheritedFrom } = useMemo(
    () =>
      scopeOrderState(
        resource,
        fullPriority,
        rows,
        target,
        draft,
        rules,
        hiddenScopes,
        isRegisteredScope,
      ),
    [resource, fullPriority, rows, target, draft, rules, hiddenScopes, isRegisteredScope],
  );
  const disabled = saving || !!pending;
  const available = [...new Set([...fullPriority, ...order.map((p) => p.scope)])].filter(
    (scope) => !hiddenScopes.has(scope),
  );
  const visibleOrder = order.filter((p) => !hiddenScopes.has(p.scope));
  const editOrder = (next: Order) => setDraft(replaceVisibleSources(order, next, hiddenScopes));
  const defaults = asOrder([...new Set([...defaultPriority, ...fullPriority])]);
  const visibleDefaults = defaults.filter((p) => !hiddenScopes.has(p.scope));
  const canManageSources = isGlobal && (!owner || owner.isLocal);
  const managingSources = canManageSources && showSources;
  const saveLabel = globalProperty
    ? "resource.scopeOrder.saveGlobalProperty"
    : isGlobal
      ? "resourceProfile.globalScopePriority.save"
      : isProperty
        ? "resource.scopeOrder.saveProperty"
        : "resource.scopeOrder.save";

  const targetFor = (id: (typeof levels)[number]["id"]): Target | undefined => {
    if (id === "resource" || id === "global") return id;
    const choices = id === "property" ? resourceRows : allRows;
    const row = choices.find((r) => lastProperty && keyOf(r) === keyOf(lastProperty)) ?? choices[0];

    return row && { pool: row.pool, id: row.id, global: id === "globalProperty" };
  };
  const switchTo = (next: Target | "sources") => {
    setPending(undefined);
    setDraft(undefined);
    setExpanded(false);
    setShowSources(next === "sources");
    if (next === "sources") return;
    if (typeof next === "object") setLastProperty(next);
    setTarget(next);
  };
  const requestSwitch = (next: Target | "sources") => {
    if (
      !managingSources &&
      next !== "sources" &&
      levelOf(next) === level &&
      keyOf(next) === keyOf(target)
    )
      return;
    if (dirty) setPending(next);
    else switchTo(next);
  };
  const check = (response: { code?: number; message?: string }) => {
    if (response.code !== 0)
      throw new Error(response.message || t<string>("resource.scopeOrder.saveFailed"));
  };
  const save = async () => {
    if (!dirty || disabled || managingSources) return;
    setSaving(true);
    try {
      if (target === "global" || (typeof target === "object" && target.global)) {
        // Preserve the legacy payload for a simple, complete reorder. Saving it
        // also clears a previously restricted global rule.
        const scopes = order.map((p) => p.scope);
        const simple =
          target === "global" &&
          scopes.length === defaults.length &&
          order.every((p) => p.fallbackOnEmpty);
        const key = target === "global" ? resourceScopeKey : preferenceKey(target);
        const patch = simple
          ? { propertyValueScopePriority: scopes }
          : { propertyScopePreference: { ...key, priorities: current ?? [] } };

        if (owner && !owner.isLocal) {
          await patchOwnerResourceScopePriority(owner, patch);
        } else {
          check(await api.options.patchResourceOptions(patch));
          const ruleKey = target === "global" ? globalScopeKey : keyOf(target);
          const updated = { ...rules };

          if (current && !simple) updated[ruleKey] = current;
          else delete updated[ruleKey];
          updateOptions({
            ...(target === "global" ? { propertyValueScopePriority: scopes } : {}),
            ...(!simple || rules?.[globalScopeKey] ? { propertyScopePriorities: updated } : {}),
          });
        }
      } else if (resource) {
        const key = preferenceKey(target);

        check(
          current
            ? await api.resource.putResourcePropertyValueScopePreference(resource.id, {
                ...key,
                priorities: current,
              })
            : await api.resource.deleteResourcePropertyValueScopePreference(resource.id, key),
        );
      }
      if (isGlobal || globalProperty) void refreshScopeDisplays(owner);
      await onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const hint = globalProperty
    ? "resource.scopeOrder.globalPropertyHint"
    : isGlobal
      ? resource
        ? "resource.scopeOrder.globalHint"
        : "resourceProfile.globalScopePriority.scopeHint"
      : isProperty
        ? "resource.scopeOrder.propertyHint"
        : current
          ? "resource.scopeOrder.customHint"
          : "resource.scopeOrder.defaultHint";
  const affectedByOverride =
    globalProperty &&
    resource &&
    ["individual", "resource", "profile"].includes(preview[0]?.source);

  return (
    <Modal
      defaultVisible
      classNames={{
        base: resource ? "h-[min(740px,90dvh)]" : undefined,
        footer: "flex-wrap",
        body: "gap-3",
      }}
      footer={{
        actions: managingSources ? ["cancel"] : ["cancel", "ok"],
        cancelProps: {
          children: t<string>(managingSources ? "common.action.close" : "common.action.cancel"),
          color: "default",
          isDisabled: saving,
        },
        okProps: { children: t<string>(saveLabel), isDisabled: !dirty || disabled },
      }}
      hideCloseButton={saving}
      isDismissable={!saving}
      isKeyboardDismissDisabled={saving}
      size={resource ? "4xl" : "md"}
      title={
        <div className="min-w-0 pr-6">
          {t<string>(
            resource
              ? "property.scopePreference.title"
              : "resourceProfile.globalScopePriority.title",
          )}
          {resource && (
            <div className="mt-1 truncate text-sm font-normal text-default-500">
              {owner && !owner.isLocal && `${owner.name} · `}#{resource.id}
              {resource.displayName && ` · ${resource.displayName}`}
            </div>
          )}
        </div>
      }
      onDestroyed={onDestroyed}
      onOk={save}
    >
      {(resource || properties) && (
        <div
          aria-label={t<string>("resource.scopeOrder.level")}
          className={`grid shrink-0 grid-cols-2 gap-1 rounded-xl bg-default-100 p-1 ${resource ? "sm:grid-cols-4" : ""}`}
          role="group"
        >
          {levels
            .filter(({ id }) => resource || id === "global" || id === "globalProperty")
            .map(({ id, icon: Icon }) => {
              const next = targetFor(id);

              return (
                <Button
                  key={id}
                  aria-pressed={level === id}
                  className="min-w-0 gap-1.5 px-1"
                  color={level === id ? "primary" : "default"}
                  isDisabled={disabled || !next}
                  size="sm"
                  startContent={<Icon aria-hidden className="shrink-0 text-base" />}
                  variant={level === id ? "solid" : "light"}
                  onPress={() => next && requestSwitch(next)}
                >
                  {t<string>(`resource.scopeOrder.tab.${id}`)}
                </Button>
              );
            })}
        </div>
      )}
      {pending ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 p-2 text-sm"
          role="alert"
        >
          <span className="mr-auto">{t<string>("resource.scopeOrder.discardHint")}</span>
          <Button size="sm" variant="light" onPress={() => setPending(undefined)}>
            {t<string>("resource.scopeOrder.keepEditing")}
          </Button>
          <Button color="warning" size="sm" variant="flat" onPress={() => switchTo(pending)}>
            {t<string>("resource.scopeOrder.discard")}
          </Button>
        </div>
      ) : (
        <div
          className={`flex min-h-10 shrink-0 flex-wrap items-center gap-2 text-xs leading-5 text-default-600 ${isGlobal || globalProperty ? "rounded-lg bg-primary/5 px-3 py-2" : ""}`}
        >
          {selected && (
            <PropertyPicker
              disabled={saving}
              rows={rows}
              selected={selected}
              onSelect={(key) => requestSwitch({ ...key, global: globalProperty })}
            />
          )}
          <span className="min-w-48 flex-1">
            {t<string>(managingSources ? "resourceProfile.valueSources.hint" : hint)}
          </span>
        </div>
      )}

      <div
        className={
          resource
            ? "grid min-w-0 gap-5 sm:min-h-0 sm:flex-1 sm:grid-cols-[minmax(0,10fr)_minmax(0,11fr)] sm:grid-rows-[minmax(0,1fr)]"
            : ""
        }
      >
        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="mb-1 flex min-h-8 flex-wrap items-center justify-between gap-1">
            <h3 className="mr-auto text-sm font-semibold">
              {t<string>(
                managingSources
                  ? "resourceProfile.valueSources.title"
                  : "resource.scopeOrder.order",
              )}
            </h3>
            {canManageSources && (
              <NextButton
                aria-expanded={managingSources}
                intent="ghost"
                isDisabled={disabled}
                size="sm"
                startContent={
                  managingSources ? (
                    <AiOutlineArrowLeft aria-hidden />
                  ) : (
                    <AiOutlineEye aria-hidden />
                  )
                }
                onPress={() => requestSwitch(managingSources ? "global" : "sources")}
              >
                {t<string>(
                  managingSources
                    ? "resourceProfile.valueSources.back"
                    : "resourceProfile.valueSources.action",
                )}
              </NextButton>
            )}
            {!isGlobal && (
              <span className="mr-auto ml-1 text-xs text-default-500">
                {current
                  ? t<string>("resource.scopeOrder.custom")
                  : isProperty
                    ? t<string>("resource.scopeOrder.inheritedFrom", {
                        source: t<string>(`resource.scopeOrder.${inheritedFrom}`),
                      })
                    : t<string>("resource.scopeOrder.inherit")}
              </span>
            )}
            {!managingSources && (
              <Button
                className="px-2"
                color="primary"
                isDisabled={
                  disabled ||
                  (isGlobal &&
                    visibleOrder.length === visibleDefaults.length &&
                    visibleOrder.every(
                      (p, i) => p.scope === visibleDefaults[i]?.scope && p.fallbackOnEmpty,
                    ))
                }
                size="sm"
                startContent={current ? <AiOutlineUndo /> : undefined}
                variant="light"
                onPress={() =>
                  isGlobal ? editOrder(visibleDefaults) : setDraft(current ? null : order)
                }
              >
                {t<string>(
                  isGlobal
                    ? "resource.scopeOrder.resetGlobal"
                    : current
                      ? "resource.scopeOrder.inherit"
                      : "resourceProfile.scopePriority.customize",
                )}
              </Button>
            )}
          </div>
          {managingSources ? (
            <InstanceValueScopesPanel
              onBusyChange={setSaving}
              onChanged={() => {
                void refreshScopeDisplays(owner);
                void onSaved?.();
              }}
            />
          ) : (
            <>
              <OrderEditor
                key={level + keyOf(target)}
                available={available}
                disabled={disabled}
                expanded={expanded}
                order={visibleOrder}
                used={isGlobal || globalProperty ? new Set(available) : used}
                onChange={editOrder}
                onExpandedChange={setExpanded}
              />
              <p className="mt-2 shrink-0 text-xs leading-5 text-default-500">
                {t<string>("resource.scopeOrder.reorderHint")}
              </p>
            </>
          )}
        </section>
        {resource && (
          <section className="flex min-h-0 min-w-0 flex-col sm:border-l sm:border-divider sm:pl-5">
            {selected ? (
              <>
                {affectedByOverride && (
                  <p className="mb-2 rounded-lg bg-default-100 px-3 py-2 text-xs leading-5 text-default-600">
                    {t<string>("resource.scopeOrder.higherPriority", {
                      source: t<string>(
                        preview[0].source === "individual"
                          ? "resource.scopeOrder.tab.property"
                          : preview[0].source === "resource"
                            ? "resource.scopeOrder.tab.resource"
                            : "resource.scopeOrder.profile",
                      ),
                    })}
                  </p>
                )}
                <ScopeValues
                  key={level + keyOf(target)}
                  disabled={disabled}
                  expanded={!globalProperty && (expanded || !used.size)}
                  row={preview[0]}
                  scopes={[...new Set([...visibleOrder.map((p) => p.scope), ...available])]}
                  onUseOnly={(scope) => editOrder(asOrder([scope]))}
                />
              </>
            ) : (
              <Preview
                disabled={disabled}
                global={isGlobal}
                rows={preview}
                onSelect={(key) => requestSwitch({ ...key, global: isGlobal })}
              />
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}
