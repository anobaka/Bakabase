# System settings

Start at `6df1dd39d`. Compare `#/configuration` in both production builds with the same disposable hosts, runtime mode, permissions, data, open panels, theme, language, viewport and zoom. Include keyboard navigation, narrow layouts, long paths and unavailable services.

## Implementation boundaries

- Keep URL navigation, search match reporting and the mounted state of visited groups. Switch between groups with an unsaved backup limit or proxy draft. Check browser history, invalid tabs, the compact selector and preservation of unrelated URL parameters.
- Search across all seven groups by heading, label, hint and keyword. Check empty results, opening a matching group and clearing the search. Keep the lightweight dependency summary separate from the embedded manager. After its first visit, the manager stays mounted but inactive while hidden.
- Keep specialized editors and host routing. Compare a local all-in-one desktop, a browser connected to a server and a pure client managing a different server. Verify the displayed owner and request destination before any write. Keep numeric constraints, native path actions, validation, focus return and pending-operation guards.

## Review checklist

- **General.** Check navigation customization, resource usage, startup page and close behavior. Verify password setup, change, disable and lock actions against the session's separate permissions. Test cancellation and invalid input.
- **Data and backups.** Only the known local desktop offers workspace management. Check server and container path labels, environment overrides, storage usage refresh and partial results, search-expanded paths, import, relocation and restart gates. Verify backup limits, rejected saves and the confirmation before disabling backups.
- **Network.** Compare proxy selection, add, edit, test and removal. Distinguish inherited, direct and explicit per-tool connections. Keep unavailable overrides visible and preserve unrelated credentials and overrides on changes.
- **Dependencies.** Follow `?component=…` and `?tab=dependency&component=…&q=…`. Check focus even when the component falls outside the filter. Verify status counts, detail drawers, platform instructions and local-only tools. Leaving this group or opening a fresh search result clears stale source filters.
- **Remote access.** Check disabled, enabled and unrestricted states, advertised addresses, transcoding and security warnings. Exercise pairing requirements, code expiry, request handling, device rename and revocation confirmation only on isolated hosts.
- **Advanced.** Check tracking consent, concurrency validation, API endpoints and documentation. Listening-port controls are limited to Dev, WinForms and macOS runtimes.
- **About and updates.** Check current and target versions, channel switching, release notes, failure recovery, progress, restart status and contact links. Only the local desktop app window offers desktop update-source selection. A managed server update targets that server.

Capture safe sample data only. Exclude real paths, identities, addresses, endpoints, passwords, keys, pairing codes and QR codes. Use disposable hosts for writes and recovery tests. Record unverified states separately and request confirmation before the next page.
