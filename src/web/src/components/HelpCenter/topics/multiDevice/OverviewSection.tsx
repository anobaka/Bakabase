"use client";

import type { MultiDeviceHelpSectionId } from "../../types";

import { useTranslation } from "react-i18next";
import {
  AiOutlineAppstore,
  AiOutlineCloudServer,
  AiOutlineCluster,
  AiOutlineHdd,
  AiOutlineSafety,
  AiOutlineSwap,
} from "react-icons/ai";

import { TopicCallout, TopicCards, TopicHeadline } from "../../components/TopicBlocks";

import { mdk } from "./devices";
import NetworkDiagram from "./NetworkDiagram";
import OpenPageButton, { MANAGEMENT_ROUTE, MAP_ROUTE, RESOURCE_ROUTE } from "./OpenPageButton";

import { Button } from "@/components/bakaui-next";

const pillars = [
  { id: "server", icon: <AiOutlineCloudServer className="text-lg" /> },
  { id: "storage", icon: <AiOutlineHdd className="text-lg" /> },
  { id: "reach", icon: <AiOutlineCluster className="text-lg" /> },
].map(({ id, icon }) => ({
  id,
  icon,
  titleKey: mdk(`pillar.${id}.title`),
  descKey: mdk(`pillar.${id}.desc`),
}));

const ways = [
  {
    id: "browse" as const,
    icon: <AiOutlineAppstore className="text-lg" />,
    route: RESOURCE_ROUTE,
    openKey: mdk("open.resources"),
    tone: "border-primary/25 bg-primary/5",
    chip: "bg-primary/10 text-primary",
  },
  {
    id: "switch" as const,
    icon: <AiOutlineSwap className="text-lg" />,
    route: MANAGEMENT_ROUTE,
    openKey: mdk("open.management"),
    tone: "border-warning/30 bg-warning/5",
    chip: "bg-warning/15 text-warning-700 dark:text-warning",
  },
];

const comparisonRows = ["see", "do", "play", "access"];

/**
 * A thumbnail of the device map: this device in the middle, lines out to the others in the
 * colours the map uses — data sync in the primary colour, management amber. Decoration beside the words.
 */
const MiniMap = () => (
  <svg aria-hidden className="h-20 w-28 shrink-0 self-center" viewBox="0 0 112 80">
    <path className="stroke-primary" d="M56 40 L18 16" strokeWidth={2} />
    <path className="stroke-warning" d="M56 40 L94 16" strokeWidth={2.5} />
    <path className="stroke-primary" d="M56 40 L94 64" strokeDasharray="4 3" strokeWidth={2} />
    <path className="stroke-warning" d="M56 40 L18 64" strokeWidth={2.5} />
    {[
      [18, 16],
      [94, 16],
      [94, 64],
      [18, 64],
    ].map(([cx, cy]) => (
      <rect
        key={`${cx}-${cy}`}
        className="fill-content1 stroke-default-400"
        height={14}
        rx={4}
        strokeWidth={1.5}
        width={22}
        x={cx - 11}
        y={cy - 7}
      />
    ))}
    <rect
      className="fill-primary-50 stroke-primary"
      height={20}
      rx={5}
      strokeWidth={2}
      width={32}
      x={40}
      y={30}
    />
  </svg>
);

const OverviewSection = ({
  onNavigate,
  onShowSection,
}: {
  onNavigate?: (path: string) => void;
  onShowSection: (id: MultiDeviceHelpSectionId) => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="@container flex flex-col gap-5">
      <TopicHeadline introKey={mdk("intro")} titleKey={mdk("headline")} />

      <NetworkDiagram />

      <TopicCards cards={pillars} columns={3} titleKey={mdk("pillar.title")} />

      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">{t(mdk("ways.title"))}</h4>
        <div className="grid grid-cols-1 gap-2 @min-[40rem]:grid-cols-2">
          {ways.map((way) => (
            <div
              key={way.id}
              className={`flex flex-col gap-2 rounded-lg border p-3 ${way.tone}`}
              data-way={way.id}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${way.chip}`}
                >
                  {way.icon}
                </span>
                <span className="text-sm font-semibold">{t(mdk(`ways.${way.id}.title`))}</span>
              </div>
              <p className="text-sm text-[var(--bk-text)]">{t(mdk(`ways.${way.id}.desc`))}</p>
              <p className="text-sm text-[var(--bk-muted)]">{t(mdk(`ways.${way.id}.where`))}</p>
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                <Button intent="ghost" size="sm" onPress={() => onShowSection(way.id)}>
                  {t(mdk("ways.more"))}
                </Button>
                <OpenPageButton labelKey={way.openKey} route={way.route} onNavigate={onNavigate} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section
        className="flex flex-col gap-3 rounded-lg border border-default-200 p-3 @min-[30rem]:flex-row @min-[30rem]:items-center"
        data-testid="multi-device-map-link"
      >
        <MiniMap />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h4 className="text-sm font-medium">{t(mdk("map.title"))}</h4>
          <p className="text-sm text-[var(--bk-text)]">{t(mdk("map.desc"))}</p>
          <div className="pt-1">
            <OpenPageButton labelKey={mdk("open.map")} route={MAP_ROUTE} onNavigate={onNavigate} />
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">{t(mdk("compare.title"))}</h4>
        <div className="@container overflow-hidden rounded-lg border border-[var(--bk-line)]">
          <table
            aria-label={t(mdk("compare.title"))}
            className="w-full text-left text-sm @max-[32rem]:block"
          >
            <thead className="bg-[var(--bk-raised)] @max-[32rem]:sr-only">
              <tr>
                <th className="p-2.5 font-medium" scope="col">
                  <span className="sr-only">{t(mdk("compare.column.aspect"))}</span>
                </th>
                {ways.map((way) => (
                  <th key={way.id} className="p-2.5 font-medium" scope="col">
                    {t(mdk(`ways.${way.id}.title`))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="@max-[32rem]:block">
              {comparisonRows.map((row) => (
                <tr
                  key={row}
                  className="border-t border-[var(--bk-line)] align-top @max-[32rem]:block @max-[32rem]:first:border-0"
                >
                  <th
                    className="p-3 font-semibold text-[var(--bk-ink)] @max-[32rem]:block @max-[32rem]:bg-[var(--bk-raised)]"
                    scope="row"
                  >
                    {t(mdk(`compare.${row}.aspect`))}
                  </th>
                  {ways.map((way) => (
                    <td key={way.id} className="p-3 text-[var(--bk-text)] @max-[32rem]:block">
                      <span aria-hidden className="hidden font-semibold @max-[32rem]:block">
                        {t(mdk(`ways.${way.id}.title`))}
                      </span>
                      {t(mdk(`compare.${row}.${way.id}`))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <TopicCallout icon={<AiOutlineSafety />} textKey={mdk("trust")} tone="primary" />
    </div>
  );
};

OverviewSection.displayName = "OverviewSection";

export default OverviewSection;
