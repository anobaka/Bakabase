"use client";

import type { HelpSectionId, HelpTarget, HelpTopicId } from "./types";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuBookOpen, LuList, LuArrowLeft } from "react-icons/lu";

import HelpDirectory from "./components/HelpDirectory";
import { getGuideLinks, guideHomeUrl } from "./guideLinks";
import { helpTopics } from "./topics";
import "./guide.css";

import ExternalLink from "@/components/ExternalLink";
import { Button } from "@/components/bakaui-next/base";
import { Modal } from "@/components/bakaui";
import { trackAnalyticsEvent } from "@/services/Analytics";

export interface HelpCenterModalProps extends HelpTarget {
  visible: boolean;
  onClose: () => void;
  /** First-run guides stay open until the reader closes them or follows a page link. */
  firstRun?: boolean;
  /**
   * Takes over when a link inside the help center goes to a page of the app, from any topic
   * the reader has moved to. The host then closes the help center itself. Without it the
   * page is opened and the help center closes (`onClose`), which cannot tell a reader who
   * went somewhere from one who simply closed it — a host that must (the startup notices,
   * which put off what is left once the reader has gone to a page) passes this.
   */
  onNavigate?: (path: string) => void;
}

interface ActiveEntry {
  topicId: HelpTopicId;
  /** Undefined = the topic's overview entry is selected. */
  conceptId?: string;
  /** A tab asked for by a link inside the help center (`onOpenTopic`). */
  section?: HelpSectionId;
}

/**
 * The help center host: a left navigation of topics and their concepts, and a
 * right pane with the selected entry's content. Content is rendered by topic
 * components so the same content can later be hosted by a standalone page.
 */
const HelpCenterModal = ({
  visible,
  onClose,
  topic,
  section,
  concept,
  firstRun,
  onNavigate,
}: HelpCenterModalProps) => {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage || i18n.language;
  const directoryId = useId();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const article = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const initialTopicId = topic ?? helpTopics[0]!.id;
  const [openTopic, setOpenTopic] = useState<HelpTopicId | undefined>(initialTopicId);
  const [active, setActive] = useState<ActiveEntry>({
    topicId: initialTopicId,
    conceptId: concept,
  });

  const activeTopic = helpTopics.find((item) => item.id === active.topicId) ?? helpTopics[0]!;
  const { Content, ConceptContent } = activeTopic;
  const conceptId = activeTopic.concepts?.find((item) => item.id === active.conceptId)?.id;
  const links = getGuideLinks(activeTopic.id, language, conceptId);
  const select = (target: HelpTarget) => {
    const topicId = target.topic ?? active.topicId;

    setOpenTopic(topicId);
    setActive({
      topicId,
      conceptId: target.concept,
      section: target.section,
    });
    setQuery("");
    setExpanded(false);
  };

  // Wait for the narrow-screen directory to hide before focusing the article.
  const initialEntry = useRef(active);

  useEffect(() => {
    if (active === initialEntry.current || !article.current) return;
    article.current.scrollTop = 0;
    article.current.focus({ preventScroll: true });
  }, [active]);

  const openPage = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.location.hash = path;
      onClose();
    }
  };

  useEffect(() => {
    if (visible)
      trackAnalyticsEvent("help_opened", { topic: active.topicId, first_run: !!firstRun });
  }, [visible, active.topicId, firstRun]);
  const complete = () => {
    trackAnalyticsEvent("help_completed", { topic: active.topicId, first_run: !!firstRun });
    onClose();
  };

  return (
    <Modal
      aria-describedby={directoryId + "-topic"}
      className="bk-guide"
      classNames={{
        header: "bk-guide-header",
        body: "bk-guide-body",
        footer: "bk-guide-footer",
        closeButton: "bk-guide-close",
      }}
      footer={
        firstRun ? (
          <div className="flex justify-end w-full">
            <Button intent="secondary" onPress={complete}>
              {t("common.action.close")}
            </Button>
          </div>
        ) : (
          false
        )
      }
      isDismissable={!firstRun}
      isKeyboardDismissDisabled={expanded || !!query}
      size="6xl"
      title={
        <div className="flex items-center gap-2">
          <span aria-hidden className="bk-guide-brand" />
          <h2>{t("helpCenter.title")}</h2>
        </div>
      }
      visible={visible}
      onClose={onClose}
    >
      <div
        className="bk-guide-layout"
        data-directory={expanded || undefined}
        onKeyDownCapture={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing || (!query && !expanded))
            return;
          event.preventDefault();
          event.stopPropagation();
          if (query) setQuery("");
          else {
            setExpanded(false);
            menu.current?.focus();
          }
        }}
      >
        <Button
          ref={menu}
          aria-controls={directoryId}
          aria-expanded={expanded}
          className="bk-guide-menu"
          intent="ghost"
          size="sm"
          startContent={expanded ? <LuArrowLeft aria-hidden /> : <LuList aria-hidden />}
          onPress={() => {
            if (expanded) setQuery("");
            setExpanded(!expanded);
          }}
        >
          {t(expanded ? "helpCenter.nav.back" : "helpCenter.nav.directory")}
          <span>{t(activeTopic.titleKey)}</span>
        </Button>
        <HelpDirectory
          concept={conceptId}
          expanded={expanded}
          id={directoryId}
          openTopic={openTopic}
          query={query}
          topic={activeTopic.id}
          onExpand={setOpenTopic}
          onQuery={setQuery}
          onSelect={select}
        />
        <div
          ref={article}
          aria-label={t(activeTopic.titleKey)}
          className="bk-guide-article"
          role="region"
          tabIndex={-1}
        >
          <span className="sr-only" id={directoryId + "-topic"}>
            {t(activeTopic.titleKey)}
          </span>
          <nav aria-label={t("helpCenter.nav.related")} className="bk-guide-links">
            <ExternalLink href={guideHomeUrl(language)}>
              <LuBookOpen aria-hidden />
              {t("helpCenter.guide.home")}
            </ExternalLink>
            {links.map(({ href, labelKey }) => (
              <ExternalLink key={href} href={href}>
                {t(labelKey)}
              </ExternalLink>
            ))}
          </nav>
          {conceptId != undefined && ConceptContent ? (
            <ConceptContent conceptId={conceptId} onNavigate={openPage} />
          ) : (
            <Content
              firstRun={firstRun}
              section={active.section ?? (active.topicId === initialTopicId ? section : undefined)}
              onNavigate={openPage}
              onOpenTopic={select}
            />
          )}
        </div>
      </div>
    </Modal>
  );
};

HelpCenterModal.displayName = "HelpCenterModal";

export default HelpCenterModal;
