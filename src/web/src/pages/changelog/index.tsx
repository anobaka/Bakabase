"use client";

import type { BakabaseServiceModelsViewChangelogIndexViewModel } from "@/sdk/Api";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

import { PageHeader } from "@/components/bakaui-next/workspace";
import { Spinner } from "@/components/bakaui";
import { Switch } from "@/components/bakaui-next/base";
import { ChangelogBrowser, RELEASES_URL } from "@/components/Changelog";
import {
  archiveKey,
  artworkStyle,
  releaseRows,
  useHighlights,
  useCopy,
} from "@/components/Changelog/highlights";
import ExternalLink from "@/components/ExternalLink";
import BApi from "@/sdk/BApi";
import { useAppUpdaterStateStore } from "@/stores/appUpdaterState";

function History({ requested }: { requested?: string }) {
  const { t } = useTranslation();
  const { tx } = useCopy();
  const { highlights, onRecovered } = useHighlights();
  const [index, setIndex] = useState<BakabaseServiceModelsViewChangelogIndexViewModel | null>();
  const [current, setCurrent] = useState<string>();
  const [selected, select] = useState(requested);
  const [filter, showBeta] = useState<boolean>();

  useEffect(() => {
    let cancelled = false;

    BApi.changelog
      .getChangelogReleases({ showErrorToast: false })
      .then(({ data }) => {
        if (!cancelled) setIndex(data ?? null);
      })
      .catch(() => {
        if (!cancelled) setIndex(null);
      });
    BApi.app
      .getAppInfo()
      .then(({ data }) => {
        if (!cancelled && data?.coreVersion) setCurrent(archiveKey(data.coreVersion));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);
  // Publish-date order remains authoritative. A cached website copy can still help
  // while the archive is unavailable, without inventing an update range.
  const rows = useMemo(() => {
    const stories = highlights ? releaseRows(highlights) : [];

    if (!index) return stories;
    // The archive index can lag behind a new version. Keep the running release
    // and a requested update destination visible without reordering the archive.
    const extra = stories.filter(
      (story) =>
        (story.version === requested || story.version === current) &&
        !index.releases.some((r) => r.version === story.version),
    );

    return [...extra, ...index.releases];
  }, [index, highlights, current, requested]);
  const includeBeta =
    filter ??
    (!!requested &&
      requested !== current &&
      rows.some((r) => r.version === requested && r.prerelease));
  const releases = useMemo(
    () => rows.filter((r) => includeBeta || !r.prerelease || r.version === current),
    [rows, current, includeBeta],
  );
  const shown = releases.find((r) => r.version === selected)?.version ?? releases[0]?.version;

  if (!highlights || (index === undefined && !highlights.size))
    return (
      <div className="rn-loading">
        <Spinner size="sm" />
      </div>
    );
  const all = (
    <ExternalLink href={index?.releasesUrl ?? RELEASES_URL} size="sm">
      {t<string>("changelog.viewAllOnGithub")}
    </ExternalLink>
  );

  if (!index && !highlights.size)
    return (
      <div className="flex flex-col items-center gap-2 py-16 text-sm text-foreground-500">
        {t<string>("changelog.indexUnavailable")}
        {all}
      </div>
    );

  return (
    <div className="bk-page rn rn-history" style={artworkStyle()}>
      <PageHeader
        actions={
          <>
            <Switch
              className="rn-filter"
              isSelected={includeBeta}
              onValueChange={(checked) => {
                showBeta(checked);
                if (
                  !checked &&
                  shown !== current &&
                  releases.find((r) => r.version === shown)?.prerelease
                )
                  select(undefined);
              }}
            >
              {t<string>("changelog.showPreReleases")}
            </Switch>
            {all}
          </>
        }
        className="rn-history-top"
        icon="settings"
        title={t<string>("changelog.title")}
      />
      {index === null && <div className="rn-range-msg">{tx("showWebsiteOnly")}</div>}
      {shown ? (
        <ChangelogBrowser
          history
          currentVersion={current}
          highlights={highlights}
          releases={releases}
          selected={shown}
          onRecovered={onRecovered}
          onSelect={(v) => select(v ?? undefined)}
        />
      ) : (
        <p>{t<string>("changelog.empty")}</p>
      )}
    </div>
  );
}
export default function ChangelogPage() {
  const revision = useAppUpdaterStateStore((s) => s.sourceRevision);
  const { state, key } = useLocation();

  return <History key={key + revision} requested={state?.changelogVersion} />;
}
