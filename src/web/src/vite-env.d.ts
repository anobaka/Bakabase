/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Show the component test menu in a deployed preview build. */
  readonly VITE_ENABLE_TEST_PAGE?: string;
}

declare module "react-color";
