# Resource browser · [#1774](https://github.com/anobaka/Bakabase/issues/1774)

The comparison starts at commit `63d89a60b` on the application route `#/resource`. Storybook's resource screen exercises individual patterns. Use the production build and a disposable Service fixture for this review.

## Implementation boundaries

- `src/pages/resource/index.tsx` resolves the host theme and locale for `BakaUIProvider`. Pass `inheritHeroUI` inside the existing application provider so that the router, overlay behavior and animation settings survive. A theme or language change must leave mounted search tabs, focus and draft names intact.
- The search actions and ordinary checkboxes use BakaUI Next. The keyword autocomplete, choice renderers, condition editors, icon-based order selector, grouped tags, context menus and specialized overlays keep their existing implementations. Keep their API, disabled states, device scope and focus contracts when an equivalent adapter becomes available.
- Keep application cards and their existing measurement, cover resolution and on-demand metadata. The grid and rectangle selection share one cell inset. Preserve custom colors, configured columns, cover fit, caption placement, missing files, border and visibility preferences. Also check a dashboard card outside the migrated page.
- The caption expands in place so the original text stays selectable and tag links keep their focus and actions. Check a clipped name and a clipped tag list separately in the grid and Recently Played. The next row must stay still. At the bottom, check upward placement, scrolling inside long captions and Escape without closing the drawer.
- Page-specific selectors are scoped to `.bk-resource-page`. The add-condition popover uses the same tokens through its own root at the original portal location. Other routes keep the existing appearance. The shared logo intentionally changes across routes.

## Comparison and functional review

Use identical fixtures for both builds. The first comparison used 12 local resources, 11 covers, three saved searches with 12, 7 and 5 matches, four custom fields, six columns, and a separate paired-device smoke test. Compare Chinese at 1920 × 965 in both themes, English at 1440 × 850, and a 1280 × 800 window at 100% zoom.

| Surface             | Verify before accepting changes                                                                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tabs                | Switch and restore filters. Open a search in a new tab. Check rename, color, drag, duplicate, close, ordering, summary, overflow and keyboard access.                                                     |
| Toolbar             | Check the library setup link, shortcuts, playlists, recent play history and resource settings. Verify the sync indicator only when applicable.                                                            |
| Filters             | Check keyboard focus and suggestions, search and clear, groups and operators, nested moves, disabled filters, tags, recent filters, precision of counts and source availability.                          |
| Footer              | Resize to 250px, collapse and expand. Check sorting and direction, current and new tab actions, duplicate submission prevention, selected count and cleanup confirmation.                                 |
| Cards               | Check hover, entry to details, rating, likes, history, missing covers, context actions and selectable text. Exercise modifier selection, range selection, rectangle selection, paging and the move panel. |
| Device and recovery | Exercise a remote-only search, permission restrictions and partial source failures. Check empty results, retry, previously saved queries and navigation away from the page.                               |

Inspect destructive operations with disposable data or cancel at confirmation. Screenshots cannot verify actual file moves, external players or server-side recovery. Keep unresolved items visible in the review. Get confirmation before starting another page.
