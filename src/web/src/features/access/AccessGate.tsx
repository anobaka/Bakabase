import type { ReactNode } from "react";

import { useEffect, useState } from "react";

import {
  accessChangeKey,
  accessErrorKey,
  changeAccess,
  refreshAccessSession,
  useAccess,
} from "./session";

import { Button } from "@/components/bakaui/components/Button";
import { Input } from "@/components/bakaui/components/Input";
import envConfig from "@/config/env";
import i18n from "@/i18n";

export default function AccessGate({ children }: { children: ReactNode }) {
  const { session, error } = useAccess();
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [locale, setLocale] = useState(() => {
    try {
      const saved = localStorage.getItem("bakabase-access-language");

      if (saved && i18n.hasResourceBundle(saved, "translation")) return saved;
    } catch {
      /* The browser can disable storage. */
    }

    return navigator.language.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
  });
  const t = i18n.getFixedT(locale);

  useEffect(() => {
    void refreshAccessSession();
    const rememberLanguage = (language: string) => {
      setLocale(language);
      try {
        localStorage.setItem("bakabase-access-language", language);
      } catch {
        /* Optional preference. */
      }
    };

    i18n.on("languageChanged", rememberLanguage);
    const refresh = () => {
      if (!document.hidden) void refreshAccessSession();
    };
    const changed = (event: StorageEvent) => {
      if (event.key === accessChangeKey) void refreshAccessSession();
    };

    window.addEventListener("focus", refresh);
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };

    window.addEventListener("pageshow", restored);
    window.addEventListener("storage", changed);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      i18n.off("languageChanged", rememberLanguage);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("storage", changed);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  if (session && session.state !== "locked") return <>{children}</>;

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-5 text-foreground">
      {session?.state === "locked" ? (
        <form
          className="grid w-full max-w-sm gap-4 rounded-2xl border border-default-200 bg-content1 p-6 shadow-sm"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || !password) return;
            setBusy(true);
            setFailure("");
            try {
              await changeAccess("session", "POST", { password });
              setPassword("");
            } catch (cause) {
              setFailure(accessErrorKey(cause));
            } finally {
              setBusy(false);
            }
          }}
        >
          <header>
            <h1 className="text-xl font-semibold">{t<string>("access.unlockTitle")}</h1>
            <p className="mt-1 text-sm text-default-500">
              {new URL(envConfig.apiEndpoint || window.location.href, window.location.href).host}
            </p>
          </header>
          <Input
            autoComplete="current-password"
            label={t<string>("access.password")}
            maxLength={1024}
            type="password"
            value={password}
            onValueChange={setPassword}
          />
          {(failure || error) && (
            <p className="text-sm text-danger" role="alert">
              {t<string>(failure || `access.error.${error}`)}
            </p>
          )}
          <Button color="primary" isDisabled={!password || busy} isLoading={busy} type="submit">
            {t<string>("access.unlock")}
          </Button>
        </form>
      ) : error ? (
        <div className="grid justify-items-center gap-3">
          <p role="alert">{t<string>(`access.error.${error}`)}</p>
          <Button onPress={() => void refreshAccessSession()}>{t<string>("access.retry")}</Button>
        </div>
      ) : (
        <span className="text-sm text-default-500" role="status">
          {t<string>("access.checking")}
        </span>
      )}
    </main>
  );
}
