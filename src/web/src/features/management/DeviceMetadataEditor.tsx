import type { ManagedDeviceName } from "../federation/serverApi";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { managedServerApi } from "../federation/serverApi";
import { FederationError, isAbort } from "../federation/transport";
import { ErrorNotice } from "../federation/components/common";

import "./deviceEditor.css";
import DeviceColorEditor from "./DeviceColorEditor";

import { Button, Input } from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";

/** Name belongs to the owner; color belongs to the viewing server. Each saves independently. */
export default function DeviceMetadataEditor({
  serverId,
  name: displayName,
  local = false,
  busy = false,
  onSaved,
}: {
  serverId: string;
  name: string;
  local?: boolean;
  busy?: boolean;
  onSaved: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<ManagedDeviceName>();
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [colorSaving, setColorSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<Error>();
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();

    setLoading(true);
    setSaved(false);
    setSnapshot(undefined);
    setError(undefined);
    const request = local
      ? BApi.management.getManagedDeviceName({ signal: controller.signal, showErrorToast: false })
      : managedServerApi.getDeviceName(serverId, controller.signal);

    void request
      .then((current) => {
        if (controller.signal.aborted) return;
        setSnapshot(current);
        setName(current.name);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted && !isAbort(cause)) setError(nameError(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [open, revision, serverId, local]);

  const save = async (nextName: string | null) => {
    if (!snapshot || saving || busy || snapshot.environmentControlled) return;
    setSaving(true);
    setSaved(false);
    setError(undefined);
    try {
      const changed = local
        ? await BApi.management.setManagedDeviceName(
            {
              name: nextName ?? undefined,
              expectedName: snapshot.name,
              libraryEpoch: snapshot.libraryEpoch,
            },
            { showErrorToast: false },
          )
        : await managedServerApi.setDeviceName(serverId, snapshot, nextName);

      if (!mounted.current) return;
      setSnapshot(changed);
      setName(changed.name);
      setSaved(true);
      onSaved(changed.name);
    } catch (cause) {
      if (mounted.current) setError(nameError(cause));
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  if (!open)
    return (
      <Button className="bk-device-edit" size="sm" type="button" onPress={() => setOpen(true)}>
        {t("deviceAppearance.editMetadata")}
      </Button>
    );

  return (
    <section
      aria-label={t("deviceAppearance.detailsFor", { name: displayName })}
      className="bk-device-editor bk-page-surface w-full min-w-0 max-w-xl space-y-3 p-3"
    >
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save(name.trim() || null);
        }}
      >
        {loading && (
          <p className="text-sm" role="status">
            {t("federation.loading")}
          </p>
        )}
        <ErrorNotice error={error} />
        {snapshot && (
          <Input
            isDisabled={saving || snapshot.environmentControlled}
            label={t("federation.name.label")}
            maxLength={64}
            value={name}
            onValueChange={(value) => {
              setName(value);
              setSaved(false);
            }}
          />
        )}
        <p className="text-xs text-default-500">{t("federation.servers.name.tip")}</p>
        {saved && (
          <p className="text-xs text-success" role="status">
            {t("deviceAppearance.nameSaved")}
          </p>
        )}
        {snapshot?.environmentControlled && (
          <p className="text-sm text-warning-600 dark:text-warning" role="status">
            {t("federation.error.DeviceNameEnvironmentControlled")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            intent="primary"
            isDisabled={
              busy ||
              loading ||
              saving ||
              !snapshot ||
              snapshot.environmentControlled ||
              !name.trim()
            }
            size="sm"
            type="submit"
          >
            {t("deviceAppearance.saveName")}
          </Button>
          {snapshot && !snapshot.environmentControlled && (
            <Button
              intent="secondary"
              isDisabled={busy || loading || saving}
              size="sm"
              type="button"
              onPress={() => void save(null)}
            >
              {t("federation.name.reset")}
            </Button>
          )}
          {error && (
            <Button
              intent="secondary"
              isDisabled={saving || loading}
              size="sm"
              type="button"
              onPress={() => setRevision((current) => current + 1)}
            >
              {t("federation.servers.name.reload")}
            </Button>
          )}
        </div>
      </form>
      <div className="border-t border-divider pt-3">
        <DeviceColorEditor
          embedded
          name={displayName}
          serverId={serverId}
          onSavingChange={setColorSaving}
        />
      </div>
      <Button
        intent="ghost"
        isDisabled={saving || colorSaving}
        size="sm"
        type="button"
        onPress={() => setOpen(false)}
      >
        {t("deviceAppearance.close")}
      </Button>
    </section>
  );
}

/** The SDK rejects with its HTTP response; preserve the owner's localizable refusal code. */
function nameError(cause: unknown): Error {
  if (cause instanceof Error) return cause;
  const response = cause as
    | { error?: { code?: unknown; message?: string }; status?: number }
    | undefined;

  if (typeof response?.error?.code === "string")
    return new FederationError(
      response.error.code,
      response.error.message ?? "",
      response.status ?? 0,
    );

  return new Error(String(cause));
}
