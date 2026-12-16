import type { MarkConfig, QuickMatch } from "./types";

import { PathFilterFsType, PathMarkApplyScope, PathMarkType, PathMatchMode } from "@/sdk/constants";

export function quickNeedsText(q: QuickMatch) {
  return q.nameMode !== "any" && q.nameMode !== "digits";
}

// Untrusted keywords are literals, including regex punctuation. \z is important here:
// resource discovery supports partial-name regexes and extends a trailing $ to the end of a segment.
function literal(s: string) {
  return s.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
}

export function applyQuickMatch(config: MarkConfig, q: QuickMatch, type: PathMarkType): MarkConfig {
  const scope = PathMarkApplyScope.MatchedOnly;
  const file = type === PathMarkType.Resource && config.fsTypeFilter === PathFilterFsType.File;

  if (q.level === 0) q = { ...q, nameMode: "any", text: "" };
  if (q.nameMode === "any" && (q.level !== "all" || !file)) {
    return {
      ...config,
      quick: q,
      matchMode: PathMatchMode.Layer,
      layer: q.level === "all" ? 1 : q.level,
      applyScope:
        q.level === "all" || (q.level === 0 && q.includeChildren)
          ? PathMarkApplyScope.MatchedAndSubdirectories
          : scope,
    };
  }

  // File-only discovery first filters out directories. In that case the include-descendants
  // flag cannot make a layer rule recursive. Use exact relative paths instead.
  const prefix = q.level === "all" ? "(?:[^/]+/)*" : "(?:[^/]+/){" + (Number(q.level) - 1) + "}";
  const text = literal(q.text);
  const needle = q.nameMode === "digits" ? "[0-9]" : text;
  const pattern = {
    any: "[^/]+",
    equals: text,
    starts: text + "[^/]*",
    ends: "[^/]*" + text,
    contains: "[^/]*" + needle + "[^/]*",
    digits: "[^/]*" + needle + "[^/]*",
    excludes: "[^/]*" + needle + "[^/]*",
  }[q.nameMode];
  // If there is a file extension it must be consumed outside the comparison.
  // The second branch covers extensionless files and names such as .gitignore.
  const ext = "\\.[^/.]+";
  const comparable =
    file && q.nameMode !== "any"
      ? "(?:" + pattern + ext + "|(?![^/]+" + ext + "\\z)" + pattern + ")"
      : pattern;
  const name = q.nameMode === "excludes" ? "(?!" + comparable + "\\z)[^/]+" : comparable;

  return {
    ...config,
    quick: q,
    matchMode: PathMatchMode.Regex,
    applyScope: scope,
    regex: "(?i)\\A" + prefix + name + "\\z",
  };
}

export function asQuickMatch(config: MarkConfig, type: PathMarkType): QuickMatch | undefined {
  if (config.quick) return config.quick;
  const any = (level: QuickMatch["level"]): QuickMatch => ({ level, nameMode: "any", text: "" });
  const only =
    (config.applyScope ?? PathMarkApplyScope.MatchedOnly) === PathMarkApplyScope.MatchedOnly;

  if (config.matchMode === PathMatchMode.Layer) {
    if (!only && config.layer === 0 && type !== PathMarkType.Resource)
      return { ...any(0), includeChildren: true };
    if (only && config.layer != null && config.layer >= 0 && config.layer <= 3)
      return any(config.layer);
    if (
      !only &&
      config.layer === 1 &&
      !(type === PathMarkType.Resource && config.fsTypeFilter === PathFilterFsType.File)
    )
      return any("all");
  }
  if (only && config.matchMode === PathMatchMode.Regex && config.regex) {
    return readGeneratedPattern(config, type, config.regex);
  }

  return undefined;
}

// Only offer simple controls for our own losslessly representable patterns.
// Do not guess which options a handwritten expression might have meant.
function readGeneratedPattern(
  config: MarkConfig,
  type: PathMarkType,
  regex: string,
): QuickMatch | undefined {
  const prefix = "(?i)\\A(?:[^/]+/)";

  if (!regex.startsWith(prefix) || !regex.endsWith("\\z")) return;
  const body = regex.slice(prefix.length, -2);
  const depth = /^(\*|\{([0-9]+)\})/.exec(body);

  if (!depth) return;
  const level = depth[1] === "*" ? "all" : Number(depth[2]) + 1;
  let part = body.slice(depth[0].length);
  const negative = part.startsWith("(?!");

  if (negative) part = part.slice(3, -"\\z)[^/]+".length);
  if (part.startsWith("(?:")) part = part.slice(3, part.indexOf("\\.[^/.]+|"));
  const left = part.startsWith("[^/]*");
  const right = part.endsWith("[^/]*");
  const token = part.slice(left ? 5 : 0, right ? -5 : undefined);
  const mode: QuickMatch["nameMode"] = negative
    ? "excludes"
    : part === "[^/]+"
      ? "any"
      : left && right
        ? token === "[0-9]"
          ? "digits"
          : "contains"
        : left
          ? "ends"
          : right
            ? "starts"
            : "equals";
  const candidate: QuickMatch = {
    level,
    nameMode: mode,
    text: mode === "any" || mode === "digits" ? "" : token.replace(/\\(.)/g, "$1"),
  };

  if (quickNeedsText(candidate) && !candidate.text.trim()) return;

  return applyQuickMatch(config, candidate, type).regex === regex ? candidate : undefined;
}
