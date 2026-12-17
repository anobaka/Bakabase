import { createContext, useContext } from "react";

import { useBakaUI } from "../provider";

// HeroUI v2 marks every sibling of a modal aria-hidden. Anchor floating
// controls inside the active dialog but outside its scrolling body.
export const DialogPortal = createContext<HTMLElement | null | undefined>(undefined);

export function useFloatHost() {
  const { portal } = useBakaUI();
  const local = useContext(DialogPortal);

  return local === undefined ? portal : local;
}
