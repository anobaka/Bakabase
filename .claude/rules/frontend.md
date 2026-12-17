---
paths:
  - "**/web/**"
  - "**/*.tsx"
  - "**/*.ts"
---

# Frontend Development

## Stack
- React with TypeScript
- Location: `Bakabase/src/web/`

## Commands

```bash
yarn dev          # Start dev server
yarn run gen-sdk  # Regenerate API SDK (offline; no running backend needed)
```

## SDK Generation

`yarn gen-sdk` is fully offline (no backend needed). See the root `CLAUDE.md`
**SDK Generation** section for mechanism and the `api-conventions.md` rule
for when to run it.

`src/web/src/sdk/` is **output only** — never hand-edit `Api.ts`,
`BApi2.d.ts`, or `constants.ts`. Source for those lives in
`src/Bakabase.Cli/` (swagger + constants generators) and
`src/web/tools/gen-sdk.js` (the orchestrator). If the frontend needs a
server-side static value, add it there — see `api-conventions.md`.

## i18n (Internationalization)

- Use **token-based keys** for translations
- Key format: `namespace.component.element.type`
- Examples:
  - `enhancer.bangumi.prioritySubjectType.label`
  - `enhancer.bangumi.prioritySubjectType.description`
  - `BangumiSubjectType.Anime`
- **DO NOT** use full text as translation keys
- Translation files location: `Bakabase/src/web/src/locales/{en,cn}/`

## External links

Use `ExternalLink` for web links, or `openExternalUrl` directly in a button/menu
handler. They follow the reported `ClientMode`: `RemoteBrowser` opens an HTTP(S)
link in a new browser tab with `noopener noreferrer`; `AllInOne` and `PureClient`
keep the GUI endpoint so the desktop app or its local relay opens the OS browser.
Do not use `isLocal` to choose: a headless server reports `RemoteBrowser` on
loopback too. Browser navigation stays synchronous with the user action; do not
await a backend request before opening the tab.

## BakaUI Next

- Start new UI with `@/components/bakaui-next`. Read the
  [design guidelines](../../src/web/storybook/design/Guidelines.mdx) and
  [component inventory](../../src/web/storybook/implementation.ts) first.
  Reuse semantic [design tokens](../../src/web/src/components/bakaui-next/tokens.css)
  for colors, typography, spacing, density, focus and motion. Keep theme,
  density and overlays within their owning scope.
- Reuse existing behavior. If a Next control lacks a required capability,
  retain the existing `@/components/bakaui` wrapper or specialized component
  and record the gap. Unmigrated pages may continue using their existing
  controls. Do not introduce native form controls as a parallel UI library.
  Semantic layout markup and test fixtures are unaffected.
- Put new HeroUI integrations behind a Next adapter. Use public slots and
  state attributes. If a visual fix needs a global override, a private DOM
  selector or a keyboard regression, reproduce the issue in Storybook and
  prefer composition or an accessible alternative. Keep application data,
  routing and services out of the component library.
- Maintain tokens, guidelines, implementation notes, Storybook examples
  and tests alongside component changes. Register every public Next
  component with its source, dependencies, strategy, limitations and
  bilingual notes. Include a dedicated story and keep the legacy inventory
  current when changing old exports. Follow the [Storybook checks](../../src/web/storybook/README.md#checks).
- Reuse `FileSystemSelectorButton` for server-path selection. Its selected state
  already displays the path; do not duplicate that path in a separate placeholder
  or display block alongside the button.

## Migrating an existing page

1. Work on one page at a time. Before editing, inventory the application
   route, including conditional actions, hover and context menus, shortcuts,
   drag gestures, selection, persisted preferences, device and permission
   differences, and loading, empty and error states. Capture the baseline.
2. Change visual presentation. Preserve every capability and its behavior,
   including state, API calls, permissions and recovery paths. Keep layout
   or interaction adjustments small and explain them in the review. A
   simplified Storybook screen cannot replace the application workflow.
3. Test the inventory on the application route. Compare both versions with
   the same safe data, viewport, zoom, locale, theme, density and UI state.
   Check narrow layouts, both themes, focus and overlays. Cover changed
   behavior with regression tests and document any gaps.
4. Show the user the [before/after comparison](../../src/web/storybook/README.md#page-review)
   and verification results. Wait for their confirmation before migrating
   the next page.
