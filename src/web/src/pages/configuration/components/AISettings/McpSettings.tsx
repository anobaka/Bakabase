import { useState } from "react";
import { useTranslation } from "react-i18next";

import { mcpEndpoint } from "./mcpEndpoint";

import { Button, Input, Radio, RadioGroup, Select, toast } from "@/components/bakaui";
import { copyTextToClipboard } from "@/core/clipboard";
import { envConfig } from "@/config/env";

export default function McpSettings() {
  const { t, i18n } = useTranslation();
  const [addressMode, setAddressMode] = useState("browser");
  const [custom, setCustom] = useState(envConfig.apiEndpoint);
  const [language, setLanguage] = useState("auto");
  const endpoint = mcpEndpoint(
    addressMode === "browser" ? window.location.href : custom,
    language === "auto" ? i18n.language : language,
  );
  const config = JSON.stringify(
    { mcpServers: { bakabase: { type: "http", url: endpoint } } },
    null,
    2,
  );
  const copy = async (text: string) => {
    try {
      await copyTextToClipboard(text);
      toast.success(t<string>("common.message.copiedToClipboard"));
    } catch {
      toast.error(t<string>("common.message.copyFailed"));
    }
  };

  return (
    <section aria-labelledby="mcp-title" className="my-5 flex max-w-3xl flex-col gap-3">
      <h3 className="font-semibold" id="mcp-title">
        {t("configuration.ai.mcp.title")}
      </h3>
      <p className="text-sm text-default-600">{t("configuration.ai.mcp.instructions")}</p>
      <RadioGroup
        label={t("configuration.ai.mcp.server")}
        orientation="horizontal"
        value={addressMode}
        onValueChange={setAddressMode}
      >
        <Radio value="browser">{t("configuration.ai.mcp.browser")}</Radio>
        <Radio value="custom">{t("configuration.ai.mcp.custom")}</Radio>
      </RadioGroup>
      {addressMode === "custom" && (
        <Input
          errorMessage={custom && !endpoint ? t("configuration.ai.mcp.invalid") : undefined}
          isInvalid={!!custom && !endpoint}
          label={t("configuration.ai.mcp.base")}
          placeholder="https://media.example.com"
          value={custom}
          onValueChange={setCustom}
        />
      )}
      <Select
        disallowEmptySelection
        className="max-w-xs"
        dataSource={[
          { value: "auto", label: t("configuration.ai.mcp.follow") },
          { value: "zh-CN", label: "中文" },
          { value: "en", label: "English" },
        ]}
        label={t("configuration.ai.mcp.language")}
        selectedKeys={[language]}
        onSelectionChange={(keys) => {
          if (keys !== "all" && keys.size) setLanguage(String([...keys][0]));
        }}
      />
      {endpoint && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all text-sm">{endpoint}</code>
            <Button size="sm" variant="flat" onPress={() => copy(endpoint)}>
              {t("configuration.ai.mcp.copyUrl")}
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer text-sm">
              {t("configuration.ai.mcp.example")}
            </summary>
            <pre className="my-2 overflow-x-auto rounded-lg bg-default-100 p-3 text-sm">
              {config}
            </pre>
            <Button size="sm" variant="flat" onPress={() => copy(config)}>
              {t("configuration.ai.mcp.copyConfig")}
            </Button>
          </details>
        </>
      )}
      <p className="text-sm text-default-600">{t("configuration.ai.mcp.access")}</p>
    </section>
  );
}
