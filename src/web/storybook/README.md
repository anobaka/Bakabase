# BakaUI · 021-A review

This Storybook runs independently of the application. The fixtures in `media/`, `screens/` and `public/art/` use local demo data and the approved brand and cover artwork. Forms, progress, favorites and navigation operate on in-memory state. The production entry point remains `@/components/bakaui` until the design review is complete.

## Run locally

Use the project's Node and Corepack setup from `src/web`. On the development Mac, apply the repository's [artifact settings](../../../.claude/rules/local-artifacts.md) before running these commands.

```sh
../scripts/with-scratch.sh -- corepack yarn install --immutable
../scripts/with-scratch.sh -- corepack yarn storybook
```

Open [the local explorer](http://127.0.0.1:6006/). Use the toolbar to switch theme, language, density and viewport. Open **05 Screens** to review workflows. Expand **实现方式 / Implementation** above a component to inspect its dependency, source file and interaction notes. **01 Design** includes the guidelines and both inventories.

Stop the dev server before serving a static build on the same port. Use an empty output directory dedicated to Storybook. The builder cleans its output directory.

```sh
../scripts/with-scratch.sh -- corepack yarn build-storybook
../scripts/with-scratch.sh -- python3 -m http.server 6006 --bind 127.0.0.1 --directory storybook-static
```

For a custom output directory pass `-o <directory>` to `build-storybook` and serve that same directory over HTTP. Files opened with `file://` cannot load the story modules.

## Checks

```sh
../scripts/with-scratch.sh -- corepack yarn check:bakaui
../scripts/with-scratch.sh -- corepack yarn vitest run src/components/bakaui-next
../scripts/with-scratch.sh -- corepack yarn check:bakaui:browser 6006
```

- The static build runs the first check automatically. It audits the legacy exports, validates the new implementation registry and stories, runs the inventory tests and type-checks the isolated preview.
- The component tests check keyboard behavior, state, labels, providers, async confirmations and overlays.
- The browser check uses Chromium from the existing test-only [Playwright environment](../../tests/federation-browser-smoke/). For a fresh environment, run `npm ci` there and install Chromium with its local Playwright CLI. Run the check against the **static** server. It accepts a loopback port and rejects external requests and WebSockets.

## Adding a component to the review

1. Define tokens in `src/components/bakaui-next/tokens.css` under `.bk-root`. Compose semantic roles from primitive values and use semantic roles in control styles. Theme and density belong to the provider. Place overlays in its portal or the active dialog's portal.
2. Prefer public HeroUI slots and keyboard behavior where they fit. If meeting the design would require modifying global styles, targeting private DOM structure or weakening focus and dismissal behavior, reproduce the mismatch in **06 QA**. Consider composing existing controls or choosing an accessible primitive. Document the trade-off before adoption.
3. Export the component through `src/components/bakaui-next/index.ts`. Add its implementation type, dependencies, source and bilingual notes to `implementation.ts`. Give it a dedicated story ending in `/<ComponentName>` and include the name in `parameters.implementation`. The registry powers both the implementation table and the expandable header.
4. Add behavior tests and try the intended interactions with keyboard and pointer. Check light and dark modes, compact, standard and comfortable densities, both languages, long labels and narrow viewports.
5. The existing library is inventoried separately. Keep `inventory/guide.mjs` up to date when changing an old export. File counts represent distinct static runtime imports. Tests, SDK files, preview code and library internals are excluded. A file can use both libraries. Risk ratings are review guidance. Restart the dev server after changing the inventory inputs.

## Scope of the CSS comparison

The default canvas omits the application stylesheet. **06 QA → Isolation** injects the actual compiled `globals.css` as text into the preview iframe, including Tailwind and HeroUI utilities. It explicitly includes three legacy BakaUI variable sheets because Vite can skip their late `@import` declarations in the application stylesheet. The comparison restores the previous classes and removes its stylesheet on exit. It allows the preview document to scroll.

The comparison measures 14 computed properties across 13 representative slots. The browser check also verifies that the expected styles loaded, provider tokens stay local, opposite themes coexist, keyboard focus remains visible and dismissing a nested list preserves selection. Test the target page and its real data separately before migration, especially large collections, virtual scrolling and stacked overlays. The current Select targets short option lists.
