"use client";

import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { TourProvider } from "@reactour/tour";
import { useTranslation } from "react-i18next";

import styles from "./index.module.scss";
import PageNav from "./components/PageNav";

import { InitializationContentType } from "@/sdk/constants";
import WhatsNewGate from "@/components/Changelog/WhatsNewGate";
import NoticesGate from "@/components/Notices/NoticesGate";
import FloatingAssistantV2 from "@/components/FloatingAssistantV2";
import ResourceMovePanelRoute from "@/components/ResourceMovePanel/ResourceMovePanelRoute";
import { ErrorBoundary } from "@/components/Error";
import BApi from "@/sdk/BApi";
import { buildLogger } from "@/components/utils";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useShowFloatingAssistant } from "@/core/floatingAssistantPreference";
import { BakaUIProvider } from "@/components/bakaui-next";
import { Modal } from "@/components/bakaui";
import { UpdateRestartOverlay } from "@/components/UpdateRestart";

const log = buildLogger("BasicLayout");

export default function BasicLayout({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const { createPortal, isDarkMode } = useBakabaseContext();
  const [showFloatingAssistant] = useShowFloatingAssistant();
  const navigate = useNavigate();

  useEffect(() => {
    log("Initializing...");
    BApi.app.checkAppInitialized().then((a) => {
      switch (a.data) {
        case InitializationContentType.NotAcceptTerms:
          navigate("/welcome");
          break;
        case InitializationContentType.NeedRestart:
          createPortal(Modal, {
            title: t<string>("Please restart app and try this later"),
            footer: false,
          });
          break;
      }
    });
  }, []);

  return (
    <TourProvider steps={[]}>
      <ErrorBoundary>
        <BakaUIProvider
          inheritHeroUI
          className={`bk-workspace ${styles.insideWorld}`}
          locale={i18n?.language?.startsWith("en") ? "en" : "cn"}
          theme={isDarkMode ? "dark" : "light"}
        >
          <UpdateRestartOverlay />
          {/* Dialogs the app opens by itself. They take the screen one at a time, in the
              order startupQueue defines (the dashboard's welcome takes part too). */}
          <NoticesGate />
          <WhatsNewGate />
          {showFloatingAssistant && <FloatingAssistantV2 />}
          <ResourceMovePanelRoute />
          <PageNav />
          <div className={`${styles.main} pt-2 pb-2 pr-2`}>{children}</div>
        </BakaUIProvider>
      </ErrorBoundary>
    </TourProvider>
  );
}
