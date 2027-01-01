"use client";

import { useMemo, useRef, useState, type FC } from "react";
import { useTranslation } from "react-i18next";
import { Button, Chip as HeroChip, Divider, Switch } from "@heroui/react";
import { AiOutlineDelete, AiOutlinePlus } from "react-icons/ai";

import AccountsPanel, { type AccountField } from "../base/AccountsPanel";
import MetadataMappingPanel from "../base/MetadataMappingPanel";
import AutoSyncPanel from "../base/AutoSyncPanel";
import ProxyField from "../base/ProxyField";
import ConfigurableThirdPartyPanel, {
  type ConfigFieldTab,
} from "../base/ConfigurableThirdPartyPanel";
import ThirdPartyConfigModal from "../base/ThirdPartyConfigModal";
import useAutoSaveToast from "../base/useAutoSaveToast";
import SourceDefaultDownloadPathField from "../base/SourceDefaultDownloadPathField";
import useEffectiveDownloadPath from "../base/useEffectiveDownloadPath";

import { NumberInput, toast, Modal as BakaModal } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { useDLsiteOptionsStore } from "@/stores/options";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { FileSystemSelectorModal } from "@/components/FileSystemSelector";
import { CookieValidatorTarget, ResourceSource, ThirdPartyId } from "@/sdk/constants";
import { LeStatusIndicator } from "@/components/PlatformLibrary/Purchases/components/LeStatusIndicator";

export enum DLsiteConfigField {
  Accounts = "accounts",
  DataFetch = "dataFetch",
  Download = "download",
  LocalFiles = "localFiles",
  MetadataSync = "metadataSync",
  AutoSync = "autoSync",
  LocaleEmulator = "localeEmulator",
}

export interface DLsiteConfigPanelProps {
  fields?: DLsiteConfigField[] | "all";
  showFooter?: boolean;
  onCancel?: () => void;
}

const DLsiteInheritedDownloadDirectoryHint = () => {
  const { t } = useTranslation();
  const path = useEffectiveDownloadPath(ThirdPartyId.DLsite);

  if (!path) return null;

  return (
    <p className="mt-1.5 text-xs leading-relaxed text-default-500">
      {t("downloader.config.sourceDefaultPath.inherited")} <code className="break-all">{path}</code>
    </p>
  );
};

export const DLsiteConfigPanel: FC<DLsiteConfigPanelProps> = ({
  fields = "all",
  showFooter = true,
  onCancel,
}) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const options = useDLsiteOptionsStore((s) => s.data);
  const patch = useDLsiteOptionsStore((s) => s.patch);
  const patchWithToast = useAutoSaveToast(BApi.options.patchDLsiteOptions);
  const [saving, setSaving] = useState(false);
  const pendingAccountsRef = useRef<any[] | null>(null);

  const downloadDir = options?.defaultPath;
  const scanFolders = options?.scanFolders || [];

  const accountFields: AccountField[] = useMemo(
    () => [
      {
        key: "cookie",
        label: t("resourceSource.accounts.cookie"),
        placeholder: t("resourceSource.accounts.cookiePlaceholder"),
        type: "textarea" as const,
        cookieValidatorTarget: CookieValidatorTarget.DLsite,
        cookieCaptureTarget: CookieValidatorTarget.DLsite,
      },
    ],
    [t],
  );

  const handleSave = async () => {
    const accounts = pendingAccountsRef.current;

    if (accounts === null) {
      onCancel?.();

      return;
    }

    setSaving(true);
    try {
      const response = await BApi.options.patchDLsiteOptions({ accounts });

      if (response.code === 0) {
        pendingAccountsRef.current = null;
        toast.success(t("thirdPartyConfig.success.saved"));
        onCancel?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const recommendedSubdir = "DLsite";

  const getRecommendedPath = (selectedPath: string): string | null => {
    const normalized = selectedPath.replace(/[\\/]+$/, "");
    const lastSegment = normalized.split(/[\\/]/).pop();

    if (lastSegment === recommendedSubdir) return null;
    const sep = selectedPath.includes("\\") ? "\\" : "/";

    return `${normalized}${sep}${recommendedSubdir}`;
  };

  const handleSelectDownloadDir = () => {
    createPortal(FileSystemSelectorModal, {
      targetType: "folder",
      defaultSelectedPath: downloadDir,
      startPath: downloadDir,
      onSelected: (e: any) => {
        const selected = e.path as string;
        const recommended = getRecommendedPath(selected);

        if (!recommended) {
          patchWithToast({ defaultPath: selected });

          return;
        }

        createPortal(BakaModal, {
          defaultVisible: true,
          size: "lg",
          title: t("thirdPartyConfig.recommendedDir.title"),
          children: (
            <div className="space-y-3">
              <p className="text-sm">{t("thirdPartyConfig.recommendedDir.description")}</p>
              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2 rounded-md bg-success-50 p-2">
                  <span className="shrink-0 text-default-500">
                    {t("thirdPartyConfig.recommendedDir.recommended")}:
                  </span>
                  <code className="break-all">{recommended}</code>
                </div>
                <div className="flex items-center gap-2 rounded-md bg-default-100 p-2">
                  <span className="shrink-0 text-default-500">
                    {t("thirdPartyConfig.recommendedDir.selected")}:
                  </span>
                  <code className="break-all">{selected}</code>
                </div>
              </div>
            </div>
          ),
          footer: {
            actions: ["ok", "cancel"],
            cancelProps: {
              children: t("thirdPartyConfig.recommendedDir.useSelected"),
              onPress: () => {
                patchWithToast({ defaultPath: selected });
              },
            },
          },
          okProps: {
            children: t("thirdPartyConfig.recommendedDir.useRecommended"),
          },
          onOk: async () => {
            const response = await BApi.options.patchDLsiteOptions({ defaultPath: recommended });

            if (response.code === 0) {
              toast.success(t("thirdPartyConfig.success.saved"));
            }
          },
        });
      },
    });
  };

  const handleAddScanFolder = () => {
    createPortal(FileSystemSelectorModal, {
      targetType: "folder",
      onSelected: (e: any) => {
        const updated = [...scanFolders, e.path];

        patchWithToast({ scanFolders: updated });
      },
    });
  };

  const handleRemoveScanFolder = (index: number) => {
    const updated = scanFolders.filter((_: string, i: number) => i !== index);

    patchWithToast({ scanFolders: updated });
  };

  const tabs: ConfigFieldTab<DLsiteConfigField>[] = useMemo(
    () => [
      {
        field: DLsiteConfigField.Accounts,
        key: "accounts",
        title: t("resourceSource.config.tab.accounts"),
        content: (
          <AccountsPanel
            accounts={options?.accounts || []}
            fields={accountFields}
            hideFooter={showFooter}
            onAccountsChange={
              showFooter
                ? (accs) => {
                    pendingAccountsRef.current =
                      JSON.stringify(accs) === JSON.stringify(options?.accounts || [])
                        ? null
                        : accs;
                  }
                : undefined
            }
            onSave={async (accounts) => {
              const response = await BApi.options.patchDLsiteOptions({
                accounts: accounts.map((account) => ({ ...account, name: account.name ?? "" })),
              });

              if (response.code === 0) {
                toast.success(t("thirdPartyConfig.success.saved"));
              }
            }}
          />
        ),
      },
      {
        field: DLsiteConfigField.DataFetch,
        key: "dataFetch",
        title: t("thirdPartyConfig.group.dataFetch"),
        content: (
          <div className="space-y-4">
            <NumberInput
              description={t<string>("thirdPartyConfig.field.maxConcurrency.description")}
              label={t<string>("thirdPartyConfig.label.maxConcurrency")}
              max={100}
              min={1}
              value={options?.maxConcurrency || 1}
              onValueChange={(v) => patchWithToast({ maxConcurrency: v })}
            />
            <NumberInput
              description={t<string>("thirdPartyConfig.field.requestInterval.description")}
              label={t<string>("thirdPartyConfig.label.requestInterval")}
              min={0}
              value={options?.requestInterval ?? 1000}
              onValueChange={(v) => patchWithToast({ requestInterval: v })}
            />
            <NumberInput
              description={t<string>("thirdPartyConfig.field.maxRetries.description")}
              label={t<string>("thirdPartyConfig.label.maxRetries")}
              min={0}
              value={options?.maxRetries || 0}
              onValueChange={(v) => patchWithToast({ maxRetries: v })}
            />
            <NumberInput
              description={t<string>("thirdPartyConfig.field.requestTimeout.description")}
              label={t<string>("thirdPartyConfig.label.requestTimeout")}
              min={0}
              value={options?.requestTimeout || 0}
              onValueChange={(v) => patchWithToast({ requestTimeout: v })}
            />
          </div>
        ),
      },
      {
        field: DLsiteConfigField.Download,
        key: "download",
        title: t("thirdPartyConfig.group.download"),
        content: (
          <div className="space-y-4">
            <ProxyField thirdPartyId={ThirdPartyId.DLsite} />
            <SourceDefaultDownloadPathField
              thirdPartyId={ThirdPartyId.DLsite}
              value={options?.defaultPath}
              onChange={(path) => patchWithToast({ defaultPath: path })}
            />
          </div>
        ),
      },
      {
        field: DLsiteConfigField.LocalFiles,
        key: "localFiles",
        title: t("resourceSource.config.tab.localFiles"),
        content: (
          <div className="space-y-4">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium">
                  {t("resourceSource.dlsite.config.downloadDir")}
                </span>
              </div>
              <Button
                className="w-full justify-start"
                size="sm"
                variant="flat"
                onPress={handleSelectDownloadDir}
              >
                {downloadDir || t("resourceSource.dlsite.config.downloadDirPlaceholder")}
              </Button>
              {!downloadDir?.trim() && <DLsiteInheritedDownloadDirectoryHint />}
            </div>

            <Divider />

            <Switch
              isSelected={options?.deleteArchiveAfterExtraction ?? false}
              size="sm"
              onValueChange={(v) => patchWithToast({ deleteArchiveAfterExtraction: v })}
            >
              <span className="text-sm font-medium">
                {t("resourceSource.dlsite.config.deleteArchiveAfterExtraction")}
              </span>
            </Switch>

            <Divider />

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium">
                  {t("resourceSource.dlsite.config.scanFolders")}
                </span>
                <Button
                  size="sm"
                  startContent={<AiOutlinePlus />}
                  variant="flat"
                  onPress={handleAddScanFolder}
                >
                  {t("resourceSource.dlsite.config.addScanFolder")}
                </Button>
              </div>
              <p className="mb-2 text-xs text-default-400">
                {t("resourceSource.dlsite.config.scanFoldersTip1")}
              </p>
              <p className="mb-3 text-xs text-default-400">
                {t("resourceSource.dlsite.config.scanFoldersTip2")}
              </p>
              {scanFolders.length === 0 ? (
                <div className="py-3 text-center text-sm text-default-400">
                  {t("resourceSource.dlsite.config.noScanFolders")}
                </div>
              ) : (
                <div className="space-y-2">
                  {scanFolders.map((folder: string, index: number) => (
                    <div
                      key={index}
                      className="flex items-center gap-2 rounded-lg border-small border-default-200 px-3 py-2"
                    >
                      <HeroChip className="max-w-full flex-1" size="sm" variant="flat">
                        {folder}
                      </HeroChip>
                      <Button
                        isIconOnly
                        color="danger"
                        size="sm"
                        variant="light"
                        onPress={() => handleRemoveScanFolder(index)}
                      >
                        <AiOutlineDelete className="text-lg" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ),
      },
      {
        field: DLsiteConfigField.MetadataSync,
        key: "metadata",
        title: t("resourceSource.config.tab.metadataSync"),
        content: <MetadataMappingPanel source={ResourceSource.DLsite} />,
      },
      {
        field: DLsiteConfigField.AutoSync,
        key: "autoSync",
        title: t("thirdPartyConfig.autoSync.tabTitle"),
        content: (
          <AutoSyncPanel
            autoSyncIntervalMinutes={options?.autoSyncIntervalMinutes}
            // The patch applies only values that are present, so clearing has to be sent as 0
            // rather than null — which the backend already treats as disabled.
            onSave={(v) => patch({ autoSyncIntervalMinutes: v ?? 0 })}
          />
        ),
      },
      {
        field: DLsiteConfigField.LocaleEmulator,
        key: "le",
        title: t("resourceSource.config.tab.localeEmulator"),
        content: (
          <div className="py-4">
            <LeStatusIndicator />
          </div>
        ),
      },
    ],
    [
      options,
      accountFields,
      scanFolders,
      downloadDir,
      t,
      patch,
      patchWithToast,
      createPortal,
      showFooter,
    ],
  );

  return (
    <>
      <ConfigurableThirdPartyPanel fields={fields} tabs={tabs} />
      {showFooter && (
        <div className="mt-4 flex justify-end gap-2 border-t border-default-200 pt-4">
          {onCancel ? (
            <Button variant="light" onPress={onCancel}>
              {t("common.action.cancel")}
            </Button>
          ) : null}
          <Button color="primary" isLoading={saving} onPress={handleSave}>
            {t("common.action.save")}
          </Button>
        </div>
      )}
    </>
  );
};

export interface DLsiteConfigModalProps {
  onDestroyed?: () => void;
  onClose?: () => void;
  isOpen?: boolean;
  fields?: DLsiteConfigField[] | "all";
}

export const DLsiteConfigModal: FC<DLsiteConfigModalProps> = ({
  onDestroyed,
  onClose,
  isOpen,
  fields,
}) => {
  const { t } = useTranslation();
  const handleClose = onClose ?? onDestroyed;

  return (
    <ThirdPartyConfigModal
      isOpen={isOpen}
      title={t("resourceSource.dlsite.title")}
      onClose={handleClose}
    >
      <DLsiteConfigPanel fields={fields} onCancel={handleClose} />
    </ThirdPartyConfigModal>
  );
};

const DLsiteConfig = DLsiteConfigModal;

export default DLsiteConfig;
