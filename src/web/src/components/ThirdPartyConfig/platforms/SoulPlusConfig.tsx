"use client";

import type { BakabaseModulesThirdPartyHelpersTlsPresetInfo } from "@/sdk/Api";

import { useEffect, useMemo, useState, type FC } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Select, SelectItem } from "@heroui/react";

import AccountsPanel, { type AccountField } from "../base/AccountsPanel";
import ProxyField from "../base/ProxyField";
import ConfigurableThirdPartyPanel, {
  type ConfigFieldTab,
} from "../base/ConfigurableThirdPartyPanel";
import ThirdPartyConfigModal from "../base/ThirdPartyConfigModal";
import TampermonkeyInstallButton from "../base/TampermonkeyInstallButton";

import { menuPopover } from "@/components/bakaui/menuSlots";
import { toast } from "@/components/bakaui";
import { CookieValidatorTarget, ThirdPartyId } from "@/sdk/constants";
import { useSoulPlusOptionsStore } from "@/stores/options";
import BApi from "@/sdk/BApi";

export enum SoulPlusConfigField {
  Accounts = "accounts",
  Other = "other",
  Integration = "integration",
}

export interface SoulPlusConfigPanelProps {
  fields?: SoulPlusConfigField[] | "all";
}

export const SoulPlusConfigPanel: FC<SoulPlusConfigPanelProps> = ({ fields = "all" }) => {
  const { t } = useTranslation();
  const options = useSoulPlusOptionsStore((s) => s.data);
  const patch = useSoulPlusOptionsStore((s) => s.patch);

  const [tmpOther, setTmpOther] = useState({
    autoBuyThreshold: options?.autoBuyThreshold ?? 0,
    minimumRemainingCoins: options?.minimumRemainingCoins ?? 0,
    maxConcurrency: options?.maxConcurrency ?? 1,
  });
  const [tlsPresets, setTlsPresets] = useState<BakabaseModulesThirdPartyHelpersTlsPresetInfo[]>([]);

  useEffect(() => {
    setTmpOther({
      autoBuyThreshold: options?.autoBuyThreshold ?? 0,
      minimumRemainingCoins: options?.minimumRemainingCoins ?? 0,
      maxConcurrency: options?.maxConcurrency ?? 1,
    });
  }, [options?.autoBuyThreshold, options?.minimumRemainingCoins, options?.maxConcurrency]);

  useEffect(() => {
    BApi.tool.getTlsPresets().then((rsp) => {
      if (Array.isArray(rsp)) {
        setTlsPresets(rsp);
      }
    });
  }, []);

  const accountFields: AccountField[] = useMemo(
    () => [
      {
        key: "cookie",
        label: t("resourceSource.accounts.cookie"),
        placeholder: t("resourceSource.accounts.cookiePlaceholder"),
        type: "textarea" as const,
        cookieValidatorTarget: CookieValidatorTarget.SoulPlus,
        cookieCaptureTarget: CookieValidatorTarget.SoulPlus,
      },
      {
        key: "userAgent",
        label: t("resourceSource.accounts.userAgent"),
        placeholder: t("resourceSource.accounts.userAgentPlaceholder"),
        type: "textarea" as const,
        description: t("resourceSource.accounts.userAgentDescription"),
      },
      {
        key: "tlsPreset",
        label: t("resourceSource.accounts.tlsPreset"),
        type: "custom" as const,
        description: t("resourceSource.accounts.tlsPresetDescription"),
      },
    ],
    [t],
  );

  const saveAccounts = async (accounts: any[]) => {
    await patch({ accounts });
    toast.success(t("thirdPartyConfig.success.saved"));
  };

  const saveAutoBuy = async () => {
    await patch(tmpOther);
    toast.success(t("thirdPartyConfig.success.saved"));
  };

  const tabs: ConfigFieldTab<SoulPlusConfigField>[] = useMemo(
    () => [
      {
        field: SoulPlusConfigField.Accounts,
        key: "accounts",
        title: t("resourceSource.config.tab.accounts"),
        content: (
          <AccountsPanel
            accounts={options?.accounts || []}
            customFieldRenderers={{
              tlsPreset: (account, index, updateAccount) => (
                <div>
                  <Select
                    popoverProps={menuPopover()}
                    label={t("resourceSource.accounts.tlsPreset")}
                    placeholder={t("resourceSource.accounts.tlsPresetPlaceholder")}
                    selectedKeys={account.tlsPreset ? [account.tlsPreset] : []}
                    size="sm"
                    onSelectionChange={(keys) => {
                      const selected = Array.from(keys)[0] as string;

                      if (selected) {
                        updateAccount(index, "tlsPreset", selected);
                      }
                    }}
                  >
                    {tlsPresets.map((preset) => (
                      <SelectItem key={preset.id}>{preset.label}</SelectItem>
                    ))}
                  </Select>
                  <div className="mt-1 text-xs text-default-400">
                    {t("resourceSource.accounts.tlsPresetDescription")}
                  </div>
                </div>
              ),
            }}
            fields={accountFields}
            onSave={saveAccounts}
          />
        ),
      },
      {
        field: SoulPlusConfigField.Other,
        key: "other",
        title: t("thirdPartyConfig.group.other"),
        content: (
          <div className="space-y-4">
            <ProxyField thirdPartyId={ThirdPartyId.SoulPlus} />
            <Input
              description={t<string>("postParser.config.soulPlusConcurrencyHint")}
              label={t<string>("thirdPartyConfig.label.maxConcurrency")}
              max={2147483647}
              min={1}
              size="sm"
              step={1}
              type="number"
              value={String(tmpOther.maxConcurrency)}
              onValueChange={(value) => setTmpOther({ ...tmpOther, maxConcurrency: Number(value) })}
            />
            <Input
              description={t<string>("postParser.config.autoBuyHint")}
              label={t<string>("thirdPartyConfig.label.autoBuyThreshold")}
              min={0}
              size="sm"
              type="number"
              value={String(tmpOther.autoBuyThreshold ?? 0)}
              onValueChange={(v) =>
                setTmpOther({ ...tmpOther, autoBuyThreshold: Math.max(0, Number(v) || 0) })
              }
            />
            <Input
              description={t<string>("postParser.config.minimumRemainingCoinsHint")}
              label={t<string>("postParser.config.minimumRemainingCoins")}
              min={0}
              size="sm"
              type="number"
              value={String(tmpOther.minimumRemainingCoins)}
              onValueChange={(v) =>
                setTmpOther({ ...tmpOther, minimumRemainingCoins: Math.max(0, Number(v) || 0) })
              }
            />
            <Button
              color="primary"
              isDisabled={
                !Number.isSafeInteger(tmpOther.maxConcurrency) ||
                tmpOther.maxConcurrency < 1 ||
                tmpOther.maxConcurrency > 2147483647
              }
              size="sm"
              onPress={saveAutoBuy}
            >
              {t<string>("thirdPartyConfig.action.save")}
            </Button>
          </div>
        ),
      },
      {
        field: SoulPlusConfigField.Integration,
        key: "integration",
        title: t("thirdPartyIntegration.label.tampermonkeyScript"),
        content: (
          <TampermonkeyInstallButton
            descriptions={[t<string>("thirdPartyIntegration.tip.soulPlusClick")]}
          />
        ),
      },
    ],
    [options, tmpOther, accountFields, t, patch, tlsPresets],
  );

  return <ConfigurableThirdPartyPanel fields={fields} tabs={tabs} />;
};

export interface SoulPlusConfigModalProps {
  onDestroyed?: () => void;
  onClose?: () => void;
  isOpen?: boolean;
  fields?: SoulPlusConfigField[] | "all";
}

export const SoulPlusConfigModal: FC<SoulPlusConfigModalProps> = ({
  onDestroyed,
  onClose,
  isOpen,
  fields,
}) => {
  const handleClose = onClose ?? onDestroyed;

  return (
    <ThirdPartyConfigModal isOpen={isOpen} title="SoulPlus" onClose={handleClose}>
      <SoulPlusConfigPanel fields={fields} />
    </ThirdPartyConfigModal>
  );
};

const SoulPlusConfig = SoulPlusConfigModal;

export default SoulPlusConfig;
