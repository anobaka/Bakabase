import { create } from "zustand";

import envConfig from "@/config/env";

type AccessState = "open" | "locked" | "unlocked";

export interface AccessSession {
  state: AccessState;
  canManagePassword: boolean;
  canLock: boolean;
}

export const useAccess = create<{ session?: AccessSession; error?: string }>(() => ({}));
export const accessChangeKey = "bakabase-access-session-changed";

let pending: Promise<void> | undefined;
let changing = false;
let generation = 0;

function lockWindow() {
  useAccess.setState({
    session: { state: "locked", canLock: false, canManagePassword: false },
    error: undefined,
  });
  // Drop cached library data and in-flight work. A hash route survives reloading in place.
  window.location.reload();
}

async function readSession(run: number) {
  try {
    const response = await fetch(`${envConfig.apiEndpoint}/access/session`, {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) throw new Error(String(response.status));
    const session: AccessSession = await response.json();

    if (!["open", "locked", "unlocked"].includes(session.state)) throw new Error("Invalid session");
    if (run !== generation) return;
    const previous = useAccess.getState().session;

    if (session.state === "locked" && previous && previous.state !== "locked") {
      lockWindow();
    } else {
      useAccess.setState({ session, error: undefined });
    }
  } catch (error) {
    if (run !== generation) return;
    const denied = error instanceof Error && ["401", "403"].includes(error.message);

    useAccess.setState(denied ? { session: undefined, error: "denied" } : { error: "unavailable" });
  }
}

export function refreshAccessSession() {
  if (changing) return Promise.resolve();
  if (!pending) {
    const run = ++generation;

    pending = readSession(run).finally(() => {
      if (generation === run) pending = undefined;
    });
  }

  return pending;
}

export function isAccessChallenge(response: Response) {
  return (
    response.status === 401 && response.headers.get("X-Bakabase-Access") === "PasswordRequired"
  );
}

export async function changeAccess(
  path: "session" | "password",
  method: "POST" | "PUT" | "DELETE",
  body?: { password?: string; currentPassword?: string },
) {
  if (changing) throw new Error("busy");
  changing = true;
  ++generation;
  pending = undefined;
  try {
    const response = await fetch(`${envConfig.apiEndpoint}/access/${path}`, {
      method,
      credentials: "include",
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      if (response.status === 429) throw new Error("rateLimited");
      if (response.status === 401 && !isAccessChallenge(response)) throw new Error("wrongPassword");
      if (response.status === 403) throw new Error("denied");
      throw new Error("unavailable");
    }
    // Other tabs share the cookie. The storage event carries no credentials.
    try {
      localStorage.setItem(accessChangeKey, String(Date.now()));
    } catch {
      // Focus and hub notifications also refresh browsers with storage disabled.
    }
    if (path === "session" && method === "DELETE") lockWindow();
  } finally {
    changing = false;
    await refreshAccessSession();
  }
}

export function accessErrorKey(error: unknown) {
  const code = error instanceof Error ? error.message : "";

  return `access.error.${["wrongPassword", "rateLimited", "denied"].includes(code) ? code : "unavailable"}`;
}
