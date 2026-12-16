import type { DestroyableProps } from "@/components/bakaui/types";
import type {
  BakabaseAbstractionsModelsDomainPathMark as PathMark,
  BakabaseAbstractionsModelsDomainExtensionGroup as Group,
  BakabaseAbstractionsModelsDomainConstantsPathMarkAdditionalItem as AdditionalItems,
  BakabaseAbstractionsModelsViewPathMarkCopyResult as Review,
} from "@/sdk/Api";
import type { SavedSet, SourceRule } from "./model";

import { useState, useRef, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  LuArrowRight,
  LuChevronDown,
  LuFolder,
  LuFolderInput,
  LuFolderOpen,
  LuInfo,
  LuStar,
} from "react-icons/lu";

import { folderName } from "../../utils/markByExample";

import FolderPicker from "./FolderPicker";
import RuleSummary from "./RuleSummary";
import { SaveSet, SavedSets } from "./SavedSets";
import {
  copyItem,
  joinFolder,
  readSets,
  rulesAt,
  samePath,
  shortLocation,
  sourceFolders,
} from "./model";
import { currentLibrary, requestCopy, useCopyPreview } from "./useCopyPreview";

import { Button, Checkbox, Chip, Modal, Spinner, toast } from "@/components/bakaui";
import { FileSystemSelectorButton } from "@/components/FileSystemSelector";
import BApi from "@/sdk/BApi";
import { PathMarkType, PathMarkAdditionalItem } from "@/sdk/constants";

const typeInfo = {
  [PathMarkType.Resource]: ["common.label.resource", "success"],
  [PathMarkType.Property]: ["common.label.property", "primary"],
  [PathMarkType.MediaLibrary]: ["common.label.mediaLibrary", "secondary"],
} as const;

type Source =
  | { path: string; rules: SourceRule[] }
  | { set: SavedSet; rules: SourceRule[]; savedIn: string };
type Props = DestroyableProps & { targetPath: string; onChanged: () => void };
const columns =
  "grid min-w-0 grid-cols-1 items-center gap-2 px-2 py-3 text-[13px] [overflow-wrap:anywhere] sm:grid-cols-2 lg:grid-cols-[1.05fr_1.36fr_1.45fr_.62fr] lg:gap-3";
const empty: SourceRule[] = [];

export default function CopyMarksModal({ targetPath, onChanged, onDestroyed }: Props) {
  const { t } = useTranslation();
  const [target, setTarget] = useState(targetPath);
  const [source, setSource] = useState<Source>();
  const [catalog, setCatalog] = useState<PathMark[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [libraryKey, setLibraryKey] = useState<string>();
  const [groups, setGroups] = useState<Group[]>([]);
  const [setsUnavailable, setSetsUnavailable] = useState(false);
  const [sets, setSets] = useState<SavedSet[]>([]);
  const [showChildren, setShowChildren] = useState(false);
  const [skipped, setSkipped] = useState<Set<SourceRule>>(new Set());
  const [manual, setManual] = useState<Map<string, string>>(new Map());
  const [picker, setPicker] = useState<{ relative?: string; selected?: string }>();
  const [approved, setApproved] = useState<Review>();
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const src = source && "path" in source ? source.path : undefined;
  const using = source && "set" in source ? source.set : undefined;
  const rules = source?.rules ?? empty;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    setLoadFailed(false);
    const additionalItems = (PathMarkAdditionalItem.Property |
      PathMarkAdditionalItem.MediaLibrary) as AdditionalItems;

    BApi.pathMark
      .getAllPathMarks({ additionalItems }, { showErrorToast: false, signal })
      .then((res) => {
        if (signal.aborted) return;
        if (res.code || !res.data) throw new Error();
        setCatalog(res.data);
      })
      .catch(() => {
        if (!signal.aborted) setLoadFailed(true);
      });
    BApi.extensionGroup
      .getAllExtensionGroups({ signal, showErrorToast: false })
      .then((response) => {
        if (!signal.aborted && !response.code && response.data) setGroups(response.data);
      })
      .catch(() => {}); // Unavailable names are shown as IDs. Validation belongs to the copy API.
    setSetsUnavailable(false);
    currentLibrary(signal)
      .then((key) => {
        if (signal.aborted) return;
        if (!key) throw new Error();
        const next = readSets(key);

        setLibraryKey(key);
        setSets(next);
      })
      .catch(() => {
        if (!signal.aborted) setSetsUnavailable(true);
      });

    return () => controller.abort();
  }, [reload]);

  function changeSource(next?: Source) {
    setSource(next);
    setShowChildren(!!next && ("set" in next || next.rules.every((rule) => rule.relative)));
    setSkipped(new Set());
    setManual(new Map());
    setApproved(undefined);
  }

  const tree = useMemo(() => sourceFolders(catalog ?? []), [catalog]);
  const nested = rules.filter((rule) => !!rule.relative).length;
  const sameRoot = !!src && samePath(src, target);
  const rows = useMemo(
    () =>
      rules
        .filter((rule) => showChildren || !rule.relative)
        .map((rule) => {
          const mapping = manual.get(rule.relative);
          const path = mapping ?? joinFolder(target, rule.relative);
          const same = !!rule.sourcePath && samePath(rule.sourcePath, path);

          return { rule, path, same, manual: !!mapping, active: !skipped.has(rule) };
        }),
    [rules, showChildren, manual, skipped, target],
  );
  const selected = rows.filter((row) => row.active).map((row) => row.rule);
  const plan = useMemo(
    () => ({
      targetRoot: target,
      items: sameRoot
        ? []
        : rows.filter((row) => row.active && !row.same).map((row) => copyItem(row.rule, row.path)),
      savedIn: source && "savedIn" in source ? source.savedIn : undefined,
    }),
    [target, sameRoot, rows, source],
  );
  const { data, failed, refresh } = useCopyPreview(plan);
  let index = 0;
  const reviewed = rows.map((row) => {
    const status = !row.active
      ? "skipped"
      : sameRoot || row.same
        ? "same"
        : (data?.rows[index++]?.status ?? (failed ? "unverified" : "checking"));

    return { ...row, status };
  });
  const count = (status: string) => reviewed.filter((row) => row.status === status).length;
  const conflicts = count("conflict");
  const ready = count("ready") + conflicts;
  const missing = count("missing");
  const stale = count("changed") > 0;
  const invalid = count("invalid") > 0;
  const blocked = reviewed.some(
    (row) => !["ready", "conflict", "duplicate", "same", "skipped"].includes(row.status),
  );
  const canApply =
    !!data && !blocked && ready > 0 && (!conflicts || approved === data) && !sameRoot && !saving;
  const reset = () => {
    changeSource();
    setCatalog(undefined);
    setLibraryKey(undefined);
    setSets([]);
    setReload((v) => v + 1);
  };

  const apply = async () => {
    if (!data || !canApply || writing.current) return false;
    writing.current = true;
    setSaving(true);
    try {
      const result = await requestCopy(plan, data, conflicts > 0 && approved === data);

      if (!result || result.previewChanged || !result.createdCount) {
        toast.warning(t("pathMarkCopy.changed"));
        refresh();

        return false;
      }
      toast.success(
        t("pathMarkCopy.success", { count: result.createdCount, skipped: count("duplicate") }),
      );
      onChanged();

      return true;
    } catch {
      toast.danger(t("pathMarkCopy.applyError"));
      refresh();

      return false;
    } finally {
      setSaving(false);
      writing.current = false;
    }
  };
  const showSource = () => setPicker({ selected: src });
  const label = using?.name ?? src;
  const canSaveSet = !!src && selected.length > 1 && !invalid && !stale && !!data && !saving;

  function reviewMessage() {
    if (sameRoot) return t("pathMarkCopy.sameRoot");
    if (!selected.length) return t("pathMarkCopy.selectMarks");
    if (failed) return t("pathMarkCopy.previewFailed");
    if (stale) return t("pathMarkCopy.sourceChanged");
    if (invalid) return t("pathMarkCopy.invalid");
    if (missing) return t("pathMarkCopy.missing", { count: missing });
    if (plan.items.length && !data) return t("pathMarkCopy.status.checking");
    if (!ready) return t("pathMarkCopy.noChanges");

    return t("pathMarkCopy.summary", { count: ready, skipped: count("duplicate") });
  }

  return (
    <Modal
      defaultVisible
      keepOpenOnFalse
      classNames={{
        header: "border-b border-divider",
        body: "gap-4 py-5",
        footer: "flex-wrap items-center border-t border-divider [&>div:first-child]:min-w-0",
      }}
      footer={{
        actions: ["cancel", "ok"],
        cancelProps: { color: "default", children: t("common.action.cancel"), isDisabled: saving },
        okProps: { isDisabled: !canApply, children: t("pathMarkCopy.apply") },
        startContent: source ? (
          <div className="flex max-w-[min(100%,46rem)] flex-wrap items-center gap-2">
            {canSaveSet && libraryKey && (
              <SaveSet libraryKey={libraryKey} rules={selected} onChange={setSets} />
            )}
            {conflicts > 0 && data && (
              <Checkbox
                color="warning"
                isDisabled={saving}
                isSelected={approved === data}
                size="sm"
                onValueChange={(on) => setApproved(on ? data : undefined)}
              >
                {t("pathMarkCopy.conflict", { count: conflicts })}
              </Checkbox>
            )}
            <div
              className={`flex flex-wrap items-center gap-2 text-xs leading-5 ${failed || invalid || stale ? "text-danger" : missing || sameRoot ? "text-warning-700" : "text-default-600"}`}
              role="status"
            >
              {reviewMessage()}
              {(stale || failed) && (
                <Button size="sm" variant="flat" onPress={stale ? reset : refresh}>
                  {t(stale ? "pathMarkCopy.refresh" : "common.action.retry")}
                </Button>
              )}
            </div>
          </div>
        ) : undefined,
      }}
      hideCloseButton={saving}
      isDismissable={!saving}
      isKeyboardDismissDisabled={saving}
      size="6xl"
      title={t("pathMarkCopy.title")}
      onDestroyed={onDestroyed}
      onOk={apply}
    >
      <div className="flex flex-col items-stretch gap-3 sm:flex-row">
        <Button
          className="h-auto min-h-[72px] w-full min-w-0 justify-between whitespace-normal border border-divider bg-default-50 p-3 text-left sm:flex-1"
          isDisabled={!catalog || !tree.length || saving}
          title={label}
          variant="flat"
          onPress={showSource}
        >
          <span className="flex min-w-0 flex-col gap-1 text-xs text-default-500">
            {t(using ? "pathMarkCopy.sets" : "pathMarkCopy.source.label")}
            <span
              className={`flex items-center gap-2 text-sm font-medium [overflow-wrap:anywhere] ${label ? "text-foreground" : "text-primary"}`}
            >
              {using ? (
                <LuStar className="shrink-0 text-warning-600" />
              ) : (
                <LuFolderOpen className="shrink-0 text-warning-600" />
              )}
              {label || t("pathMarkCopy.source.title")}
            </span>
          </span>
          <LuChevronDown className="shrink-0" />
        </Button>
        <LuArrowRight
          aria-hidden
          className="hidden shrink-0 self-center text-xl text-default-500 sm:block"
        />
        <div className="min-h-[72px] min-w-0 rounded-xl border border-divider bg-default-50 p-3 sm:flex-1">
          <div className="text-xs text-default-500">{t("pathMarkCopy.target")}</div>
          <FileSystemSelectorButton
            key={target}
            wrapPath
            aria-label={t<string>("pathMarkCopy.changeTarget", { target })}
            className="mt-1 h-auto min-h-6 w-full min-w-0 justify-start px-0 text-sm font-medium text-foreground"
            endContent={<LuChevronDown className="ml-auto shrink-0" />}
            fileSystemSelectorProps={{
              startPath: target,
              defaultSelectedPath: target,
              targetType: "folder",
              capabilities: ["select", "enter-directory"],
              onSelected: (entry) => {
                if (!samePath(target, entry.path)) {
                  setTarget(entry.path);
                  setManual(new Map());
                  setApproved(undefined);
                }
              },
            }}
            isDisabled={saving}
            size="sm"
            startContent={<LuFolderOpen className="shrink-0 text-warning-600" />}
          />
        </div>
      </div>
      {libraryKey && (
        <SavedSets
          disabled={saving}
          libraryKey={libraryKey}
          sets={sets}
          using={using}
          onChange={setSets}
          onLoad={(set) => changeSource(set && { set, rules: set.rules, savedIn: libraryKey })}
        />
      )}
      {setsUnavailable && source && selected.length > 1 && (
        <p className="text-xs text-warning-700">{t("pathMarkCopy.setsError")}</p>
      )}
      {loadFailed && (
        <div className="text-sm text-danger" role="alert">
          {t("pathMarkCopy.catalogFailed")}{" "}
          <Button size="sm" variant="light" onPress={reset}>
            {t("common.action.retry")}
          </Button>
        </div>
      )}
      {!source ? (
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-divider px-4 py-8 text-center">
          {!catalog && !loadFailed ? (
            <Spinner size="sm" />
          ) : (
            <LuFolderInput className="text-4xl text-default-400" />
          )}
          <strong>{t("pathMarkCopy.ask")}</strong>
          <p className="text-sm text-default-500">
            {t(catalog && !tree.length ? "pathMarkCopy.noSource" : "pathMarkCopy.emptyHint")}
          </p>
          <Button
            color="primary"
            isDisabled={!tree.length}
            size="sm"
            variant="flat"
            onPress={showSource}
          >
            {t("pathMarkCopy.source.title")}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t("pathMarkCopy.pickMarks")}</h3>
            {!using && nested > 0 && (
              <Checkbox
                isDisabled={saving}
                isSelected={showChildren}
                size="sm"
                onValueChange={setShowChildren}
              >
                {t("pathMarkCopy.nested", { count: nested })}
              </Checkbox>
            )}
          </div>
          <div>
            <div className={columns + " hidden bg-default-50 text-xs text-default-500 lg:grid"}>
              {["location", "definition", "destination", "status"].map((name) => (
                <div key={name}>{t("pathMarkCopy.column." + name)}</div>
              ))}
            </div>
            {reviewed.map(({ rule, path, manual: isManual, status, active }, i) => {
              const [key, color] = typeInfo[rule.type];
              const position = using
                ? rule.relative
                  ? "./" + rule.relative
                  : t("pathMarkCopy.root")
                : joinFolder(folderName(src!), rule.relative);
              const map = !!rule.relative && active;
              const absent = status === "missing";
              const location = shortLocation(target, path);
              const warning = absent || status === "conflict";
              const error = status === "invalid" || status === "changed";
              const state =
                status === "ready" && rule.relative ? (isManual ? "manual" : "auto") : status;

              return (
                <div
                  key={i}
                  className={
                    columns +
                    " border-b border-divider " +
                    (warning ? "bg-warning/5" : active ? "" : "opacity-65")
                  }
                >
                  <Checkbox
                    classNames={{ label: "min-w-0 [overflow-wrap:anywhere]" }}
                    isDisabled={saving}
                    isSelected={active}
                    size="sm"
                    title={rule.sourcePath ?? position}
                    onValueChange={(checked) => {
                      const next = new Set(skipped);

                      if (checked) next.delete(rule);
                      else next.add(rule);
                      setSkipped(next);
                    }}
                  >
                    {position}
                  </Checkbox>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip color={color} size="sm" variant="flat">
                        {t(key)}
                      </Chip>
                      {rule.reference && <strong className="font-medium">{rule.reference}</strong>}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-default-600">
                      <RuleSummary groups={groups} path={path} rule={rule} />
                    </p>
                  </div>
                  <div className="min-w-0">
                    <div
                      className={`flex items-center gap-1.5 ${absent ? "text-warning-700" : ""}`}
                      title={path}
                    >
                      {!absent && <LuFolder className="shrink-0 text-warning-600" />}
                      {absent ? t("pathMarkCopy.notFoundAt", { path: location }) : location}
                    </div>
                    {map && (
                      <Button
                        className="mt-1 h-7 min-w-0 px-2 text-xs"
                        color="primary"
                        isDisabled={saving}
                        size="sm"
                        startContent={absent ? <LuFolderInput /> : undefined}
                        variant={absent ? "flat" : "light"}
                        onPress={() =>
                          setPicker({
                            relative: rule.relative,
                            selected: absent ? undefined : path,
                          })
                        }
                      >
                        {t(absent ? "pathMarkCopy.chooseFolder" : "pathMarkCopy.changeFolder")}
                      </Button>
                    )}
                  </div>
                  <Chip
                    color={
                      error
                        ? "danger"
                        : warning
                          ? "warning"
                          : state === "manual"
                            ? "primary"
                            : state === "auto" || status === "ready"
                              ? "success"
                              : "default"
                    }
                    size="sm"
                    variant="flat"
                  >
                    {t("pathMarkCopy.status." + state)}
                  </Chip>
                </div>
              );
            })}
          </div>
          <p className="flex items-start gap-2 text-xs leading-5 text-default-500">
            <LuInfo className="mt-1 shrink-0" />
            {t("pathMarkCopy.note")}
          </p>
        </>
      )}
      {picker && (
        <FolderPicker
          mapping={picker.relative}
          selected={picker.selected}
          sources={tree}
          target={target}
          onCancel={() => setPicker(undefined)}
          onChoose={(path) => {
            if (picker.relative) {
              setManual(new Map(manual).set(picker.relative, path));
            } else if (!src || !samePath(src, path)) {
              changeSource({ path, rules: rulesAt(catalog ?? [], path) });
            }
            setPicker(undefined);
          }}
        />
      )}
    </Modal>
  );
}
