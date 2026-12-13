"use client";

import type { DestroyableProps } from "@/components/bakaui/types";
import type { Order, PreviewResource, Target } from "./scopeOrder";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineGlobal, AiOutlineUndo } from "react-icons/ai";
import { MdOutlineArticle, MdOutlineLabel } from "react-icons/md";

import { useValueScopePriority } from "./useScopePriority";
import { asOrder, keyOf, preferenceKey, propertyRows, scopeOrderState } from "./scopeOrder";
import OrderEditor from "./OrderEditor";
import Preview from "./Preview";
import ScopeValues from "./ScopeValues";

import { Button, ButtonGroup, Modal, Select } from "@/components/bakaui";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { patchOwnerResourceScopePriority } from "@/features/management/useOwnerResourceDisplayOptions";
import { propertyValueScopes } from "@/sdk/constants";
import { useResourceOptionsStore } from "@/stores/options";

type Props = DestroyableProps & {
  resource?: PreviewResource;
  initialTarget?: Target;
  onSaved?: () => Promise<void>;
};

const levels = [
  { id: "global", icon: AiOutlineGlobal },
  { id: "resource", icon: MdOutlineArticle },
  { id: "property", icon: MdOutlineLabel },
] as const;

export default function ScopePriorityModal({
  resource,
  initialTarget,
  onSaved,
  onDestroyed,
}: Props) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const owner = useResourceOwner();
  const updateOptions = useResourceOptionsStore((s) => s.update);
  const globalPriority = useValueScopePriority();
  const rows = useMemo(() => propertyRows(resource), [resource]);
  const [target, setTarget] = useState<Target>(resource ? (initialTarget ?? "resource") : "global");
  const [lastProperty, setLastProperty] = useState(
    typeof initialTarget === "object" ? initialTarget : rows[0],
  );
  const [pending, setPending] = useState<Target>();
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<Order | null>();
  const level = typeof target === "string" ? target : "property";
  const { current, order, dirty, selected, used, preview, saved } = useMemo(
    () => scopeOrderState(resource, globalPriority, rows, target, draft),
    [resource, globalPriority, rows, target, draft],
  );
  const disabled = saving || !!pending;
  const isGlobal = target === "global";
  const isProperty = typeof target !== "string";
  const available = [...new Set([...globalPriority, ...order.map((p) => p.scope)])];
  const defaults = asOrder([
    ...new Set([...propertyValueScopes.map((p) => p.value), ...globalPriority]),
  ]);
  const saveLabel = isGlobal
    ? "resourceProfile.globalScopePriority.save"
    : isProperty
      ? "resource.scopeOrder.saveProperty"
      : "resource.scopeOrder.save";

  const switchTo = (next: Target) => {
    setPending(undefined);
    setDraft(undefined);
    setExpanded(false);
    if (typeof next === "object") setLastProperty(next);
    setTarget(next);
  };
  const requestSwitch = (next: Target) => {
    if (keyOf(next) === keyOf(target)) return;
    if (dirty) setPending(next);
    else switchTo(next);
  };
  const check = (response: { code?: number; message?: string }) => {
    if (response.code !== 0)
      throw new Error(response.message || t<string>("resource.scopeOrder.saveFailed"));
  };
  const save = async () => {
    if (!dirty || disabled) return;
    setSaving(true);
    try {
      if (target === "global") {
        const scopes = order.map((p) => p.scope);

        if (owner && !owner.isLocal) {
          await patchOwnerResourceScopePriority(owner, scopes);
        } else {
          const update = { propertyValueScopePriority: scopes };

          check(await api.options.patchResourceOptions(update));
          updateOptions(update);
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
      await onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const hint = isGlobal
    ? resource
      ? "resource.scopeOrder.globalHint"
      : "resourceProfile.globalScopePriority.scopeHint"
    : isProperty
      ? "resource.scopeOrder.propertyHint"
      : current
        ? "resource.scopeOrder.customHint"
        : "resource.scopeOrder.defaultHint";
  const inherited = saved
    ? "resource"
    : selected?.property.profileScopePriority?.length
      ? "profile"
      : "global";

  return (
    <Modal
      defaultVisible
      classNames={{
        base: resource ? "h-[min(740px,90dvh)]" : undefined,
        footer: "flex-wrap",
        body: "gap-3",
      }}
      footer={{
        actions: ["cancel", "ok"],
        cancelProps: {
          children: t<string>("common.action.cancel"),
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
      {resource && (
        <ButtonGroup fullWidth aria-label={t<string>("resource.scopeOrder.level")} size="sm">
          {levels.map(({ id, icon: Icon }) => (
            <Button
              key={id}
              aria-pressed={level === id}
              className="min-w-0 gap-1 px-1"
              color={level === id ? "primary" : "default"}
              isDisabled={disabled || (id === "property" && !lastProperty)}
              startContent={<Icon aria-hidden className="shrink-0 text-base" />}
              variant="flat"
              onPress={() => requestSwitch(id === "property" ? lastProperty : id)}
            >
              {t<string>(`resource.scopeOrder.${id}`)}
            </Button>
          ))}
        </ButtonGroup>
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
          className={`flex min-h-10 shrink-0 flex-wrap items-center gap-2 text-xs leading-5 text-default-600 ${isGlobal ? "rounded-lg bg-primary/5 px-3 py-2" : ""}`}
        >
          {isProperty && (
            <Select
              disallowEmptySelection
              aria-label={t<string>("common.label.property")}
              className="w-full sm:w-48"
              dataSource={rows.map((r) => ({
                value: keyOf(r),
                label: r.property.name || `#${r.id}`,
              }))}
              isDisabled={saving}
              selectedKeys={[keyOf(target)]}
              size="sm"
              onSelectionChange={(keys) => {
                const next = rows.find((r) => keys !== "all" && keys.has(keyOf(r)));

                if (next) requestSwitch(next);
              }}
            />
          )}
          <span className="min-w-48 flex-1">{t<string>(hint)}</span>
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
            <h3 className="text-sm font-semibold">{t<string>("resource.scopeOrder.order")}</h3>
            {!isGlobal && (
              <span className="mr-auto ml-1 text-xs text-default-500">
                {current
                  ? t<string>("resource.scopeOrder.custom")
                  : isProperty
                    ? t<string>("resource.scopeOrder.inheritedFrom", {
                        source: t<string>(`resource.scopeOrder.${inherited}`),
                      })
                    : t<string>("resource.scopeOrder.inherit")}
              </span>
            )}
            <Button
              className="px-2"
              color="primary"
              isDisabled={
                disabled || (isGlobal && order.every((p, i) => p.scope === defaults[i]?.scope))
              }
              size="sm"
              startContent={current ? <AiOutlineUndo /> : undefined}
              variant="light"
              onPress={() => setDraft(isGlobal ? defaults : current ? null : order)}
            >
              {t<string>(
                isGlobal
                  ? "resource.scopeOrder.resetGlobal"
                  : current
                    ? "resource.scopeOrder.inherit"
                    : "resourceProfile.scopePriority.customize",
              )}
            </Button>
          </div>
          <OrderEditor
            key={keyOf(target)}
            available={available}
            disabled={disabled}
            expanded={expanded}
            individual={isProperty}
            order={order}
            used={isGlobal ? new Set(available) : used}
            onChange={setDraft}
            onExpandedChange={setExpanded}
          />
          <p className="mt-2 shrink-0 text-xs leading-5 text-default-500">
            {t<string>(
              isProperty
                ? "resource.scopeOrder.reorderHint"
                : "resourceProfile.scopePriority.orderHint",
            )}
          </p>
        </section>
        {resource && (
          <section className="flex min-h-0 min-w-0 flex-col sm:border-l sm:border-divider sm:pl-5">
            {selected ? (
              <ScopeValues
                key={keyOf(target)}
                disabled={disabled}
                expanded={expanded || !used.size}
                row={preview[0]}
                scopes={[...new Set([...order.map((p) => p.scope), ...available])]}
                onUseOnly={(scope) => setDraft(asOrder([scope]))}
              />
            ) : (
              <Preview
                disabled={disabled}
                global={isGlobal}
                rows={preview}
                onSelect={requestSwitch}
              />
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}
