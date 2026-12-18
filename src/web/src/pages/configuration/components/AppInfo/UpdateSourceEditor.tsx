import type { SettingItem } from "@/pages/configuration/components/SettingsSection";
import type { BakabaseServiceComponentsAppUpdateSourceView as UpdateSource } from "@/sdk/Api";

import { WarningOutlined } from "@ant-design/icons";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Input } from "@/components/bakaui";
import { useFocusOnOpen } from "@/features/federation/hooks/useFocusOnOpen";
import BApi from "@/sdk/BApi";
import { useAppUpdaterStateStore } from "@/stores/appUpdaterState";

export function useUpdateSourceSetting({
  localDesktop,
  busy,
  pendingRestart,
}: {
  localDesktop: boolean;
  busy: boolean;
  pendingRestart: boolean;
}): SettingItem | undefined {
  const { t } = useTranslation();
  const [source, setSource] = useState<UpdateSource>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const revision = useAppUpdaterStateStore((state) => state.sourceRevision);

  useEffect(() => {
    setLoadFailed(false);
    if (!localDesktop) {
      setSource(undefined);

      return;
    }
    const controller = new AbortController();

    void BApi.updater
      .getAppUpdateSource({ signal: controller.signal, showErrorToast: false })
      .then((response) => {
        if (response.code || !response.data) throw new Error();
        if (!controller.signal.aborted) setSource(response.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });

    return () => controller.abort();
  }, [localDesktop, attempt, revision]);

  if (!localDesktop || (!loadFailed && !source?.supported)) return;

  return {
    id: "updateSource",
    label: t("configuration.updateSource.label"),
    keywords: [
      t("configuration.updateSource.change"),
      t("configuration.updateSource.reset"),
      "desktop update source",
      "change source",
      "change update source",
      "restore official source",
      "feed",
      "LAN",
      "局域网",
      "桌面更新源",
      "更改更新源",
      "恢复官方更新源",
    ],
    render: () =>
      loadFailed ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-danger" role="alert">
          {t("configuration.updateSource.loadFailed")}
          <Button size="sm" variant="light" onPress={() => setAttempt((value) => value + 1)}>
            {t("common.action.retry")}
          </Button>
        </div>
      ) : (
        source && <UpdateSourceEditor busy={busy} pendingRestart={pendingRestart} source={source} />
      ),
  };
}

function UpdateSourceEditor({
  source,
  busy,
  pendingRestart,
}: {
  source: UpdateSource;
  busy: boolean;
  pendingRestart: boolean;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>();
  const warningId = useId();
  const fieldFocus = useFocusOnOpen<HTMLInputElement>(draft !== undefined);
  const [saveFailed, setSaveFailed] = useState(false);
  const saving = useAppUpdaterStateStore((state) => state.changingSource);

  async function save(baseUrl: string) {
    if (source.environmentOverride || busy || saving) return;
    setSaveFailed(false);
    try {
      await useAppUpdaterStateStore.getState().saveSource(baseUrl);
      setDraft(undefined);
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <div className="flex min-w-0 max-w-xl flex-col gap-1.5 text-sm">
      {draft === undefined ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs text-default-500">
            {t(
              source.environmentOverride
                ? "configuration.updateSource.environment"
                : source.hasCustomSource
                  ? "configuration.updateSource.custom"
                  : "configuration.updateSource.official",
            )}
          </span>
          {!source.environmentOverride && (
            <>
              <Button
                isDisabled={busy || saving}
                size="sm"
                variant="flat"
                onPress={() => {
                  setSaveFailed(false);
                  fieldFocus.request();
                  setDraft("");
                }}
              >
                {t("configuration.updateSource.change")}
              </Button>
              {source.hasCustomSource && (
                <Button
                  isDisabled={busy || saving}
                  size="sm"
                  variant="light"
                  onPress={() => void save("")}
                >
                  {t("configuration.updateSource.reset")}
                </Button>
              )}
            </>
          )}
        </div>
      ) : (
        <form
          autoComplete="off"
          className="flex flex-wrap items-start gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) void save(draft.trim());
          }}
        >
          <Input
            ref={fieldFocus.target}
            aria-describedby={warningId}
            aria-label={t<string>("configuration.updateSource.address")}
            className="min-w-48 flex-1"
            isDisabled={saving || busy}
            size="sm"
            type="url"
            value={draft}
            onValueChange={(value) => {
              setSaveFailed(false);
              setDraft(value);
            }}
          />
          <Button
            className="bk-version-update"
            color="primary"
            isDisabled={!draft.trim() || saving || busy}
            isLoading={saving}
            size="sm"
            type="submit"
          >
            {t("common.action.save")}
          </Button>
          <Button
            isDisabled={saving}
            size="sm"
            variant="light"
            onPress={() => {
              setSaveFailed(false);
              setDraft(undefined);
            }}
          >
            {t("common.action.cancel")}
          </Button>
          <div
            className="flex w-full items-start gap-2 rounded-lg bg-warning-50 p-3 text-xs text-warning-800"
            id={warningId}
            role="note"
          >
            <WarningOutlined aria-hidden className="mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p>{t("configuration.updateSource.trustWarning")}</p>
              <p>{t("configuration.updateSource.directoryHelp")}</p>
              <p>
                {t("configuration.updateSource.recoveryHelp", {
                  action: t("configuration.updateSource.reset"),
                })}
              </p>
            </div>
          </div>
        </form>
      )}
      {pendingRestart && !busy && !source.environmentOverride && (
        <p className="text-xs text-default-500">{t("configuration.updateSource.pendingRestart")}</p>
      )}
      {busy && !source.environmentOverride && (
        <p className="text-xs text-default-500">{t("configuration.updateSource.busy")}</p>
      )}
      {saveFailed && (
        <p className="text-xs text-danger" role="alert">
          {t("configuration.updateSource.saveFailed")}
        </p>
      )}
    </div>
  );
}
