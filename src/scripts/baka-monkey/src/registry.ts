import type { SiteConfig } from './types';

export interface SiteTools {
  t: typeof import('./i18n').t;
  findThumbnailBox: typeof import('./utils/cover').findThumbnailBox;
  postDownload: (route: string, data: unknown) => Promise<void>;
}

export interface BakabaseMonkeyRegistry extends Partial<SiteTools> {
  readonly version: number;
  registerSite: (config: SiteConfig) => () => void;
  getSites: () => SiteConfig[];
  subscribe: (listener: () => void) => () => void;
}

const sites = new Map<string, SiteConfig>();
let snapshot: SiteConfig[] = [];
const listeners = new Set<() => void>();

function notify() {
  snapshot = [...sites.values()];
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
  const registered = { ...config, key };
  sites.set(key, registered);
  notify();
  return () => {
    if (sites.get(key) === registered) {
      sites.delete(key);
      notify();
    }
  };
}

export function getRegisteredSiteConfigs(): SiteConfig[] {
  return snapshot;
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
  // eslint-disable-next-line no-var
  var __BAKABASE_MONKEY__: BakabaseMonkeyRegistry | undefined;
}

export function installGlobalMonkeyRegistry(tools?: SiteTools): BakabaseMonkeyRegistry {
  // Modules are appended to the same userscript. Keep the bridge inside its
  // sandbox and never hand privileged callbacks to the site's unsafeWindow.
  const registry = tools ? { ...bakabaseMonkeyRegistry, ...tools } : bakabaseMonkeyRegistry;
  globalThis.__BAKABASE_MONKEY__ = registry;
  return registry;
}
