"use client";

import type { HelpTopicContentProps } from "../../types";

import { AiOutlineBell, AiOutlineDownload, AiOutlineSync } from "react-icons/ai";

import { TopicCallout, TopicCards, TopicFlow, TopicHeadline } from "../../components/TopicBlocks";
import { GuideComparison, GuideExamples, GuideTabs } from "../GuideSections";

const k = (key: string) => `helpCenter.subscription.${key}`;
const flow = ["source", "check", "collect", "acquire"].map((id) => ({
  id,
  titleKey: k(`flow.${id}.title`),
  descKey: k(`flow.${id}.desc`),
}));
const cards = [
  {
    id: "check",
    icon: <AiOutlineSync className="text-lg" />,
    titleKey: k("card.check.title"),
    descKey: k("card.check.desc"),
  },
  {
    id: "notify",
    icon: <AiOutlineBell className="text-lg" />,
    titleKey: k("card.notify.title"),
    descKey: k("card.notify.desc"),
  },
  {
    id: "acquire",
    icon: <AiOutlineDownload className="text-lg" />,
    titleKey: k("card.acquire.title"),
    descKey: k("card.acquire.desc"),
  },
];

const SubscriptionTopic = ({ section }: HelpTopicContentProps) => (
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
      examples: (
        <>
          <GuideExamples examples={["catalog", "feed"]} topic="subscription" />
          <TopicCallout textKey={k("examples.target")} tone="primary" />
        </>
      ),
      comparison: (
        <GuideComparison rows={["bookmarks", "checklist", "downloads"]} topic="subscription" />
      ),
    }}
    section={section}
    topic="subscription"
  />
);

export default SubscriptionTopic;
