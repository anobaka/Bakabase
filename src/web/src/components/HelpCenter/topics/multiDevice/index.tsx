"use client";

import type { HelpTopicContentProps, MultiDeviceHelpSectionId } from "../../types";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import BrowseSection from "./BrowseSection";
import DataSyncSection from "./dataSync/DataSyncSection";
import { mdk } from "./devices";
import OverviewSection from "./OverviewSection";
import SetupSection from "./SetupSection";
import SwitchSection from "./SwitchSection";

import { Tabs } from "@/components/bakaui-next/advanced/Navigation";

export const multiDeviceSections: MultiDeviceHelpSectionId[] = [
  "whatIs",
  "browse",
  "switch",
  "setup",
  "dataSync",
];

const isSection = (value?: string): value is MultiDeviceHelpSectionId =>
  multiDeviceSections.includes(value as MultiDeviceHelpSectionId);

/**
 * Using Bakabase on several devices of one network: every device is its own server with
 * its own storage, and a computer can reach the others in two ways — the merged
 * resources from managed devices, and switching its window to a device it manages.
 */
const MultiDeviceTopic = ({ section, onNavigate }: HelpTopicContentProps) => {
  const { t } = useTranslation();
  const [activeSection, setActiveSection] = useState<MultiDeviceHelpSectionId>(
    isSection(section) ? section : "whatIs",
  );

  useEffect(() => {
    if (isSection(section)) setActiveSection(section);
  }, [section]);

  const panels = {
    whatIs: <OverviewSection onNavigate={onNavigate} onShowSection={setActiveSection} />,
    browse: <BrowseSection onNavigate={onNavigate} />,
    switch: <SwitchSection onNavigate={onNavigate} />,
    setup: <SetupSection onNavigate={onNavigate} />,
    dataSync: <DataSyncSection onNavigate={onNavigate} />,
  };

  return (
    <Tabs
      items={multiDeviceSections.map((id) => ({
        key: id,
        label: t(mdk(`section.${id}`)),
        content: panels[id],
      }))}
      label={t("helpCenter.topic.multiDevice")}
      value={activeSection}
      onValueChange={(id) => setActiveSection(id as MultiDeviceHelpSectionId)}
    />
  );
};

MultiDeviceTopic.displayName = "MultiDeviceTopic";

export default MultiDeviceTopic;
