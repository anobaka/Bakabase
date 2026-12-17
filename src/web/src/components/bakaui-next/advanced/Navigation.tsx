import type { ReactNode } from "react";

import { Accordion as HeroAccordion, AccordionItem, Tab, Tabs as HeroTabs } from "@heroui/react";
import { LuChevronDown } from "react-icons/lu";

interface Panel {
  key: string;
  label: string;
  disabled?: boolean;
  content?: ReactNode;
}

export interface TabsProps {
  label: string;
  items: readonly Panel[];
  value: string;
  onValueChange: (value: string) => void;
}

export function Tabs({ label, items, value, onValueChange }: TabsProps) {
  // The v2 tab cursor looks up a CSS selector derived from each key. Encode
  // arbitrary keys (paths, names with quotes) only at this boundary.
  return (
    <HeroTabs
      disableAnimation
      aria-label={label}
      classNames={{
        base: "bk-tabs",
        tabList: "bk-tab-list",
        tab: "bk-tab",
        tabContent: "bk-tab-label",
        panel: "bk-tab-panel",
      }}
      disabledKeys={items
        .filter((item) => item.disabled)
        .map((item) => encodeURIComponent(item.key))}
      selectedKey={encodeURIComponent(value)}
      onSelectionChange={(key) => onValueChange(decodeURIComponent(String(key)))}
    >
      {items.map((item) => (
        <Tab key={encodeURIComponent(item.key)} title={item.label}>
          {item.content}
        </Tab>
      ))}
    </HeroTabs>
  );
}

export interface AccordionProps {
  items: readonly (Panel & { content: ReactNode })[];
  multiple?: boolean;
}

export function Accordion({ items, multiple = false }: AccordionProps) {
  return (
    <HeroAccordion
      disableAnimation
      disableIndicatorAnimation
      className="bk-accordion"
      disabledKeys={items.filter((item) => item.disabled).map((item) => item.key)}
      itemClasses={{
        base: "bk-accordion-item",
        heading: "bk-accordion-heading",
        trigger: "bk-accordion-trigger",
        title: "bk-accordion-title",
        titleWrapper: "bk-accordion-caption",
        indicator: "bk-accordion-icon",
        content: "bk-accordion-content",
      }}
      selectionMode={multiple ? "multiple" : "single"}
      showDivider={false}
    >
      {items.map((item) => (
        <AccordionItem
          key={item.key}
          aria-label={item.label}
          indicator={<LuChevronDown aria-hidden size={16} />}
          title={item.label}
        >
          {item.content}
        </AccordionItem>
      ))}
    </HeroAccordion>
  );
}
