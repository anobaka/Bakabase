# Library setup · [#1776](https://github.com/anobaka/Bakabase/issues/1776)

Start at `3e35742cc`. Compare `#/path-mark-config` and `#/path-mark-config?quick=1` in both production builds. Use the same disposable directory tree, libraries, rules, device permissions, window size, zoom, theme, language, selection and saved view. Include long paths, duplicate folder names and a folder with more than two marks.

## Implementation boundaries

- Keep the shared `FileExplorer` and `usePathMarkExplorer`. They handle server paths, storage restrictions, virtual rows, selection, drag targets and live status. Limit setup styling to its own scope, including the narrow inspector portal. Check that `#/path-marks` and other explorer hosts keep their original styles.
- Keep the specialized path picker, rule editors and sync workflow. Preserve path identity, layer and regex matching, dynamic values, extension groups, duplicate checks and cleanup safeguards.

## Review checklist

- **Entry and navigation.** Check that `path` overrides the remembered folder. Open a resource mark with `editMark` and check the return path on dismissal. Verify help, file and folder examples, all resources, configured rules, path warnings and retry.
- **Explorer.** Exercise parent navigation, tree expansion, thumbnails, hidden files, filtering, range and multiple selection, right-click and badge overflow. Resize across the 740px workspace breakpoint. Verify the current-directory action, narrow inspector dismissal, focus return and restricted storage boundaries.
- **Editing and transfer.** Add resource, property and library marks. Check single and batch edits, duplicate rejection and partial retry. Drag a mark to move it, hold Ctrl or ⌘ to copy, and try the destination picker. Check same-path, duplicate-target and changed-source warnings. Verify unavailable or disallowed targets cannot accept drops.
- **Mark by example.** Change the root and compare direct creation, copying selected marks and a layer rule. Verify matching paths, existing labels, planned plus signs and load-more. Check preview failure, retry, no targets and cancel.
- **Sync and deletion.** Check pending, syncing and failed corners, individual sync, queue counts, progress and refresh. Verify immediate-sync confirmation and the resource retention setting. Check cleanup defaults, protected records and the extra resource-deletion confirmation. A pending deletion can be superseded. Completed cleanup can remove metadata permanently while leaving files intact.
- **Quick import.** Check the selected folder and optional `libraryId`, an unfiled import and a missing library. Try folder, video, non-video and extensionless file samples. Changing the root must clear the sample. Compare preview counts, sample limits and empty or failed previews. Verify save-only availability, save-and-sync and duplicate submission prevention. Reopen results with `markId` and optional `libraryMarkId`. Retry failed queueing against the same IDs and check missing marks, zero results, matching resources and return to the editor.

Record what was tested and any gaps. Use disposable data for writes. Cancel destructive actions on real libraries. Request confirmation before migrating the next page.
