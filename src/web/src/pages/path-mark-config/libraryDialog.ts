// The existing dialogs portal to the body. Only calls from library setup opt in.
// Shared entry points such as the configured-rules catalog keep their own styles.
export const libraryDialog = {
  className: "bk-root bk-library-dialog",
  "data-bk-theme": "app",
  "data-bk-density": "standard",
} as const;
