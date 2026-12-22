"use client";

import type { BakabaseServiceModelsViewChangelogViewModel } from "@/sdk/Api";
import type { ArchiveRow, Release } from "./highlights";

import { useEffect, useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { TbChevronDown, TbFileText, TbSparkles } from "react-icons/tb";

import { Art, Changes } from "./HighlightArt";
import { isDeploymentNotice, readHighlights, useCopy } from "./highlights";

import { Button, Spinner } from "@/components/bakaui";
import ExternalLink from "@/components/ExternalLink";
import BApi from "@/sdk/BApi";

/** Kept in sync with ChangelogService.ReleasesUrl on the server. */
export const RELEASES_URL = "https://github.com/anobaka/Bakabase/releases";

// Tailwind's preflight strips heading/list styling, and the project carries no
// typography plugin, so release notes would otherwise render as one flat block.

const markdownClassName = [
  "text-sm leading-relaxed break-words",
  "[&_h1]:text-lg [&_h1]:font-semibold [&_h1]:mt-4 [&_h1]:mb-2",
  "[&_h2]:text-base [&_h2]:font-semibold [&_h2]:mt-4 [&_h2]:mb-2",
  "[&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-4 [&_h3]:mb-2",
  "[&_h4]:text-sm [&_h4]:font-semibold [&_h4]:mt-3 [&_h4]:mb-1",
  "[&_p]:my-2",
  "[&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2",
  "[&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2",
  "[&_li]:my-1",
  "[&_hr]:my-4 [&_hr]:border-default-200",
  "[&_blockquote]:border-l-2 [&_blockquote]:border-default-300 [&_blockquote]:pl-3 [&_blockquote]:text-foreground-500",
  "[&_code]:rounded [&_code]:bg-default-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs",
  "[&_table]:my-2 [&_table]:w-full [&_table]:text-left",
  "[&_th]:border [&_th]:border-default-200 [&_th]:px-2 [&_th]:py-1 [&_th]:font-semibold",
  "[&_td]:border [&_td]:border-default-200 [&_td]:px-2 [&_td]:py-1",
  "[&_img]:inline-block",
].join(" ");

/** Release notes exactly as GitHub renders them — GFM tables included. */
export const ChangelogMarkdown = ({ children }: { children: string }) => (
  <div className={markdownClassName}>
    <Markdown
      components={{ a: (props) => <ExternalLink {...(props as any)} /> }}
      remarkPlugins={[remarkGfm]}
    >
      {children}
    </Markdown>
  </div>
);

type NoteProps = {
  row?: ArchiveRow;
  highlight?: Release;
  onRecovered?: (story: Release) => void;
};

function Original({ row, highlight, onRecovered }: NoteProps) {
  const { tx, lang } = useCopy();
  const { t } = useTranslation();
  const [changelog, setChangelog] = useState<BakabaseServiceModelsViewChangelogViewModel | null>();
  const [jump, setJump] = useState<HTMLElement>();
  const [checking, setChecking] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const version = row?.version;
  const notice = version && changelog?.markdown && isDeploymentNotice(version, changelog.markdown);

  useEffect(() => {
    let cancelled = false;

    if (!version) {
      setChangelog(null);

      return;
    }
    BApi.changelog
      .getChangelog({ version }, { showErrorToast: false })
      .then(({ data }) => {
        if (!cancelled) setChangelog(data?.markdown ? data : null);
      })
      .catch(() => {
        if (!cancelled) setChangelog(null);
      });

    return () => {
      cancelled = true;
    };
  }, [version]);
  useEffect(() => {
    if (!notice || highlight || !version || !onRecovered) return;
    let cancelled = false;

    setChecking(true);
    void readHighlights(true).then((stories) => {
      if (cancelled) return;
      setChecking(false);
      const story = stories.get(version);

      if (story) onRecovered(story);
    });

    return () => {
      cancelled = true;
    };
  }, [notice, highlight, version, onRecovered]);

  useEffect(() => {
    // Older entries don't all have release sections. Offer a shortcut only when there is a destination.
    setJump(
      Array.from(body.current?.querySelectorAll<HTMLElement>("h2,h3") ?? []).find((heading) =>
        /Enhancements|Features|Breaking Changes|Fixes|新功能|改进|修复|破坏性变更/i.test(
          heading.textContent || "",
        ),
      ),
    );
  }, [changelog]);
  if (changelog === undefined)
    return (
      <div className="flex items-center justify-center py-10">
        <Spinner size="sm" />
      </div>
    );
  if (!changelog)
    return (
      <div className="rn-offline" role="status">
        <TbFileText />
        {t<string>("changelog.unavailable")}
      </div>
    );

  if (notice)
    return (
      <div className="rn-fallback">
        {highlight ? (
          <div className="rn-md">
            <h2>{highlight.title[lang]}</h2>
            <p>{highlight.intro[lang]}</p>
            {highlight.changes.map((change, i) => (
              <div key={i} className="mt-3">
                <h3 className="font-medium">{change.title[lang]}</h3>
                <p>{change.body[lang]}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="rn-offline" role="status">
            {checking ? <Spinner size="sm" /> : tx("noDetails")}
          </div>
        )}
        <details className="mt-3">
          <summary className="cursor-pointer text-sm">{tx("archivedText")}</summary>
          <ChangelogMarkdown>{changelog.markdown!}</ChangelogMarkdown>
        </details>
      </div>
    );

  return (
    <div className="rn-fallback">
      {!highlight && (
        <div className="rn-callout">
          <TbFileText />
          {tx("fallback")}
          {jump && (
            <Button
              className="rn-shortcut"
              size="sm"
              variant="light"
              onPress={() => jump.scrollIntoView({ block: "start" })}
            >
              {tx("skip")}
              <TbChevronDown />
            </Button>
          )}
        </div>
      )}
      <div ref={body} className="rn-md">
        <ChangelogMarkdown>{changelog.markdown!}</ChangelogMarkdown>
      </div>
    </div>
  );
}

export function ChangelogViewer({
  row,
  highlight,
  onRecovered,
  onMode,
}: NoteProps & {
  onMode?: (folder: boolean) => void;
}) {
  const { tx, lang } = useCopy();
  const [plain, setPlain] = useState(false);
  const nav = useRef<HTMLDivElement>(null);

  if (!highlight) return <Original row={row} onRecovered={onRecovered} />;

  return (
    <>
      <div ref={nav} aria-label={tx("display")} className="rn-reader-nav" role="group">
        {[false, true].map((p) => (
          <Button
            key={String(p)}
            aria-pressed={plain === p}
            size="sm"
            variant="light"
            onPress={() => {
              setPlain(p);
              if (nav.current?.parentElement) nav.current.parentElement.scrollTop = 0;
            }}
          >
            {p ? <TbFileText /> : <TbSparkles />}
            {tx(p ? "full" : "focus")}
          </Button>
        ))}
        <span>{highlight.date.replace(/-/g, ".")}</span>
      </div>
      {plain && <Original highlight={highlight} row={row} />}
      <section className="rn-feature" hidden={plain}>
        <h2>{highlight.title[lang]}</h2>
        <p className="rn-lede">{highlight.intro[lang]}</p>
        <Art r={highlight} onMode={onMode} />
        <Changes r={highlight} />
      </section>
    </>
  );
}
