import type { SettingItem } from "../SettingsSection";

import { useState } from "react";
import { useTranslation } from "react-i18next";

import SettingsSection from "../SettingsSection";

import { mcpEndpoint } from "./mcpEndpoint";

import { Button, Input, Modal, Radio, RadioGroup, Select, toast } from "@/components/bakaui";
import { copyTextToClipboard } from "@/core/clipboard";
import { envConfig } from "@/config/env";

export default function McpSettings() {
  const { t, i18n } = useTranslation();
  const [addressMode, setAddressMode] = useState("browser");
  const [custom, setCustom] = useState(envConfig.apiEndpoint);
  const [language, setLanguage] = useState("auto");
  const [guideOpen, setGuideOpen] = useState(false);
  const endpoint = mcpEndpoint(
    addressMode === "browser" ? window.location.href : custom,
    language === "auto" ? i18n.language : language,
  );
  const config =
    endpoint &&
    JSON.stringify({ mcpServers: { bakabase: { type: "http", url: endpoint } } }, null, 2);
  const copy = async (text: string) => {
    try {
      await copyTextToClipboard(text);
      toast.success(t<string>("common.message.copiedToClipboard"));
    } catch {
      toast.error(t<string>("common.message.copyFailed"));
    }
  };

  const items: SettingItem[] = [
    {
      id: "server",
      label: t("configuration.ai.mcp.server"),
      render: () => (
        <div className="flex max-w-xl flex-col gap-2">
          <RadioGroup
            aria-label={t("configuration.ai.mcp.server")}
            orientation="horizontal"
            size="sm"
            value={addressMode}
            onValueChange={setAddressMode}
          >
            <Radio value="browser">{t("configuration.ai.mcp.browser")}</Radio>
            <Radio value="custom">{t("configuration.ai.mcp.custom")}</Radio>
          </RadioGroup>
          {addressMode === "custom" && (
            <Input
              aria-label={t("configuration.ai.mcp.base")}
              errorMessage={custom && !endpoint ? t("configuration.ai.mcp.invalid") : undefined}
              isInvalid={!!custom && !endpoint}
              placeholder="https://media.example.com"
              size="sm"
              value={custom}
              onValueChange={setCustom}
            />
          )}
        </div>
      ),
    },
    {
      id: "language",
      label: t("configuration.ai.mcp.language"),
      render: () => (
        <Select
          disallowEmptySelection
          aria-label={t("configuration.ai.mcp.language")}
          className="max-w-xs"
          dataSource={[
            { value: "auto", label: t("configuration.ai.mcp.follow") },
            { value: "zh-CN", label: "中文" },
            { value: "en", label: "English" },
          ]}
          selectedKeys={[language]}
          size="sm"
          onSelectionChange={(keys) => {
            if (keys !== "all" && keys.size) setLanguage(String([...keys][0]));
          }}
        />
      ),
    },
    {
      id: "endpoint",
      label: t("configuration.ai.mcp.endpoint"),
      render: () => (
        <div className="flex max-w-3xl flex-wrap items-center gap-2">
          <Input
            isReadOnly
            aria-label={t("configuration.ai.mcp.endpoint")}
            className="min-w-0 basis-full sm:basis-52 sm:grow"
            classNames={{ input: "font-mono" }}
            size="sm"
            value={endpoint ?? ""}
          />
          <Button
            color="primary"
            isDisabled={!endpoint}
            size="sm"
            variant="flat"
            onPress={() => endpoint && copy(endpoint)}
          >
            {t("configuration.ai.mcp.copyUrl")}
          </Button>
          <Button size="sm" variant="light" onPress={() => setGuideOpen(true)}>
            {t("configuration.ai.mcp.guide")}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <SettingsSection
        header={
          <p className="text-sm text-default-600">{t("configuration.ai.mcp.instructions")}</p>
        }
        items={items}
        title={t("configuration.ai.mcp.title")}
      />
      <Modal
        footer={
          <>
            <Button size="sm" variant="flat" onPress={() => setGuideOpen(false)}>
              {t("common.action.close")}
            </Button>
            <Button
              color="primary"
              isDisabled={!config}
              size="sm"
              onPress={() => config && copy(config)}
            >
              {t("configuration.ai.mcp.copyConfig")}
            </Button>
          </>
        }
        scrollBehavior="inside"
        size="md"
        title={t("configuration.ai.mcp.guide")}
        visible={guideOpen}
        onClose={() => setGuideOpen(false)}
      >
        {config ? (
          <>
            <h3 className="text-sm font-medium">{t("configuration.ai.mcp.example")}</h3>
            <pre className="overflow-x-auto rounded-lg bg-default-100 p-3 text-sm">{config}</pre>
          </>
        ) : (
          <p className="text-sm">{t("configuration.ai.mcp.invalid")}</p>
        )}
        <p className="text-sm text-default-600">{t("configuration.ai.mcp.access")}</p>
      </Modal>
    </>
  );
}
