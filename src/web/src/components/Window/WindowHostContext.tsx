import React, { createContext, useContext } from "react";

export type WindowPresentation = "window" | "lightbox";

export interface WindowHostContextValue {
  presentation: WindowPresentation;
  title?: string;
  close: () => void;
  setPresentation: (mode: WindowPresentation) => void;
}

export const WindowHostContext = createContext<WindowHostContextValue | null>(null);

export const useWindowHost = (): WindowHostContextValue | null => useContext(WindowHostContext);
