"use client";

import type { ModalProps } from "@/components/bakaui";
import type { BakabaseServiceModelsViewChangelogRangeViewModel } from "@/sdk/Api";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  TbArrowRight,
  TbSparkles,
  TbShieldCheck,
  TbChevronDown,
  TbHistory,
  TbCheck,
  TbX,
  TbWorld,
} from "react-icons/tb";

import { ChangelogBrowser, NoteLinks } from "./ChangelogBrowser";
import { archiveKey, artworkStyle, siteUrl, useCopy, useHighlights } from "./highlights";

import { Button, Modal, Spinner } from "@/components/bakaui";
import ExternalLink from "@/components/ExternalLink";
import BApi from "@/sdk/BApi";
import { useAppUpdaterStateStore } from "@/stores/appUpdaterState";
import "./changelog.css";

export interface ChangelogModalOptions {
  /** Exclusive lower bound. Omit for the running version's notes. */
  from?: string;
  fallbackUrl?: string;
}

export interface ChangelogModalProps
  extends ChangelogModalOptions,
    Pick<ModalProps, "visible" | "defaultVisible" | "onClose" | "onDestroyed"> {
  version?: string;
  onPresented?: () => void;
  /** Only the post-install gate provides navigation, never a pending update. */
  onTry?: (demo: "collection" | "changelog", folder: boolean, version: string) => void;
}

function Preflight() {
  const { tx } = useCopy();
  const [expanded, toggle] = useState(false);

  return (
    <div className="rn-backup">
      <Button
        aria-expanded={expanded}
        className="rn-backup-toggle"
        size="sm"
        variant="light"
        onPress={() => toggle(!expanded)}
      >
        <TbShieldCheck />
        <span>{tx("backup")}</span>
        <TbChevronDown className={"rn-carrot" + (expanded ? " open" : "")} />
      </Button>
      {expanded && <p>{tx("backupDetails")}</p>}
    </div>
  );
}

function useRange(from?: string, to?: string) {
  const [range, setRange] = useState<BakabaseServiceModelsViewChangelogRangeViewModel | null>();

  useEffect(() => {
    if (!from || !to || from === to) return;
    let cancelled = false;

    BApi.changelog
      .getChangelogRange({ from, to }, { showErrorToast: false })
      .then(({ data }) => {
        if (!cancelled) setRange(data?.releases?.length ? data : null);
      })
      .catch(() => {
        if (!cancelled) setRange(null);
      });

    return () => {
      cancelled = true;
    };
  }, [from, to]);

  return from && to && from !== to ? range : null;
}

function Sheet({
  from,
  version,
  fallbackUrl,
  onTry,
  onPresented,
  visible,
  defaultVisible,
  onClose,
  onDestroyed,
}: ChangelogModalProps) {
  const { tx, lang } = useCopy();
  const { t } = useTranslation();
  const [open, setOpen] = useState(!!defaultVisible);
  const [choice, choose] = useState<string | null>();
  const byFolder = useRef(false);
  const range = useRange(from, version);
  const { highlights, onRecovered } = useHighlights();
  const spanning = !!(from && version && from !== version);
  const target = range?.to ?? archiveKey(version || "");
  const rows =
    range?.releases ??
    (target ? [{ version: target, prerelease: highlights?.get(target)?.channel === "beta" }] : []);
  const multi = rows.length > 1;
  const ready = range !== undefined && !!highlights;

  useEffect(() => {
    if (ready && (visible ?? open)) onPresented?.();
  }, [ready, visible, open, onPresented]);
  const overview = multi && rows.some((r) => highlights?.has(r.version));
  const selected = choice === undefined ? (overview ? null : target) : choice;
  const row = rows.find((r) => r.version === selected);
  const story = selected ? highlights?.get(selected) : undefined;
  const after = !!onTry;
  const demo = story?.demo;
  const tryDemo =
    after && story?.official && (demo === "collection" || demo === "changelog") ? demo : null;
  const close = () => {
    setOpen(false);
    onClose?.();
  };
  const pick = (v: string | null) => {
    if (v === selected) return;
    byFolder.current = false;
    choose(v);
  };
  const title = after ? tx("installed") : spanning ? tx("heading") : t<string>("changelog.title");
  const showPreflight = spanning && !after;

  return (
    <Modal
      hideCloseButton
      classNames={{
        base: "rn rn-sheet" + (multi ? " rn-wide" : ""),
        body: "rn-body",
        header: "rn-head",
        footer: "rn-bottom",
        backdrop: "rn-backdrop",
        wrapper: "rn-wrapper",
      }}
      footer={
        <div className="rn-footer">
          {showPreflight && <Preflight />}
          <div className="rn-foot-row">
            {selected === null && rows.some((r) => highlights?.get(r.version)?.official) ? (
              <ExternalLink href={siteUrl(lang)} size="sm">
                <TbWorld />
                {tx("allWeb")}
              </ExternalLink>
            ) : (
              <NoteLinks
                fallbackUrl={selected === target ? fallbackUrl : range?.releasesUrl}
                highlight={story}
                row={row}
              />
            )}
            <div className="rn-ctas">
              <Button size="sm" variant={tryDemo ? "light" : "flat"} onPress={close}>
                {tx(after ? "later" : "close")}
              </Button>
              {tryDemo && onTry && selected && (
                <Button
                  className="rn-try"
                  color="primary"
                  size="sm"
                  onPress={() => {
                    close();
                    onTry(tryDemo, byFolder.current, selected);
                  }}
                >
                  <span>
                    {tx("try")}
                    <i>
                      {t<string>(
                        tryDemo === "collection" ? "menu.mediaLibrary.setup" : "changelog.title",
                      )}
                    </i>
                  </span>
                  <TbArrowRight />
                </Button>
              )}
            </div>
          </div>
        </div>
      }
      placement="center"
      size="xl"
      style={artworkStyle()}
      title={
        <div className="rn-titlebar">
          <span className={"rn-app-icon" + (after ? " done" : "")}>
            {after ? <TbCheck /> : spanning ? <TbSparkles /> : <TbHistory />}
          </span>
          <div className="rn-title-group">
            <strong>{title}</strong>
            {range !== undefined && target && (
              <div className="rn-route">
                {range && (
                  <>
                    <span>{range.from}</span>
                    <TbArrowRight />
                  </>
                )}
                <b>{target}</b>
                {multi ? (
                  <small>{t<string>("changelog.range.count", { count: rows.length })}</small>
                ) : (
                  story && <small>{tx(story.channel)}</small>
                )}
              </div>
            )}
          </div>
          <Button
            isIconOnly
            aria-label={tx("close")}
            className="rn-x"
            size="sm"
            variant="light"
            onPress={close}
          >
            <TbX />
          </Button>
        </div>
      }
      visible={visible ?? open}
      onClose={close}
      onDestroyed={onDestroyed}
    >
      {spanning && range === null && (
        <div className="rn-range-msg">{t<string>("changelog.range.unavailable")}</div>
      )}
      {!!range?.hiddenPrereleaseCount && (
        <div className="rn-range-msg">
          {t<string>("changelog.range.hiddenPreReleases", { count: range.hiddenPrereleaseCount })}
        </div>
      )}
      {ready ? (
        <ChangelogBrowser
          highlights={highlights}
          overview={overview}
          releases={rows}
          selected={selected}
          onMode={(folder) => {
            byFolder.current = folder;
          }}
          onRecovered={onRecovered}
          onSelect={pick}
        />
      ) : (
        <div className="rn-loading">
          <Spinner size="sm" />
        </div>
      )}
    </Modal>
  );
}

// A source change invalidates the range, open article, illustrations and selection together.
export function ChangelogModal(props: ChangelogModalProps) {
  const revision = useAppUpdaterStateStore((s) => s.sourceRevision);

  return <Sheet key={JSON.stringify([revision, props.from, props.version])} {...props} />;
}
