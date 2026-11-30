import type { MarkConfig } from "../components/MarkConfigModal/types";

import {
  ExtensionMediaTypes,
  MediaType,
  PathFilterFsType,
  PathMarkApplyScope,
  PathMatchMode,
} from "@/sdk/constants";

export type ImportSample = { path: string; directory: boolean };

const videoExtensions = Object.keys(ExtensionMediaTypes).filter(
  (ext) => ExtensionMediaTypes[ext] === MediaType.Video,
);

export function sampleRule(root: string, sample: ImportSample): MarkConfig | undefined {
  // Drive letters and UNC shares are case-insensitive. Preserve distinct paths on Unix.
  const normalized = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "");
  const base = normalized(root);
  const path = normalized(sample.path);

  if (!root || !path) return;
  const windows = /^[a-z]:|^\/\//i.test(base);
  const compare = (value: string) => (windows ? value.toLowerCase() : value);

  if (compare(path) !== compare(base) && !compare(path).startsWith(compare(base) + "/")) return;
  const layer = path.slice(base.length).split("/").filter(Boolean).length;
  const filename = path.slice(path.lastIndexOf("/") + 1);
  const extension = /\.[^.]+$/.exec(filename)?.[0].toLowerCase();
  const extensions =
    !sample.directory && extension
      ? ExtensionMediaTypes[extension] === MediaType.Video
        ? videoExtensions
        : [extension]
      : undefined;

  return {
    matchMode: PathMatchMode.Layer,
    layer,
    fsTypeFilter: sample.directory ? PathFilterFsType.Directory : PathFilterFsType.File,
    applyScope: PathMarkApplyScope.MatchedOnly,
    extensions,
  };
}
