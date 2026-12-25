import type { BakabaseServiceModelsViewAppVersionCheckViewModel as VersionInfo } from "@/sdk/Api";
import type { UpdateErrorMessageKey } from "@/utils/describeUpdateError";

import { useEffect, useState } from "react";

import BApi from "@/sdk/BApi";
import { useAppOptionsStore } from "@/stores/options";
import { useRemoteAccessStore } from "@/stores/remoteAccess";
import { describeUpdateError } from "@/utils/describeUpdateError";

export const checkInterval = 5 * 60 * 1000;
const storageKey = "bakabase.version-check.v1";

type Check = {
  scope: string;
  checkedAt: number;
  data?: VersionInfo;
  error?: UpdateErrorMessageKey | "configuration.appInfo.failedToGetLatestVersion";
};

let latest: Check | undefined;
let pending: { scope: string; result: Promise<Check | undefined> } | undefined;
let revision = 0;
const listeners = new Set<(check: Check) => void>();

function recent(check: Check | undefined, scope: string, activeUpdate: boolean) {
  if (!check || check.scope !== scope) return;
  const age = Date.now() - check.checkedAt;

  // Download and restart banners still need the version when the polling window expires.
  // Only a fresh check can authorize a new automatic download.
  if (age >= 0 && (age < checkInterval || (activeUpdate && check.data?.version))) return check;
}

function cached(scope: string, activeUpdate = false) {
  const inMemory = recent(latest, scope, activeUpdate);

  try {
    const stored = recent(
      JSON.parse(localStorage.getItem(storageKey) ?? "null"),
      scope,
      activeUpdate,
    );

    if (stored && (!inMemory || stored.checkedAt > inMemory.checkedAt)) {
      // A persisted result is for display only. Never accept a stored download link or initiate a download from it.
      return { ...stored, data: stored.data && { ...stored.data, installers: [] } };
    }
  } catch {
    // Storage can be disabled. The in-memory result still survives route changes.
  }

  return inMemory;
}

function forget() {
  revision++;
  latest = undefined;
  pending = undefined;
}

export function invalidateVersionCheck() {
  forget();
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // Storage is optional.
  }
}

function remember(check: Check) {
  latest = check;
  // Installer links, changelogs and raw errors may disclose private mirrors.
  const {
    version,
    runningVersion,
    installedVersion,
    channel,
    channelLatestVersion,
    channelBehindInstalled,
    updateCheckUnavailable,
    manualUpdateOnly,
  } = check.data ?? {};

  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        ...check,
        data: check.data && {
          version,
          runningVersion,
          installedVersion,
          channel,
          channelLatestVersion,
          channelBehindInstalled,
          updateCheckUnavailable,
          manualUpdateOnly,
        },
      }),
    );
  } catch {
    // Keep the in-memory result.
  }
  listeners.forEach((listener) => listener(check));
}

function checkVersion(scope: string, sourceRevision: number, manual: boolean) {
  if (!manual && pending?.scope === scope) return pending.result;

  // Supersede responses still in flight for the previous feed, channel or server.
  const request = ++revision;
  const run = async () => {
    if (request !== revision) return;
    const previous = !manual && cached(scope);

    if (previous) return previous;

    let data: VersionInfo | undefined;
    let error: Check["error"];

    try {
      const response = await BApi.updater.getNewAppVersion({ showErrorToast: false });

      if (response.code || !response.data) throw new Error(response.message);
      data = response.data;
    } catch (cause) {
      error =
        describeUpdateError(cause)?.messageKey ?? "configuration.appInfo.failedToGetLatestVersion";
    }
    if (request !== revision) return;
    const check = { scope, checkedAt: Date.now(), data, error };

    remember(check);

    return check;
  };
  // Only the first window to get the lock will find the result expired.
  // Manual requests must never queue behind an unreachable old mirror.
  const task =
    !manual && navigator.locks
      ? navigator.locks.request(storageKey + scope + sourceRevision, run).catch(run)
      : run();
  const result = task.finally(() => {
    if (request === revision) pending = undefined;
  });

  pending = { scope, result };

  return result;
}

/** Share checks between the sidebar and Settings. Only the sidebar owns a timer. */
export function useAppVersionCheck(sourceRevision: number, periodic: boolean, busy = false) {
  const server = useRemoteAccessStore((s) => s.serverId);
  const resolvingHost = useRemoteAccessStore((s) => s.initialized === false);
  const resolvingOptions = useAppOptionsStore((s) => s.initialized === false && !s.data.version);
  const resolving = resolvingHost || resolvingOptions;
  const version = useAppOptionsStore((s) => s.data.version);
  const channel = useAppOptionsStore((s) => s.data.enablePreReleaseChannel);
  const scope = JSON.stringify([server, version, channel]);
  const [result, setResult] = useState(() => cached(scope, busy));
  const [manual, setManual] = useState(false);
  const [offer, setOffer] = useState<Check>();

  useEffect(() => {
    if (resolving) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const receive = (check: Check) => {
      if (!active || check.scope !== scope) return;
      setResult(check);
      clearTimeout(timer);
      if (periodic && !busy && !check.data?.updateCheckUnavailable) {
        timer = setTimeout(refresh, Math.max(0, check.checkedAt + checkInterval - Date.now()));
      }
    };
    const refresh = () => {
      const snapshot = cached(scope, busy);

      if (snapshot) receive(snapshot);
      else if (!busy) {
        void checkVersion(scope, sourceRevision, false).then((check) => {
          if (!active || !check) return;
          if (check !== latest) receive(check);
          else if (periodic) setOffer(check);
        });
      }
    };
    const changed = (event: StorageEvent) => {
      if (event.key !== storageKey) return;
      if (event.newValue === null) {
        // The other window just replaced the update source. Its check will supply the new result.
        forget();
        setResult(undefined);
        clearTimeout(timer);
        if (periodic) timer = setTimeout(refresh, checkInterval);
      } else {
        const snapshot = cached(scope);

        if (snapshot) receive(snapshot);
      }
    };

    listeners.add(receive);
    window.addEventListener("storage", changed);
    setResult(cached(scope, busy));
    refresh();

    return () => {
      active = false;
      clearTimeout(timer);
      listeners.delete(receive);
      window.removeEventListener("storage", changed);
    };
  }, [scope, sourceRevision, periodic, busy, resolving]);

  const checkNow = async (acceptedChannel?: boolean) => {
    // The saved preference may arrive via SignalR before or after the PATCH reply.
    // Check the accepted channel and share the request with that notification.
    const requested = JSON.stringify([server, version, acceptedChannel ?? channel]);

    setManual(true);
    try {
      const answer = await checkVersion(requested, sourceRevision, acceptedChannel === undefined);

      if (answer && (resolving || requested !== scope)) {
        setResult((value) => (value?.scope === requested ? value : { ...answer, scope }));
      }
    } finally {
      setManual(false);
    }
  };

  const current = result?.scope === scope ? result : undefined;

  return {
    checking: manual || (!current && !busy && !resolving),
    newVersion: current?.data,
    checkErrorKey: current?.error,
    checkNow,
    shouldDownload: Boolean(
      current && current === offer && current.data?.version && !current.data.manualUpdateOnly,
    ),
  };
}
