import envConfig from "@/config/env";
import { ResourceNamingDefaultTemplate } from "@/sdk/constants";

export const templates = {
  default: ResourceNamingDefaultTemplate,
  compact: "{originalTitle} ({localizedTitle}) - {year} - {seasonOrType}",
};

export interface NamingPreferences {
  language: string;
  preset: keyof typeof templates | "custom";
  customTemplate: string;
}

export const defaultPreferences: NamingPreferences = {
  language: "auto",
  preset: "default",
  customTemplate: templates.default,
};

function storageKey(provider: string) {
  const endpoint = encodeURIComponent(window.location.origin + envConfig.apiEndpoint);
  return `bakabase:resource-naming:${endpoint}:${encodeURIComponent(provider)}`;
}

export function readPreferences(provider: string): NamingPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(provider)) ?? "null");
    if (value?.version === 1) {
      return {
        language: typeof value.language === "string" && value.language ? value.language : "auto",
        preset: ["default", "compact", "custom"].includes(value.preset) ? value.preset : "default",
        customTemplate:
          typeof value.customTemplate === "string" ? value.customTemplate : templates.default,
      };
    }
  } catch {
    // Restricted browser storage still allows an in-memory preference.
  }
  return { ...defaultPreferences };
}

export function savePreferences(provider: string, values: NamingPreferences) {
  try {
    localStorage.setItem(storageKey(provider), JSON.stringify({ version: 1, ...values }));
  } catch {
    // The current page already uses the new values.
  }
}

export function interfaceLanguage(language: string) {
  if (language === "cn") return "zh-Hans";
  const locale = new Intl.Locale(language);
  return locale.language === "zh" ? `zh-${locale.maximize().script}` : locale.language;
}
