# BakaUI Next · 021-A

Use `@/components/bakaui-next` for new UI and migrate existing pages individually under the [frontend rules](../../../.claude/rules/frontend.md#bakaui-next). Start with the [guidelines](design/Guidelines.mdx), [design tokens](../src/components/bakaui-next/tokens.css) and [implementation registry](implementation.ts). Keep specialized controls and legacy wrappers where they provide required behavior.

Storybook runs independently of the application. The fixtures in `media/`, `screens/` and `public/art/` use local demo data and the approved brand and cover artwork. Forms, progress, favorites and navigation operate on in-memory state. Use these examples to evaluate the design. Verify feature coverage on the actual application route.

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

- The static build runs the first check automatically. It audits the legacy exports, validates the new implementation registry and stories, runs the inventory tests and type-checks the isolated preview. Frontend CI runs this build once in the second test shard. The static output stays in the runner's temporary directory, separate from the application build.
- The component tests check keyboard behavior, state, labels, providers, async confirmations and overlays.
- The browser check uses Chromium from the existing test-only [Playwright environment](../../tests/federation-browser-smoke/). For a fresh environment, run `npm ci` there and install Chromium with its local Playwright CLI. Run the check against the **static** server. It accepts a loopback port and rejects external requests and WebSockets.

## Maintaining the component library

1. Define tokens in `src/components/bakaui-next/tokens.css` under `.bk-root`. Compose semantic roles from primitive values and use semantic roles in control styles. Theme and density belong to the provider. Place overlays in its portal or the active dialog's portal.
2. Prefer public HeroUI slots and keyboard behavior where they fit. If meeting the design would require modifying global styles, targeting private DOM structure or weakening focus and dismissal behavior, reproduce the mismatch in **06 QA**. Consider composing existing controls or choosing an accessible primitive. Document the trade-off before adoption.
3. Export the component through `src/components/bakaui-next/index.ts`. Add its implementation type, dependencies, source and bilingual notes to `implementation.ts`. Give it a dedicated story ending in `/<ComponentName>` and include the name in `parameters.implementation`. The registry powers both the implementation table and the expandable header.
4. Add behavior tests and try the intended interactions with keyboard and pointer. Check light and dark modes, compact, standard and comfortable densities, both languages, long labels and narrow viewports.
5. The existing library is inventoried separately. Keep `inventory/guide.mjs` up to date when changing an old export. File counts represent distinct static runtime imports. Tests, SDK files, preview code and library internals are excluded. A file can use both libraries. Risk ratings are review guidance. Restart the dev server after changing the inventory inputs.

## Page review

Check the [Help Center](migrations/help-center.md), [shared overlay and Baka review](migrations/overlay-review.md) and [data card review](migrations/data-card.md) for examples of page interiors. Record an empty state, populated results, edit and validation states, menus, dialogs, drawers and nested selectors when applicable. Mark each as directly using Next, inheriting a theme through an adapter, outside the theme, or unverified. An entry-route screenshot and an import count cannot verify a portal.

The [workspace and all application routes](migrations/workspace.md) review covers the shared navigation, mixed component styles and module checklists. Run `node storybook/inventory/audit.mjs --areas` to see distinct direct imports by area. The [resource browser](migrations/resource.md), [resource details](migrations/resource-detail.md), [library setup](migrations/library-setup.md) and [system settings](migrations/settings.md) checklists record application migrations. Keep one checklist for each page as it moves over. The application and Storybook share the SVG files in `src/assets/brand`. Check the full wordmark on both backgrounds and the compact mark with navigation collapsed.

Start the comparison before changing the application. Record the route and revision, data fixture, device and permission state, viewport and zoom, language, theme, density and active controls. Replay those conditions after the visual change. Capture matching screenshots of the page and any important open menus or dialogs. Use safe sample data and check screenshots for sensitive paths and identifiers.

Use one row per capability. The table below illustrates the level of detail for resource search.

| Capability     | Baseline action                                                            | Repeat after migration                                                      |
| -------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Filter toolbar | Open each action in single-device and paired-device views                  | Check availability, focus and keyboard access in each state                 |
| Search tabs    | Filter, open in a new tab, then switch back                                | Compare the criteria, results and selection in both tabs                    |
| Selection      | Select the loaded page with the keyboard, then select all matching results | Compare counts across pages and verify context actions                      |
| Recovery       | Trigger a load error and retry                                             | Confirm that the same data, permissions and recovery controls are available |

Include the comparison, test results, layout adjustments, remaining legacy controls and any unverified cases in the handoff. Get confirmation on this page before starting the next one.

## Scope of the CSS comparison

The default canvas omits the application stylesheet. **06 QA → Isolation** injects the actual compiled `globals.css` as text into the preview iframe, including Tailwind and HeroUI utilities. It explicitly includes three legacy BakaUI variable sheets because Vite can skip their late `@import` declarations in the application stylesheet. The comparison restores the previous classes and removes its stylesheet on exit. It allows the preview document to scroll.

The comparison measures 14 computed properties across 13 representative slots. The browser check also verifies that the expected styles loaded, provider tokens stay local, opposite themes coexist, keyboard focus remains visible and dismissing a nested list preserves selection. Test the target page and its real data separately before migration, especially large collections, virtual scrolling and stacked overlays. The current Select targets short option lists.

The [page alignment and interior review](migrations/interaction-coverage.md) lists the title measurements, working states, specialized controls and remaining verification limits for the follow-up migration.
