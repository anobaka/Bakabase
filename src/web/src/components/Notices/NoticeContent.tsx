"use client";

import type { ReactNode } from "react";
import type { NoticeDefinition } from "./registry";

import { useTranslation } from "react-i18next";
import { AiOutlineArrowRight } from "react-icons/ai";

import { Button, Chip } from "@/components/bakaui-next/base";

export interface NoticeContentProps {
  notice: NoticeDefinition;
  /** Whether it has been read, where this page knows; nothing is shown otherwise. */
  read?: boolean;
  /** Takes the notice's action. Without it the action is not offered here. */
  onAct?: () => void;
  /** More controls, beside the action. */
  extra?: ReactNode;
}

/** One notice: shared by the startup dialog and the help center's list. */
const NoticeContent = ({ notice, read, onAct, extra }: NoticeContentProps) => {
  const { t } = useTranslation();
  const Icon = notice.icon;
  const titleId = `notice-${notice.id}-title`;
  const showAction = !!(notice.action && onAct);

  return (
    <article aria-labelledby={titleId} className="flex gap-4" data-notice-id={notice.id}>
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-[var(--bk-radius)] bg-[var(--bk-tint)] text-[var(--bk-violet)]"
      >
        <Icon className="text-xl" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--bk-muted)]">
          <span>{t("notices.introducedIn", { version: notice.introducedIn })}</span>
          {read != undefined && (
            <Chip tone={read ? "neutral" : "accent"}>
              {t(read ? "notices.state.read" : "notices.state.unread")}
            </Chip>
          )}
        </div>
        <h3 className="text-base font-semibold leading-snug" id={titleId}>
          {t(notice.titleKey)}
        </h3>
        <p className="text-sm leading-relaxed text-[var(--bk-text)]">{t(notice.bodyKey)}</p>
        {notice.pointKeys && notice.pointKeys.length > 0 && (
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-[var(--bk-text)] marker:text-[var(--bk-muted)]">
            {notice.pointKeys.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        )}
        {(showAction || extra) && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {showAction && (
              <Button
                endContent={<AiOutlineArrowRight className="text-sm" />}
                intent="secondary"
                size="sm"
                onPress={onAct}
              >
                {t(notice.action!.labelKey)}
              </Button>
            )}
            {extra}
          </div>
        )}
      </div>
    </article>
  );
};

NoticeContent.displayName = "NoticeContent";

export default NoticeContent;
