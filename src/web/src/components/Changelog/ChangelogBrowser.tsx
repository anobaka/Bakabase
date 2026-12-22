"use client";

import type { ArchiveRow, Highlights, Release } from "./highlights";

import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { TbArrowRight, TbBrandGithub, TbChevronRight, TbSparkles, TbWorld } from "react-icons/tb";

import { ChangelogViewer, RELEASES_URL } from "./ChangelogViewer";
import { SummaryThumb } from "./HighlightArt";
import { siteUrl, useCopy } from "./highlights";

import { Button } from "@/components/bakaui";
import ExternalLink from "@/components/ExternalLink";

export function NoteLinks({
  row,
  highlight,
  fallbackUrl,
}: {
  row?: ArchiveRow;
  highlight?: Release;
  fallbackUrl?: string;
}) {
  const { lang, tx } = useCopy();
  const version = row?.version;
  const published = highlight?.official ? highlight.version : highlight?.publicVersion;

  // A local range may span several public releases or predate all of them.
  // Its feed URL and local version cannot identify a GitHub release.
  if (highlight && !published) return null;

  const github =
    published && !highlight?.official
      ? RELEASES_URL + "/tag/v" + encodeURIComponent(published)
      : row?.htmlUrl ||
        fallbackUrl ||
        (version ? `${RELEASES_URL}/tag/v${encodeURIComponent(version)}` : RELEASES_URL);

  return (
    <div className="rn-links">
      {published && (
        <ExternalLink className="rn-site" href={siteUrl(lang, published)} size="sm">
          <TbWorld />
          {tx("web")}
        </ExternalLink>
      )}
      <ExternalLink className="rn-gh" href={github} size="sm">
        <TbBrandGithub />
        {tx("github")}
      </ExternalLink>
    </div>
  );
}

interface BrowserProps {
  releases: ArchiveRow[];
  highlights: Highlights;
  currentVersion?: string;
  selected: string | null;
  onSelect: (v: string | null) => void;
  onRecovered?: (story: Release) => void;
  history?: boolean;
  overview?: boolean;
  onMode?: (folder: boolean) => void;
}

function Overview({ releases, highlights, onSelect }: BrowserProps) {
  const { tx, lang } = useCopy();
  const illustrated = releases.filter((row) => highlights.has(row.version));

  return (
    <div className="rn-overview">
      <h2>{tx("roundTitle")}</h2>
      <p className="rn-lede">
        {tx("roundIntro", { total: releases.length, count: illustrated.length })}
      </p>
      <div className="rn-briefs">
        {illustrated.map(({ version }) => {
          const story = highlights.get(version)!;

          return (
            <Button
              key={version}
              className="rn-brief"
              variant="light"
              onPress={() => onSelect(version)}
            >
              <SummaryThumb r={story} />
              <span className="rn-brief-info">
                <small>{version}</small>
                <strong>{story.title[lang]}</strong>
                <span>{story.intro[lang]}</span>
              </span>
              <TbChevronRight />
            </Button>
          );
        })}
        {releases
          .filter((r) => !highlights.has(r.version))
          .map((row) => (
            <Button
              key={row.version}
              className="rn-text-release"
              variant="light"
              onPress={() => onSelect(row.version)}
            >
              <strong>{row.version}</strong>
              <span>{tx("missing")}</span>
              <TbArrowRight />
            </Button>
          ))}
      </div>
    </div>
  );
}

function VersionRail({
  releases,
  highlights,
  selected,
  onSelect,
  overview,
  currentVersion,
}: BrowserProps) {
  const { tx, lang } = useCopy();
  const { t } = useTranslation();
  const rail = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = rail.current;
    const item = container?.querySelector<HTMLElement>("[aria-pressed=true]");

    if (!container || !item) return;
    if (
      item.offsetLeft < container.scrollLeft ||
      item.offsetLeft + item.offsetWidth > container.scrollLeft + container.clientWidth
    )
      container.scrollLeft = item.offsetLeft;
    if (
      item.offsetTop < container.scrollTop ||
      item.offsetTop + item.offsetHeight > container.scrollTop + container.clientHeight
    )
      container.scrollTop = item.offsetTop;
  }, [selected, releases]);

  return (
    <div ref={rail} className="rn-rail">
      {overview && (
        <Button
          aria-pressed={selected === null}
          className="rn-sum-choice"
          variant="light"
          onPress={() => onSelect(null)}
        >
          <TbSparkles />
          {tx("overview")}
        </Button>
      )}
      {releases.map((r) => {
        const story = highlights.get(r.version);
        const label =
          story?.short[lang] ||
          (r.publishedAt
            ? new Date(r.publishedAt).toLocaleDateString(lang ? "en-US" : "zh-CN")
            : tx("plain"));

        return (
          <Button
            key={r.version}
            aria-pressed={selected === r.version}
            className="rn-rail-item"
            title={label}
            variant="light"
            onPress={() => onSelect(r.version)}
          >
            <span>
              <b>{r.version}</b>
              {r.version === currentVersion && <em>{t<string>("changelog.current")}</em>}
            </span>
            <small>{label}</small>
          </Button>
        );
      })}
    </div>
  );
}

/** The server supplies the rows and order. The optional stories only decorate those rows. */
export const ChangelogBrowser = (props: BrowserProps) => {
  const { selected, releases, highlights, onMode, history, overview } = props;
  const { tx } = useCopy();
  const row = releases.find((r) => r.version === selected);
  const highlight = row && highlights.get(row.version);

  return (
    <div className="rn-layout">
      {(history || releases.length > 1) && <VersionRail {...props} />}
      <div className="rn-history-main">
        {history && row && (
          <div className="rn-history-header">
            <strong>{row.version}</strong>
            <span className={row.prerelease ? "rn-badge beta" : "rn-badge stable"}>
              {tx(row.prerelease ? "beta" : "stable")}
            </span>
            <NoteLinks highlight={highlight} row={row} />
          </div>
        )}
        <div key={selected} className="rn-scroll">
          {overview && selected === null ? (
            <Overview {...props} />
          ) : (
            <ChangelogViewer
              highlight={highlight}
              row={row}
              onMode={onMode}
              onRecovered={props.onRecovered}
            />
          )}
        </div>
      </div>
    </div>
  );
};
