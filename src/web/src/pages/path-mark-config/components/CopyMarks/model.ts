import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { markByExampleCandidates, normalizePath, segmentsOf } from "../../utils/markByExample";
import { markPathKey } from "../../utils/markPathKey";

import { isCatalogDescendant } from "@/pages/path-marks/catalog";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

export type Rule = Pick<PathMark, "type" | "priority" | "configJson" | "expiresInSeconds"> & {
  relative: string;
  reference?: string;
};

export type SourceRule = Rule & { sourceId?: number; sourcePath?: string };
export type SavedSet = { name: string; rules: Rule[] };
export type Folder = { path: string; count?: number; children?: Folder[] };

export function samePath(left: string, right: string) {
  return markPathKey(left) === markPathKey(right);
}

// Preserve the server's path spelling, including drive roots and POSIX backslashes.
export function relativeTo(root: string, path: string): string | undefined {
  if (samePath(root, path)) return "";
  if (!isCatalogDescendant(root, path)) return;

  return segmentsOf(path).slice(segmentsOf(root).length).join("/");
}

export function shortLocation(root: string, path: string) {
  const relative = relativeTo(root, path);
  const name = segmentsOf(root).at(-1) ?? root;

  return relative ? [name, ...relative.split("/")].join(" / ") : name;
}

export function joinFolder(root: string, relative: string) {
  return relative ? normalizePath(root).replace(/\/$/, "") + "/" + relative : root;
}

function active(mark: PathMark) {
  return !!mark.path && !mark.isDeleted && mark.syncStatus !== PathMarkSyncStatus.PendingDelete;
}

export function rulesAt(marks: PathMark[], source: string): SourceRule[] {
  return marks
    .filter(active)
    .flatMap((mark) => {
      const relative = relativeTo(source, mark.path);

      if (relative === undefined) return [];

      return [
        {
          sourceId: mark.id,
          sourcePath: mark.path,
          type: mark.type,
          configJson: mark.configJson,
          priority: mark.priority,
          expiresInSeconds: mark.expiresInSeconds,
          reference:
            mark.property?.name ??
            mark.mediaLibraries?.map((lib) => lib.name).join(", ") ??
            mark.mediaLibrary?.name,
          relative,
        },
      ];
    })
    .sort(
      (a, b) => a.relative.localeCompare(b.relative) || a.type - b.type || a.priority - b.priority,
    );
}

// Include connecting folders with no marks of their own. A marked path can be a
// file, so the picker also checks the chosen directory before accepting it.
export function sourceFolders(marks: PathMark[]) {
  const roots: Folder[] = [];
  const index = new Map<string, Folder>();

  for (const mark of marks.filter(active)) {
    const parents = markByExampleCandidates(mark.path, () => false).reverse();
    let siblings = roots;

    for (const path of [...parents.map((c) => c.rootPath), mark.path]) {
      const key = markPathKey(path);
      let folder = index.get(key);

      if (!folder) {
        folder = { path, children: [], count: 0 };
        index.set(key, folder);
        siblings.push(folder);
      }
      folder.count = (folder.count ?? 0) + 1;
      siblings = folder.children!;
    }
  }

  return roots;
}

export function copyItem(rule: SourceRule, targetPath: string) {
  const { type, priority, configJson, expiresInSeconds, sourceId, sourcePath } = rule;

  return {
    type,
    priority,
    configJson,
    expiresInSeconds,
    targetPath,
    ...(sourceId == null ? {} : { sourceId, sourcePath }),
  };
}

// Only the relative position and definition survive. Neither a source ID nor an
// absolute path should be needed to reuse a set after the source is removed.
export function snapshot(rule: SourceRule): Rule {
  const { type, priority, configJson, expiresInSeconds, relative, reference } = rule;

  return { type, priority, configJson, expiresInSeconds, relative, reference };
}

export function setStorageKey(serverId?: string, libraryEpoch?: string) {
  if (!serverId || !libraryEpoch) return;

  return "bakabase:path-mark-sets:v1:" + JSON.stringify([serverId, libraryEpoch]);
}

function validRule(rule: Rule) {
  return (
    rule &&
    typeof rule.relative === "string" &&
    (!rule.relative ||
      rule.relative.split("/").every((part) => !!part && part !== "." && part !== "..")) &&
    [PathMarkType.Resource, PathMarkType.Property, PathMarkType.MediaLibrary].includes(rule.type) &&
    Number.isInteger(rule.priority) &&
    (rule.expiresInSeconds == null || Number.isInteger(rule.expiresInSeconds)) &&
    (rule.reference == null || typeof rule.reference === "string") &&
    typeof rule.configJson === "string"
  );
}

export function readSets(key: string): SavedSet[] {
  const data = localStorage.getItem(key);

  if (data === null) return [];

  const values: SavedSet[] = JSON.parse(data);

  if (
    !Array.isArray(values) ||
    !values.every(
      (set) =>
        set &&
        typeof set.name === "string" &&
        set.name.trim() &&
        Array.isArray(set.rules) &&
        set.rules.length &&
        set.rules.every(validRule),
    )
  ) {
    throw new Error("Invalid path mark sets");
  }

  return values.map(({ name, rules }) => ({ name, rules: rules.map(snapshot) }));
}
