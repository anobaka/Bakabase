import type { BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry as Entry } from "@/sdk/Api";
import type { PathMarkPreviewResult } from "../../hooks/usePreview";
import type { Example } from "./sample";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuCheck,
  LuChevronDown,
  LuChevronRight,
  LuFile,
  LuFolder,
  LuFolderOpen,
} from "react-icons/lu";

import { folderName } from "../../../../utils/markByExample";
import { markPathKey } from "../../../../utils/markPathKey";

import { makeExample } from "./sample";

import BApi from "@/sdk/BApi";
import { Button } from "@/components/bakaui";
import { IwFsType, PathMarkType } from "@/sdk/constants";

type Props = {
  root: string;
  expanded: Record<string, boolean>;
  onToggle: (key: string, open: boolean) => void;
  markType: PathMarkType;
  matches: PathMarkPreviewResult[];
  sample?: Example;
  onChoose?: (sample: Example) => void;
};

const pageSize = 40;

function useChildren(path: string) {
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();

    setError(false);
    BApi.file
      .getChildrenIwFsInfo({ root: path }, { signal: request.signal, showErrorToast: false })
      .then((reply) => {
        if (request.signal.aborted) return;
        if (reply.code || !reply.data) throw new Error();
        setEntries(reply.data.entries);
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true);
      });

    return () => request.abort();
  }, [path, attempt]);

  return { entries, error, retry: () => setAttempt((n) => n + 1) };
}

type TreeContext = Omit<Props, "matches"> & {
  results: Map<string, PathMarkPreviewResult>;
  // Value marks only apply to resources which have already been collected.
  resources?: Set<string>;
  inside: Map<string, number>;
  automatic: Set<string>;
};

function Branch({ path, depth, tree }: { path: string; depth: number; tree: TreeContext }) {
  const { t } = useTranslation();
  const { entries, error, retry } = useChildren(path);
  const [limit, setLimit] = useState(pageSize);
  const isFileRoot =
    depth === 0 && entries?.length === 1 && markPathKey(entries[0].path) === markPathKey(path);

  if (error)
    return (
      <div className="flex items-center gap-2 text-xs text-danger" role="alert">
        {t("pathMarkSample.unavailable", { name: folderName(path) })}
        <Button size="sm" variant="light" onPress={retry}>
          {t("common.action.retry")}
        </Button>
      </div>
    );
  if (!entries)
    return (
      <div className="px-2 py-1 text-xs text-default-500" role="status">
        {t("pathMarkSample.reading")}
      </div>
    );

  return (
    <>
      {!depth && <Row depth={0} directory={!isFileRoot} path={path} tree={tree} />}
      {!isFileRoot &&
        entries
          .slice(0, limit)
          .map((entry) => (
            <Row
              key={entry.path}
              depth={depth + 1}
              directory={entry.type === IwFsType.Directory || entry.type === IwFsType.Drive}
              path={entry.path}
              tree={tree}
            />
          ))}
      {!entries.length && (
        <div
          className="py-1 text-xs text-default-400"
          style={{ paddingInlineStart: Math.min(depth + 1, 7) * 14 }}
        >
          {t("pathMarkSample.empty")}
        </div>
      )}
      {entries.length > limit && (
        <Button
          className="w-full"
          size="sm"
          variant="light"
          onPress={() => setLimit(limit + pageSize)}
        >
          {t("pathMarkSample.more", { count: entries.length - limit })}
        </Button>
      )}
    </>
  );
}

function Row({
  path,
  directory,
  depth,
  tree,
}: {
  path: string;
  directory: boolean;
  depth: number;
  tree: TreeContext;
}) {
  const { t } = useTranslation();
  const key = markPathKey(path);
  const name = folderName(path);
  const open = tree.expanded[key] ?? tree.automatic.has(key);
  const inside = directory && !open ? tree.inside.get(key) : undefined;
  const FolderIcon = open || !depth ? LuFolderOpen : LuFolder;
  const Icon = directory ? FolderIcon : LuFile;
  const isResource = tree.markType === PathMarkType.Resource;
  const eligible = isResource || tree.resources?.has(key);
  const matched = eligible && tree.results.get(key);
  const selected = !!tree.sample && markPathKey(tree.sample.path) === key;
  const value =
    matched &&
    (isResource
      ? t("common.label.resource")
      : matched.propertyValue || t("pathMarkConfig.preview.noValue"));
  const tone = isResource
    ? "bg-success-50 text-success-700"
    : tree.markType === PathMarkType.Property
      ? "bg-primary-50 text-primary-700"
      : "bg-secondary-50 text-secondary-700";
  const label = (
    <>
      <Icon
        aria-hidden
        className={`shrink-0 text-sm ${matched ? "" : directory ? "text-warning-600" : "text-default-400"}`}
      />
      <span className="min-w-0 truncate">{name}</span>
      {!depth && (
        <span className="shrink-0 text-[11px] text-default-500">{t("pathMarkSample.root")}</span>
      )}
      {selected && (
        <span className="shrink-0 text-[11px] font-semibold text-primary">
          {t("pathMarkSample.example")}
        </span>
      )}
      {!!inside && (
        <span className="ml-auto shrink-0 rounded bg-default-100 px-1.5 py-0.5 text-[11px] text-default-500">
          {t("pathMarkSample.inside", { count: inside })}
        </span>
      )}
      {value && (
        <span
          className="ml-auto flex min-w-0 max-w-[42%] items-center gap-1 text-xs font-medium"
          title={value}
        >
          <LuCheck aria-hidden className="shrink-0" />
          <span className="truncate">{value}</span>
        </span>
      )}
    </>
  );
  const rowClasses = `flex h-7 min-w-0 flex-1 items-center justify-start gap-1.5 rounded-md px-1.5 text-xs ${matched ? tone : "text-default-600"} ${selected ? "ring-1 ring-inset ring-primary" : ""}`;

  return (
    <>
      <div
        className="flex min-w-0 items-center gap-0.5 py-px"
        style={{ paddingInlineStart: Math.min(depth, 7) * 14 }}
      >
        {depth > 0 &&
          (directory ? (
            <Button
              isIconOnly
              aria-expanded={open}
              aria-label={t(open ? "pathMarkSample.collapse" : "pathMarkSample.expand", { name })}
              className="h-6 w-6 min-w-6 shrink-0"
              size="sm"
              variant="light"
              onPress={() => tree.onToggle(key, !open)}
            >
              {open ? <LuChevronDown /> : <LuChevronRight />}
            </Button>
          ) : (
            <span className="w-6 shrink-0" />
          ))}
        {tree.onChoose ? (
          <Button
            aria-pressed={selected}
            className={rowClasses}
            isDisabled={!eligible}
            size="sm"
            title={path}
            variant="light"
            onPress={() => {
              const next = makeExample(tree.root, path, directory);

              if (next) tree.onChoose?.(next);
            }}
          >
            {label}
          </Button>
        ) : (
          <div className={rowClasses} title={path}>
            {label}
          </div>
        )}
      </div>
      {depth > 0 && directory && open && <Branch depth={depth} path={path} tree={tree} />}
    </>
  );
}

// Count unique matches beneath each branch, independently of which folders are open.
// Spend at most three extra directory requests, exclusively on the first two levels.
export function branchSummary(root: string, paths: Iterable<string>) {
  const base = markPathKey(root);
  const prefix = base.endsWith("/") ? base : base + "/";
  const inside = new Map<string, number>();
  const candidates = new Set<string>();

  for (const key of paths) {
    if (!key.startsWith(prefix)) continue;
    let depth = 0;

    for (let gap = key.indexOf("/", prefix.length); gap >= 0; gap = key.indexOf("/", gap + 1)) {
      const parent = key.slice(0, gap);

      inside.set(parent, (inside.get(parent) ?? 0) + 1);
      if (++depth <= 2) candidates.add(parent);
    }
  }
  const best = Array.from(candidates)
    .sort((a, b) => inside.get(b)! - inside.get(a)!)
    .slice(0, 3);

  return { inside, automatic: new Set(best) };
}

export default function PathTree({
  root,
  matches,
  markType,
  onChoose,
  sample,
  expanded,
  onToggle,
}: Props) {
  const { t } = useTranslation();
  const needsResources = markType !== PathMarkType.Resource;
  const [resources, setResources] = useState<Set<string>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const results = useMemo(
    () => new Map(matches.map((match) => [markPathKey(match.path), match])),
    [matches],
  );
  const summary = useMemo(
    () => branchSummary(root, needsResources ? [] : results.keys()),
    [root, needsResources, results],
  );

  useEffect(() => {
    if (!needsResources) return;
    const request = new AbortController();

    setError(false);
    BApi.resource
      .searchResourcePaths({ keyword: root }, { signal: request.signal, showErrorToast: false })
      .then((reply) => {
        if (request.signal.aborted) return;
        if (reply.code || !reply.data) throw new Error();
        const base = markPathKey(root);
        const prefix = base.endsWith("/") ? base : base + "/";

        setResources(
          new Set(
            reply.data
              .map((item) => markPathKey(item.path))
              .filter((key) => key === base || key.startsWith(prefix)),
          ),
        );
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true);
      });

    return () => request.abort();
  }, [needsResources, root, attempt]);

  return (
    <div>
      {needsResources &&
        (error ? (
          <div className="flex items-center gap-2 text-xs text-danger" role="alert">
            {t("pathMarkSample.resourceError")}
            <Button size="sm" variant="light" onPress={() => setAttempt((n) => n + 1)}>
              {t("common.action.retry")}
            </Button>
          </div>
        ) : (
          <p className="mb-1 text-xs leading-5 text-default-500">
            {t(
              !resources
                ? "pathMarkSample.reading"
                : !resources.size
                  ? "pathMarkSample.noResources"
                  : "pathMarkSample.knownOnly",
            )}
          </p>
        ))}
      <div className="max-h-[38vh] overflow-auto pr-1">
        <Branch
          depth={0}
          path={root}
          tree={{
            root,
            markType,
            onChoose,
            sample,
            results,
            resources,
            ...summary,
            expanded,
            onToggle,
          }}
        />
      </div>
    </div>
  );
}
