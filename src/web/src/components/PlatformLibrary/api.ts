import type { ExHentaiGallery } from "./Galleries";
import type { DLsiteWork } from "./Purchases/types";

import { ContentType } from "@/sdk/Api";
import BApi from "@/sdk/BApi";

type Response<T = unknown> = { code: number; message?: string; data?: T; totalCount?: number };
type Page = { keyword?: string; pageIndex: number; pageSize: number; showHidden?: boolean };
const segment = (id: string | number) => encodeURIComponent(String(id));

/** Keep the sidecars' HTTP contracts independent of the host's generated SDK.
 * Only fixed application routes can be used, never a route read from a package.
 */
function library<T>(base: string) {
  return {
    list: (query: Page) =>
      BApi.request<Response<T[]>>({ path: base, method: "GET", query, format: "json" }),
    sync: (query: { refetchMetadata: boolean }) =>
      BApi.request<Response>({ path: base + "/sync", method: "POST", query, format: "json" }),
    remove: (id: number) =>
      BApi.request<Response>({ path: base + "/" + segment(id), method: "DELETE", format: "json" }),
    removeFiles: (...parts: (string | number)[]) =>
      BApi.request<Response>({
        path: base + "/" + parts.map(segment).join("/") + "/local-files",
        method: "DELETE",
        format: "json",
      }),
  };
}

const purchasePath = "/dlsite-work";
const setFlag = (id: string, flag: "hidden" | "use-locale-emulator", value: boolean) =>
  BApi.request<Response>({
    path: `${purchasePath}/${segment(id)}/${flag}`,
    method: "PUT",
    body: value,
    type: ContentType.Json,
    format: "json",
  });
const run = (id: string, action: "download" | "launch" | "extract") =>
  BApi.request<Response<string>>({
    path: `${purchasePath}/${segment(id)}/${action}`,
    method: "POST",
    format: "json",
  });

export const purchases = {
  ...library<DLsiteWork>(purchasePath),
  scanFolders: () =>
    BApi.request<Response>({
      path: purchasePath + "/scan-folders",
      method: "POST",
      format: "json",
    }),
  launch: (id: string) => run(id, "launch"),
  extract: (id: string) => run(id, "extract"),
  download: (id: string) => run(id, "download"),
  setHidden: (id: string, value: boolean) => setFlag(id, "hidden", value),
  setLocaleEmulator: (id: string, value: boolean) => setFlag(id, "use-locale-emulator", value),
  key: (id: string) =>
    BApi.request<Response<string>>({
      path: `${purchasePath}/${segment(id)}/drm-key`,
      method: "GET",
      format: "json",
      sensitiveResponse: true,
    }),
};
export const galleries = library<ExHentaiGallery>("/exhentai-gallery");
