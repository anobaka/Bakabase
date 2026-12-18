import type { ReactNode } from "react";

import { HeroUIProvider } from "@heroui/react";
import { clsx } from "clsx";
import { createContext, useContext, useMemo, useState } from "react";
import "./tokens.css";

export type BakaTheme = "dark" | "light";
export type BakaDensity = "compact" | "standard" | "comfortable";
export type BakaLocale = "cn" | "en";

export interface BakaUIProviderProps {
  theme?: BakaTheme;
  density?: BakaDensity;
  locale?: BakaLocale;
  className?: string;
  /** Reuse the host's HeroUI router, locale and animation configuration during page migrations. */
  inheritHeroUI?: boolean;
  children: ReactNode;
}
interface BakaUIContextValue
  extends Required<Pick<BakaUIProviderProps, "theme" | "density" | "locale">> {
  portal: HTMLElement | null;
}

const Context = createContext<BakaUIContextValue | null>(null);

export function useBakaUI() {
  const value = useContext(Context);

  if (!value) throw new Error("Mount BakaUI Next controls inside BakaUIProvider.");

  return value;
}

// The portal is a sibling of the content. It inherits the same local tokens,
// outside any scrolling or transformed component in the story.
export function BakaUIProvider({
  theme = "dark",
  density = "standard",
  locale = "cn",
  className,
  inheritHeroUI = false,
  children,
}: BakaUIProviderProps) {
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const value = useMemo(
    () => ({ theme, density, locale, portal }),
    [theme, density, locale, portal],
  );
  const language = locale === "en" ? "en-US" : "zh-CN";

  return (
    <Context.Provider value={value}>
      <div
        className={clsx("bk-root", className)}
        data-bk-density={density}
        data-bk-host={inheritHeroUI || undefined}
        data-bk-theme={theme}
        lang={language}
      >
        {inheritHeroUI ? (
          children
        ) : (
          <HeroUIProvider disableAnimation disableRipple locale={language}>
            {children}
          </HeroUIProvider>
        )}
        <div ref={setPortal} data-bk-portal="" />
      </div>
    </Context.Provider>
  );
}
