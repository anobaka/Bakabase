"use client";

import type { ArtworkKey, Release } from "./highlights";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  TbArrowNarrowRight,
  TbArrowRight,
  TbArrowsMaximize,
  TbChevronDown,
  TbDevices,
  TbFileText,
  TbFolder,
  TbListDetails,
  TbPhoto,
  TbPhotoOff,
  TbRefresh,
  TbZoomIn,
  TbZoomOut,
} from "react-icons/tb";

import { artUrl, useCopy } from "./highlights";

import { Button, Modal } from "@/components/bakaui";
import ExternalLink from "@/components/ExternalLink";
import "./HighlightArt.css";

type Shot = { asset: ArtworkKey; title: string };

function Illustration({
  shot,
  className,
  onError,
}: {
  shot: Shot;
  className?: string;
  onError: () => void;
}) {
  // Use the image element's own error event. An extra preloader would fetch the same
  // uncached file a second time over the active device's relay.
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Served by the local Bakabase API.
    <img alt={shot.title} className={className} src={artUrl(shot.asset)} onError={onError} />
  );
}

function RetryImage({ retry }: { retry: () => void }) {
  const { tx } = useCopy();
  const { t } = useTranslation();

  return (
    <div className="rn-image-failed" role="status">
      <TbPhotoOff aria-hidden />
      <span>{tx("imageUnavailable")}</span>
      <Button size="sm" variant="flat" onPress={retry}>
        <TbRefresh />
        {t<string>("common.action.retry")}
      </Button>
    </div>
  );
}

function Screenshot({ shot, close }: { shot: Shot; close: () => void }) {
  const { tx } = useCopy();
  const [failed, setFailed] = useState(false);
  const [natural, setNatural] = useState(false);

  return (
    <Modal
      visible
      classNames={{ base: "rn-lightbox", body: "rn-lightbox-body" }}
      footer={false}
      size="5xl"
      title={shot.title}
      onClose={close}
    >
      {failed ? (
        <RetryImage retry={() => setFailed(false)} />
      ) : (
        <>
          <Button
            className="self-start"
            size="sm"
            variant="flat"
            onPress={() => setNatural(!natural)}
          >
            {natural ? <TbZoomOut /> : <TbZoomIn />}
            {tx(natural ? "fit" : "actualSize")}
          </Button>
          <div
            aria-label={shot.title}
            className="rn-actual"
            role="region"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Users can pan the full-size screenshot with arrow keys.
            tabIndex={natural ? 0 : undefined}
          >
            <Illustration
              className={natural ? "rn-natural" : undefined}
              shot={shot}
              onError={() => setFailed(true)}
            />
          </div>
        </>
      )}
    </Modal>
  );
}

function InlineShot({ shot, open }: { shot: Shot; open: () => void }) {
  const [failed, setFailed] = useState(false);

  if (failed) return <RetryImage retry={() => setFailed(false)} />;

  return (
    <Button
      aria-label={shot.title}
      className={shot.asset === "mark-preview" ? "rn-real-image" : "rn-map"}
      variant="light"
      onPress={open}
    >
      <Illustration shot={shot} onError={() => setFailed(true)} />
    </Button>
  );
}

function Collection({
  onMode,
  zoom,
}: {
  onMode?: (album: boolean) => void;
  zoom: (shot: Shot) => void;
}) {
  const { tx } = useCopy();
  const [album, setAlbum] = useState(false);

  return (
    <div className="rn-sample">
      <div className="rn-demo-heading">
        <div aria-label={tx("mode")} className="rn-switch" role="group">
          {(["file", "folder"] as const).map((mode) => {
            const folder = mode === "folder";

            return (
              <Button
                key={mode}
                aria-pressed={album === folder}
                size="sm"
                variant="light"
                onPress={() => {
                  setAlbum(folder);
                  onMode?.(folder);
                }}
              >
                {tx(mode)}
              </Button>
            );
          })}
        </div>
        <Button
          className="rn-expand"
          size="sm"
          variant="light"
          onPress={() =>
            zoom({ asset: album ? "by-folder" : "by-file", title: tx(album ? "folder" : "file") })
          }
        >
          <TbArrowsMaximize />
          {tx("screenshot")}
        </Button>
      </div>
      <div className="rn-compare">
        <div className="rn-example-tree">
          <strong>
            <TbFolder />
            {tx("album")}
          </strong>
          <span>
            <TbPhoto />
            {tx("cover")}
          </span>
          <span>
            <TbPhoto />
            {tx("page")}
          </span>
        </div>
        <div className="rn-flow">
          <TbArrowNarrowRight />
        </div>
        <div aria-live="polite" className="rn-result">
          <div key={String(album)} className={album ? "rn-covers one" : "rn-covers"}>
            {(album ? ["album"] : ["cover", "page"]).map((code, j) => (
              <div key={code} className="rn-print">
                <div aria-hidden className={"rn-shot art" + j} />
                <span>{tx(code)}</span>
              </div>
            ))}
          </div>
          <div className="rn-outcome">
            <b>{tx(album ? "one" : "two")}</b> <span>·</span> {tx(album ? "together" : "separate")}
          </div>
        </div>
      </div>
    </div>
  );
}

function CopyRules() {
  const { tx } = useCopy();

  return (
    <div className="rn-copy-card rn-sample">
      <div className="rn-copy-row">
        {[2025, 2026].map((year, i) => (
          <Fragment key={year}>
            {i === 1 && (
              <div className="rn-flow">
                <TbArrowRight />
              </div>
            )}
            <div className="rn-copy-tree">
              <small>{tx(i ? "dest" : "source")}</small>
              <strong>
                <TbFolder />
                {year} / {tx("books")}
              </strong>
              {["spring", "fall"].map((season) => (
                <div key={season} className="rn-rule">
                  <span>{tx(season)}</span>
                  <em>{tx("item")}</em>
                  <em>{tx("author")}</em>
                </div>
              ))}
            </div>
          </Fragment>
        ))}
      </div>
      <div className="rn-copy-note">{tx("rulesOnly")}</div>
    </div>
  );
}

function Gallery({ r, zoom }: { r: Release; zoom: (shot: Shot) => void }) {
  const { tx, lang } = useCopy();
  const marks = r.demo === "marks";
  const title = r.short[lang];
  let main: Shot;
  const extras: Shot[] = [];

  switch (r.demo) {
    case "marks":
      main = { asset: "mark-preview", title };
      extras.push({ asset: "file-groups", title: tx("groups") });
      break;
    case "devices":
      main = { asset: lang ? "map-en" : "map-cn", title };
      extras.push(
        { asset: "downloads", title: tx("downloads") },
        { asset: "seasons", title: tx("seasons") },
      );
      break;
    case "changelog":
      main = { asset: "changelog", title };
      break;
    default:
      return null;
  }

  return (
    <div className={marks ? "rn-sample rn-screenshot" : "rn-devices"}>
      <InlineShot key={main.asset} open={() => zoom(main)} shot={main} />
      <div className={marks ? undefined : "rn-pictures"}>
        {marks && (
          <>
            <strong>{tx("plus")}</strong>
            <p>{tx("plusDetails")}</p>
          </>
        )}
        <Button className="rn-expand" size="sm" variant="light" onPress={() => zoom(main)}>
          <TbArrowsMaximize />
          {tx("screenshot")}
        </Button>
        {extras.map((shot) => (
          <Button
            key={shot.asset}
            className="rn-expand"
            size="sm"
            variant="light"
            onPress={() => zoom(shot)}
          >
            {shot.title}
            <TbArrowsMaximize />
          </Button>
        ))}
      </div>
    </div>
  );
}

/** The host resolves each image key against the active source's manifest.
 * Only the selected frame is fetched, even for galleries with many screenshots. */
function ReleaseGallery({ r, zoom }: { r: Release; zoom: (shot: Shot) => void }) {
  const { tx, lang } = useCopy();
  const [index, select] = useState(0);
  const items = r.gallery;

  if (!items?.length) return null;
  const selected = items[index] ?? items[0];
  const shot = { asset: selected.key, title: selected.caption[lang] };

  return (
    <div className="rn-release-gallery">
      <div className="rn-gallery-bar">
        <div aria-label={tx("gallery")} className="rn-switch" role="group">
          {items.map((item, n) => (
            <Button
              key={n}
              aria-pressed={selected === item}
              size="sm"
              variant="light"
              onPress={() => select(n)}
            >
              {item.caption[lang]}
            </Button>
          ))}
        </div>
        <Button className="rn-expand" size="sm" variant="light" onPress={() => zoom(shot)}>
          <TbArrowsMaximize />
          {tx("screenshot")}
        </Button>
      </div>
      <InlineShot key={shot.asset} open={() => zoom(shot)} shot={shot} />
    </div>
  );
}

export function Art({ r, onMode }: { r: Release; onMode?: (album: boolean) => void }) {
  const [shot, zoom] = useState<Shot>();

  return (
    <>
      {r.demo === "collection" && <Collection zoom={zoom} onMode={onMode} />}
      {r.demo === "copy" && <CopyRules />}
      <Gallery r={r} zoom={zoom} />
      <ReleaseGallery r={r} zoom={zoom} />
      {shot && <Screenshot close={() => zoom(undefined)} shot={shot} />}
    </>
  );
}

export function SummaryThumb({ r }: { r?: Release }) {
  const [broken, setBroken] = useState(false);

  if (!broken && r?.gallery?.length) {
    return (
      <span aria-hidden className="rn-thumb thumb2">
        <Illustration
          shot={{ asset: r.gallery[0].key, title: "" }}
          onError={() => setBroken(true)}
        />
      </span>
    );
  }
  switch (r?.demo) {
    case "collection":
      return (
        <span aria-hidden className="rn-thumb thumb0">
          <i className="art0" />
          <i className="art1" />
        </span>
      );
    case "copy":
      return (
        <span aria-hidden className="rn-thumb thumb1">
          <TbFolder />
          <TbArrowRight />
          <TbFolder />
        </span>
      );
    case "devices":
      return (
        <span aria-hidden className="rn-thumb thumb2">
          <TbDevices />
        </span>
      );
    case "marks":
      if (!broken) {
        return (
          <span aria-hidden className="rn-thumb thumb2">
            <Illustration
              shot={{ asset: "mark-preview", title: "" }}
              onError={() => setBroken(true)}
            />
          </span>
        );
      }
  }

  return (
    <span aria-hidden className="rn-thumb thumb2">
      <TbFileText />
    </span>
  );
}

export function Changes({ r }: { r: Release }) {
  const { tx, lang } = useCopy();
  const [expanded, setExpanded] = useState<number | null>(null);
  const openRef = useRef<HTMLDivElement>(null);
  const groupId = useId();

  useEffect(() => {
    openRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [expanded]);

  if (!r.changes.length) return null;

  return (
    <div className="rn-more">
      <div className="rn-kicker">{tx("more")}</div>
      {r.changes.map(({ issue, title, body }, i) => {
        const open = expanded === i;
        const detailId = groupId + "-" + i;

        return (
          <div key={i} className={open ? "rn-change open" : "rn-change"}>
            <Button
              aria-controls={open ? detailId : undefined}
              aria-expanded={open}
              className="rn-change-toggle"
              variant="light"
              onPress={() => setExpanded(open ? null : i)}
            >
              <TbListDetails className="rn-symbol" />
              <span>{title[lang]}</span>
              <TbChevronDown className="rn-chevron" />
            </Button>
            {open && (
              <div ref={openRef} className="rn-explain" id={detailId}>
                {body[lang]}
                {r.official && Number.isSafeInteger(issue) && issue > 0 && (
                  <>
                    {" "}
                    <ExternalLink
                      href={`https://github.com/anobaka/Bakabase/issues/${issue}`}
                      size="sm"
                    >
                      #{issue}
                    </ExternalLink>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
