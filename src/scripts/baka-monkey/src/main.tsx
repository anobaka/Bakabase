import React, { useSyncExternalStore } from 'react';
import ReactDOM from 'react-dom/client';
import { HeroUIProvider } from '@heroui/system';
import { ToastProvider } from '@heroui/toast';
import { enableShadowDOM } from '@react-stately/flags';
import { App } from './App';
import { AppearanceProvider, Surface } from './components/Appearance';
import { exhentaiConfig } from './sites/exhentai/index';
import { soulplusConfig } from './sites/soulplus/index';
import { surface } from './overlay';
import {
  getRegisteredSiteConfigs,
  installGlobalMonkeyRegistry,
  registerSiteConfig,
  subscribeSiteConfigs,
} from './registry';
import './host.css';

installGlobalMonkeyRegistry();
registerSiteConfig(exhentaiConfig);
registerSiteConfig(soulplusConfig);

let snapshotCache = getRegisteredSiteConfigs();
function subscribeRegistry(onStoreChange: () => void) {
  return subscribeSiteConfigs(() => {
    snapshotCache = getRegisteredSiteConfigs();
    onStoreChange();
  });
}
function getRegistrySnapshot() {
  return snapshotCache;
}

function DynamicAppHost() {
  const siteConfigs = useSyncExternalStore(subscribeRegistry, getRegistrySnapshot, getRegistrySnapshot);
  return <App siteConfigs={siteConfigs} />;
}

function boot() {
  if (document.getElementById('bk-app')) return;
  // React Aria's document-level press and focus handlers must follow the
  // composed path to the control, not stop at the shadow host.
  enableShadowDOM();
  const rootEl = document.createElement('div');
  rootEl.id = 'bk-app';
  document.body.appendChild(rootEl);
  const container = document.createElement('div');
  surface(rootEl).appendChild(container);

  ReactDOM.createRoot(container).render(
    <React.StrictMode>
      <AppearanceProvider>
        {/* An overlay container must be outside HeroUI's own OverlayProvider. */}
        <Surface className="bm-app"><div id="bk-overlay-root" /></Surface>
        <HeroUIProvider disableRipple disableAnimation>
          <Surface className="bm-app">
            <ToastProvider placement="top-right" maxVisibleToasts={2}
              regionProps={{ className: 'bm-toasts' }}
              toastProps={{ classNames: { base: 'bm-toast', title: 'bm-toast-title', closeButton: 'bm-close' } }} />
            <DynamicAppHost />
          </Surface>
        </HeroUIProvider>
      </AppearanceProvider>
    </React.StrictMode>,
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
