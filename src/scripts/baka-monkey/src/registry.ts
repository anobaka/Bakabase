import type { SiteConfig } from './types';

export interface BakabaseMonkeyRegistry {
  readonly version: number;
  registerSite: (config: SiteConfig) => () => void;
  getSites: () => SiteConfig[];
  subscribe: (listener: () => void) => () => void;
}

const sites = new Map<string, SiteConfig>();
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Isolate listener errors from third-party plugin scripts.
    }
  }
}

export function registerSiteConfig(config: SiteConfig): () => void {
  if (!config || typeof config.key !== 'string' || !config.key.trim()) {
    throw new Error('SiteConfig requires a non-empty key.');
  }
  const key = config.key.trim();
  sites.set(key, { ...config, key });
  notify();
  return () => {
    if (sites.get(key)?.key === key) {
      sites.delete(key);
      notify();
    }
  };
}

export function getRegisteredSiteConfigs(): SiteConfig[] {
  return [...sites.values()];
}

export function subscribeSiteConfigs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const bakabaseMonkeyRegistry: BakabaseMonkeyRegistry = {
  version: 1,
  registerSite: registerSiteConfig,
  getSites: getRegisteredSiteConfigs,
  subscribe: subscribeSiteConfigs,
};

declare global {
  interface Window {
    __BAKABASE_MONKEY__?: BakabaseMonkeyRegistry;
  }
  // Tampermonkey sandbox bridge when plugins run against page or userscript scope.
  // eslint-disable-next-line no-var
  var __BAKABASE_MONKEY__: BakabaseMonkeyRegistry | undefined;
  // eslint-disable-next-line no-var
  var unsafeWindow: (Window & typeof globalThis) | undefined;
}

export function installGlobalMonkeyRegistry(): BakabaseMonkeyRegistry {
  globalThis.__BAKABASE_MONKEY__ = bakabaseMonkeyRegistry;
  if (typeof window !== 'undefined') {
    window.__BAKABASE_MONKEY__ = bakabaseMonkeyRegistry;
  }
  if (typeof unsafeWindow !== 'undefined' && unsafeWindow) {
    try {
      unsafeWindow.__BAKABASE_MONKEY__ = bakabaseMonkeyRegistry;
    } catch {
      // Ignore read-only sandbox wrappers.
    }
  }
  return bakabaseMonkeyRegistry;
}
