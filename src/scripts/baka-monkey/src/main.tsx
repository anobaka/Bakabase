import React, { useSyncExternalStore } from 'react';
import ReactDOM from 'react-dom/client';
import { HeroUIProvider } from '@heroui/system';
import { ToastProvider } from '@heroui/toast';
import { enableShadowDOM } from '@react-stately/flags';
import { App } from './App';
import { AppearanceProvider, Surface } from './components/Appearance';
import { getApiBaseUrl, httpRequest } from './api';
import { t } from './i18n';
import { findThumbnailBox } from './utils/cover';
import { surface } from './overlay';
import {
  getRegisteredSiteConfigs,
  installGlobalMonkeyRegistry,
  subscribeSiteConfigs,
} from './registry';
import './host.css';

installGlobalMonkeyRegistry({
  t,
  findThumbnailBox,
  postDownload: (route, data) => new Promise<void>((resolve, reject) => {
    if (!/^[a-zA-Z0-9_-]+$/.test(route)) {
      reject(new Error('Invalid download task route'));
      return;
    }
    httpRequest<{ code?: number; message?: string }>({
      method: 'POST',
      url: `${getApiBaseUrl()}/download-task/${route}`,
      data,
      onSuccess: (result) => result.code ? reject(new Error(result.message)) : resolve(),
      onError: reject,
    });
  }),
});

function DynamicAppHost() {
  // The Service appends plugin modules after this bundle. Some run before
  // React subscribes, so the registry itself owns the current snapshot.
  const siteConfigs = useSyncExternalStore(subscribeSiteConfigs, getRegisteredSiteConfigs);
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
