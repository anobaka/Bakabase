"use client";

import { useTranslation } from "react-i18next";
import { LuLanguages } from "react-icons/lu";

import { Button, Dropdown, DropdownTrigger, DropdownMenu, DropdownItem } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { useAppOptionsStore } from "@/stores/options";

const SUPPORTED_LANGUAGES = [
  { code: "zh-CN", label: "简体中文", shortLabel: "中" },
  { code: "en-US", label: "English", shortLabel: "EN" },
];

const LanguageSwitcher = ({
  presentation = "default",
}: {
  presentation?: "default" | "icon" | "inline";
}) => {
  const { t } = useTranslation();
  const language = useAppOptionsStore((state) => state.data.language);
  const current =
    SUPPORTED_LANGUAGES.find((option) => option.code.toLowerCase() === language?.toLowerCase()) ??
    SUPPORTED_LANGUAGES[1];
  const label = t("mainNavigation.language");

  const choose = async (code: string) => {
    if (code === current.code) return;
    try {
      const response = await BApi.options.patchAppOptions({ language: code });

      if (!response.code) location.reload();
    } catch {
      // The API client displays the failure. The current language is still selected.
    }
  };

  if (presentation === "inline") {
    return (
      <div aria-label={label} className="border-t border-divider px-2 pt-2" role="group">
        <div className="mb-1 flex items-center gap-2 text-xs text-default-600">
          <LuLanguages aria-hidden size={15} />
          {label}
        </div>
        <div className="flex gap-1">
          {SUPPORTED_LANGUAGES.map((option) => (
            <Button
              key={option.code}
              aria-pressed={current.code === option.code}
              className="h-7 min-w-0 flex-1 px-2"
              color={current.code === option.code ? "primary" : "default"}
              size="sm"
              variant={current.code === option.code ? "flat" : "light"}
              onPress={() => void choose(option.code)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          isIconOnly
          aria-label={label}
          className={presentation === "icon" ? "h-8 w-8 min-w-8" : undefined}
          color="default"
          title={label}
          variant="light"
        >
          {presentation === "icon" ? (
            <LuLanguages aria-hidden size={16} />
          ) : (
            <span className="text-base font-medium">{current.shortLabel}</span>
          )}
        </Button>
      </DropdownTrigger>
      <DropdownMenu
        aria-label={label}
        selectedKeys={[current.code]}
        selectionMode="single"
        onAction={(key) => void choose(String(key))}
      >
        {SUPPORTED_LANGUAGES.map((option) => (
          <DropdownItem key={option.code}>{option.label}</DropdownItem>
        ))}
      </DropdownMenu>
    </Dropdown>
  );
};

export default LanguageSwitcher;
