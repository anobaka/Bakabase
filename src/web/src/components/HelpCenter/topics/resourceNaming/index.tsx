import { useTranslation } from "react-i18next";
import { LuFolder } from "react-icons/lu";

import { TopicCallout, TopicHeadline, TopicSteps } from "../../components/TopicBlocks";

import ExternalLink from "@/components/ExternalLink";

const k = (key: string) => `helpCenter.resourceNaming.${key}`;
const steps = ["scan", "identify", "apply"].map((id) => ({
  id,
  titleKey: k(`step.${id}.title`),
  descKey: k(`step.${id}.desc`),
}));

const examples = [
  {
    id: "seasons",
    source: "Zero.no.Tsukaima.(The.Familiar.of.Zero).(Seasons.1-4.+.OVA).BD.1080p.HEVC.x265.10bit",
    folders: [
      "ゼロの使い魔.合集/ゼロの使い魔.零之使魔.2006.TV",
      "ゼロの使い魔.合集/ゼロの使い魔 ～双月の騎士～.零之使魔 双月骑士.2007.TV",
      "ゼロの使い魔.合集/ゼロの使い魔 ～三美姫の輪舞～.零之使魔 三美姬的轮舞.2008.TV",
      "ゼロの使い魔.合集/ゼロの使い魔F.零之使魔F.2012.TV",
    ],
  },
  {
    id: "numbering",
    source: "Boku.no.Kokoro.no.Yabai.Yatsu.S01E13.…mkv",
    folders: ["僕の心のヤバイやつ.合集/僕の心のヤバイやつ(第2期).我心里危险的东西 第二季.2024.TV"],
    url: "https://bokuyaba-anime.com/news/detail/?id=1113589",
  },
  {
    id: "combined",
    source: "Date.A.Live.Date.A.Bullet.1080P",
    folders: ["デート・ア・バレット.约战狂三外传.2020.前後編.Movie.1080p.BluRay.AVC.FLAC"],
    url: "https://date-a-bullet.com/news/200710-4.php",
  },
];

export default function ResourceNamingTopic() {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4">
      <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />
      <TopicSteps steps={steps} />
      <TopicCallout textKey={k("guideCoverage")} />
      {examples.map(({ id, source, folders, url }) => (
        <section key={id} className="min-w-0 space-y-3">
          <h4 className="font-semibold text-[var(--bk-ink)]">{t(k(`example.${id}.title`))}</h4>
          <dl className="grid gap-x-3 gap-y-1 rounded-[var(--bk-radius)] bg-[var(--bk-raised)] p-[var(--bk-gap)] md:grid-cols-[8em_minmax(0,1fr)] md:gap-y-3">
            <dt className="font-medium text-[var(--bk-muted)]">{t(k("source"))}</dt>
            <dd className="min-w-0">
              <code className="text-xs [overflow-wrap:anywhere]">{source}</code>
            </dd>
            <dt className="font-medium text-[var(--bk-accent)] max-md:mt-2">{t(k("folders"))}</dt>
            <dd className="min-w-0">
              <ul className="space-y-2">
                {folders.map((folder) => (
                  <li key={folder} className="flex items-start gap-2">
                    <LuFolder aria-hidden className="mt-0.5 shrink-0 text-[var(--bk-accent)]" />
                    <code className="min-w-0 text-xs [overflow-wrap:anywhere]">{folder}</code>
                  </li>
                ))}
              </ul>
            </dd>
          </dl>
          <p>{t(k(`example.${id}.desc`))}</p>
          {url && (
            <ExternalLink
              className="max-w-full cursor-pointer gap-1 whitespace-normal text-[var(--bk-accent)]"
              href={url}
              size="sm"
            >
              {t(k(`example.${id}.link`))}
            </ExternalLink>
          )}
        </section>
      ))}
    </div>
  );
}
