import { useEffect, useState } from "react";

const STORAGE_KEY = "bakabase.ui.hideFloatingAssistant";
const EVENT_NAME = "bakabase:floating-assistant-visibility-changed";

export function readShowFloatingAssistant(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "1";
  } catch {
    return true;
  }
}

export function writeShowFloatingAssistant(show: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, show ? "0" : "1");
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: show }));
  }
}

export function useShowFloatingAssistant(): [boolean, (show: boolean) => void] {
  const [show, setShow] = useState<boolean>(readShowFloatingAssistant);

  useEffect(() => {
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;

      setShow(typeof detail === "boolean" ? detail : readShowFloatingAssistant());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setShow(readShowFloatingAssistant());
    };

    window.addEventListener(EVENT_NAME, onChanged);
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener(EVENT_NAME, onChanged);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const update = (next: boolean) => {
    setShow(next);
    writeShowFloatingAssistant(next);
  };

  return [show, update];
}
