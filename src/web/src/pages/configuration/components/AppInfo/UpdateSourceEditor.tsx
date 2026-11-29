import type { BakabaseServiceComponentsAppUpdateSourceView as UpdateSource } from "@/sdk/Api";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Input } from "@/components/bakaui";
import { useFocusOnOpen } from "@/features/federation/hooks/useFocusOnOpen";
import { extractErrorMessage } from "@/components/utils";
import BApi from "@/sdk/BApi";
import { useAppUpdaterStateStore } from "@/stores/appUpdaterState";

export default function UpdateSourceEditor({
  busy,
  pendingRestart,
}: {
  busy: boolean;
  pendingRestart: boolean;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<UpdateSource>();
  const [draft, setDraft] = useState<string>();
  const fieldFocus = useFocusOnOpen<HTMLInputElement>(draft !== undefined);
  const [error, setError] = useState<string>();
  const saving = useAppUpdaterStateStore((state) => state.changingSource);
  const [revision, setRevision] = useState(0);
  const lifetime = useRef<AbortController>();

  useEffect(() => {
    const controller = new AbortController();

    lifetime.current = controller;
    setError(undefined);
    void BApi.updater
      .getAppUpdateSource({ signal: controller.signal, showErrorToast: false })
      .then((response) => {
        if (response.code || !response.data) throw new Error(response.message || "");
        if (!controller.signal.aborted) setSource(response.data);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(extractErrorMessage(cause));
      });

    return () => controller.abort();
  }, [revision]);

  async function save(baseUrl: string) {
    const signal = lifetime.current?.signal;

    if (!source?.supported || source.environmentOverride || busy || saving || signal?.aborted)
      return;
    setError(undefined);
    try {
      // The write and its cache invalidation finish even if this settings view unmounts.
      const updated = await useAppUpdaterStateStore.getState().saveSource(baseUrl);

      if (signal?.aborted) return;
      setSource(updated);
      setDraft(undefined);
    } catch (cause) {
      if (!signal?.aborted) setError(extractErrorMessage(cause));
    }
  }

  if (!source) {
    return error !== undefined ? (
      <div className="flex flex-wrap items-center gap-2 text-xs text-danger" role="alert">
        {t("configuration.updateSource.loadFailed")} {error}
        <Button size="sm" variant="light" onPress={() => setRevision((value) => value + 1)}>
          {t("common.action.retry")}
        </Button>
      </div>
    ) : null;
  }
  if (!source.supported) return null;

  return (
    <div className="mt-2 flex min-w-0 max-w-xl flex-col gap-1.5 text-sm">
      <div className="font-medium">{t("configuration.updateSource.label")}</div>
      {draft === undefined ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs text-default-500">
            {t(
              source.environmentOverride
                ? "configuration.updateSource.environment"
                : source.customBaseUrl
                  ? "configuration.updateSource.custom"
                  : "configuration.updateSource.official",
            )}
          </span>
          <span className="select-text break-all font-mono text-xs">{source.effectiveBaseUrl}</span>
          {!source.environmentOverride && (
            <>
              <Button
                isDisabled={busy || saving}
                size="sm"
                variant="flat"
                onPress={() => {
                  setError(undefined);
                  fieldFocus.request();
                  setDraft(source.customBaseUrl || "");
                }}
              >
                {t("configuration.updateSource.change")}
              </Button>
              {source.customBaseUrl && (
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
          className="flex flex-wrap items-start gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) void save(draft.trim());
          }}
        >
          <Input
            ref={fieldFocus.target}
            aria-label={t<string>("configuration.updateSource.address")}
            className="min-w-48 flex-1"
            isDisabled={saving || busy}
            placeholder="http://192.168.1.10:8080/releases/"
            size="sm"
            type="url"
            value={draft}
            onValueChange={(value) => {
              setError(undefined);
              setDraft(value);
            }}
          />
          <Button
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
              setError(undefined);
              setDraft(undefined);
            }}
          >
            {t("common.action.cancel")}
          </Button>
          <p className="w-full text-xs text-default-500">
            {t("configuration.updateSource.directoryHelp")}
          </p>
        </form>
      )}
      {pendingRestart && !busy && !source.environmentOverride && (
        <p className="text-xs text-default-500">{t("configuration.updateSource.pendingRestart")}</p>
      )}
      {busy && !source.environmentOverride && (
        <p className="text-xs text-default-500">{t("configuration.updateSource.busy")}</p>
      )}
      {error !== undefined && (
        <p className="text-xs text-danger" role="alert">
          {t("configuration.updateSource.saveFailed")} {error}
        </p>
      )}
    </div>
  );
}
