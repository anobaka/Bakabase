"use client";

import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import BakabaseLogo from "@/components/BakabaseLogo";
import { Button, Chip } from "@/components/bakaui-next";
import { Modal } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
const WelcomePage = () => {
  const [version, setVersion] = useState<string>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal, isDarkMode } = useBakabaseContext();

  useEffect(() => {
    BApi.app.getAppInfo().then((a) => {
      setVersion(a.data?.coreVersion ?? "0.0.0");
    });
  }, []);

  return (
    <div
      className="bk-root bk-workspace flex items-center justify-center min-h-dvh p-4"
      data-bk-theme="app"
      data-bk-density="standard"
      data-bk-host=""
    >
      <div className="bk-page-surface flex max-w-full flex-col gap-6 items-center p-6 sm:p-10">
        <div className="flex flex-wrap items-end justify-center gap-2">
          <BakabaseLogo className="w-[264px] max-w-[80vw]" isDarkMode={isDarkMode} />
          <Chip tone="success">v{version}</Chip>
        </div>
        <div className={"flex items-center gap-2"}>
          <span className={"text-default-500"}>{t<string>("welcome.label.systemLanguage")}</span>
          <LanguageSwitcher />
        </div>
        <div className="flex flex-wrap justify-center items-center gap-1">
          {t<string>("welcome.info.termsNotice")}
          <Button
            intent="ghost"
            onPress={() => {
              createPortal(Modal, {
                defaultVisible: true,
                useNextActions: true,
                size: "5xl",
                title: t<string>("welcome.label.termsAndConditions"),
                footer: { actions: ["cancel"] },
                children: (
                  <div className="whitespace-pre-wrap text-[var(--bk-text)] leading-relaxed">
                    {t<string>("welcome.info.clarityNotice")}
                  </div>
                ),
              });
            }}
          >
            {t<string>("welcome.action.clickToCheck")}
          </Button>
        </div>
        <Button
          intent="primary"
          onPress={() => {
            BApi.app.acceptTerms().then(() => {
              navigate("/");
            });
          }}
        >
          {t<string>("welcome.action.acceptAndStart")}
        </Button>
      </div>
    </div>
  );
};

WelcomePage.displayName = "WelcomePage";

export default WelcomePage;
