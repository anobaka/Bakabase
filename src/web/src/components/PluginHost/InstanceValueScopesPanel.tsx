"use client";

import type { ProviderSlotEntry } from "@/stores/plugins";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import { AiOutlineDelete, AiOutlineEdit, AiOutlineLock, AiOutlinePlus } from "react-icons/ai";

import { Button, Chip, Input, Modal, Switch } from "@/components/bakaui-next";
import BApi from "@/sdk/BApi";
import { PropertyValueScope as PropertyValueScopeEnum } from "@/sdk/constants";
import { resolveDynamicScopeLabel, usePluginsStore } from "@/stores/plugins";

export interface InstanceValueScopesPanelProps {
  onChanged?: () => void;
}

export function InstanceValueScopesPanel({ onChanged }: InstanceValueScopesPanelProps) {
  const { t } = useTranslation();
  const scopes = usePluginsStore((s) => s.valueScopes);
  const loading = usePluginsStore((s) => s.valueScopesLoading);
  const refreshValueScopes = usePluginsStore((s) => s.refreshValueScopes);
  const setValueScopes = usePluginsStore((s) => s.setValueScopes);

  const [newScopeName, setNewScopeName] = useState("");
  const [creating, setCreating] = useState(false);
  const [togglingSlot, setTogglingSlot] = useState<number | null>(null);
  const [renamingTarget, setRenamingTarget] = useState<ProviderSlotEntry | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deletingTarget, setDeletingTarget] = useState<ProviderSlotEntry | null>(null);

  useEffect(() => {
    void refreshValueScopes();
  }, [refreshValueScopes]);

  const handleToggleEnabled = useCallback(
    async (entry: ProviderSlotEntry, enabled: boolean) => {
      if (entry.slotId === PropertyValueScopeEnum.Manual) return;
      setTogglingSlot(entry.slotId);
      try {
        const rsp = await BApi.plugins.setInstanceValueScopeEnabled(entry.slotId, { enabled });

        if (!rsp.code && rsp.data) {
          setValueScopes(scopes.map((s) => (s.slotId === entry.slotId ? rsp.data! : s)));
          toast.success(t("plugins.scopes.toastToggled"));
          onChanged?.();
        }
      } finally {
        setTogglingSlot(null);
      }
    },
    [onChanged, scopes, setValueScopes, t],
  );

  const handleCreateCustomScope = async () => {
    const trimmed = newScopeName.trim();

    if (!trimmed) return;
    setCreating(true);
    try {
      const rsp = await BApi.plugins.createCustomValueScope({ displayName: trimmed });

      if (!rsp.code && rsp.data) {
        setNewScopeName("");
        await refreshValueScopes();
        toast.success(t("plugins.scopes.toastCreated", { name: rsp.data.displayName }));
        onChanged?.();
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="instance-value-scopes-panel">
      <div className="bk-page-surface flex flex-col gap-3 p-4">
        <div>
          <h3 className="text-sm font-semibold">{t("plugins.scopes.title")}</h3>
          <p className="mt-1 text-xs leading-relaxed text-default-500">
            {t("plugins.scopes.description")}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2 pt-1">
          <div className="min-w-0 flex-1 basis-56">
            <Input
              label={t("plugins.scopes.createLabel")}
              placeholder={t("plugins.scopes.createPlaceholder")}
              value={newScopeName}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateCustomScope();
              }}
              onValueChange={setNewScopeName}
            />
          </div>
          <Button
            intent="primary"
            isDisabled={!newScopeName.trim()}
            isLoading={creating}
            size="sm"
            startContent={<AiOutlinePlus />}
            onPress={() => void handleCreateCustomScope()}
          >
            {t("plugins.scopes.createAction")}
          </Button>
        </div>
      </div>

      <div className="bk-page-surface divide-y divide-default-100">
        {scopes.map((entry) => {
          const isManualLocked = entry.slotId === PropertyValueScopeEnum.Manual;
          const displayLabel = resolveDynamicScopeLabel(entry.slotId, t, scopes);

          return (
            <div
              key={entry.slotId}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              data-testid={`value-scope-row-${entry.slotId}`}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{displayLabel}</span>
                  <span className="font-mono text-xs text-default-400">#{entry.slotId}</span>

                  {isManualLocked ? (
                    <Chip tone="accent">
                      <span className="inline-flex items-center gap-1">
                        <AiOutlineLock aria-hidden />
                        {t("plugins.scopes.badge.lockedManual")}
                      </span>
                    </Chip>
                  ) : entry.isUserCustom ? (
                    <Chip tone="violet">{t("plugins.scopes.badge.custom")}</Chip>
                  ) : entry.isUnboundLegacy ? (
                    <Chip tone="warning">
                      {t("plugins.scopes.badge.unboundLegacy", { id: entry.slotId })}
                    </Chip>
                  ) : entry.pluginId ? (
                    <Chip tone="neutral">
                      {t("plugins.scopes.badge.plugin")} · {entry.pluginId}
                    </Chip>
                  ) : (
                    <Chip tone="neutral">{t("plugins.scopes.badge.system")}</Chip>
                  )}

                  {entry.pluginId && !entry.isUserCustom && !entry.isActive && (
                    <Chip tone="warning">{t("plugins.scopes.badge.pluginInactive")}</Chip>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {entry.isUserCustom && (
                  <>
                    <Button
                      iconOnly
                      aria-label={t("common.action.edit") + " " + displayLabel}
                      intent="ghost"
                      size="sm"
                      onPress={() => {
                        setRenamingTarget(entry);
                        setRenameDraft(entry.displayName);
                      }}
                    >
                      <AiOutlineEdit />
                    </Button>
                    <Button
                      iconOnly
                      aria-label={t("common.action.delete") + " " + displayLabel}
                      intent="danger"
                      size="sm"
                      onPress={() => setDeletingTarget(entry)}
                    >
                      <AiOutlineDelete />
                    </Button>
                  </>
                )}

                <Switch
                  aria-label={displayLabel}
                  isDisabled={isManualLocked || loading || togglingSlot === entry.slotId}
                  isSelected={isManualLocked || entry.isEnabled !== false}
                  onValueChange={(checked) => void handleToggleEnabled(entry, checked)}
                >
                  <span className="text-xs text-default-500">
                    {t(
                      isManualLocked || entry.isEnabled !== false
                        ? "plugins.scopes.state.enabled"
                        : "plugins.scopes.state.hidden",
                    )}
                  </span>
                </Switch>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        confirmIntent="primary"
        confirmLabel={t("common.action.save")}
        isOpen={Boolean(renamingTarget)}
        title={t("plugins.scopes.renameTitle")}
        onClose={() => setRenamingTarget(null)}
        onConfirm={async () => {
          if (!renamingTarget || !renameDraft.trim()) return false;
          const rsp = await BApi.plugins.renameCustomValueScope(renamingTarget.slotId, {
            displayName: renameDraft.trim(),
          });

          if (rsp.code) return false;
          await refreshValueScopes();
          toast.success(t("plugins.scopes.toastRenamed"));
          onChanged?.();

          return true;
        }}
      >
        <Input
          isRequired
          label={t("plugins.scopes.renameLabel")}
          value={renameDraft}
          onValueChange={setRenameDraft}
        />
      </Modal>

      <Modal
        confirmIntent="danger"
        confirmLabel={t("common.action.delete")}
        isOpen={Boolean(deletingTarget)}
        title={t("plugins.scopes.deleteTitle", { name: deletingTarget?.displayName ?? "" })}
        onClose={() => setDeletingTarget(null)}
        onConfirm={async () => {
          if (!deletingTarget) return false;
          const rsp = await BApi.plugins.deleteCustomValueScope(deletingTarget.slotId);

          if (rsp.code) return false;
          await refreshValueScopes();
          toast.success(t("plugins.scopes.toastDeleted"));
          onChanged?.();

          return true;
        }}
      >
        <p className="text-sm text-default-600">
          {t("plugins.scopes.deleteDescription", { id: deletingTarget?.slotId ?? 0 })}
        </p>
      </Modal>
    </div>
  );
}

export function InstanceValueScopesModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Modal isOpen={isOpen} title={t("plugins.scopes.title")} onClose={onClose}>
      <InstanceValueScopesPanel />
    </Modal>
  );
}

export default InstanceValueScopesPanel;
