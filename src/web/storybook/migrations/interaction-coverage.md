# Page alignment and interior review

Compare the production application at `928d0c3c4` against the updated build. Use matching disposable data, a 100% browser zoom and reduced motion. Keep samples and credentials out of source control.

## Page origins

Measure the first visible text node in the route heading using a DOM Range after fonts are ready. Skip SVG, badges and adjacent controls. The shell reserves its existing eight-pixel top gap. The leading edge of the content remains attached to the sidebar. Keep the existing maximum reading widths. A back button may use the same space as the heading icon.

| Window | Mode | Heading text origin in CSS pixels |
| --- | --- | --- |
| 1920 × 965 | Chinese, dark, expanded | (310, 30.5) |
| 1280 × 850 | Chinese, light, expanded | (310, 30.5) |
| 1024 × 768 | English, dark, collapsed | (130, 30.5) |
| 390 × 844 | English, light, collapsed | (122, 26.5) |

Each row covered 45 route entries, including two compatibility redirects. Absolute text bounds depend on platform font metrics. Compare positions within each environment. Keep the resource tabs, file processor, workflow canvas and conversation workspace full-bleed. Welcome, switching, profiler, the browser-only path mapping notice and the test route retain their existing independent layouts.

## Resources and navigation · #1774 and #1777

| Entry | Repeat after migration |
| --- | --- |
| Resource settings | Open each of the four categories on desktop and phone. Check the collapsed navigation and focus return, immediate feedback and retry, cover density, preview toggle, font slider, grouped options and keyboard access. |
| Playback priority | Preserve the drag activator and its key listeners. Check move buttons, disabled boundaries, availability, restore defaults and file selection behavior. |
| Shortcut and detail settings | Check operation toggles, preset ordering, layout editor launch, numeric draft handling, blur, Enter, steppers and reset. |
| Recent history | Check drawer dismissal, loading, empty state, populated cards with playback badges, paging and detail entry. Keep resource playback and owner bindings. |
| Shortcuts, help and terms | Keep platform modifiers, first-run behavior, topic selection, deep links and dismissal. Open terms without accepting. |
| Notification center | Open empty and populated drawers. With sample notifications, verify grouping, links to a destination and Escape dismissal. |
| Navigation editor | Check directory length, invalid-name alerts, saved state, retry, reordering with keyboard and pointer, and the required destination selector. |

## Libraries and data · #1776, #1778 and #1779

| Entry | Migrated control and preserved behavior | Verification |
| --- | --- | --- |
| property-new | Next name input and grouped type trigger, typed options and action footer. Existing type icons, descriptions, allowed types, owner restrictions and conversion prompts remain. | Opened the type menu, selected a single-choice type, added rows and checked required state. |
| property-edit | Next option inputs, switches, visibility, delete and bulk controls. Keep virtual rows, drag handles, color picker, multiple defaults, resource reference checks and live preview. Attachment layout uses Next RadioGroup. | Enter inserts a row. Bulk text replacement, default selection menu and case toggle exercised. A Vitest regression checks that the attachment layout survives renaming. |
| collection-settings | Next fields, checkbox and save button, plus the original localized NumberInput with themed slots. Keep the authoritative collection rule, ownership checks and disabled fieldset. | Changed the description, stepped the order and toggled acquisition without saving. The previous 8 px narrow tab overflow is resolved. |
| group-edit | Next multiline field, preview chips and modal actions. Preserve extension parsing, removable chips in the table, ownership and definition sync. | Replacing the text with three extensions produced three chips. |
| alias-new | Next validation-aware text field and modal actions. Alias rename uses the same dialog. Keep trimming, merge target, selection and separate deletion confirmations. | Blank and whitespace-only values kept Save disabled. A non-empty value enabled it. |
| health-edit | Next tabs, name, toggles and nested rule actions. The localized numeric steppers, resource filter and predicate selectors keep their own interfaces. Existing numerical operators and payloads are unchanged. | Switched through all tabs, added a rule with file and nested conditions, switched away and back, verified the draft. Translated predicate labels in English and Chinese. |
| bulk-edit | Next rule name input and modal actions. Preserve trim-on-change, rejection of empty text and existing save callback. | The empty-name confirmation left the dialog open. No bulk rule was run. |
| library-new | Next name and form actions. Native color picker, preset selection, preview, delayed name validation, focus and pending-save safeguards remain. | Opened the edit flow through the menu, checked whitespace validation and selected a new color. |
| library-bulk | Next bulk mode, filtering, multi-selection, cleanup checkbox and destructive action. Keep drag ordering, visible-only selection, authorization, retry and partial deletion handling. | Toggled visible items, opened the delete confirmation, checked that path cleanup starts off, toggled it and cancelled at both widths. Existing tests cover unavailable owners and cleanup choices. |
| library-manage | Next trigger with the existing accessible dropdown and native menu items. The menu is separately scoped through the shared layer. | The menu now inherits the theme token and both actions. It intentionally has no nested button elements. Opened Edit through the menu. |
| mark-settings | Next icon, two labeled checkboxes and immediate-sync confirmation. Keep library dialog scope, help and persistence calls. | Opened the confirmation on the simulated disabled state. No sync ran. |
| new-profile | Next name, integer priority and action footer. Retain the source device selector, unavailable device behavior, immutable source while editing, validation and scope continuation. | A fractional priority disabled submission. An integer enabled it. The device dropdown inherited its own theme. |

## Tools · #1782

| Scene | Browser checks and retained behavior |
| --- | --- |
| Workflow template library | Followed the first template into its editor. Keep built-in filters, trigger descriptions, source links, keyboard dismissal and the embedded editor handoff. |
| Workflow node inspector | Edited notes, added, copied and removed a filename rule and toggled skip-on-error. Keep unknown config fields and existing parameter bindings. |
| Acquisition recipes | Checked that the drawer inherits tokens, then opened its existing workflow by ID. Keep the HeroUI drawer for focus and dismissal. |
| Acquisition draft | Checked the initial disabled state, 512-character title limit and eligibility by title or links. Added unit tests for trimming and ordered source IDs using a mocked draft service. |
| Subscription editor | Checked the initial validation, switch and a provider change to Pixiv. Keep rich source labels and provider-specific validation, edit restrictions and optional collection selection. |
| Download creation | Switched between HTTP, BT and torrent file modes. Checked file accept types and the submit button’s external form association. Preserve directory, duplicate, retry, provider and busy-state behavior. |
| Post parser | Checked invalid and valid URLs, switching to pasted text and returning to the existing URL draft. Keep the target group and automatic parsing settings. |
| Filename operations | Filled and copied an insert rule, collapsed it and removed one copy. Preserve keyboard sorting, typed numeric fields, previews and execution guards. |
| Collection memo | Checked the name limit and Escape dismissal. Preserve date composition, local validation, source conflicts, permissions and timeline gestures. |

## AI and system · #1783 and #1784

| Scene | Checked | Kept |
| --- | --- | --- |
| Provider list | Next actions, state labels and narrow rows | Table navigation, enabled capabilities, provider test, model loading, removal confirmation |
| Add provider | Localized Next fields, switches, in-dialog option list and actions | Required endpoint and secret rules, per-kind availability, file upload and JSON editor |
| Audit filter | Provider list uses the active theme, keyboard activation, model search on submission | Numeric provider keys, empty selection, first page reset, server pagination |
| Audit detail | Status and cache-hit chips and explicit close action | Input/output counters, duration, timestamps, scrollable request/response and errors |
| Cache detail | Next count, expiry indicator and close action | Server-time conversion, key filtering, formatted response and invalid-JSON fallback |
| Clear cache | Standard Next footer and danger confirmation | Existing confirmation callback and success handling. No deletion attempted |
| Generator edit | Next options, prompts and fields. Opened nested menus from edit and import dialogs | Provider-specific configuration, workflow hashes, presets, file picker and result rows |
| Run files | Expanded sample run and inspected two linked files on both viewports | Lazy artifacts, status-driven refresh, inline actions, file confirmation and resource IDs |
| Schedule | Next number, unit and local date/time fields, keyboard dismissal of the unit menu | Seconds, interval conversion, server-local clock, current task options, retry and pending lock |
| Third-party account | Added an unsaved form, checked validation gating and themed compact platform menu | Capability-gated import, custom fields, explicit save, workflow links, directory picker and numeric steppers |

## Additional direct overlays · #1777 and #1780

| Surface | Change and rationale | Evidence |
| --- | --- | --- |
| WorkflowRunsDrawer | Next Drawer with the original title, workflow name, lg width, pagination and callbacks. A local inheriting provider supports embedded workflow browsers opened from outside the route scope. The inline presentation remains separate. | WorkflowRunsDrawer tests including paging and detail expansion, with mocked HeroUI drawer frame. Production build. No live run resumed. |
| Acquisition inbox | Keep defaultOpen, onDestroyed and the help slot on the original Drawer. Scope DrawerContent. Use Next action and warning chip. | Source scan and acquisition suite only. No inbox claim submitted. |
| Copy-marks folder picker | Original Drawer keeps busy dismissal restrictions, body sizing and keyboard handling. Themed content, Next filter and actions, typed selection and status. | Three copy-flow tests with the original mocked drawer and real Next controls. No real mark copy. |
| Resource introduction | The owner-scoped resource portal can open outside a Next provider. Keep its content drawer with explicit scope. Next editing controls preserve the edit and cancel paths. | Source scan, build and related resource tests. No live introduction write. |
| Sync progress | Explicit content scope on the non-dismissible modal. Next pause, resume, close and stop actions retain task ownership, same-run check and server confirmation. | 27 lifecycle tests with a mocked modal shell and real Next controls. No live background task. |
| Eight select menus | Preserve existing HeroUI selection and change handlers. Use the public popoverProps and shared menuPopover helper. The two column settings, SoulPlus TLS preset, Steam language and three source pagination menus were checked in source and build. | The log-level menu was opened in Chromium in dark and light. Both lists showed all levels, had the bk-menu-layer ancestor, and resolved distinct background tokens. |
| Four popovers and one dropdown | Keep existing triggers, controlled open/close and accessibility contracts. Scope the content slot with menuSlots. The evidence trigger and priority actions use Next controls. | Static scan and build for the resource layout add menu, workflow info pill, post evidence, scope priority edit and downloaded-work options. The authenticated and downloaded states were not opened live. |

## Devices and sync · #1781

Verify identity editing, color choices, peer availability, both sync directions, keeping one entity type selected, confirmation and returning to the selection step. Preserve focus and the busy lock. Use isolated devices and intercepted writes. The deployment, real provider credentials, OS file pickers and production tasks remain outside this review.

The comparison includes 54 route entries at four widths and 46 internal scenarios, of which 36 have separate narrow layouts. The additional direct overlay audit above records its own evidence. Site counts describe source calls. They do not imply that every reachable state has a screenshot.
