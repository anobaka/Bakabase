"use client";

import "@/pages/toolPages.css";
import type {
  CollectionMemoCoverageResize,
  CollectionMemoRange,
  CollectionMemoRangeInput,
  CollectionMemoSettings,
  CollectionMemoTarget,
} from "./helpers";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlinePlus, AiOutlineReload, AiOutlineSetting } from "react-icons/ai";

import RangeEditor from "./components/RangeEditor";
import SettingsEditor from "./components/SettingsEditor";
import TargetEditor from "./components/TargetEditor";
import MemoTargetCard, { type MemoActions } from "./components/MemoTargetCard";
import { getTimelineDomain, getTimestampTicks, requireSuccess } from "./helpers";

import { PageHeader } from "@/components/bakaui-next/workspace";
import BApi from "@/sdk/BApi";
import {
  ownerClient,
  sourceKey,
  type ManagementSource,
  type RequestInput,
} from "@/features/management/api";
import { canReadSourceMetadata } from "@/features/management/metadata";
import { useCatalogDeviceScope } from "@/features/management/catalogDeviceScope";
import { CatalogSourceStatus, catalogItemKey } from "@/features/management/ownedCatalog";
import { useManagedSummaries } from "@/features/management/useManagedSummaries";
import HelpCenterButton from "@/components/HelpCenter/HelpCenterButton";
import { Modal, Spinner, toast } from "@/components/bakaui";
import { Button, Input } from "@/components/bakaui-next/base";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";

type TimelineSettings = { startAt?: string; reverse: boolean };
const normalizeTarget = (target: CollectionMemoTarget): CollectionMemoTarget => ({
  ...target,
  ranges: target.ranges.map((range) => ({ ...range, startAt: range.startAt ?? null })),
});

export default function CollectionMemoPage() {
  const { t, i18n } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const summaries = useManagedSummaries<CollectionMemoTarget>("collectionMemoSummaries");
  const scope = useCatalogDeviceScope(summaries.sources);
  const localOwner = summaries.sources.find((source) => source.isLocal);
  const currentGroups = useRef(summaries.groups);

  const [targets, setTargets] = useState<CollectionMemoTarget[]>([]);
  const [settings, setSettings] = useState<CollectionMemoSettings>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [timelineSavingCount, setTimelineSavingCount] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [now, setNow] = useState(Date.now);
  const requestSequence = useRef(0);
  const locale =
    i18n.language === "cn" ? "zh-CN" : i18n.language === "en" ? "en-US" : i18n.language;
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }),
    [locale],
  );
  const formatDate = (value: number | string) => dateFormatter.format(new Date(value));

  const load = useCallback(async () => {
    const request = ++requestSequence.current;

    setLoading(true);
    setLoadError(false);
    try {
      const [targetsResponse, settingsResponse] = await Promise.all([
        BApi.collectionMemo.getCollectionMemoTargets({ showErrorToast: false }),
        BApi.collectionMemo.getCollectionMemoSettings({ showErrorToast: false }),
      ]);
      const response = requireSuccess(targetsResponse);
      const nextSettings = requireSuccess(settingsResponse).data;

      if (
        !nextSettings ||
        typeof nextSettings.startAt !== "string" ||
        getTimestampTicks(nextSettings.startAt) === undefined ||
        typeof nextSettings.reverse !== "boolean"
      )
        throw new Error("Invalid collection memo settings.");

      if (request !== requestSequence.current) return;

      setTargets(((response.data ?? []) as CollectionMemoTarget[]).map(normalizeTarget));
      setSettings({ startAt: nextSettings.startAt, reverse: nextSettings.reverse });
      setNow(Date.now());
    } catch {
      if (request === requestSequence.current) setLoadError(true);
    } finally {
      if (request === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (scope.canCreateLocally) void load();

    return () => {
      ++requestSequence.current;
    };
  }, [load, scope.canCreateLocally]);

  useEffect(() => {
    currentGroups.current = summaries.groups;

    return () => {
      currentGroups.current = [];
    };
  }, [summaries.groups]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);

    return () => window.clearInterval(timer);
  }, []);

  const saveTimelineChange = async (save: () => Promise<unknown>) => {
    setTimelineSavingCount((count) => count + 1);
    try {
      await save();
      await load();
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === 409) {
        await load();
      }
      throw error;
    } finally {
      setTimelineSavingCount((count) => count - 1);
    }
  };

  const fillGap = (targetId: number, range: { startAt: string; endAt: string }) =>
    saveTimelineChange(async () => {
      requireSuccess(
        await BApi.collectionMemo.fillCollectionMemoGap(targetId, range, {
          showErrorToast: false,
        }),
      );
    });

  const resizeCoverage = (targetId: number, resize: CollectionMemoCoverageResize) =>
    saveTimelineChange(async () => {
      requireSuccess(
        await BApi.collectionMemo.resizeCollectionMemoRangeCoverage(
          targetId,
          {
            ...resize,
            ranges: resize.ranges.map((range) => ({
              ...range,
              startAt: range.startAt ?? undefined,
              url: range.url ?? undefined,
              note: range.note ?? undefined,
            })),
          },
          {
            showErrorToast: false,
          },
        ),
      );
    });

  const updateRemote = async (
    owner: ManagementSource,
    operation: "renameMemoTarget" | "addMemoRange" | "editMemoRange",
    input: RequestInput,
  ) => {
    // A dialog can stay open across a disconnect, revocation, or library replacement.
    const current = currentGroups.current.find(
      (group) => sourceKey(group.owner) === sourceKey(owner),
    );

    if (!current?.canEdit || !current.owner.available || current.owner.metadata?.sync.isOffline)
      throw new Error(t<string>("collectionMemo.error.save"));

    try {
      requireSuccess(await ownerClient(current.owner)(operation, input));
      toast.success(
        t<string>("managedSummary.savedOnSource", { device: owner.name || owner.serverId }),
      );
    } finally {
      summaries.refresh();
    }
  };

  const editTarget = (target?: CollectionMemoTarget, owner?: ManagementSource) => {
    createPortal(TargetEditor, {
      target,
      ownerName: owner && (owner.name || owner.serverId),
      onSave: async (name: string) => {
        if (owner) {
          if (!target) throw new Error(t<string>("collectionMemo.error.save"));
          await updateRemote(owner, "renameMemoTarget", {
            id: target.id,
            body: { expectedName: target.name, name },
          });

          return;
        }
        requireSuccess(
          target
            ? await BApi.collectionMemo.updateCollectionMemoTarget(
                target.id,
                { name },
                { showErrorToast: false },
              )
            : await BApi.collectionMemo.createCollectionMemoTarget(
                { name },
                { showErrorToast: false },
              ),
        );
        await load();
      },
    });
  };

  const editRange = (
    target: CollectionMemoTarget,
    range?: CollectionMemoRange,
    owner?: ManagementSource,
    timelineSettings?: TimelineSettings,
  ) => {
    const globalStartAt = owner ? timelineSettings?.startAt : settings?.startAt;

    if (!globalStartAt) return;
    createPortal(RangeEditor, {
      range,
      ownerName: owner && (owner.name || owner.serverId),
      targetName: target.name,
      globalStartAt,
      onSave: async (value: CollectionMemoRangeInput) => {
        if (owner) {
          const body = {
            expectedName: target.name,
            ...value,
            ...(value.startAt === null || range?.startAt === null
              ? { expectedGlobalStartAt: globalStartAt }
              : {}),
          };

          if (range) {
            await updateRemote(owner, "editMemoRange", {
              id: target.id,
              body: {
                ...body,
                rangeId: range.id,
                expectedRange: {
                  startAt: range.startAt,
                  endAt: range.endAt,
                  url: range.url ?? null,
                  note: range.note ?? null,
                },
              },
            });
          } else {
            await updateRemote(owner, "addMemoRange", { id: target.id, body });
          }

          return;
        }
        const input = { ...value, startAt: value.startAt ?? undefined };

        requireSuccess(
          range
            ? await BApi.collectionMemo.updateCollectionMemoRange(target.id, range.id, input, {
                showErrorToast: false,
              })
            : await BApi.collectionMemo.createCollectionMemoRange(target.id, input, {
                showErrorToast: false,
              }),
        );
        await load();
      },
    });
  };

  const editSettings = () => {
    if (!settings) return;
    const inheritedEndTimes = targets
      .flatMap((target) => target.ranges)
      .filter((range) => range.startAt === null)
      .map((range) => range.endAt)
      .sort((a, b) => {
        const first = getTimestampTicks(a);
        const second = getTimestampTicks(b);

        return first === undefined || second === undefined
          ? 0
          : first < second
            ? -1
            : first > second
              ? 1
              : 0;
      });

    createPortal(SettingsEditor, {
      settings,
      latestInheritedEndAt: inheritedEndTimes[0],
      onSave: async (value: CollectionMemoSettings) => {
        requireSuccess(
          await BApi.collectionMemo.updateCollectionMemoSettings(value, { showErrorToast: false }),
        );
        await load();
      },
    });
  };

  const remove = (target: CollectionMemoTarget, range?: CollectionMemoRange) => {
    createPortal(Modal, {
      defaultVisible: true,
      title: t<string>(
        range ? "collectionMemo.action.deleteRange" : "collectionMemo.action.deleteTarget",
      ),
      children: t<string>(
        range ? "collectionMemo.confirm.deleteRange" : "collectionMemo.confirm.deleteTarget",
        { name: target.name },
      ),
      footer: {
        actions: ["ok", "cancel"],
        okProps: { children: t<string>("common.action.delete"), color: "danger" },
        cancelProps: { children: t<string>("common.action.cancel") },
      },
      onOk: async () => {
        requireSuccess(
          range
            ? await BApi.collectionMemo.deleteCollectionMemoRange(target.id, range.id, {
                showErrorToast: false,
              })
            : await BApi.collectionMemo.deleteCollectionMemoTarget(target.id, {
                showErrorToast: false,
              }),
        );
        await load();
      },
    });
  };

  const localActions: MemoActions = {
    addRange: editRange,
    editTarget,
    editRange,
    remove,
    fillGap,
    resizeCoverage,
  };
  const remoteActions = (
    owner: ManagementSource,
    timelineSettings?: TimelineSettings,
  ): MemoActions => ({
    editTarget: (target) => editTarget(target, owner),
    ...(timelineSettings?.startAt
      ? {
          addRange: (target: CollectionMemoTarget) =>
            editRange(target, undefined, owner, timelineSettings),
          editRange: (target: CollectionMemoTarget, range: CollectionMemoRange) =>
            editRange(target, range, owner, timelineSettings),
        }
      : {}),
  });

  const groups = [
    { owner: localOwner, data: targets, settings, canEdit: true },
    ...summaries.groups,
  ];
  const rows = groups
    .filter((group) => scope.matches(group.owner))
    .flatMap((group) => {
      const data =
        group.owner && !group.owner.isLocal ? group.data.map(normalizeTarget) : group.data;
      const domain = getTimelineDomain(data, now, group.settings?.startAt);
      const { owner, canEdit } = group;
      const actions =
        !owner || owner.isLocal
          ? localActions
          : canEdit && owner.available && !owner.metadata?.sync.isOffline
            ? remoteActions(owner, group.settings)
            : undefined;

      return data.map((target) => ({ target, owner, settings: group.settings, actions, domain }));
    });
  const search = keyword.trim().toLocaleLowerCase(locale);
  const shown = rows
    .filter(({ target }) => target.name.toLocaleLowerCase(locale).includes(search))
    .sort(
      (a, b) =>
        a.target.name.localeCompare(b.target.name, locale, {
          numeric: true,
          sensitivity: "base",
        }) ||
        a.target.id - b.target.id ||
        (a.owner?.serverId ?? "").localeCompare(b.owner?.serverId ?? ""),
    );
  const localLoading = scope.canCreateLocally && loading;
  const localError = scope.canCreateLocally && loadError;
  const scopedSources = summaries.sources.filter(scope.matches);
  const remoteError =
    summaries.error ||
    scopedSources.some(
      (source) =>
        !source.isLocal &&
        !source.metadata?.denied &&
        (!canReadSourceMetadata(source) || summaries.errors.has(sourceKey(source))),
    );
  const complete =
    !localError &&
    !remoteError &&
    (scope.canCreateLocally ||
      rows.length > 0 ||
      summaries.groups.some(({ owner }) => scope.matches(owner)));

  return (
    <div className="bk-page bk-tool-page flex flex-col gap-3">
      <PageHeader
        description={t<string>("collectionMemo.description")}
        icon="tools"
        title={
          <span className="inline-flex items-center gap-1">
            {t<string>("collectionMemo.title")}
            <HelpCenterButton topic="collectionMemo" />
          </span>
        }
      />
      {scope.indicator}
      <div className="bk-page-toolbar bk-page-surface p-3">
        {scope.canCreateLocally && (
          <>
            <Button
              intent="primary"
              size="sm"
              startContent={<AiOutlinePlus />}
              onPress={() => editTarget()}
            >
              {t<string>("collectionMemo.action.addTarget")}
            </Button>
            <Button
              isDisabled={!settings || loading || timelineSavingCount > 0}
              size="sm"
              startContent={<AiOutlineSetting />}
              onPress={editSettings}
            >
              {t<string>("collectionMemo.settings.title")}
            </Button>
          </>
        )}
        <Input
          aria-label={t<string>("collectionMemo.action.search")}
          className="max-w-xs"
          placeholder={t<string>("collectionMemo.action.search")}
          value={keyword}
          onValueChange={setKeyword}
        />
        <Button
          intent="ghost"
          isLoading={localLoading || summaries.loading}
          size="sm"
          startContent={<AiOutlineReload />}
          onPress={() => {
            if (scope.canCreateLocally) void load();
            summaries.refresh();
          }}
        >
          {t<string>("common.action.refresh")}
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-default-500">
          <span className="flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-full bg-success" />
            {t<string>("collectionMemo.timeline.collected")}
          </span>
          <span className="flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-full bg-default-200" />
            {t<string>("collectionMemo.timeline.uncollected")}
          </span>
        </div>
      </div>
      <CatalogSourceStatus {...summaries} sources={scopedSources} />
      {localError && (
        <p className="text-sm text-danger" role="alert">
          {t<string>("collectionMemo.error.load")}
        </p>
      )}
      {(localLoading || summaries.loading) && rows.length === 0 ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : rows.length === 0 && complete ? (
        <p className="py-12 bk-page-surface bk-tool-empty text-center">
          {t<string>("collectionMemo.empty")}
        </p>
      ) : shown.length === 0 && complete ? (
        <p className="py-8 bk-page-surface bk-tool-empty text-center">
          {t<string>("collectionMemo.noResults")}
        </p>
      ) : (
        shown.map(({ target, owner, settings: rowSettings, domain, actions }) => (
          <MemoTargetCard
            key={catalogItemKey({ owner, id: target.id })}
            actions={actions}
            busy={(!owner || owner.isLocal) && (loading || timelineSavingCount > 0)}
            domain={domain}
            formatDate={formatDate}
            owner={owner}
            settings={rowSettings}
            target={target}
          />
        ))
      )}
    </div>
  );
}
