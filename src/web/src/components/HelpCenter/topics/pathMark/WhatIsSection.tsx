"use client";

import type { TreeLine } from "./DirectoryTree";

import { useTranslation } from "react-i18next";
import { AiOutlineArrowRight, AiOutlineFileAdd, AiOutlineTags } from "react-icons/ai";
import { MdVideoLibrary } from "react-icons/md";

import { TopicCallout, TopicCards, TopicFlow, TopicHeadline } from "../../components/TopicBlocks";

import DirectoryTree, { markTypeColors } from "./DirectoryTree";

const k = (key: string) => `helpCenter.pathMark.whatIs.${key}`;

/** The same sample tree as the movieGenre example, kept small for the diagram. */
const diagramTree: TreeLine[] = [
  {
    depth: 0,
    kind: "dir",
    nameKey: "helpCenter.pathMark.node.movies",
    mark: "mediaLibrary",
    badgeKey: "helpCenter.pathMark.badge.libraryMovies",
  },
  {
    depth: 1,
    kind: "dir",
    nameKey: "helpCenter.pathMark.node.scifi",
    mark: "property",
    badgeKey: "helpCenter.pathMark.badge.genreDynamic",
  },
  { depth: 2, kind: "dir", nameKey: "helpCenter.pathMark.node.interstellar", mark: "resource" },
  {
    depth: 1,
    kind: "dir",
    nameKey: "helpCenter.pathMark.node.drama",
    mark: "property",
    badgeKey: "helpCenter.pathMark.badge.genreDynamic",
  },
  { depth: 2, kind: "dir", nameKey: "helpCenter.pathMark.node.shawshank", mark: "resource" },
];

const markTypeCards = (
  [
    { id: "resource", icon: <AiOutlineFileAdd />, tone: "success" },
    { id: "property", icon: <AiOutlineTags />, tone: "warning" },
    { id: "mediaLibrary", icon: <MdVideoLibrary />, tone: "violet" },
  ] as const
).map((card) => ({
  ...card,
  titleKey: k(`markTypes.${card.id}.name`),
  descKey: k(`markTypes.${card.id}.desc`),
}));

const steps = ["step1", "step2", "step3"].map((id) => ({
  id,
  titleKey: k(`workflow.${id}.title`),
  descKey: k(`workflow.${id}.desc`),
}));

const results = [
  { key: "resultResources", dot: markTypeColors.resource },
  { key: "resultProperties", dot: markTypeColors.property },
  { key: "resultLibrary", dot: markTypeColors.mediaLibrary },
];

const WhatIsSection = () => {
  const { t } = useTranslation();

  return (
    <div className="@container flex flex-col gap-4">
      <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />

      <div className="flex flex-col gap-2 @min-[40rem]:flex-row">
        <section className="min-w-0 flex-1">
          <h4 className="mb-2 text-sm font-semibold">{t(k("diagram.treeTitle"))}</h4>
          <DirectoryTree lines={diagramTree} />
        </section>
        <AiOutlineArrowRight
          aria-hidden
          className="shrink-0 self-center rotate-90 text-xl text-[var(--bk-accent)] @min-[40rem]:rotate-0"
        />
        <section className="flex min-w-0 flex-1 flex-col">
          <h4 className="mb-2 text-sm font-semibold">{t(k("diagram.resultTitle"))}</h4>
          <div className="flex flex-1 flex-col justify-center gap-3 rounded-lg border border-[var(--bk-line)] bg-[var(--bk-bg)] p-3">
            <ul className="flex flex-col gap-2">
              {results.map(({ key, dot }) => (
                <li key={key} className="flex items-start gap-2">
                  <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot}`} />
                  {t(k(`diagram.${key}`))}
                </li>
              ))}
            </ul>
            <p className="text-xs text-[var(--bk-muted)]">{t(k("diagram.resultNote"))}</p>
          </div>
        </section>
      </div>

      <TopicCards cards={markTypeCards} columns={3} titleKey={k("markTypes.title")} />
      <TopicCallout textKey={k("markTypes.resourceIsCore")} tone="primary" />
      <TopicFlow steps={steps} titleKey={k("workflow.title")} />
      <TopicCallout textKey={k("workflow.syncNote")} tone="warning" />
    </div>
  );
};

WhatIsSection.displayName = "WhatIsSection";

export default WhatIsSection;
