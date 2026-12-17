# Resource details · [#1775](https://github.com/anobaka/Bakabase/issues/1775)

Start at `2a5744ae8`. Open the same card on `#/resource` in both production builds using the [resource browser fixture](resource.md). Match the resource, owner, saved layout, scroll position, property preferences, theme, language and browser zoom. Compare a populated resource and a missing cover. Use separate fixtures for unavailable devices, conflicts and resources awaiting acquisition.

## Implementation boundaries

- Keep the existing `DetailModal` and `ResourceOwnerProvider`. The dialog can open from a card, a validated local deep link, or another dialog. Nested editors must retain the originating device, library epoch and permissions even when two devices have the same numeric resource ID.
- Keep `MasonryViewer` and the layout editor. The viewer positions sections using measured heights. Style the content inside each measured wrapper. Empty sections must contribute no extra height.
- Keep the specialized playback, value, priority and association editors. Their source selection, serialization, confirmation and refresh behavior extend beyond display controls.
- The modal is rendered through the existing body portal. Its `.bk-root[data-bk-theme="app"]` follows the host theme. The layout menu and cover editor get their own token scope. Folder, children, cache and time controls use BakaUI Next buttons. The specialized playback trigger keeps source selection, discovery and recovery behavior.

## Review checklist

- **Entry and navigation.** Compare loading from a partial card and opening by ID. Check header ID, path and fallback name, nested dialog dismissal, keyboard focus return and the underlying tab, scroll and selection.
- **Layout.** Compare a preset, a custom layout and hidden blocks. Verify the saved dialog size, gaps and column spans. Resize across 880 and 600 CSS pixels. Check compact inheritance and overrides, icon-only actions and reflow after images load or fields expand.
- **Cover and actions.** Reach cover management by hover, focus and touch. Check playback choices, folder access, children, cache refresh, time visibility, file and resource timestamps, and clearing the last playback time. For a resource without a local path, check acquisition and linking a directory when offered.
- **Properties.** Edit name and rating. Open and cancel the introduction drawer. Verify source priority at global, resource, property and resource–property levels, including exclusions, empty-value fallback, aliases and override indicators. Check property order, profile binding, empty-field expansion and persisted column counts.
- **Interactions.** Compare seen state and like counts with the card after a live update. Check the reset popover with zero likes and an unavailable owner. Verify the conflict counter when present and the AI translation entry.
- **Relationships.** Follow ancestors and children with Enter and Space. Check library mappings, manual and rule-based collection membership, owner-specific profile links, and related data cards with their editing and search actions.

Record results and gaps separately. Use disposable data for changes. Screenshots alone cannot establish native playback, remote writes or persistence. Request confirmation before the next migration.
