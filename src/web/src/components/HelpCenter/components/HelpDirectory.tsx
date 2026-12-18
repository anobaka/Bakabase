import type { HelpTarget, HelpTopicId } from "../types";

import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { LuChevronDown, LuChevronRight, LuSearch } from "react-icons/lu";

import { helpTopics } from "../topics";

import { Button, Input } from "@/components/bakaui-next/base";

interface DirectoryProps {
  id: string;
  topic: HelpTopicId;
  concept?: string;
  openTopic?: HelpTopicId;
  onExpand: (id?: HelpTopicId) => void;
  query: string;
  onQuery: (value: string) => void;
  onSelect: (target: HelpTarget) => void;
  expanded: boolean;
}

export default function HelpDirectory({
  id,
  topic,
  concept,
  openTopic,
  onExpand,
  query,
  onQuery,
  onSelect,
  expanded,
}: DirectoryProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const term = query.trim().toLowerCase();
  const matches = (key: string) => t(key).toLowerCase().includes(term);
  const items = helpTopics.flatMap((item) => {
    const match = matches(item.titleKey);
    const concepts = item.concepts?.filter((entry) =>
      term
        ? matches(entry.labelKey) ||
          (item.id === "localResourceHelp" && matches(`helpCenter.localResource.${entry.id}.title`))
        : item.id === openTopic,
    );

    return match || concepts?.length ? [{ item, concepts, match }] : [];
  });

  useEffect(() => {
    if (expanded) input.current?.focus();
  }, [expanded]);

  useEffect(() => {
    if (term && list.current) list.current.scrollTop = 0;
    else selected.current?.scrollIntoView?.({ block: "nearest" });
  }, [term, topic, concept, expanded]);

  const label = t("helpCenter.nav.search");

  return (
    <nav aria-label={t("helpCenter.nav.directory")} className="bk-guide-directory" id={id}>
      <Input
        ref={input}
        isClearable
        aria-label={label}
        autoComplete="off"
        placeholder={label}
        startContent={<LuSearch aria-hidden />}
        value={query}
        onClear={() => onQuery("")}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || !term) return;
          event.preventDefault();
          const first = items[0];

          if (first)
            onSelect({
              topic: first.item.id,
              concept: first.match ? undefined : first.concepts?.[0]?.id,
            });
        }}
        onValueChange={onQuery}
      />
      <div ref={list} className="bk-guide-index">
        {items.length === 0 && (
          <div className="bk-guide-empty" role="status">
            <p>{t("helpCenter.nav.empty")}</p>
            <Button
              intent="secondary"
              size="sm"
              onPress={() => {
                onQuery("");
                input.current?.focus();
              }}
            >
              {t("helpCenter.nav.clear")}
            </Button>
          </div>
        )}
        {items.map(({ item, concepts }) => {
          const isTopic = item.id === topic;
          const open = !!concepts?.length;
          const current = isTopic && (!concept || !open);

          return (
            <div key={item.id}>
              {!term && item.group && <h3>{t(`helpCenter.nav.${item.group}`)}</h3>}
              <div className="flex items-center">
                <Button
                  ref={current ? selected : undefined}
                  aria-current={current ? "page" : undefined}
                  className="bk-help-entry"
                  intent="ghost"
                  size="sm"
                  startContent={item.icon}
                  onPress={() => onSelect({ topic: item.id })}
                >
                  <span>{t(item.titleKey)}</span>
                </Button>
                {item.concepts?.length && !term ? (
                  <Button
                    iconOnly
                    aria-expanded={open}
                    aria-label={t("helpCenter.nav.terms", { topic: t(item.titleKey) })}
                    intent="ghost"
                    size="sm"
                    onPress={() => onExpand(open ? undefined : item.id)}
                  >
                    {open ? <LuChevronDown aria-hidden /> : <LuChevronRight aria-hidden />}
                  </Button>
                ) : null}
              </div>
              {open && (
                <div className="bk-guide-terms">
                  {item.conceptGroupLabelKey && <p>{t(item.conceptGroupLabelKey)}</p>}
                  {concepts.map((entry) => {
                    const active = isTopic && concept === entry.id;

                    return (
                      <Button
                        key={entry.id}
                        ref={active ? selected : undefined}
                        aria-current={active ? "page" : undefined}
                        className="bk-help-entry bk-help-concept"
                        intent="ghost"
                        size="sm"
                        onPress={() => onSelect({ topic: item.id, concept: entry.id })}
                      >
                        {t(entry.labelKey)}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );
}
