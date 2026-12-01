import type { ManagedServerPathMapping } from "./types";

const isWindowsPath = (path: string) =>
  path.startsWith("//") ||
  (!path.startsWith("/") && (/^[a-z]:/i.test(path) || path.includes("\\")));
const segments = (path: string) => path.split(/[/\\]+/).filter(Boolean);
type PrefixMatch = { suffix: string; depth: number; exact: boolean };
const matchPrefix = (path: string, prefix: string): PrefixMatch | undefined => {
  if (prefix === "/")
    return path.startsWith("/") && !path.startsWith("//")
      ? { suffix: path.replace(/^\/+/, ""), depth: 0, exact: true }
      : undefined;
  const parts = segments(path);
  const prefixParts = segments(prefix);

  if (!prefixParts.length || prefixParts.length > parts.length) return undefined;
  const windows = isWindowsPath(prefix);
  let exact = true;

  for (const [index, part] of prefixParts.entries()) {
    const expected = windows ? part.toLowerCase() : part;
    const actual = windows ? parts[index]!.toLowerCase() : parts[index]!;

    if (expected === actual) continue;
    if (expected.normalize("NFC") !== actual.normalize("NFC")) return undefined;
    exact = false;
  }

  return { suffix: parts.slice(prefixParts.length).join("/"), depth: prefixParts.length, exact };
};

/** Mirrors ManagedPathMapper: preview syntax belongs to the mapped paths, not the browser. */
export const mappedDirectoryPreview = (
  path: string,
  mappings: ManagedServerPathMapping[],
): string | undefined => {
  if (!path.trim()) return undefined;
  let best: (PrefixMatch & { mapping: ManagedServerPathMapping }) | undefined;
  let ambiguous = false;

  for (const mapping of mappings) {
    if (!mapping.serverPath.trim() || !mapping.localPath.trim()) continue;
    const match = matchPrefix(path, mapping.serverPath);

    if (!match) continue;
    if (
      !best ||
      match.depth > best.depth ||
      (match.depth === best.depth && match.exact && !best.exact)
    ) {
      best = { ...match, mapping };
      ambiguous = false;
    } else if (
      match.depth === best.depth &&
      !best.exact &&
      !match.exact &&
      mapping.localPath !== best.mapping.localPath
    ) {
      ambiguous = true;
    }
  }
  if (!best || ambiguous) return undefined;
  const separator = isWindowsPath(best.mapping.localPath) ? "\\" : "/";
  let root = best.mapping.localPath.replace(/[/\\]+$/, "");

  if (!root && best.mapping.localPath.startsWith("/")) root = "/";
  if (/^[a-z]:$/i.test(root)) root += separator;

  return best.suffix.length
    ? `${root.replace(/[/\\]+$/, "")}${separator}${best.suffix.split("/").join(separator)}`
    : root;
};
