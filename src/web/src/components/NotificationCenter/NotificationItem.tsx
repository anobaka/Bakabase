import React, { useState } from "react";
import { useTranslation } from "react-i18next";

import type { NotificationViewModel } from "@/stores/notifications";

import { AppNotificationSeverity } from "@/sdk/constants";

interface IProps {
  notification: NotificationViewModel;
  hasRoute?: boolean;
  onActivate?: () => void;
}

const severityColor: Record<AppNotificationSeverity, string> = {
  [AppNotificationSeverity.Info]: "bg-default-300",
  [AppNotificationSeverity.Success]: "bg-success",
  [AppNotificationSeverity.Warning]: "bg-warning",
  [AppNotificationSeverity.Error]: "bg-danger",
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

const NotificationItem: React.FC<IProps> = ({ notification, hasRoute, onActivate }) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const isUnread = !notification.readAt;
  const dot = severityColor[notification.severity as AppNotificationSeverity] ?? "bg-default-300";
  const canExpand =
    (notification.title?.length ?? 0) > 28 || (notification.body?.length ?? 0) > 64;

  const handleClick = () => {
    onActivate?.();
    if (!hasRoute && canExpand) {
      setExpanded((prev) => !prev);
    }
  };

  return (
    <button
      className="bk-notification flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-default-100"
      data-unread={isUnread || undefined}
      type="button"
      onClick={handleClick}
    >
      <span className={`mt-1.5 inline-block h-2 w-2 flex-shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1">
        <span
          className={`block text-sm font-medium ${expanded ? "whitespace-normal break-words" : "truncate"}`}
        >
          {notification.title}
        </span>
        {notification.body && (
          <span
            className={`mt-0.5 block text-xs leading-relaxed text-default-500 ${
              expanded ? "whitespace-pre-wrap break-words" : "line-clamp-2"
            }`}
          >
            {notification.body}
          </span>
        )}
        <span className="mt-1 flex items-center justify-between gap-2 text-xs text-default-400">
          <span>{formatTime(notification.createdAt)}</span>
          {!hasRoute && canExpand && (
            <span className="text-primary">
              {t(expanded ? "notificationCenter.collapse" : "notificationCenter.expand")}
            </span>
          )}
        </span>
      </span>
    </button>
  );
};

export default NotificationItem;
