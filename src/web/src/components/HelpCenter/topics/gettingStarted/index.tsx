"use client";

import type { HelpTopicContentProps } from "../../types";

import { useTranslation } from "react-i18next";
import {
  AiOutlineCloudDownload,
  AiOutlineFolderOpen,
  AiOutlineProfile,
  AiOutlineRobot,
  AiOutlineSearch,
  AiOutlineSetting,
  AiOutlineSwap,
  AiOutlineTool,
} from "react-icons/ai";

import { TopicCallout, TopicCards, TopicHeadline, TopicFlow } from "../../components/TopicBlocks";
import { LocalResourceQuestions } from "../localResourceHelp";

import { Button } from "@/components/bakaui-next/base";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";

const k = (key: string) => `helpCenter.gettingStarted.${key}`;

/**
 * Replaces the old eight-slide onboarding carousel. Same ground covered, but as a
 * page you can come back to and skim, rather than a one-shot sequence that had to be
 * "viewed again" from a settings row.
 */
const capabilityCards = [
  {
    id: "aiMcp",
    icon: <AiOutlineRobot className="text-lg" />,
    titleKey: k("capability.aiMcp.title"),
    descKey: k("capability.aiMcp.desc"),
    tone: "violet",
  },
  {
    id: "pathMark",
    icon: <AiOutlineFolderOpen className="text-lg" />,
    titleKey: k("capability.pathMark.title"),
    descKey: k("capability.pathMark.desc"),
    tone: "success",
  },
  {
    id: "resourceProfile",
    icon: <AiOutlineProfile className="text-lg" />,
    titleKey: k("capability.resourceProfile.title"),
    descKey: k("capability.resourceProfile.desc"),
    tone: "primary",
  },
  {
    id: "browsing",
    icon: <AiOutlineSearch className="text-lg" />,
    titleKey: k("capability.browsing.title"),
    descKey: k("capability.browsing.desc"),
    tone: "violet",
  },
  {
    id: "fileProcessor",
    icon: <AiOutlineTool className="text-lg" />,
    titleKey: k("capability.fileProcessor.title"),
    descKey: k("capability.fileProcessor.desc"),
    tone: "warning",
  },
  {
    id: "downloader",
    icon: <AiOutlineCloudDownload className="text-lg" />,
    titleKey: k("capability.downloader.title"),
    descKey: k("capability.downloader.desc"),
    tone: "primary",
  },
  {
    id: "fileMover",
    icon: <AiOutlineSwap className="text-lg" />,
    titleKey: k("capability.fileMover.title"),
    descKey: k("capability.fileMover.desc"),
    tone: "success",
  },
];

const firstSteps = [
  { id: "mark", titleKey: k("step.mark.title"), descKey: k("step.mark.desc") },
  { id: "sync", titleKey: k("step.sync.title"), descKey: k("step.sync.desc") },
  { id: "browse", titleKey: k("step.browse.title"), descKey: k("step.browse.desc") },
];

const GettingStartedTopic = ({ onNavigate, onOpenTopic }: HelpTopicContentProps) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-5">
      <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />

      <TopicFlow steps={firstSteps} titleKey={k("step.title")} />
      {(onNavigate || onOpenTopic) && (
        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <Button
              intent="primary"
              size="sm"
              startContent={<AiOutlineFolderOpen />}
              onPress={() => onNavigate(quickImportPath())}
            >
              {t("helpCenter.localResource.action.preview")}
            </Button>
          )}
          {onOpenTopic && (
            <Button
              intent="ghost"
              size="sm"
              startContent={<AiOutlineRobot />}
              onPress={() => onOpenTopic({ topic: "aiMcp" })}
            >
              {t(k("action.exploreAiMcp"))}
            </Button>
          )}
        </div>
      )}
      <LocalResourceQuestions onOpenTopic={onOpenTopic} />

      <TopicCards
        cards={capabilityCards}
        columns={3}
        subtitleKey={k("capability.subtitle")}
        titleKey={k("capability.title")}
      />

      <TopicCallout
        icon={<AiOutlineSetting className="text-sm" />}
        textKey={k("footerHint")}
        tone="primary"
      />

      <p className="text-sm text-[var(--bk-muted)]">{t(k("navHint"))}</p>
    </div>
  );
};

GettingStartedTopic.displayName = "GettingStartedTopic";

export default GettingStartedTopic;
