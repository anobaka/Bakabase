# Workspace and navigation review

Compare the application at `ddf439800` with this branch. The owner approved continuous migration with one final review for this batch. Review each route independently. The comparison uses 54 application entry points and six additional menu states.

## Scope and evidence

- Use disposable servers and the same 12 sample resources, saved searches, three libraries and four-member collection in both production builds. The screenshot runs replace drive names, server paths and device names with examples. Use a browser at 100% zoom in Chinese at 1920 × 965 in both themes, then English at 390 × 844 in light mode. The startup failure screen uses the pre-initialization language.
- Check URLs, visible controls, page and HTTP errors and outer horizontal scrolling. The audit log has a new explicit submit button alongside Enter. Task counts may change during capture. Separately compare expanded menus, search, collapsed flyouts, more tools, the editor and phone navigation. Test busy, disabled, empty, permission and retry branches independently.
- Use `node storybook/inventory/audit.mjs --areas` in both trees with the current scanner. Runtime imports of named Next controls rose from 21 to 167 distinct source files. The count including provider and hook consumers rose from 22 to 169. Shared component files importing Next rose from 1 to 90. A module can import multiple libraries. The legacy button, dialog and popover still have 415, 245 and 40 importing files respectively. These totals overlap. They do not count rendered instances or guarantee that every dialog was exercised.
- The application provider reuses the host's HeroUI router and locale. `.bk-workspace` maps semantic HSL channels only inside the mixed workspace and its dialogs. Preserve per-page theme roots and explicit portal density. Keep controlled selections, large menus, multi-step confirmation, drag sensors, custom focus recovery and native client behavior in the existing adapters where needed.
- The 54 routes cover both compatibility redirects, the internal test entry and the switch landing. Embedded profiler contents, external provider sessions and OS-native actions require their own environments. No screenshot confirms successful third-party authorization, generation, real downloads or destructive writes.

## Navigation and device checklist

| Entry | Verify on the route | Preserved boundary |
| --- | --- | --- |
| #1777 Sidebar | Expanded labels and compact accessible names, brand in both themes, custom directories, current ancestor, Beta and deprecation notices | Filter unavailable device routes and keep stored order and visibility. Temporary phone expansion resets on navigation. |
| #1777 Search | Open with Cmd/Ctrl K, search labels, aliases and paths, navigate by arrows and Enter, Escape to return focus, test IME and no results | Keep controlled overlay and prevent shortcuts while editing or in another modal. |
| #1777 Tools | Theme persistence and failure, language, sync indicator, notification read state, help, CPU and memory, update progress | Preserve focus, polling, conditional visibility and error handling. |
| #1778 `/welcome` | Language, version, terms, accept and redirect | Reuse existing acceptance endpoint. Never accept terms as a screenshot step. |
| #1781 `/federation/devices` | Identity, approvals, tabs, remote management, link to map, reload, server recovery | Keep owner checks, section focus and confirmation before reset. |
| #1781 `/federation/map` | Discover, refresh, crowding, select, map controls, details, forget and links | Preserve the graph, busy indicators and permission model. |
| #1781 `/data-sync` | Peer selection, sync wizard, status, history, requests, definitions and errors | Preserve direction of grants, dynamic status text and restore focus after actions. |
| #1781 `/other-devices` | Desktop downloads, mobile packages, QR, retry, Docker command and external links | Preserve manifest and browser versus native launch paths. |
| #1781 `/client-path-mapping` | Browser notice, managed server selector, chosen local folder, conflict on stale change | Preserve relay-only write and conflict recovery. |
| #1781 `/device-switch` | Pending, timeout, retry, home fallback, switch and resolve destination | Reuse the original two native actions with the Next button styles so the initial loading state stays independent of HeroUI. |
| #1784 `/dependencies` | Old link opens the settings dependency tab with the original query | The redirect has no second configuration screen. |
| `/test` | Internal route, production visibility and menu search | Keep component-specific test fixtures in their original libraries. |

See the [data and libraries](workspace-data.md) (#1778, #1779, #1780), [tools](workspace-tools.md) (#1782) and [AI and system](workspace-ai-system.md) (#1783, #1784) checklists. Recheck the previously reviewed [resource browser](resource.md), [details](resource-detail.md), [library setup](library-setup.md) and [settings](settings.md) when adapting shared components.
