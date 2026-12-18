import type { ChatToolInfo } from "./types";

import React, { useEffect, useId, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";

import { Switch, Chip } from "@/components/bakaui-next/base";
import "./tools.scss";
import BApi from "@/sdk/BApi";

interface Props {
  /** If true, renders as a compact inline section (for chat popover). */
  compact?: boolean;
  /** If true, hides the "Tools" title. */
  hideTitle?: boolean;
}

const ToolConfigPanel: React.FC<Props> = ({ compact = false, hideTitle = false }) => {
  const { t } = useTranslation();
  const id = useId();
  const [tools, setTools] = useState<ChatToolInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    BApi.chat
      .getChatTools()
      .then((rsp: any) => {
        if (rsp?.data) setTools(rsp.data);
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  const handleToggle = useCallback(async (toolName: string, isEnabled: boolean) => {
    setTools((prev) =>
      prev.map((item) => (item.name === toolName ? { ...item, isEnabled } : item)),
    );
    try {
      await BApi.chat.setChatToolEnabled(toolName, { isEnabled });
    } catch {
      setTools((prev) =>
        prev.map((item) => (item.name === toolName ? { ...item, isEnabled: !isEnabled } : item)),
      );
    }
  }, []);

  if (loading) {
    return <div className="text-sm text-default-400 p-2">{t("common.state.loading")}</div>;
  }

  if (error) {
    return <div className="text-sm text-default-400 p-2">{t("bakaChat.tools.loadError")}</div>;
  }

  if (tools.length === 0) {
    return <div className="text-sm text-default-400 p-2">{t("bakaChat.tools.empty")}</div>;
  }

  return (
    <div className="flex flex-col gap-2">
      {!hideTitle && (
        <div
          className={
            compact ? "text-xs font-semibold text-default-500" : "text-sm font-semibold mb-1"
          }
        >
          {t("bakaChat.tools.label")}
        </div>
      )}
      <div className={compact ? "baka-chat-tools compact" : "baka-chat-tools"}>
        {tools.map((tool) => (
          <div key={tool.name} className="baka-chat-tool-option">
            <div className="flex flex-col gap-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-medium" id={`${id}-${tool.name}`}>
                  {t(`bakaChat.tools.registry.${tool.name}.name`, { defaultValue: tool.name })}
                </span>
                <Chip tone={tool.isReadOnly ? "success" : "warning"}>
                  {tool.isReadOnly ? t("bakaChat.tools.readOnly") : t("bakaChat.tools.canModify")}
                </Chip>
              </div>
              <span className="text-xs text-[var(--bk-muted)] font-mono" title={tool.name}>
                {tool.name}
              </span>
              <span className="text-xs text-[var(--bk-muted)]">
                {t(`bakaChat.tools.registry.${tool.name}.desc`, { defaultValue: tool.description })}
              </span>
            </div>
            <Switch
              aria-labelledby={`${id}-${tool.name}`}
              isSelected={tool.isEnabled}
              onValueChange={(v) => handleToggle(tool.name, v)}
            />
          </div>
        ))}
      </div>
    </div>
  );
};

export default React.memo(ToolConfigPanel);
