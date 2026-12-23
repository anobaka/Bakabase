"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LuBell } from "react-icons/lu";

import NotificationItem from "./NotificationItem";
import { groupByDate } from "./groupByDate";

import { Button, Drawer } from "@/components/bakaui-next";
import { Badge, Spinner } from "@/components/bakaui";
import { useNotificationsStore } from "@/stores/notifications";

const NotificationCenter: React.FC = () => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();

  const unreadCount = useNotificationsStore((s) => s.unreadCount);
  const items = useNotificationsStore((s) => s.items);
  const totalCount = useNotificationsStore((s) => s.totalCount);
  const loaded = useNotificationsStore((s) => s.loaded);
  const loading = useNotificationsStore((s) => s.loading);
  const loadUnreadCount = useNotificationsStore((s) => s.loadUnreadCount);
  const loadFirstPage = useNotificationsStore((s) => s.loadFirstPage);
  const loadMore = useNotificationsStore((s) => s.loadMore);
  const markAsRead = useNotificationsStore((s) => s.markAsRead);
  const markAllAsRead = useNotificationsStore((s) => s.markAllAsRead);
  const clearRead = useNotificationsStore((s) => s.clearRead);

  // Initial badge count on mount.
  useEffect(() => {
    void loadUnreadCount();
  }, [loadUnreadCount]);

  const handleOpen = () => {
    setIsOpen(true);
    if (!loaded) {
      void loadFirstPage();
    }
  };

  const groups = groupByDate(items);

  const extractRoute = (payloadJson?: string | null): string | undefined => {
    if (!payloadJson) return undefined;
    try {
      return (JSON.parse(payloadJson) as { route?: string }).route || undefined;
    } catch {
      return undefined;
    }
  };

  /**
   * Mark individual unread notifications read on interaction instead of wiping all
   * unread indicators the moment the drawer opens.
   */
  const activateNotification = (n: { id: number; readAt?: string | null; payloadJson?: string | null }) => {
    if (!n.readAt) {
      void markAsRead([n.id]);
    }
    const route = extractRoute(n.payloadJson);

    if (route) {
      setIsOpen(false);
      navigate(route);
    }
  };

  const hasMore = items.length < totalCount;
  const hasRead = items.some((n) => !!n.readAt);

  return (
    <>
      <Badge color="danger" content={unreadCount} isInvisible={unreadCount === 0} size="sm">
        <Button
          iconOnly
          aria-label={t("notificationCenter.openTooltip")}
          size="sm"
          title={t<string>("notificationCenter.openTooltip")}
          intent="ghost"
          onPress={handleOpen}
        >
          <LuBell aria-hidden size={16} />
        </Button>
      </Badge>

      <Drawer
        isOpen={isOpen}
        title={t("notificationCenter.title")}
        onClose={() => setIsOpen(false)}
        footer={
          items.length > 0 && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              {unreadCount > 0 ? (
                <Button size="sm" intent="ghost" onPress={() => void markAllAsRead()}>
                  {t("notificationCenter.markAllRead")}
                </Button>
              ) : (
                <span />
              )}
              {hasRead && (
                <Button size="sm" intent="ghost" onPress={() => void clearRead()}>
                  {t("notificationCenter.clearRead")}
                </Button>
              )}
            </div>
          )
        }
      >
        {loading && !loaded ? (
          <div className="flex justify-center items-center h-full">
            <Spinner size="lg" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex justify-center items-center h-full text-default-500">
            {t("notificationCenter.empty")}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {groups.map((g) => (
              <div key={g.key} className="flex flex-col gap-1">
                <div className="text-xs text-default-500 px-1">
                  {t(`notificationCenter.group.${g.key}`)}
                </div>
                <div className="flex flex-col gap-0.5">
                  {g.items.map((n) => (
                    <NotificationItem
                      key={n.id}
                      hasRoute={Boolean(extractRoute(n.payloadJson))}
                      notification={n}
                      onActivate={() => activateNotification(n)}
                    />
                  ))}
                </div>
              </div>
            ))}
            {hasMore && (
              <Button
                className="self-center"
                intent="ghost"
                isLoading={loading}
                size="sm"
                onPress={() => void loadMore()}
              >
                {t("notificationCenter.loadMore")}
              </Button>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
};

export default NotificationCenter;
