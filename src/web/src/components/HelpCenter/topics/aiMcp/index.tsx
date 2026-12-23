"use client";

import type { HelpTopicContentProps } from "../../types";

import { useTranslation } from "react-i18next";
import {
  AiOutlineApi,
  AiOutlineMessage,
  AiOutlineRobot,
  AiOutlineSafetyCertificate,
  AiOutlineSearch,
  AiOutlineSetting,
  AiOutlineTags,
} from "react-icons/ai";

import { TopicCallout, TopicCards, TopicFlow, TopicHeadline } from "../../components/TopicBlocks";

import { Button } from "@/components/bakaui-next/base";

const k = (key: string) => `helpCenter.aiMcp.${key}`;

const setupSteps = [
  { id: "open", titleKey: k("step.open.title"), descKey: k("step.open.desc") },
  { id: "copy", titleKey: k("step.copy.title"), descKey: k("step.copy.desc") },
  { id: "ask", titleKey: k("step.ask.title"), descKey: k("step.ask.desc") },
];

const scenarioCards = [
  {
    id: "search",
    icon: <AiOutlineSearch className="text-lg" />,
    titleKey: k("scenario.search.title"),
    descKey: k("scenario.search.desc"),
    tone: "primary",
  },
  {
    id: "organize",
    icon: <AiOutlineTags className="text-lg" />,
    titleKey: k("scenario.organize.title"),
    descKey: k("scenario.organize.desc"),
    tone: "success",
  },
  {
    id: "automate",
    icon: <AiOutlineApi className="text-lg" />,
    titleKey: k("scenario.automate.title"),
    descKey: k("scenario.automate.desc"),
    tone: "violet",
  },
];

const promptExampleKeys = ["p1", "p2", "p3", "p4"] as const;

const AiMcpTopic = ({ onNavigate }: HelpTopicContentProps) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-5">
      <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />

      <TopicCallout
        icon={<AiOutlineApi className="text-sm" />}
        textKey={k("fullApiCallout")}
        tone="primary"
      />

      <TopicCards
        cards={scenarioCards}
        columns={3}
        subtitleKey={k("scenario.subtitle")}
        titleKey={k("scenario.title")}
      />

      <TopicFlow steps={setupSteps} titleKey={k("step.title")} />

      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">{t(k("examples.title"))}</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          {promptExampleKeys.map((key) => (
            <div
              key={key}
              className="rounded-lg border border-default-200/80 bg-content2/50 px-3 py-2 text-xs leading-relaxed text-default-700"
            >
              “{t(k(`examples.${key}`))}”
            </div>
          ))}
        </div>
      </div>

      {onNavigate && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            intent="primary"
            size="sm"
            startContent={<AiOutlineSetting />}
            onPress={() => onNavigate("/ai/configuration")}
          >
            {t(k("action.openMcpSettings"))}
          </Button>
          <Button
            intent="ghost"
            size="sm"
            startContent={<AiOutlineMessage />}
            onPress={() => onNavigate("/ai/chat")}
          >
            {t(k("action.openBuiltInChat"))}
          </Button>
        </div>
      )}

      <TopicCallout
        icon={<AiOutlineSafetyCertificate className="text-sm" />}
        textKey={k("safetyNote")}
        tone="warning"
      />

      <TopicCallout
        icon={<AiOutlineRobot className="text-sm" />}
        textKey={k("clientsNote")}
        tone="default"
      />
    </div>
  );
};

AiMcpTopic.displayName = "AiMcpTopic";

export default AiMcpTopic;
