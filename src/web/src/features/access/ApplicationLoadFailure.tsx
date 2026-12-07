import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/bakaui/components/Button";

const entrySelector = 'script[type="module"][src]';

// A locked tab can outlive a deployment. Reload only if the server now names a different
// entry bundle, so a persistent network or packaging error cannot create a reload loop.
export async function applicationEntryChanged() {
  const current = document.querySelector(entrySelector)?.getAttribute("src");

  if (!current) return false;
  const response = await fetch(window.location.pathname, { cache: "no-store" });

  if (!response.ok) return false;
  const shell = new DOMParser().parseFromString(await response.text(), "text/html");
  const latest = shell.querySelector(entrySelector)?.getAttribute("src");

  return !!latest && latest !== current;
}

export default function ApplicationLoadFailure() {
  const { t } = useTranslation();

  useEffect(() => {
    let mounted = true;

    applicationEntryChanged()
      .then((changed) => {
        if (mounted && changed) window.location.reload();
      })
      .catch(() => {
        /* The retry button remains available if the server is offline. */
      });

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-3 bg-background p-5 text-foreground">
      <p role="alert">{t<string>("access.error.applicationLoad")}</p>
      <Button onPress={() => window.location.reload()}>{t<string>("access.retry")}</Button>
    </main>
  );
}
