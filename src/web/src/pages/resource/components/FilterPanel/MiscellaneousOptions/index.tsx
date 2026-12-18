"use client";

import type { DestroyableProps } from "@/components/bakaui/types";
import type { ManagementSource } from "@/features/management/api";

import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuChevronDown,
  LuLayoutGrid,
  LuMousePointer2,
  LuPanelLeft,
  LuPlayCircle,
  LuSettings2,
  LuSlidersHorizontal,
} from "react-icons/lu";

import { Button } from "@/components/bakaui-next/base";
import { Modal } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { ResourceOwnerScopeProvider } from "@/features/management/resourceContext";
import ResourceCardSettings from "./ResourceCardSettings";
import {
  DetailFilterSettings,
  PlaybackSettings,
  ShortcutSettings,
} from "./ResourceBehaviorSettings";
import { ResourceSettingsProvider, useResourceSettingsStatus } from "./resourceSettingsState";
import "./resourceSettings.scss";

type LauncherProps = { className?: string; sources?: readonly ManagementSource[] };
type ModalProps = Pick<LauncherProps, "sources"> &
  DestroyableProps & { initialTab?: "general" | "playback" };

const sections = {
  cards: LuLayoutGrid,
  playback: LuPlayCircle,
  actions: LuMousePointer2,
  details: LuPanelLeft,
};
type Section = keyof typeof sections;

function SaveFeedback() {
  const { t } = useTranslation();
  const status = useResourceSettingsStatus();
  return (
    <span className={status === "failed" ? "resource-settings-save-error" : "sr-only"} role="status">
      {status !== "idle" && t(`resource.settings.save.${status}`)}
    </span>
  );
}

export function ResourceSettingsModal({ sources, initialTab, onDestroyed }: ModalProps) {
  const { t } = useTranslation();
  const [page, setPage] = useState<Section>(initialTab === "playback" ? "playback" : "cards");
  const [menuOpen, setMenuOpen] = useState(false);
  const [visible, setVisible] = useState(true);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const sectionId = useId();
  const navId = useId();
  const ActiveIcon = sections[page];
  const description = t(`resource.settings.${page}.description`);

  const selectPage = (next: Section) => {
    setPage(next);
    setMenuOpen(false);
    if (menuOpen) mobileToggle.current?.focus({ preventScroll: true });
    if (content.current) content.current.scrollTop = 0;
  };

  return (
    <ResourceSettingsProvider>
      <Modal
        aria-label={t("resource.settings.title")}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        classNames={{
          base: "resource-settings-modal",
          header: "resource-settings-header",
          body: "resource-settings-body",
          closeButton: "resource-settings-close",
        }}
        footer={false}
        size="5xl"
        visible={visible}
        onClose={() => setVisible(false)}
        onDestroyed={onDestroyed}
        title={
          <div className="resource-settings-titlebar">
            <span className="resource-settings-mark">
              <LuSlidersHorizontal aria-hidden />
            </span>
            <h2 id={titleId}>{t("resource.settings.title")}</h2>
          </div>
        }
      >
        <div className="resource-settings-workspace">
          <nav aria-label={t("resource.settings.categories")} className="resource-settings-nav">
            <Button
              ref={mobileToggle}
              size="sm"
              intent="ghost"
              className="resource-settings-nav-toggle"
              aria-label={t("resource.settings.chooseCategory")}
              aria-expanded={menuOpen}
              aria-controls={navId}
              onPress={() => setMenuOpen(!menuOpen)}
            >
              <ActiveIcon aria-hidden />
              {t(`resource.settings.${page}.title`)}
              <LuChevronDown aria-hidden />
            </Button>
            <div className="resource-settings-sections" id={navId} data-open={menuOpen}>
              {(Object.keys(sections) as Section[]).map((key) => {
                const Icon = sections[key];
                return (
                  <Button
                    key={key}
                    className="resource-settings-section"
                    size="sm"
                    intent="ghost"
                    aria-current={key === page ? "page" : undefined}
                    onPress={() => selectPage(key)}
                  >
                    <Icon aria-hidden />
                    {t(`resource.settings.${key}.title`)}
                  </Button>
                );
              })}
            </div>
          </nav>
          <section ref={content} className="resource-settings-content" aria-labelledby={sectionId}>
            <header className="resource-settings-page-heading">
              <h3 id={sectionId}>{t(`resource.settings.${page}.title`)}</h3>
              <p id={descriptionId} className="resource-settings-description">{description}</p>
              <SaveFeedback />
            </header>
            {page === "playback" ? (
              <PlaybackSettings sources={sources} />
            ) : (
              <ResourceOwnerScopeProvider scope={undefined}>
                {page === "cards" && <ResourceCardSettings onClose={() => setVisible(false)} />}
                {page === "actions" && <ShortcutSettings />}
                {page === "details" && <DetailFilterSettings />}
              </ResourceOwnerScopeProvider>
            )}
          </section>
        </div>
      </Modal>
    </ResourceSettingsProvider>
  );
}

export default function MiscellaneousOptions({ className, sources }: LauncherProps) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  return (
    <Button
      iconOnly
      aria-label={t("resource.settings.title")}
      className={className}
      title={t("resource.settings.title")}
      size="sm"
      intent="ghost"
      onPress={() => createPortal(ResourceSettingsModal, { sources })}
    >
      <LuSettings2 className="text-xl" aria-hidden />
    </Button>
  );
}
