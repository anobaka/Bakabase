import type { PluginStatusSummary, ProviderSlotEntry } from "@/stores/plugins";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";

import { Button, Modal, RadioGroup, Select } from "@/components/bakaui-next";
import BApi from "@/sdk/BApi";
import { PluginLoadState } from "@/stores/plugins";

interface PluginRecoveryProps {
  plugins: PluginStatusSummary[];
  slots: ProviderSlotEntry[];
  uploading: boolean;
  onRecovered: () => Promise<void>;
  onReinstall: () => void;
}

function missingPlugins(plugins: PluginStatusSummary[], slots: ProviderSlotEntry[]) {
  const installed = new Set(plugins.map((plugin) => plugin.id));
  const groups = new Map<string, ProviderSlotEntry[]>();

  for (const slot of slots) {
    if (slot.isBuiltin || slot.isUserCustom || slot.isActive) continue;
    if (slot.pluginId && installed.has(slot.pluginId)) continue;
    if (!slot.pluginId && !(slot.isUnboundLegacy && slot.isLegacySlot)) continue;

    const key = slot.pluginId || `${slot.kind}:${slot.slotId}`;
    const group = groups.get(key) ?? [];

    group.push(slot);
    groups.set(key, group);
  }

  return [...groups].flatMap(([key, entries]) => {
    // One removed plugin can have records in several categories. Empty registrations
    // and servers that cannot confirm retained data do not warrant user action.
    if (!entries.some((entry) => entry.hasHistoricalData)) return [];
    const name = entries
      .map((entry) => entry.effectiveDisplayName || entry.displayName)
      .find((label) => label && label !== key && !/^#\d+$/.test(label));

    // Only the server can verify whether an installed plugin claims the complete
    // set of historical bindings. Never infer compatibility from similar capabilities.
    const source = entries.find((entry) => entry.isLegacySlot && entry.compatiblePluginIds?.length);
    const candidates = plugins.filter(
      (plugin) =>
        source?.compatiblePluginIds?.includes(plugin.id) &&
        plugin.enabled &&
        plugin.state === PluginLoadState.Loaded &&
        !plugin.pendingRestart &&
        !plugin.isBuiltIn,
    );

    return [{ key, name, source, candidates }];
  });
}

export default function PluginRecovery({
  plugins,
  slots,
  uploading,
  onRecovered,
  onReinstall,
}: PluginRecoveryProps) {
  const { t, i18n } = useTranslation();
  const missing = useMemo(() => missingPlugins(plugins, slots), [plugins, slots]);
  const [dismissed, setDismissed] = useState<string>();
  const [sourceKey, setSourceKey] = useState<string>();
  const [targetId, setTargetId] = useState("");
  const [showRequired, setShowRequired] = useState(false);

  const signature = JSON.stringify(missing.map((group) => group.key));

  if (!missing.length || dismissed === signature) return null;

  const names = [...new Set(missing.map((group) => group.name).filter(Boolean))];
  const replaceable = missing.filter((group) => group.candidates.length > 0);
  const selection = replaceable.find((group) => group.key === sourceKey);
  const target = selection?.candidates.find((plugin) => plugin.id === targetId);

  function selectSource(key: string) {
    const candidates = replaceable.find((group) => group.key === key)?.candidates;

    setSourceKey(key);
    setShowRequired(false);
    setTargetId(candidates?.length === 1 ? candidates[0]!.id : "");
  }

  return (
    <div
      className="bk-page-surface flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      data-testid="plugin-recovery"
    >
      <div className="min-w-0 flex-1 basis-72 text-sm" role="status">
        <p className="font-semibold text-[var(--bk-warning)]">{t("plugins.recovery.title")}</p>
        <p className="mt-1 [overflow-wrap:anywhere]">
          {names.length
            ? t("plugins.recovery.retained", {
                names: names.join(
                  i18n?.language === "cn" || i18n?.language?.startsWith("zh") ? "、" : ", ",
                ),
              })
            : t("plugins.recovery.unknown")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button intent="secondary" isLoading={uploading} size="sm" onPress={onReinstall}>
          {t("plugins.recovery.reinstall")}
        </Button>
        {replaceable.length > 0 && (
          <Button intent="secondary" size="sm" onPress={() => selectSource(replaceable[0]!.key)}>
            {t("plugins.recovery.choose")}
          </Button>
        )}
        <Button intent="ghost" size="sm" onPress={() => setDismissed(signature)}>
          {t("plugins.recovery.dismiss")}
        </Button>
      </div>

      {selection && (
        <Modal
          isOpen
          confirmLabel={t("plugins.recovery.confirm")}
          errorMessage={t("plugins.recovery.failed")}
          title={t("plugins.recovery.choose")}
          onClose={() => setSourceKey(undefined)}
          onConfirm={async () => {
            if (!target || !selection.source) {
              setShowRequired(true);

              return false;
            }

            const rsp = await BApi.plugins.rebindLegacyProviderSlot({
              kind: selection.source.kind,
              legacySlotId: selection.source.slotId,
              targetPluginId: target.id,
            });

            if (rsp.code) throw new Error(rsp.message);
            toast.success(t("plugins.recovery.success", { name: target.effectiveDisplayName }));
            setSourceKey(undefined);
            await onRecovered();

            return true;
          }}
        >
          {replaceable.length > 1 ? (
            <Select
              label={t("plugins.recovery.source")}
              options={replaceable.map((group) => ({
                label: group.name || t("plugins.recovery.unnamed"),
                value: group.key,
              }))}
              value={selection.key}
              onValueChange={selectSource}
            />
          ) : (
            <p>
              {t("plugins.recovery.for", { name: selection.name || t("plugins.recovery.unnamed") })}
            </p>
          )}
          <RadioGroup
            label={t("plugins.recovery.target")}
            options={selection.candidates.map((plugin) => ({
              label: plugin.effectiveDisplayName,
              value: plugin.id,
            }))}
            value={targetId}
            onValueChange={setTargetId}
          />
          {showRequired && !target && (
            <p className="text-sm text-danger" role="alert">
              {t("plugins.recovery.required")}
            </p>
          )}
          <p className="text-sm text-[var(--bk-warning)]">{t("plugins.recovery.warning")}</p>
        </Modal>
      )}
    </div>
  );
}
