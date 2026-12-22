"use client";

import type { StartupSurfaceStatus } from "@/components/Startup/startupQueue";

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { archiveKey, isDeploymentNotice, readHighlights } from "./highlights";

import { ChangelogModal } from "@/components/Changelog";
import { useStartupSurface } from "@/components/Startup/startupQueue";
import BApi from "@/sdk/BApi";

const STORAGE_KEY = "bakabase.changelog.lastSeenVersion";

const RETRY_KEY = STORAGE_KEY + ".retry";

const readLastSeen = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // Private mode, or storage disabled — then this is simply never shown.
    return null;
  }
};

const writeLastSeen = (version: string) => {
  try {
    localStorage.setItem(STORAGE_KEY, version);
    localStorage.removeItem(RETRY_KEY);
  } catch {
    // Nothing to do: at worst the notes are offered again next launch.
  }
};

interface Offer {
  version: string;
  /** This reader's true previous version, so every release they skipped is shown. */
  from: string;
}

/**
 * Finds out whether the running version has notes this browser has not been shown. A fresh
 * profile, a version already seen, or a version still missing on retry records the version
 * and offers nothing; notes worth showing are recorded only once they are on screen.
 */
export const findWhatsNew = async (): Promise<Offer | null> => {
  const rsp = await BApi.app.getAppInfo();
  const version = rsp.data?.coreVersion;

  if (!version) return null;

  const lastSeen = readLastSeen();

  if (!lastSeen || archiveKey(lastSeen) === archiveKey(version)) {
    writeLastSeen(version);

    return null;
  }

  // Start both requests together. Either the archive or the independent
  // website feed is sufficient. A blocked mirror must not hold up a page guide.
  const key = archiveKey(version);
  const story = readHighlights().then((rows) => rows.has(key));
  const body = BApi.changelog
    .getChangelog({ version: key }, { showErrorToast: false })
    .then(async ({ data }) => {
      if (!data?.markdown || !isDeploymentNotice(key, data.markdown)) return !!data;

      // Do not spend this browser's one-time announcement on a deployment receipt.
      return (await story) || (await readHighlights(true)).has(key);
    })
    .catch(() => false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const available = await Promise.race([
      story.then((found) => found || body),
      body.then((found) => found || story),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), 5000);
      }),
    ]);

    if (available) return { version, from: lastSeen };
  } finally {
    clearTimeout(timer);
  }
  // Retry once on the next visit if neither source has caught up yet.
  try {
    if (localStorage.getItem(RETRY_KEY) === version) writeLastSeen(version);
    else localStorage.setItem(RETRY_KEY, version);
  } catch {
    /* Storage is optional. */
  }

  return null;
};

/**
 * Shows the running version's release notes once, the first time the app runs
 * after an upgrade. A fresh install records the version silently instead — a
 * user who has never seen this app does not want a changelog as their first
 * screen. The marker is per-browser-profile rather than server state, so the
 * worst failure is showing (or skipping) the notes once.
 *
 * Waits its turn in the startup order (`startupQueue`): after the welcome and the notices.
 * The version is recorded when the notes are shown, not when they are found, so notes put
 * off until the next launch — the app closed first, or a notice's action took the user
 * somewhere — are still offered then.
 */
const WhatsNewGate = () => {
  const [offer, setOffer] = useState<Offer | null>();
  const handled = useRef(false);
  const status: StartupSurfaceStatus = offer === undefined ? "deciding" : offer ? "ready" : "idle";
  const navigate = useNavigate();
  const { isTurn, deferRest } = useStartupSurface("whatsNew", status);
  const shown = isTurn ? offer : null;

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;

    findWhatsNew()
      .then(setOffer)
      .catch(() => setOffer(null));
  }, []);

  return shown ? (
    <ChangelogModal
      visible
      from={shown.from}
      version={shown.version}
      onClose={() => setOffer(null)}
      onPresented={() => writeLastSeen(shown.version)}
      onTry={(demo, folder, version) => {
        deferRest();
        if (demo === "collection")
          navigate("/path-mark-config", {
            state: { collectionExample: folder ? "folder" : "file" },
          });
        else navigate("/changelog", { state: { changelogVersion: version } });
      }}
    />
  ) : null;
};

WhatsNewGate.displayName = "WhatsNewGate";

export default WhatsNewGate;
