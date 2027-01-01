import type { PluginUiDescriptor } from "@/stores/plugins";

import { useTranslation } from "react-i18next";

import {
  AvSourcesConfigPanel,
  BangumiConfigField,
  BangumiConfigPanel,
  DLsiteConfigField,
  DLsiteConfigPanel,
  ExHentaiConfigField,
  ExHentaiConfigPanel,
  CookieDownloadPanel,
  SoulPlusConfigPanel,
  SoulPlusConfigField,
} from "./index";

import { Tab, Tabs } from "@/components/bakaui";
import PluginSchemaForm from "@/components/PluginHost/PluginSchemaForm";
import { presentation, pluginSite, slotOf } from "@/components/PluginHost/contributions";
import { EnhancerId, ThirdPartyId } from "@/sdk/constants";
import { ProviderSlotKind } from "@/stores/plugins";

const ExHentaiDownloaderPanel = () => {
  const { t } = useTranslation();

  return (
    <Tabs
      destroyInactiveTabPanel
      disableAnimation
      classNames={{ base: "mb-5 max-w-full", tabList: "gap-4 p-0", tab: "px-1", panel: "p-0 pt-2" }}
      defaultSelectedKey={ExHentaiConfigField.Download}
      variant="underlined"
    >
      <Tab key={ExHentaiConfigField.Download} title={t("thirdPartyConfig.group.download")}>
        <ExHentaiConfigPanel fields={[ExHentaiConfigField.Download]} />
      </Tab>
      <Tab
        key={ExHentaiConfigField.OriginalImages}
        title={t("downloader.config.exHentai.originalImages")}
      >
        <ExHentaiConfigPanel fields={[ExHentaiConfigField.OriginalImages]} />
      </Tab>
      <Tab
        key={ExHentaiConfigField.PostProcessing}
        title={t("downloader.config.exHentai.postProcessing")}
      >
        <ExHentaiConfigPanel fields={[ExHentaiConfigField.PostProcessing]} />
      </Tab>
      <Tab key={ExHentaiConfigField.Accounts} title={t("resourceSource.config.tab.accounts")}>
        <ExHentaiConfigPanel fields={[ExHentaiConfigField.Accounts]} />
      </Tab>
      <Tab key={ExHentaiConfigField.DataFetch} title={t("downloader.config.exHentai.requests")}>
        <ExHentaiConfigPanel fields={[ExHentaiConfigField.DataFetch]} />
      </Tab>
    </Tabs>
  );
};

/**
 * These controls edit retained app settings that the corresponding registered
 * runtime modules consume. A schema alone never grants access to another
 * provider's credentials. New extensions default to their private options.
 */
export default function PluginSettings({
  plugin,
  section = "all",
}: {
  plugin: PluginUiDescriptor;
  section?: "all" | "downloads" | "enhancer" | "accounts" | "parser";
}) {
  const site = pluginSite(plugin);
  const accountOnly = section === "accounts";
  const enhancer = section === "enhancer";

  switch (presentation(plugin).editor) {
    case "cookieDownloads":
      if (site != null && ThirdPartyId[site])
        return <CookieDownloadPanel plugin={plugin} site={site} />;
      break;
    case "catalog":
      if (site === ThirdPartyId.Bangumi)
        return (
          <BangumiConfigPanel
            fields={enhancer ? [BangumiConfigField.Accounts, BangumiConfigField.DataFetch] : "all"}
          />
        );
      break;
    case "gallery":
      if (site === ThirdPartyId.ExHentai) {
        if (section === "downloads") return <ExHentaiDownloaderPanel />;

        return (
          <ExHentaiConfigPanel
            fields={
              accountOnly
                ? [ExHentaiConfigField.Accounts]
                : enhancer
                  ? [ExHentaiConfigField.Accounts, ExHentaiConfigField.DataFetch]
                  : "all"
            }
          />
        );
      }
      break;
    case "store":
      if (site === ThirdPartyId.DLsite) {
        const fields = [DLsiteConfigField.Accounts, DLsiteConfigField.DataFetch];

        if (section === "downloads") fields.push(DLsiteConfigField.Download);

        return <DLsiteConfigPanel fields={section === "all" ? "all" : fields} showFooter={false} />;
      }
      break;
    case "forum":
      if (site === ThirdPartyId.SoulPlus)
        return (
          <SoulPlusConfigPanel
            fields={
              section === "parser"
                ? [SoulPlusConfigField.Accounts, SoulPlusConfigField.Other]
                : "all"
            }
          />
        );
      break;
    case "multiSource":
      if (slotOf(plugin, ProviderSlotKind.Enhancer) === EnhancerId.Av)
        return <AvSourcesConfigPanel />;
      break;
  }

  return (
    <PluginSchemaForm
      key={plugin.id}
      cookieCaptureStartUrl={plugin.cookieCaptureStartUrl}
      pluginId={plugin.id}
      schema={plugin.configurationSchema}
    />
  );
}
