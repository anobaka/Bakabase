"use client";

import type { HelpTopicContentProps } from "../../types";

import { AiOutlineAppstore, AiOutlineFilter, AiOutlinePieChart } from "react-icons/ai";

import { TopicCallout, TopicCards, TopicFlow, TopicHeadline } from "../../components/TopicBlocks";
import { GuideComparison, GuideExamples, GuideTabs } from "../GuideSections";

const k = (key: string) => `helpCenter.collection.${key}`;
const flow = ["define", "gather", "track", "acquire"].map((id) => ({
  id,
  titleKey: k(`flow.${id}.title`),
  descKey: k(`flow.${id}.desc`),
}));
const cards = [
  {
    id: "membership",
    icon: <AiOutlineAppstore className="text-lg" />,
    titleKey: k("card.membership.title"),
    descKey: k("card.membership.desc"),
  },
  {
    id: "criteria",
    icon: <AiOutlineFilter className="text-lg" />,
    titleKey: k("card.criteria.title"),
    descKey: k("card.criteria.desc"),
  },
  {
    id: "progress",
    icon: <AiOutlinePieChart className="text-lg" />,
    titleKey: k("card.progress.title"),
    descKey: k("card.progress.desc"),
  },
];

const CollectionTopic = ({ section }: HelpTopicContentProps) => (
  <GuideTabs
    panels={{
      whatIs: (
        <>
          <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />
          <TopicFlow steps={flow} titleKey={k("flow.title")} />
          <TopicCards cards={cards} columns={3} titleKey={k("card.title")} />
          <TopicCallout textKey={k("boundary")} tone="primary" />
        </>
      ),
      examples: <GuideExamples examples={["series", "author"]} topic="collection" />,
      comparison: <GuideComparison rows={["files", "checklist", "downloads"]} topic="collection" />,
    }}
    section={section}
    topic="collection"
  />
);

export default CollectionTopic;
