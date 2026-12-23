import tokens from '../../../web/src/components/bakaui-next/tokens.css?raw';
import controls from './index.css?inline';

// The dock, its portal and each marker live in a shadow tree. Reuse a single
// parsed stylesheet even on a page with hundreds of thumbnails. No preflight,
// utility selectors, theme variables or rem scaling are applied to the site.
let sheet: CSSStyleSheet | undefined;
export function surface(host: HTMLElement): ShadowRoot {
  if (host.shadowRoot) return host.shadowRoot;
  const root = host.attachShadow({ mode: 'open' });
  if ('adoptedStyleSheets' in root && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(tokens + controls);
    }
    root.adoptedStyleSheets = [sheet];
  } else {
    const style = document.createElement('style');
    style.textContent = tokens + controls;
    root.appendChild(style);
  }
  return root;
}

export function getOverlayRoot() {
  return document.getElementById('bk-app')?.shadowRoot?.getElementById('bk-overlay-root') ?? undefined;
}
