import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { inventoryPlugin } from "../storybook/inventory/audit.mjs";

// Do not inherit the application entry, dev server or global CSS. Only the
// isolation story opts in to the application's stylesheet as a string.
// Storybook 10 emits an absolute file URL for the MDX shim. Vite 5 needs
// the same module as a normal path. Match only this specific dependency.
const shim = createRequire(import.meta.url).resolve("@storybook/addon-docs/mdx-react-shim");

export default defineConfig({
  plugins: [react(), inventoryPlugin()],
  publicDir: false,
  resolve: {
    alias: {
      [pathToFileURL(shim).href]: shim,
      "@": fileURLToPath(new URL("../src", import.meta.url)),
    },
  },
  optimizeDeps: { include: ["@heroui/react", "react-icons/lu"] },
});
