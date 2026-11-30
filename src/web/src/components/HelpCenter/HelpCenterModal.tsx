"use client";

import type { HelpSectionId, HelpTarget, HelpTopicId } from "./types";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineQuestionCircle } from "react-icons/ai";

import { helpTopics } from "./topics";

import { Button, Modal } from "@/components/bakaui";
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
  const { t } = useTranslation();
  const initialTopicId = topic ?? helpTopics[0]!.id;
  const [active, setActive] = useState<ActiveEntry>({
    topicId: initialTopicId,
    conceptId: concept,
  });
  const revealActiveEntry = useCallback((element: HTMLButtonElement | null) => {
    element?.scrollIntoView?.({ block: "nearest" });
  }, []);

  const activeTopic = helpTopics.find((item) => item.id === active.topicId) ?? helpTopics[0]!;
  const { Content, ConceptContent } = activeTopic;
  const conceptId = activeTopic.concepts?.find((item) => item.id === active.conceptId)?.id;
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
      footer={
        firstRun ? (
          <div className="flex justify-end w-full">
            <Button variant="flat" onPress={complete}>
              {t("common.action.close")}
            </Button>
          </div>
        ) : (
          false
        )
      }
      isDismissable={!firstRun}
      size="6xl"
      title={
        <div className="flex items-center gap-2">
          <AiOutlineQuestionCircle className="text-lg" />
          <span>{t("helpCenter.title")}</span>
        </div>
      }
      visible={visible}
      onClose={onClose}
    >
      <div className="flex min-h-0 flex-col gap-3 sm:flex-row">
        {/* Left navigation: one overview entry per topic + its concept entries */}
        <div className="flex max-h-[21vh] shrink-0 flex-col gap-0.5 overflow-y-auto pr-1 sm:max-h-[72vh] sm:w-48">
          {helpTopics.map((topicDef) => {
            const isOverviewActive = topicDef.id === active.topicId && conceptId == undefined;

            return (
              <div key={topicDef.id} className="flex flex-col gap-0.5">
                <Button
                  ref={isOverviewActive ? revealActiveEntry : undefined}
                  className="justify-start"
                  color={isOverviewActive ? "primary" : "default"}
                  size="sm"
                  startContent={topicDef.icon}
                  variant={isOverviewActive ? "flat" : "light"}
                  onPress={() => setActive({ topicId: topicDef.id })}
                >
                  {t(topicDef.titleKey)}
                </Button>

                {topicDef.concepts && topicDef.concepts.length > 0 && (
                  <>
                    {topicDef.conceptGroupLabelKey && (
                      <div className="px-2 pt-2 pb-0.5 text-xs text-default-400">
                        {t(topicDef.conceptGroupLabelKey)}
                      </div>
                    )}
                    {topicDef.concepts.map((item) => {
                      const isActive =
                        topicDef.id === active.topicId && active.conceptId === item.id;

                      return (
                        <Button
                          key={item.id}
                          ref={isActive ? revealActiveEntry : undefined}
                          className={`h-auto min-h-7 justify-start whitespace-normal py-1 pl-5 text-start ${
                            isActive ? "" : "text-default-600"
                          }`}
                          color={isActive ? "primary" : "default"}
                          size="sm"
                          variant={isActive ? "flat" : "light"}
                          onPress={() => setActive({ topicId: topicDef.id, conceptId: item.id })}
                        >
                          {t(item.labelKey)}
                        </Button>
                      );
                    })}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Right pane */}
        <div className="min-w-0 max-h-[50vh] overflow-y-auto overflow-x-hidden border-t border-default-100 pt-3 pr-1 pb-2 sm:max-h-[72vh] sm:flex-1 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-3">
          {conceptId != undefined && ConceptContent ? (
            <ConceptContent conceptId={conceptId} onNavigate={openPage} />
          ) : (
            <Content
              firstRun={firstRun}
              section={active.section ?? (active.topicId === initialTopicId ? section : undefined)}
              onNavigate={openPage}
              onOpenTopic={(target) =>
                setActive({
                  topicId: target.topic ?? active.topicId,
                  conceptId: target.concept,
                  section: target.section,
                })
              }
            />
          )}
        </div>
      </div>
    </Modal>
  );
};

HelpCenterModal.displayName = "HelpCenterModal";

export default HelpCenterModal;
