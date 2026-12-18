"use client";

import type { TopicCard } from "../../components/TopicBlocks";

import {
  AiOutlineBulb,
  AiOutlineEye,
  AiOutlineLink,
  AiOutlinePlayCircle,
  AiOutlineThunderbolt,
} from "react-icons/ai";

import { TopicCallout, TopicCards, TopicHeadline } from "../../components/TopicBlocks";

const k = (key: string) => `helpCenter.resourceProfile.${key}`;

const areas: TopicCard[] = [
  {
    id: "matching",
    icon: <AiOutlineThunderbolt className="text-lg" />,
    titleKey: k("area.matching.title"),
    descKey: k("area.matching.desc"),
    tone: "warning",
  },
  {
    id: "display",
    icon: <AiOutlineEye className="text-lg" />,
    titleKey: k("area.display.title"),
    descKey: k("area.display.desc"),
  },
  {
    id: "playback",
    icon: <AiOutlinePlayCircle className="text-lg" />,
    titleKey: k("area.playback.title"),
    descKey: k("area.playback.desc"),
    tone: "success",
  },
  {
    id: "binding",
    icon: <AiOutlineLink className="text-lg" />,
    titleKey: k("area.binding.title"),
    descKey: k("area.binding.desc"),
    tone: "violet",
  },
];

const ResourceProfileTopic = () => (
  <div className="flex flex-col gap-4">
    <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />

    <TopicCards cards={areas} subtitleKey={k("area.subtitle")} titleKey={k("area.title")} />

    <TopicCallout
      icon={<AiOutlineBulb className="text-sm" />}
      textKey={k("priorityTip")}
      tone="primary"
    />
  </div>
);

ResourceProfileTopic.displayName = "ResourceProfileTopic";

export default ResourceProfileTopic;
