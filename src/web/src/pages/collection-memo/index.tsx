"use client";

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
import MemoTargetCard from "./components/MemoTargetCard";
import { getTimelineDomain, getTimestampTicks, requireSuccess } from "./helpers";

import BApi from "@/sdk/BApi";
import ManagedSummaryPage, { type SummaryPage } from "@/features/management/ManagedSummaryPage";
import type { ManagementSource } from "@/features/management/api";
import HelpCenterButton from "@/components/HelpCenter/HelpCenterButton";
import { Button, Input, Modal, Spinner } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";

const LocalCollectionMemoPage = () => {
  const { t, i18n } = useTranslation();
  const { createPortal } = useBakabaseContext();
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

      setTargets(
        ((response.data ?? []) as CollectionMemoTarget[]).map((target) => ({
          ...target,
          ranges: target.ranges.map((range) => ({ ...range, startAt: range.startAt ?? null })),
        })),
      );
      setSettings({ startAt: nextSettings.startAt, reverse: nextSettings.reverse });
      setNow(Date.now());
    } catch {
      if (request === requestSequence.current) setLoadError(true);
    } finally {
      if (request === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();

    return () => {
      ++requestSequence.current;
    };
  }, [load]);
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

  const editTarget = (target?: CollectionMemoTarget) => {
    createPortal(TargetEditor, {
      target,
      onSave: async (name: string) => {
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

  const editRange = (target: CollectionMemoTarget, range?: CollectionMemoRange) => {
    if (!settings) return;
    createPortal(RangeEditor, {
      range,
      targetName: target.name,
      globalStartAt: settings.startAt,
      onSave: async (value: CollectionMemoRangeInput) => {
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

  const domain = getTimelineDomain(targets, now, settings?.startAt);
  const shown = targets
    .filter((target) =>
      target.name.toLocaleLowerCase(locale).includes(keyword.trim().toLocaleLowerCase(locale)),
    )
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, locale, { numeric: true, sensitivity: "base" }) || a.id - b.id,
    );

  return (
    <div className="flex flex-col gap-3 p-2">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <h1 className="text-xl font-semibold">{t<string>("collectionMemo.title")}</h1>
          <HelpCenterButton topic="collectionMemo" />
        </div>
        <p className="text-sm text-default-500">{t<string>("collectionMemo.description")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          color="primary"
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
          variant="flat"
          onPress={editSettings}
        >
          {t<string>("collectionMemo.settings.title")}
        </Button>
        <Input
          aria-label={t<string>("collectionMemo.action.search")}
          className="max-w-xs"
          placeholder={t<string>("collectionMemo.action.search")}
          size="sm"
          value={keyword}
          onValueChange={setKeyword}
        />
        <Button
          isLoading={loading}
          size="sm"
          startContent={<AiOutlineReload />}
          variant="light"
          onPress={() => {
            void load();
          }}
        >
          {t<string>("common.action.refresh")}
        </Button>
        <div className="ml-auto flex items-center gap-3 text-xs text-default-500">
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
      {loadError && (
        <p className="text-sm text-danger" role="alert">
          {t<string>("collectionMemo.error.load")}
        </p>
      )}
      {loading && targets.length === 0 ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : targets.length === 0 && !loadError ? (
        <p className="py-12 text-center text-default-500">{t<string>("collectionMemo.empty")}</p>
      ) : shown.length === 0 && !loadError ? (
        <p className="py-8 text-center text-default-500">{t<string>("collectionMemo.noResults")}</p>
      ) : (
        shown.map((target) => (
          <MemoTargetCard
            key={target.id}
            target={target}
            domain={domain}
            formatDate={formatDate}
            settings={settings}
            busy={loading || timelineSavingCount > 0}
            actions={{ editTarget, editRange, remove, fillGap, resizeCoverage }}
          />
        ))
      )}
    </div>
  );
};

function SyncedMemos({
  response,
  owner,
}: {
  response: SummaryPage<CollectionMemoTarget>;
  owner: ManagementSource;
}) {
  const { i18n } = useTranslation();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const targets = useMemo(
    () =>
      response.data.map((target) => ({
        ...target,
        ranges: target.ranges.map((range) => ({ ...range, startAt: range.startAt ?? null })),
      })),
    [response.data],
  );
  const domain = getTimelineDomain(targets, now, response.settings?.startAt);
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language === "cn" ? "zh-CN" : i18n.language, {
        dateStyle: "short",
        timeStyle: "medium",
      }),
    [i18n.language],
  );

  return (
    <>
      {targets.map((target) => (
        <MemoTargetCard
          key={target.id}
          target={target}
          domain={domain}
          owner={owner}
          settings={response.settings}
          formatDate={(value) => formatter.format(new Date(value))}
        />
      ))}
    </>
  );
}

export default function CollectionMemoPage() {
  return (
    <ManagedSummaryPage<CollectionMemoTarget>
      emptyKey="collectionMemo.synced.empty"
      operation="collectionMemoSummaries"
      readOnlyKey="collectionMemo.synced.readOnly"
      titleKey="collectionMemo.title"
      renderPage={(response, owner) => <SyncedMemos response={response} owner={owner} />}
    >
      <LocalCollectionMemoPage />
    </ManagedSummaryPage>
  );
}
