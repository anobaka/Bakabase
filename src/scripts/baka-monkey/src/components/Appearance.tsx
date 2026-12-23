import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getStoredValue, setStoredValue } from '../api';
import { getEffectiveTimeZone, onTimeZoneChange } from '../timezone';
import { getLocale, onLocaleChange } from '../i18n';

export type Theme = 'auto' | 'light' | 'dark';
export type Density = 'compact' | 'standard' | 'comfortable';

function useAppearance() {
  const [theme, setTheme] = useState(() => getStoredValue<Theme>('ui_theme', 'auto'));
  const [density, setDensity] = useState(() => getStoredValue<Density>('ui_density', 'compact'));
  const locale = useSyncExternalStore(onLocaleChange, getLocale);
  const timeZone = useSyncExternalStore(onTimeZoneChange, getEffectiveTimeZone);
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setDark(system.matches);
    system.addEventListener('change', update);
    return () => system.removeEventListener('change', update);
  }, []);

  return {
    theme, density, locale, timeZone,
    resolved: theme === 'auto' ? (dark ? 'dark' : 'light') : theme,
    changeTheme(value: Theme) {
      setStoredValue('ui_theme', value);
      setTheme(value);
    },
    changeDensity(value: Density) {
      setStoredValue('ui_density', value);
      setDensity(value);
    },
  };
}

const Appearance = createContext<ReturnType<typeof useAppearance> | null>(null);
export const usePreferences = () => useContext(Appearance)!;

export function Surface({ children, className }: { children: ReactNode; className: string }) {
  const { resolved, density, locale } = usePreferences();
  return (
    <div className={`bk-root ${className} ${resolved}`} data-bk-theme={resolved}
      data-bk-density={density} lang={locale === 'zh' ? 'zh-CN' : 'en'} dir="ltr">
      {children}
    </div>
  );
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const value = useAppearance();
  return <Appearance.Provider value={value}>{children}</Appearance.Provider>;
}
