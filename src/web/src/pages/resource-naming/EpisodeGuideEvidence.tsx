import { useTranslation } from "react-i18next";

import ExternalLink from "@/components/ExternalLink";
import { Accordion, AccordionItem, Button } from "@/components/bakaui";
import { browserExternalUrl } from "@/utils/openExternalUrl";
import type { NamingPlan } from "./NamingReview";

type Guide = NonNullable<NamingPlan["items"][number]["episodeGuide"]>;

function episodeRanges(numbers: number[]) {
  const ranges: { from: number; to: number }[] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && n === last.to + 1) last.to = n;
    else ranges.push({ from: n, to: n });
  }
  return ranges.map(({ from, to }) => (from === to ? String(from) : `${from}–${to}`)).join(", ");
}

export default function EpisodeGuideEvidence({
  guide,
  onEdit,
  disabled,
}: {
  guide: Guide;
  onEdit?: () => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  if (!guide.episodes.length) return null;
  const episodes = [...guide.episodes].sort(
    (a, b) => a.number - b.number || a.source.localeCompare(b.source),
  );
  const seasonStart = episodes.find(
    (episode) => episode.number === 1 && episode.absoluteNumber != null,
  );
  const hasGuideRange = guide.firstAbsoluteNumber != null && guide.lastAbsoluteNumber != null;
  const officialUrl =
    browserExternalUrl(seasonStart?.evidenceUrl ?? "") ??
    episodes.map((episode) => browserExternalUrl(episode.evidenceUrl)).find(Boolean);
  const absolute = episodeRanges(
    episodes.flatMap((e) => (e.absoluteNumber == null ? [] : [e.absoluteNumber])),
  );
  const local = episodeRanges(episodes.map((e) => e.number));
  const releaseNumbering = episodes.some((e) => e.numbering === "releaseAbsolute");

  return (
    <section className="space-y-1.5 rounded-lg border border-primary/20 bg-primary/5 p-3 md:col-span-2">
      <h4 className="text-sm font-semibold">
        {t("resourceNaming.guide.title", { title: guide.seriesTitle, season: guide.season })}
      </h4>
      <p className="flex flex-wrap gap-x-4 text-sm">
        <span>{t("resourceNaming.guide.matchedLocal", { range: local })}</span>
        {absolute && <span>{t("resourceNaming.guide.matchedAbsolute", { range: absolute })}</span>}
      </p>
      {hasGuideRange ? (
        <p className="text-xs text-default-600">
          {t("resourceNaming.guide.officialRange", {
            first: guide.firstAbsoluteNumber,
            last: guide.lastAbsoluteNumber,
            season: guide.season,
          })}
        </p>
      ) : (
        seasonStart && (
          <p className="text-xs text-default-600">
            {t("resourceNaming.guide.boundary", {
              number: seasonStart.absoluteNumber,
              season: guide.season,
            })}
          </p>
        )
      )}
      {releaseNumbering && (
        <p className="text-xs text-default-600">{t("resourceNaming.guide.releaseAbsolute")}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {officialUrl && (
          <ExternalLink size="sm" href={officialUrl}>
            {t("resourceNaming.guide.source")}
          </ExternalLink>
        )}
        {onEdit && (
          <Button size="sm" variant="light" isDisabled={disabled} onPress={onEdit}>
            {t("resourceNaming.guide.editGroup")}
          </Button>
        )}
      </div>
      <Accordion isCompact className="px-0" itemClasses={{ title: "text-xs", trigger: "py-1" }}>
        <AccordionItem
          key="episodes"
          title={t("resourceNaming.guide.fileEvidence", { count: episodes.length })}
        >
          <ul className="space-y-2 text-xs">
            {episodes.map((episode) => {
              const url = browserExternalUrl(episode.evidenceUrl);
              const code = `S${String(guide.season).padStart(2, "0")}E${String(episode.number).padStart(2, "0")}`;
              return (
                <li key={`${episode.source}:${episode.number}`}>
                  <p className="break-all" dir="auto">
                    {episode.source}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3">
                    <code className="font-semibold">{code}</code>
                    {episode.absoluteNumber != null && (
                      <span>
                        {t("resourceNaming.guide.overallEpisode", {
                          number: episode.absoluteNumber,
                        })}
                      </span>
                    )}
                    {["season", "absolute", "releaseAbsolute"].includes(episode.numbering) && (
                      <span className="text-default-600">
                        {t(`resourceNaming.guide.numbering.${episode.numbering}`)}
                      </span>
                    )}
                    {url && (
                      <ExternalLink size="sm" href={url}>
                        {t("resourceNaming.guide.episodeSource", { code })}
                      </ExternalLink>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </AccordionItem>
      </Accordion>
    </section>
  );
}
