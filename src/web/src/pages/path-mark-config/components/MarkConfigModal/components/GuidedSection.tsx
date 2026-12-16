import type { ReactNode } from "react";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuChevronUp, LuSlidersHorizontal } from "react-icons/lu";

import { Button } from "@/components/bakaui";

type Props = {
  title: string;
  custom: boolean;
  advanced: ReactNode;
  children: ReactNode;
  summary?: string;
  onReplace?: () => void;
};

export default function GuidedSection({
  title,
  custom,
  advanced,
  children,
  summary,
  onReplace,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(custom);
  const [replace, setReplace] = useState(false);

  useEffect(() => {
    if (custom) setOpen(true);
    setReplace(false);
  }, [custom]);

  return (
    <section className="flex min-w-0 flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          {title}
          {custom && (
            <span className="rounded-md bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
              {t("pathMarkGuide.custom")}
            </span>
          )}
        </h3>
        <Button
          aria-expanded={open}
          className="h-7 min-w-0 shrink-0 gap-1 px-2 text-xs"
          color={open ? "primary" : "default"}
          size="sm"
          startContent={open ? <LuChevronUp aria-hidden /> : <LuSlidersHorizontal aria-hidden />}
          variant="flat"
          onPress={() => {
            setOpen(!open);
            setReplace(false);
          }}
        >
          {t(open ? "pathMarkGuide.collapse" : "pathMarkGuide.advanced")}
        </Button>
      </div>
      {open ? (
        <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-primary-100 bg-primary-50/30 p-3">
          {advanced}
        </div>
      ) : custom ? (
        <div className="rounded-lg border border-divider bg-default-50 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-all">{summary || t("pathMarkGuide.customSaved")}</span>
            {onReplace && (
              <Button
                color="primary"
                size="sm"
                variant="light"
                onPress={() => setReplace(!replace)}
              >
                {t("pathMarkGuide.shortcuts")}
              </Button>
            )}
          </div>
          {replace && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <p>{t("pathMarkGuide.confirmReplace")}</p>
              <Button
                color="primary"
                size="sm"
                onPress={() => {
                  onReplace?.();
                  setReplace(false);
                }}
              >
                {t("pathMarkGuide.replace")}
              </Button>
              <Button size="sm" variant="light" onPress={() => setReplace(false)}>
                {t("common.action.cancel")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
