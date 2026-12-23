import type { MarkConfig } from "../components/MarkConfigModal/types";

import {
  ExtensionMediaTypes,
  MediaType,
  PathFilterFsType,
  PathMarkApplyScope,
  PathMatchMode,
} from "@/sdk/constants";

export type ImportSample = { path: string; directory: boolean };
export type SampleMediaCategory = "video" | "image" | "audio" | "archive";

const archiveExtensions = [".zip", ".rar", ".7z", ".cbz", ".cbr", ".tar", ".gz"];
const archiveExtensionSet = new Set(archiveExtensions);

const categoryExtensions: Record<SampleMediaCategory, string[]> = {
  video: Object.keys(ExtensionMediaTypes).filter(
    (ext) => ExtensionMediaTypes[ext] === MediaType.Video,
  ),
  image: Object.keys(ExtensionMediaTypes).filter(
    (ext) => ExtensionMediaTypes[ext] === MediaType.Image,
  ),
  audio: Object.keys(ExtensionMediaTypes).filter(
    (ext) => ExtensionMediaTypes[ext] === MediaType.Audio,
  ),
  archive: archiveExtensions,
};

export function sampleExtension(sample?: ImportSample): string | undefined {
  if (!sample || sample.directory) return undefined;
  const normalized = sample.path.replace(/\\/g, "/").replace(/\/+$/, "");
  const filename = normalized.slice(normalized.lastIndexOf("/") + 1);

  return /\.[^.]+$/.exec(filename)?.[0].toLowerCase();
}

export function sampleMediaCategory(sample?: ImportSample): SampleMediaCategory | undefined {
  const ext = sampleExtension(sample);

  if (!ext) return undefined;
  if (archiveExtensionSet.has(ext)) return "archive";
  const mediaType = ExtensionMediaTypes[ext];

  if (mediaType === MediaType.Video) return "video";
  if (mediaType === MediaType.Image) return "image";
  if (mediaType === MediaType.Audio) return "audio";

  return undefined;
}

export function sampleRule(
  root: string,
  sample: ImportSample,
  includeSameMediaType = true,
): MarkConfig | undefined {
  // Drive letters and UNC shares are case-insensitive. Preserve distinct paths on Unix.
  const normalized = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "");
  const base = normalized(root);
  const path = normalized(sample.path);

  if (!root || !path) return;
  const windows = /^[a-z]:|^\/\//i.test(base);
  const compare = (value: string) => (windows ? value.toLowerCase() : value);

  if (compare(path) !== compare(base) && !compare(path).startsWith(compare(base) + "/")) return;
  const layer = path.slice(base.length).split("/").filter(Boolean).length;
  const extension = sampleExtension(sample);
  const category = sampleMediaCategory(sample);
  const grouped = includeSameMediaType && category ? categoryExtensions[category] : undefined;
  const extensions = !sample.directory && extension ? (grouped ?? [extension]) : undefined;

  return {
    matchMode: PathMatchMode.Layer,
    layer,
    fsTypeFilter: sample.directory ? PathFilterFsType.Directory : PathFilterFsType.File,
    applyScope: PathMarkApplyScope.MatchedOnly,
    extensions,
  };
}
