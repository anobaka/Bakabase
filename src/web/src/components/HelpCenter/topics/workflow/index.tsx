"use client";

import type { HelpTopicContentProps, WorkflowHelpSectionId } from "../../types";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import WhatIsSection from "./WhatIsSection";
import ExamplesSection from "./ExamplesSection";
import TriggersSection from "./TriggersSection";

import { Tabs } from "@/components/bakaui-next/advanced/Navigation";

const sectionIds: WorkflowHelpSectionId[] = ["whatIs", "examples", "triggers"];

const WorkflowTopic = ({ section, onNavigate }: HelpTopicContentProps) => {
  const { t } = useTranslation();
  const [activeSection, setActiveSection] = useState<WorkflowHelpSectionId>(
    section === "examples" || section === "triggers" ? section : "whatIs",
  );

  useEffect(() => {
    if (section === "whatIs" || section === "examples" || section === "triggers") {
      setActiveSection(section);
    }
  }, [section]);

  const panels = {
    whatIs: <WhatIsSection />,
    examples: <ExamplesSection />,
    triggers: <TriggersSection onNavigate={onNavigate} />,
  };

  return (
    <Tabs
      items={sectionIds.map((id) => ({
        key: id,
        label: t(`helpCenter.workflow.section.${id}`),
        content: panels[id],
      }))}
      label={t("helpCenter.topic.workflow")}
      value={activeSection}
      onValueChange={(id) => setActiveSection(id as WorkflowHelpSectionId)}
    />
  );
};

WorkflowTopic.displayName = "WorkflowTopic";

export default WorkflowTopic;
