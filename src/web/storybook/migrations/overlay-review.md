# Shared overlays and Baka · [#1777](https://github.com/anobaka/Bakabase/issues/1777)

Baseline `9e06310ca`. Use a disposable application build with the same task fixture and chat responses. Compare expanded states at desktop width and 390 px, in both themes. Repeat the narrow interaction checks at 320 px and in landscape.

## Implementation

The application Popover keeps HeroUI's controlled and uncontrolled interactions. The public `base` slot must carry the root class, the theme and the density. The `content` slot paints the surface. A root class on the content with the theme on a different ancestor left its variables undefined in a portal. Test the computed surface color in the application. Inspecting the trigger's theme or checking a class name cannot detect this fault.

Keep the compact task filters, status and action controls within the themed surface. The shared table still owns grid semantics. The settings presentation keeps its existing schedule column and focus behavior. The standalone chat view and Baka chat share the same controls. Model search remains a specialized autocomplete.

## Checklist

| Surface | Replay |
| --- | --- |
| Shared popup | Open Baka, playlists, filter options and menu search over a content-heavy page. Confirm a solid, readable surface, density, keyboard dismissal, focus and an independently themed inner panel. |
| Task list | Dock at each edge. Click during the dock animation. Filter by type and status with Enter. Check progress, warnings, errors, row operations, focus order, final-row reachability, and the waiting-for-input action. Verify that the controls on the full background task page remain available. |
| Batch actions | Use simulated running, paused and finished jobs. Verify the target IDs of pause and resume, and exclude persistent jobs from inactive cleanup eligibility. Check the cover switch and the chat shortcut. |
| Chat | Open via double-click and the task footer. Try an unconfigured model, a saved conversation, a failed tools request, conversation selection and deletion, streaming, the full-page route, spaces, IME confirmation and Shift+Enter. |
| Model settings | Check provider switching, model autocomplete, temperature in 0.1 increments, token limit, nested Escape dismissal, scrolling and toggling tools. |

The tests use simulated tasks and messages. They do not authorize real model calls or change external provider settings. Other HeroUI drawers, dialogs and dropdowns that mount independently still need their own checks. Review them separately from the shared Popover.
