import type { Folder } from "./model";

import { Drawer, DrawerBody, DrawerContent, DrawerFooter, DrawerHeader } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuCheck,
  LuChevronDown,
  LuChevronRight,
  LuFolder,
  LuFolderOpen,
  LuSearch,
} from "react-icons/lu";

import { folderName, segmentsOf } from "../../utils/markByExample";

import { relativeTo, samePath, shortLocation } from "./model";

import { Spinner } from "@/components/bakaui";
import { Button, Chip, Input } from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";
import { IwFsType } from "@/sdk/constants";

interface PickerProps {
  sources: Folder[];
  target: string;
  selected?: string;
  mapping?: string;
  onChoose: (path: string) => void;
  onCancel: () => void;
}

type Listing = Folder[] | "error";

function initialBranches(roots: Folder[], selected?: string) {
  const open = new Set<string>();

  function add(branch: Folder[]) {
    for (const folder of branch) {
      if (branch.length === 1 || (selected && relativeTo(folder.path, selected) !== undefined)) {
        open.add(folder.path);
        if (folder.children) add(folder.children);
      }
    }
  }
  add(roots);

  return open;
}

// Never recursively enumerate the server on open. Search expands the loaded
// tree in small batches, with an explicit "search deeper" step for large roots.
function useFolders(roots: Folder[], query: string, expanded: Set<string>) {
  const [loaded, setLoaded] = useState<Map<string, Listing>>(new Map());
  const [limit, setLimit] = useState(24);

  useEffect(() => setLimit(24), [query]);

  const { rows, needed } = useMemo(() => {
    const rows: { folder: Folder; depth: number; children?: Listing }[] = [];
    const needed: string[] = [];

    function visit(layer: Folder[], depth: number) {
      for (const folder of layer) {
        const children = folder.children ?? loaded.get(folder.path);

        if (!query || folder.path.toLowerCase().includes(query))
          rows.push({ folder, depth, children });
        if (query || expanded.has(folder.path)) {
          if (!children) needed.push(folder.path);
          else if (children !== "error") visit(children, depth + 1);
        }
      }
    }
    visit(roots, 0);

    return { rows, needed };
  }, [expanded, loaded, query, roots]);

  const remaining = query ? Math.max(0, limit - loaded.size) : needed.length;
  const loading = remaining > 0 && needed.length > 0;

  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        const batch = await Promise.all(
          needed.slice(0, Math.min(4, remaining)).map(async (root) => {
            try {
              const response = await BApi.file.getTopLevelFileSystemEntryNames(
                { root },
                { signal: controller.signal, showErrorToast: false },
              );

              if (response.code || !response.data) throw new Error();
              const folders = response.data
                .filter((entry) => {
                  const relative = relativeTo(root, entry.path);

                  return (
                    entry.isDirectory &&
                    relative &&
                    !relative.includes("/") &&
                    relative !== "." &&
                    relative !== ".."
                  );
                })
                .map(({ path }) => ({ path }));

              return [root, folders] as const;
            } catch {
              return [root, "error"] as const;
            }
          }),
        );

        if (!controller.signal.aborted) setLoaded((current) => new Map([...current, ...batch]));
      },
      query ? 180 : 0,
    );

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loading, needed, query, remaining]);

  return {
    rows,
    loading,
    more: !remaining && needed.length > 0,
    loadMore: () => setLimit(loaded.size + 24),
    failed: [...loaded.values()].some((result) => result === "error"),
    retry: () =>
      setLoaded((current) => new Map([...current].filter(([, data]) => data !== "error"))),
  };
}

export default function FolderPicker({
  sources,
  target,
  selected,
  mapping,
  onChoose,
  onCancel,
}: PickerProps) {
  const { t } = useTranslation();
  const source = mapping === undefined;
  const roots = useMemo(() => (source ? sources : [{ path: target }]), [source, sources, target]);
  const [focus, setFocus] = useState(selected);
  const [expanded, setExpanded] = useState(() => initialBranches(roots, selected));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const search = query.trim().toLowerCase();
  const tree = useFolders(roots, search, expanded);

  const toggle = (path: string) => {
    const next = new Set(expanded);

    if (!next.delete(path)) next.add(path);
    setExpanded(next);
  };
  const choose = async () => {
    if (!focus || busy) return;
    setBusy(true);
    try {
      const res = await BApi.file.getIwFsEntry({ path: focus }, { showErrorToast: false });

      if (res.code || !res.data || ![IwFsType.Directory, IwFsType.Drive].includes(res.data.type))
        throw new Error();
      onChoose(focus);
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <Drawer
      isOpen
      hideCloseButton={busy}
      isDismissable={!busy}
      isKeyboardDismissDisabled={busy}
      placement="right"
      size="lg"
      onClose={onCancel}
    >
      <DrawerContent className="bk-root bk-workspace bk-dialog" data-bk-density="standard" data-bk-host="" data-bk-theme="app">
        <DrawerHeader className="border-b border-divider pr-12 [overflow-wrap:anywhere]">
          {source
            ? t("pathMarkCopy.source.title")
            : t("pathMarkCopy.map.title", { folder: mapping })}
        </DrawerHeader>
        <DrawerBody className="min-h-0 gap-3 overflow-hidden py-4">
          <p className="rounded-lg bg-primary/10 p-3 text-sm text-primary-700 [overflow-wrap:anywhere]">
            {source
              ? t("pathMarkCopy.source.hint")
              : t("pathMarkCopy.map.hint", { target: folderName(target) })}
          </p>
          <Input
            isClearable
            aria-label={t<string>("pathMarkCopy.search")}
            placeholder={t<string>("pathMarkCopy.search")}
            startContent={<LuSearch aria-hidden />}
            value={query}
            onClear={() => setQuery("")}
            onValueChange={setQuery}
          />
          <div className="flex min-w-0 items-center gap-1 text-xs text-default-500">
            <LuFolderOpen aria-hidden className="shrink-0" />
            <span className="truncate" title={source ? undefined : target}>
              {source ? t("pathMarkCopy.source.catalog") : folderName(target)}
            </span>
            <span className="ml-auto shrink-0">
              {t(search ? "pathMarkCopy.searchHint" : "pathMarkCopy.selectHint")}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {tree.rows.map(({ folder, depth, children }) => {
              const { path, count } = folder;
              const chosen = !!focus && samePath(focus, path);
              const open = expanded.has(path);
              const canExpand = !search && (!Array.isArray(children) || children.length > 0);
              const Icon = open && canExpand ? LuFolderOpen : LuFolder;

              return (
                <div
                  key={path}
                  className={`flex min-w-0 items-center rounded-lg ${chosen ? "bg-primary/10" : "hover:bg-default-100"}`}
                  style={{ paddingInlineStart: search ? 0 : Math.min(depth, 9) * 17 }}
                >
                  {canExpand ? (
                    <Button
                      iconOnly
                      aria-expanded={open}
                      aria-label={t<string>(
                        open ? "pathMarkCopy.collapse" : "pathMarkCopy.expand",
                        { path },
                      )}
                      className="!w-6"
                      size="sm"
                      intent="ghost"
                      onPress={() => toggle(path)}
                    >
                      {open ? <LuChevronDown aria-hidden /> : <LuChevronRight aria-hidden />}
                    </Button>
                  ) : (
                    <span className="w-6 shrink-0" />
                  )}
                  <Button
                    aria-pressed={chosen}
                    className="!h-9 min-w-0 flex-1 !justify-start !px-2 aria-pressed:!text-[var(--bk-accent)]"
                    isDisabled={busy || (source && samePath(target, path))}
                    size="sm"
                    title={path}
                    intent="ghost"
                    onPress={() => {
                      setFocus(path);
                      setError(false);
                    }}
                  >
                    <Icon
                      aria-hidden
                      className={`shrink-0 text-base ${chosen ? "text-primary" : "text-warning-600"}`}
                    />
                    <span className="truncate">
                      {!search
                        ? folderName(path)
                        : source
                          ? segmentsOf(path).slice(-3).join(" / ")
                          : shortLocation(target, path)}
                    </span>
                    {count != null && (
                      <Chip className="shrink-0">
                        {t("pathMarkCopy.source.count", { count })}
                      </Chip>
                    )}
                    {chosen && (
                      <LuCheck aria-hidden className="ml-auto shrink-0 text-base text-primary" />
                    )}
                  </Button>
                </div>
              );
            })}
            {tree.loading && (
              <div className="flex justify-center p-3">
                <Spinner size="sm" />
              </div>
            )}
            {!tree.loading && !tree.rows.length && (
              <p className="p-3 text-sm text-default-500">{t("pathMarkCopy.notFound")}</p>
            )}
            {tree.more && (
              <Button className="!w-full" size="sm" intent="ghost" onPress={tree.loadMore}>
                {t("pathMarkCopy.more")}
              </Button>
            )}
            {tree.failed && (
              <div className="text-sm text-danger">
                {t("pathMarkCopy.folderError")}{" "}
                <Button size="sm" intent="ghost" onPress={tree.retry}>
                  {t("common.action.retry")}
                </Button>
              </div>
            )}
          </div>
        </DrawerBody>
        <DrawerFooter className="flex-wrap items-center gap-2 border-t border-divider">
          <div className="min-w-0 flex-1 basis-36 text-xs text-default-500 [overflow-wrap:anywhere]">
            {focus ? (
              <>
                {t("pathMarkCopy.picked")}
                <div className="mt-1 max-h-24 overflow-y-auto text-sm font-medium text-foreground">
                  {focus}
                </div>
              </>
            ) : (
              t("pathMarkCopy.selectFirst")
            )}
            {error && (
              <p className="mt-1 text-danger" role="alert">
                {t("pathMarkCopy.invalidFolder")}
              </p>
            )}
          </div>
          <Button isDisabled={busy} size="sm" intent="ghost" onPress={onCancel}>
            {t("common.action.cancel")}
          </Button>
          <Button
            intent="primary"
            isDisabled={
              !focus || (source ? samePath(target, focus) : relativeTo(target, focus) === undefined)
            }
            isLoading={busy}
            size="sm"
            onPress={choose}
          >
            {t("pathMarkCopy.useFolder")}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
