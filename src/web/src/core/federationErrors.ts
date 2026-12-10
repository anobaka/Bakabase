import type { i18n as I18nInstance } from "i18next";

import i18next from "i18next";

const syncingCodes = new Set(["MetadataRefreshPending", "MetadataSyncPending"]);

export function translateWithFallback(
  key: string,
  fallback: string,
  options?: Record<string, unknown>,
  instance: Pick<I18nInstance, "isInitialized" | "t"> = i18next,
): string {
  if (instance.isInitialized) {
    return String(instance.t(key, { defaultValue: fallback, ...options }));
  }

  return fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ""));
}

export function extractFederationErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;

  const direct = (error as { code?: unknown }).code;

  if (typeof direct === "string" && direct.trim()) return direct.trim();

  for (const key of ["error", "data"] as const) {
    const body = (error as Record<string, unknown>)[key];

    if (body && typeof body === "object") {
      const code = (body as Record<string, unknown>).code;

      if (typeof code === "string" && code.trim()) return code.trim();
    }
  }

  return undefined;
}

export function translateFederationErrorCode(
  code?: string | null,
  t?: (key: string) => string,
  instance: Pick<I18nInstance, "exists" | "t"> = i18next,
): string | undefined {
  if (!code) return undefined;
  const translate = t ?? instance.t.bind(instance);
  const federationKey = `federation.error.${code}`;

  if (typeof instance.exists === "function" && instance.exists(federationKey)) {
    return translate(federationKey);
  }
  const metadataKey = `dataSync.activity.error.metadata.${code}`;

  if (typeof instance.exists === "function" && instance.exists(metadataKey)) {
    return translate(metadataKey);
  }

  return undefined;
}

export function isFederationSyncingCode(code?: string | null): boolean {
  return !!code && syncingCodes.has(code);
}

export function formatFederationError(
  error: unknown,
  fallbackKey = "federation.error.network",
  t?: (key: string) => string,
  instance: Pick<I18nInstance, "exists" | "isInitialized" | "t"> = i18next,
): string {
  const code = extractFederationErrorCode(error);
  const translated = translateFederationErrorCode(code, t, instance);

  if (translated) return translated;
  if (typeof error === "string" && error.trim()) return error;
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    for (const key of ["error", "data"] as const) {
      const body = (error as Record<string, unknown>)[key];

      if (body && typeof body === "object") {
        for (const field of ["message", "detail", "title"] as const) {
          const message = (body as Record<string, unknown>)[field];

          if (typeof message === "string" && message) return message;
        }
      }
    }
  }

  return (t ?? instance.t.bind(instance))(fallbackKey);
}
