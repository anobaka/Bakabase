import type { DestroyableProps } from "@/components/bakaui/types";
import type { BakabaseInsideWorldBusinessComponentsDownloaderAbstractionsModelsDownloaderDefinition as DownloaderDefinition } from "@/sdk/Api";
import type { DownloadFormState } from "./downloadForm";

import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiFile, FiGlobe } from "react-icons/fi";
import { TbMagnet } from "react-icons/tb";

import { GeneralDownloadForm, type GeneralDownloadKind } from "./GeneralDownloadForm";
import { SiteDownloadForm } from "./TaskDetailModal";

import { Modal, Spinner } from "@/components/bakaui";
import ThirdPartyIcon from "@/components/ThirdPartyIcon";
import AcquireDownloadForm from "@/components/Acquire/AcquireDownloadForm";
import BApi from "@/sdk/BApi";
import { CloudDownloadSources, ThirdPartyId } from "@/sdk/constants";
import { pluginForSlot, useContributions } from "@/components/PluginHost/contributions";
import { ProviderSlotKind } from "@/stores/plugins";
import { getEnumKey } from "@/i18n";
import { DownloadMethodStatusChip } from "@/components/CloudDownload/DownloadMethodAvailability";
import { Button } from "@/components/bakaui-next/base";

const cloudProviders = new Map(
  CloudDownloadSources.map((source) => [source.thirdPartyId, source.providerId]),
);
const generalMethods = [
  { id: "http", label: "downloadCenter.provider.http", Icon: FiGlobe },
  { id: "bt", label: "downloadCenter.provider.bt", Icon: TbMagnet },
  { id: "file", label: "bt.add.file", Icon: FiFile },
] as const;

export default function CreateDownloadTaskModal({
  onDestroyed,
  onCreated,
}: DestroyableProps & { onCreated: () => void }) {
  const { t } = useTranslation();
  const formId = useId();
  const plugins = useContributions();
  const sourceLabelId = useId();
  const [visible, setVisible] = useState(true);
  const [method, setMethod] = useState("http");
  const [state, setState] = useState<DownloadFormState>({ canSubmit: false, busy: false });
  const [definitions, setDefinitions] = useState<DownloaderDefinition[]>();
  const [loadError, setLoadError] = useState<string>();
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;

    setLoadError(undefined);
    void BApi.downloadTask
      .getAllDownloaderDefinitions()
      .then((response) => {
        if (response.code) throw new Error(response.message || t("downloadCenter.error.action"));
        if (active) setDefinitions(response.data ?? []);
      })
      .catch((error) => {
        if (active)
          setLoadError(error instanceof Error ? error.message : t("downloadCenter.error.action"));
      });

    return () => {
      active = false;
    };
  }, [reload]);
  const sites = useMemo(() => {
    const ids = new Set<ThirdPartyId>(cloudProviders.keys());

    definitions?.forEach((definition) => ids.add(definition.thirdPartyId));

    return [...ids].sort((a, b) => a - b);
  }, [definitions]);
  const thirdPartyId = method.startsWith("site:")
    ? (Number(method.slice(5)) as ThirdPartyId)
    : undefined;
  const cloudProvider = thirdPartyId == null ? undefined : cloudProviders.get(thirdPartyId);
  const select = (value: string) => {
    if (state.busy || value === method) return;
    setState({ canSubmit: false, busy: false });
    setMethod(value);
  };
  const created = () => {
    onCreated();
    setVisible(false);
  };

  return (
    <Modal
      className="bk-tool-dialog bk-download-create"
      footer={
        <>
          <Button intent="ghost" isDisabled={state.busy} onPress={() => setVisible(false)}>
            {t("common.action.cancel")}
          </Button>
          <Button
            form={formId}
            intent="primary"
            isDisabled={!state.canSubmit || state.busy}
            isLoading={state.busy}
            type="submit"
          >
            {t("downloader.action.createTask")}
          </Button>
        </>
      }
      hideCloseButton={state.busy}
      isDismissable={!state.busy}
      isKeyboardDismissDisabled={state.busy}
      size="4xl"
      title={t("downloader.modal.creatingTask")}
      visible={visible}
      onClose={() => setVisible(false)}
      onDestroyed={onDestroyed}
    >
      <h3 className="text-sm font-medium" id={sourceLabelId}>
        {t("downloadCenter.add.source")}
      </h3>
      <div
        aria-labelledby={sourceLabelId}
        className="bk-tool-methods flex flex-wrap gap-2"
        role="group"
      >
        {generalMethods.map(({ id, label, Icon }) => (
          <Button
            key={id}
            aria-pressed={method === id}
            className="bk-source-button"
            intent="ghost"
            isDisabled={state.busy}
            size="sm"
            onPress={() => select(id)}
          >
            <span
              aria-hidden="true"
              className="flex size-4 shrink-0 items-center justify-center"
              data-download-method-icon={id}
            >
              <Icon size={16} />
            </span>
            {t(label)}
          </Button>
        ))}
        {sites.map((id) => {
          const key = `site:${id}`;
          const name = ThirdPartyId[id];
          const plugin = pluginForSlot(ProviderSlotKind.ThirdParty, id, plugins);
          const fallback = definitions?.find((definition) => definition.thirdPartyId === id)?.name;

          return (
            <Button
              key={key}
              aria-pressed={method === key}
              className="bk-source-button"
              intent="ghost"
              isDisabled={state.busy}
              size="sm"
              onPress={() => select(key)}
            >
              <span
                aria-hidden="true"
                className="flex size-4 shrink-0 items-center justify-center [&>*]:!size-4"
                data-download-method-icon={key}
              >
                <ThirdPartyIcon thirdPartyId={id} />
              </span>
              {plugin?.effectiveDisplayName ?? (name ? t(getEnumKey("ThirdPartyId", name)) : fallback)}
              <DownloadMethodStatusChip providerId={cloudProviders.get(id)} />
            </Button>
          );
        })}
        {!definitions && !loadError && <Spinner size="sm" />}
      </div>
      {loadError && (
        <div className="text-sm text-danger" role="alert">
          {loadError}
          <Button intent="ghost" size="sm" onPress={() => setReload((value) => value + 1)}>
            {t("common.action.retry")}
          </Button>
        </div>
      )}
      {cloudProvider ? (
        <AcquireDownloadForm
          key={method}
          formId={formId}
          providerId={cloudProvider}
          onCreated={created}
          onStateChange={setState}
        />
      ) : thirdPartyId != null ? (
        <SiteDownloadForm
          key={method}
          definitions={definitions}
          formId={formId}
          thirdPartyId={thirdPartyId}
          onCreated={created}
          onStateChange={setState}
        />
      ) : (
        <GeneralDownloadForm
          key={method}
          formId={formId}
          kind={method as GeneralDownloadKind}
          onCreated={created}
          onStateChange={setState}
        />
      )}
    </Modal>
  );
}
