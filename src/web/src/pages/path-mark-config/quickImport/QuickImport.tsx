"use client";

import type { MarkConfig } from "../components/MarkConfigModal/types";
import type { ImportSample, SampleMediaCategory } from "./sampleRule";

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AiOutlineArrowRight,
  AiOutlineFile,
  AiOutlineFolderOpen,
  AiOutlinePlus,
  AiOutlineSetting,
} from "react-icons/ai";
import { LuEye, LuFolderInput, LuMousePointerClick } from "react-icons/lu";

import { layerBetween, segmentsOf } from "../utils/markByExample";
import { buildConfigJson } from "../components/MarkConfigModal/utils";
import { usePreview } from "../components/MarkConfigModal/hooks/usePreview";

import { fullPathMarkEditor, positiveId, quickImportPath } from "./routes";
import { sampleExtension, sampleMediaCategory, sampleRule } from "./sampleRule";
import QuickImportResult from "./QuickImportResult";

import { Card, CardBody, Select, Spinner } from "@/components/bakaui";
import { Button, Input } from "@/components/bakaui-next/base";
import { FileExplorer } from "@/components/FileExplorer";
import { FileSystemSelectorButton } from "@/components/FileSystemSelector";
import { HelpCenterButton } from "@/components/HelpCenter";
import { useConfiguredMediaLibraryChoices } from "@/features/management/mediaLibraryChoiceOrder";
import BApi from "@/sdk/BApi";
import { useResourceOptionsStore } from "@/stores/options";
import { PathFilterFsType, PathMarkType } from "@/sdk/constants";
import "./quickImport.css";

const k = (key: string) => `quickImport.${key}`;

const LIBRARY_COLORS = ["#a855f7", "#38bdf8", "#10b981", "#f59e0b", "#ec4899"];

function previewLabel(root: string, path: string) {
  const depth = layerBetween(root, path);

  return depth ? segmentsOf(path).slice(-depth).join(" / ") : path;
}

function RulePreview({
  root,
  config,
  mediaCategory,
  libraryId,
  libraryValid,
  onSaving,
}: {
  root: string;
  config: MarkConfig;
  mediaCategory?: SampleMediaCategory;
  libraryId?: number;
  libraryValid: boolean;
  onSaving: (saving: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { results, error, matchedPathCount, loading } = usePreview(
    root,
    PathMarkType.Resource,
    config,
  );
  const syncImmediately = useResourceOptionsStore(
    (state) => state.data.synchronizationOptions?.syncMarksImmediately,
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const savingRef = useRef(false);

  const save = async (sync: boolean) => {
    if (savingRef.current || !matchedPathCount || !libraryValid) return;
    savingRef.current = true;
    setSaving(true);
    onSaving(true);
    setSaveError("");
    try {
      const response = await BApi.pathMark.ensureQuickImport(
        {
          resourceConfigJson: buildConfigJson(config, PathMarkType.Resource),
          mediaLibraryId: libraryId,
        },
        { path: root },
      );

      if (response.code) throw new Error(response.message || t(k("saveFailed")));
      const markId = response.data?.marks?.find((mark) => mark.type === PathMarkType.Resource)?.id;
      const libraryMarkId = response.data?.marks?.find(
        (mark) => mark.type === PathMarkType.MediaLibrary,
      )?.id;

      if (!markId || (libraryId && !libraryMarkId)) throw new Error(t(k("saveFailed")));
      // Keep the receipt even when queueing fails. Retry acts on these same ordinary marks.
      let queueFailed = false;

      if (sync) {
        try {
          const queued = await BApi.pathMark.startPathMarkSync(
            libraryMarkId ? [markId, libraryMarkId] : [markId],
          );

          queueFailed = !!queued.code;
        } catch {
          queueFailed = true;
        }
      }
      navigate(quickImportPath({ markId, libraryMarkId }), {
        replace: true,
        state: {
          queueFailed,
          libraryId,
          snapshot: {
            markId,
            matched: response.data?.matchedPathCount,
            collected: response.data?.alreadyCollectedCount,
          },
        },
      });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t(k("saveFailed")));
    } finally {
      savingRef.current = false;
      setSaving(false);
      onSaving(false);
    }
  };

  const folder = config.fsTypeFilter === PathFilterFsType.Directory;
  const ruleText = folder
    ? "folders"
    : config.extensions?.length === 1
      ? "extension"
      : config.extensions?.length
        ? mediaCategory === "image"
          ? "images"
          : mediaCategory === "audio"
            ? "audio"
            : mediaCategory === "archive"
              ? "archives"
              : "videos"
        : "files";

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <h3 className="bk-quick-title">
        <LuEye aria-hidden />
        {t(k("preview"))}
      </h3>
      <p className="text-sm bk-quick-help">
        {t(k(ruleText), { layer: config.layer, extension: config.extensions?.[0] })}
      </p>
      {loading || (matchedPathCount == null && !error) ? (
        <Spinner size="sm" />
      ) : error ? (
        <p className="text-sm bk-quick-error" role="alert">
          {t(error)}
        </p>
      ) : (
        <div aria-live="polite" className="flex flex-col gap-2">
          <strong className="bk-quick-count text-sm">
            {t(k("previewCount"), { count: matchedPathCount })}
          </strong>
          {results.map((result) => (
            <div
              key={result.path}
              className="bk-quick-match flex min-w-0 items-center gap-2 px-3 py-2 text-sm"
            >
              {folder ? (
                <AiOutlineFolderOpen className="shrink-0" />
              ) : (
                <AiOutlineFile className="shrink-0" />
              )}
              <span className="break-all" title={result.path}>
                {previewLabel(root, result.path)}
              </span>
            </div>
          ))}
          {matchedPathCount === 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm bk-quick-help">{t(k("noMatches"))}</p>
              <Button size="sm" onPress={() => navigate(fullPathMarkEditor(root))}>
                {t(k("adjust"))}
              </Button>
            </div>
          )}
          {(matchedPathCount ?? 0) > results.length && (
            <p className="text-xs bk-quick-help">
              {t(k("sampleCount"), { count: results.length })}
            </p>
          )}
        </div>
      )}
      {saveError && (
        <p className="text-sm bk-quick-error" role="alert">
          {saveError}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
        <Button
          intent="primary"
          isDisabled={!matchedPathCount || !libraryValid || saving}
          isLoading={saving}
          onPress={() => void save(true)}
        >
          {t(k("saveSync"))}
        </Button>
        {!syncImmediately && (
          <Button
            intent="ghost"
            isDisabled={!matchedPathCount || !libraryValid || saving}
            onPress={() => void save(false)}
          >
            {t(k("saveOnly"))}
          </Button>
        )}
      </div>
    </div>
  );
}

type Library = { id: number; name: string };

export default function QuickImport({ params }: { params: URLSearchParams }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [root, setRoot] = useState(params.get("path") || "");
  const initialLibraryId = positiveId(params.get("libraryId"));
  const markId = positiveId(params.get("markId"));
  const [libraryId, setLibraryId] = useState(initialLibraryId);
  const [sample, setSample] = useState<ImportSample>();
  const [includeSameMediaType, setIncludeSameMediaType] = useState(true);
  const [savingRules, setSavingRules] = useState(false);
  const [libraries, setLibraries] = useState<Library[]>();
  const [librariesError, setLibrariesError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  // Inline library creation so first-time users never hit a dead end when zero libraries exist.
  const [creatingLibrary, setCreatingLibrary] = useState(false);
  const [newLibraryName, setNewLibraryName] = useState("");
  const [newLibraryColor, setNewLibraryColor] = useState(LIBRARY_COLORS[0]);
  const [submittingLibrary, setSubmittingLibrary] = useState(false);
  const [createLibraryError, setCreateLibraryError] = useState("");

  const ordered = useConfiguredMediaLibraryChoices(
    libraries ?? [],
    (library) => String(library.id),
    {
      local: true,
    },
  );

  useEffect(() => {
    if (markId) return;
    let active = true;

    setLibrariesError(false);
    BApi.mediaLibraryV2
      .getAllMediaLibraryV2()
      .then((response) => {
        if (response.code) throw new Error(response.message);
        if (active) setLibraries(response.data ?? []);
      })
      .catch(() => {
        if (active) setLibrariesError(true);
      });

    return () => {
      active = false;
    };
  }, [loadAttempt, markId]);

  if (markId)
    return (
      <QuickImportResult libraryMarkId={positiveId(params.get("libraryMarkId"))} markId={markId} />
    );

  const detectedMediaCategory = sampleMediaCategory(sample);
  const detectedExt = sampleExtension(sample);
  const config = sample && sampleRule(root, sample, includeSameMediaType);
  const libraryValid = !libraryId || !!libraries?.some((library) => library.id === libraryId);

  const handleCreateInlineLibrary = async () => {
    const trimmed = newLibraryName.trim();

    if (!trimmed || submittingLibrary) return;
    setSubmittingLibrary(true);
    setCreateLibraryError("");
    try {
      const previousIds = new Set((libraries ?? []).map((item) => item.id));
      const created = await BApi.mediaLibraryV2.addMediaLibraryV2(
        { name: trimmed, paths: [], color: newLibraryColor },
        { showErrorToast: false },
      );

      if (created.code) throw new Error(created.message || t(k("createLibraryFailed")));
      const refreshed = await BApi.mediaLibraryV2.getAllMediaLibraryV2({ showErrorToast: false });

      if (refreshed.code) throw new Error(refreshed.message || t(k("createLibraryFailed")));
      const nextLibraries = refreshed.data ?? [];

      setLibraries(nextLibraries);
      const added =
        nextLibraries.find((item) => !previousIds.has(item.id)) ??
        [...nextLibraries].reverse().find((item) => item.name === trimmed);

      if (added?.id) {
        setLibraryId(added.id);
      }
      setNewLibraryName("");
      setCreatingLibrary(false);
    } catch (cause) {
      setCreateLibraryError(cause instanceof Error ? cause.message : t(k("createLibraryFailed")));
    } finally {
      setSubmittingLibrary(false);
    }
  };

  return (
    <div className="bk-quick-import mx-auto flex w-full max-w-6xl flex-col gap-4 overflow-y-auto p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="bk-quick-heading">{t(k("title"))}</h2>
          <p className="mt-1 text-sm bk-quick-help">{t(k("intro"))}</p>
        </div>
        <Button
          isDisabled={savingRules}
          size="sm"
          onPress={() => navigate(fullPathMarkEditor(root))}
        >
          <AiOutlineSetting aria-hidden />
          {t(k("fullEditor"))}
        </Button>
      </div>
      <Card className="bk-quick-panel" shadow="none">
        <CardBody className="flex flex-col gap-3 p-4">
          <h3 className="bk-quick-title">
            <LuFolderInput aria-hidden />
            {t(k("root"))}
          </h3>
          <FileSystemSelectorButton
            wrapPath
            className="bk-quick-folder max-w-full self-start"
            fileSystemSelectorProps={{
              targetType: "folder",
              startPath: root || undefined,
              defaultSelectedPath: root || undefined,
              onSelected: (entry) => {
                setRoot(entry.path);
                setSample(undefined);
                setIncludeSameMediaType(true);
              },
            }}
            isDisabled={savingRules}
            variant="flat"
          />
        </CardBody>
      </Card>
      {root && (
        <div className="bk-quick-columns grid grid-cols-1 gap-4">
          <Card className="bk-quick-panel" shadow="none">
            <CardBody className="min-w-0 gap-3 p-4">
              <div className="flex items-center gap-2">
                <h3 className="bk-quick-title">
                  <LuMousePointerClick aria-hidden />
                  {t(k("sample"))}
                </h3>
                <HelpCenterButton concept="unit" topic="localResourceHelp" />
              </div>
              <p className="text-sm bk-quick-help">{t(k("sampleHint"))}</p>
              <div
                aria-busy={savingRules}
                className={savingRules ? "min-h-36 pointer-events-none opacity-70" : "min-h-36"}
              >
                <FileExplorer
                  key={root}
                  expandable
                  appearance="compact"
                  canNavigateToPath={(path) =>
                    !!path && !!sampleRule(root, { path, directory: true })
                  }
                  capabilities={["select"]}
                  keyboard={false}
                  maxContentHeight={300}
                  rootPath={root}
                  selectable="single"
                  watchChanges={false}
                  onSelected={(entries) => {
                    if (savingRules) return;
                    const entry = entries[0];

                    setSample(
                      entry ? { path: entry.path, directory: entry.isDirectoryOrDrive } : undefined,
                    );
                    setIncludeSameMediaType(true);
                  }}
                />
              </div>

              {detectedMediaCategory != null && detectedExt && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] px-3 py-2 text-xs">
                  <span className="text-default-600">{t(k("fileScopeLabel"))}</span>
                  <div className="flex flex-wrap gap-1.5" role="group">
                    <Button
                      aria-pressed={includeSameMediaType}
                      intent={includeSameMediaType ? "primary" : "secondary"}
                      isDisabled={savingRules}
                      size="sm"
                      onPress={() => setIncludeSameMediaType(true)}
                    >
                      {t(k("fileScopeSameType"))}
                    </Button>
                    <Button
                      aria-pressed={!includeSameMediaType}
                      intent={!includeSameMediaType ? "primary" : "secondary"}
                      isDisabled={savingRules}
                      size="sm"
                      onPress={() => setIncludeSameMediaType(false)}
                    >
                      {t(k("fileScopeExactExt"), { extension: detectedExt })}
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[180px] flex-1">
                  <Select
                    classNames={{
                      trigger: "bk-quick-library",
                      label: "bk-quick-library-label",
                      value: "bk-quick-library-value",
                    }}
                    dataSource={[
                      { value: "none", label: t(k("unfiled")) },
                      ...ordered.choices.map((library) => ({
                        value: String(library.id),
                        label: library.name,
                      })),
                    ]}
                    isDisabled={savingRules}
                    label={t(k("library"))}
                    selectedKeys={[libraryId ? String(libraryId) : "none"]}
                    size="sm"
                    onSelectionChange={(keys) =>
                      setLibraryId(positiveId(String(Array.from(keys)[0] ?? "")))
                    }
                  />
                </div>
                <Button
                  isDisabled={savingRules}
                  size="sm"
                  startContent={<AiOutlinePlus />}
                  onPress={() => {
                    setCreateLibraryError("");
                    setCreatingLibrary((prev) => !prev);
                  }}
                >
                  {t(k(creatingLibrary ? "cancelCreateLibrary" : "createLibrary"))}
                </Button>
              </div>

              {creatingLibrary && (
                <div className="flex flex-col gap-2.5 rounded-[var(--bk-radius-sm)] border border-[var(--bk-line)] bg-[var(--bk-raised)] p-3">
                  <p className="text-xs text-default-500">{t(k("createLibraryHint"))}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={t<string>(k("newLibraryName"))}
                      className="min-w-[160px] flex-1"
                      placeholder={t<string>(k("newLibraryPlaceholder"))}
                      value={newLibraryName}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleCreateInlineLibrary();
                        }
                      }}
                      onValueChange={setNewLibraryName}
                    />
                    <div aria-label={t<string>(k("newLibraryColor"))} className="flex gap-1.5">
                      {LIBRARY_COLORS.map((color) => (
                        <button
                          key={color}
                          aria-label={color}
                          aria-pressed={newLibraryColor === color}
                          className={`h-5 w-5 rounded-full border-2 transition-transform ${
                            newLibraryColor === color
                              ? "scale-110 border-[var(--bk-ink)]"
                              : "border-transparent"
                          }`}
                          style={{ backgroundColor: color }}
                          type="button"
                          onClick={() => setNewLibraryColor(color)}
                        />
                      ))}
                    </div>
                    <Button
                      intent="primary"
                      isDisabled={!newLibraryName.trim() || submittingLibrary}
                      isLoading={submittingLibrary}
                      size="sm"
                      onPress={() => void handleCreateInlineLibrary()}
                    >
                      {t(k("createAndSelect"))}
                    </Button>
                  </div>
                  {createLibraryError && (
                    <p className="text-xs bk-quick-error" role="alert">
                      {createLibraryError}
                    </p>
                  )}
                </div>
              )}

              {!!libraryId && (
                <p className="text-xs bk-quick-help">
                  {t(k(config?.extensions?.length ? "libraryScopeFiles" : "libraryScope"))}
                </p>
              )}
              {((libraries && !libraryValid) || librariesError) && (
                <div className="flex items-center gap-2 text-sm bk-quick-warning">
                  {t(k("checkLibrary"))}
                  <Button intent="ghost" size="sm" onPress={() => setLoadAttempt((n) => n + 1)}>
                    {t("common.action.retry")}
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>
          <Card className="bk-quick-panel" shadow="none">
            <CardBody className="gap-3 p-4">
              {config ? (
                <RulePreview
                  key={JSON.stringify([root, config])}
                  config={config}
                  libraryId={libraryId}
                  libraryValid={libraryValid}
                  mediaCategory={detectedMediaCategory}
                  root={root}
                  onSaving={setSavingRules}
                />
              ) : (
                <>
                  <h3 className="bk-quick-title">
                    <LuEye aria-hidden />
                    {t(k("preview"))}
                  </h3>
                  <p className="text-sm bk-quick-help">{t(k("pickBeforePreview"))}</p>
                </>
              )}
            </CardBody>
          </Card>
        </div>
      )}
      <div>
        <Button
          intent="ghost"
          isDisabled={savingRules}
          size="sm"
          onPress={() => navigate("/resource")}
        >
          {t(k("allResources"))}
          <AiOutlineArrowRight aria-hidden />
        </Button>
      </div>
    </div>
  );
}
