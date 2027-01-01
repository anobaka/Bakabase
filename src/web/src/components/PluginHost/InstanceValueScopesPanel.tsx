"use client";

import type { ProviderSlotEntry } from "@/stores/plugins";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineDelete, AiOutlineEdit, AiOutlinePlus } from "react-icons/ai";

import { Button, Chip, Input, Switch } from "@/components/bakaui-next";
import BApi from "@/sdk/BApi";
import { PropertyValueScope } from "@/sdk/constants";
import { resolveDynamicScopeLabel, usePluginsStore } from "@/stores/plugins";

export interface InstanceValueScopesPanelProps {
  onChanged?: () => void;
  onBusyChange?: (busy: boolean) => void;
}

type Edit = { action: "create" } | { action: "rename" | "delete"; source: ProviderSlotEntry };

export function InstanceValueScopesPanel({
  onChanged,
  onBusyChange,
}: InstanceValueScopesPanelProps) {
  const { t } = useTranslation();
  const scopes = usePluginsStore((s) => s.valueScopes);
  const loading = usePluginsStore((s) => s.valueScopesLoading);
  const refreshValueScopes = usePluginsStore((s) => s.refreshValueScopes);
  const setValueScopes = usePluginsStore((s) => s.setValueScopes);
  const [edit, setEdit] = useState<Edit>();
  const nameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = saving || loading;

  useEffect(() => {
    void refreshValueScopes();
  }, [refreshValueScopes]);

  useEffect(() => {
    if (edit) nameInput.current?.focus();
  }, [edit]);

  const begin = (next?: Edit) => {
    setEdit(next);
    setName(next?.action === "rename" ? next.source.displayName : "");
    setFailed(false);
  };

  const save = async (update: () => Promise<boolean>) => {
    if (busy) return;
    setFailed(false);
    setSaving(true);
    onBusyChange?.(true);
    try {
      if (!(await update())) {
        setFailed(true);

        return;
      }
      begin();
      onChanged?.();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
      onBusyChange?.(false);
    }
  };

  const toggle = (entry: ProviderSlotEntry, enabled: boolean) => {
    if (entry.slotId === PropertyValueScope.Manual) return;
    void save(async () => {
      const rsp = await BApi.plugins.setInstanceValueScopeEnabled(entry.slotId, { enabled });

      if (rsp.code || !rsp.data) return false;
      setValueScopes(scopes.map((s) => (s.slotId === entry.slotId ? rsp.data! : s)));

      return true;
    });
  };

  const submit = () => {
    const displayName = name.trim();

    if (!edit || (edit.action !== "delete" && !displayName)) return;
    void save(async () => {
      const rsp =
        edit.action === "create"
          ? await BApi.plugins.createCustomValueScope({ displayName })
          : edit.action === "rename"
            ? await BApi.plugins.renameCustomValueScope(edit.source.slotId, { displayName })
            : await BApi.plugins.deleteCustomValueScope(edit.source.slotId);

      if (rsp.code) return false;
      await refreshValueScopes();

      return true;
    });
  };

  const editor = edit && (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg bg-default-100 p-3">
      {edit.action === "delete" ? (
        <p className="text-sm [overflow-wrap:anywhere]" role="alert">
          {t<string>("resourceProfile.valueSources.deleteWarning", {
            name: edit.source.displayName,
          })}
        </p>
      ) : (
        <Input
          ref={nameInput}
          isDisabled={busy}
          label={t<string>(
            edit.action === "rename"
              ? "resourceProfile.valueSources.rename"
              : "resourceProfile.valueSources.newName",
          )}
          maxLength={120}
          placeholder={t<string>("resourceProfile.valueSources.placeholder")}
          value={name}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
          }}
          onValueChange={setName}
        />
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button intent="ghost" isDisabled={busy} size="sm" onPress={() => begin()}>
          {t<string>("common.action.cancel")}
        </Button>
        <Button
          intent={edit.action === "delete" ? "danger" : "primary"}
          isDisabled={busy || (edit.action !== "delete" && !name.trim())}
          isLoading={saving}
          size="sm"
          onPress={submit}
        >
          {t<string>(edit.action === "delete" ? "common.action.delete" : "common.action.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2" data-testid="instance-value-scopes-panel">
      {failed && (
        <p className="text-sm text-danger" role="alert">
          {t<string>("resourceProfile.valueSources.failed")}
        </p>
      )}
      {!scopes.length &&
        (loading ? (
          <span role="status">{t<string>("common.state.loading")}</span>
        ) : (
          <div className="flex flex-wrap items-center gap-2" role="alert">
            {t<string>("resourceProfile.valueSources.unavailable")}
            <Button size="sm" onPress={() => void refreshValueScopes()}>
              {t<string>("common.action.retry")}
            </Button>
          </div>
        ))}
      <div className="min-h-0 max-h-[min(50dvh,460px)] divide-y divide-divider overflow-y-auto">
        {scopes.map((entry) => {
          const manual = entry.slotId === PropertyValueScope.Manual;
          const label = resolveDynamicScopeLabel(entry.slotId, t, scopes);
          const editing = edit && edit.action !== "create" && edit.source.slotId === entry.slotId;

          return (
            <div
              key={entry.slotId}
              className="py-1.5"
              data-testid={`value-scope-row-${entry.slotId}`}
            >
              <div className="flex min-h-8 flex-wrap items-center gap-2">
                <div className="mr-auto flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <span className="text-sm [overflow-wrap:anywhere]">{label}</span>
                  {manual ? (
                    <Chip>{t<string>("resourceProfile.valueSources.alwaysVisible")}</Chip>
                  ) : entry.isUserCustom ? (
                    <Chip tone="violet">{t<string>("resourceProfile.valueSources.custom")}</Chip>
                  ) : entry.isUnboundLegacy || (entry.isEnabled && !entry.isActive) ? (
                    <Chip>{t<string>("resourceProfile.valueSources.historical")}</Chip>
                  ) : null}
                </div>
                {entry.isUserCustom && !editing && (
                  <>
                    <Button
                      iconOnly
                      aria-label={t<string>("common.action.edit") + " " + label}
                      intent="ghost"
                      isDisabled={busy || !!edit}
                      size="sm"
                      onPress={() => begin({ action: "rename", source: entry })}
                    >
                      <AiOutlineEdit aria-hidden />
                    </Button>
                    <Button
                      iconOnly
                      aria-label={t<string>("common.action.delete") + " " + label}
                      intent="ghost"
                      isDisabled={busy || !!edit}
                      size="sm"
                      onPress={() => begin({ action: "delete", source: entry })}
                    >
                      <AiOutlineDelete aria-hidden className="text-danger" />
                    </Button>
                  </>
                )}
                <Switch
                  aria-label={label}
                  isDisabled={manual || busy || !!edit}
                  isSelected={manual || entry.isEnabled !== false}
                  onValueChange={(checked) => toggle(entry, checked)}
                />
              </div>
              {editing && editor}
            </div>
          );
        })}
      </div>
      {edit?.action === "create"
        ? editor
        : !edit &&
          scopes.length > 0 && (
            <Button
              intent="ghost"
              isDisabled={busy}
              size="sm"
              startContent={<AiOutlinePlus aria-hidden />}
              onPress={() => begin({ action: "create" })}
            >
              {t<string>("resourceProfile.valueSources.create")}
            </Button>
          )}
    </div>
  );
}

export default InstanceValueScopesPanel;
