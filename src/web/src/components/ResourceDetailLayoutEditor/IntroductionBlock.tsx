import type { ReactNode } from "react";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DownOutlined, FileTextOutlined, RightOutlined } from "@ant-design/icons";

import { Button } from "@/components/bakaui-next/base";
import "./introduction.scss";

type Props = {
  children: ReactNode;
  gridHeight: number;
  autoExpand?: boolean;
  previewRows?: number;
  onOpen?: () => void;
};

/** The editor sample and the real detail card use the same overflow and toggle behavior. */
export function IntroductionBlock({
  children,
  gridHeight,
  autoExpand,
  previewRows,
  onOpen,
}: Props) {
  const { t } = useTranslation();
  const contentId = useId();
  const body = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Even a very small grid cell needs room for an accessible control.
  const limit = Math.max(44, gridHeight);

  useLayoutEffect(() => {
    const el = body.current;

    if (!el || autoExpand) {
      setExpanded(false);

      return;
    }
    // Observe the unbounded inner box. Late image loads, fonts and wrapping can
    // change its height while the clipped viewport itself stays exactly the same size.
    const measure = () => {
      const overflow = el.offsetHeight > limit;

      setOverflows(overflow);
      if (!overflow) setExpanded(false);
    };

    measure();
    const observer = new ResizeObserver(measure);

    observer.observe(el);

    return () => observer.disconnect();
  }, [limit, autoExpand]);

  const canToggle = !autoExpand && overflows;
  const folded = canToggle && !expanded;

  return (
    <section
      className="bk-intro-card"
      data-folded={folded || undefined}
      data-tight={(folded && limit < 72) || undefined}
      style={{ height: folded ? limit : undefined }}
    >
      <div className="bk-intro-viewport">
        <div ref={body} className="bk-intro-body">
          <div className="bk-intro-label">
            <FileTextOutlined aria-hidden />
            <span className="min-w-0 flex-1 truncate">{t("common.label.introduction")}</span>
            {onOpen && <RightOutlined aria-hidden />}
            {previewRows && (
              <span className="text-[var(--bk-violet)]">
                {autoExpand
                  ? t("resource.detailLayout.intro.auto")
                  : expanded
                    ? t("resource.detailLayout.intro.expanded")
                    : t("resource.detailLayout.intro.rows", { count: previewRows })}
              </span>
            )}
          </div>
          <div
            ref={(element) => {
              // Rich text can contain links below the clipping edge.
              element?.toggleAttribute("inert", folded);
            }}
            className="bk-intro-content"
            id={contentId}
          >
            {children}
          </div>
        </div>
      </div>
      {onOpen && (
        <Button
          aria-label={t("common.label.introduction")}
          className="bk-intro-open"
          intent="ghost"
          title={t("resource.tip.clickToViewFullIntroduction")}
          onPress={onOpen}
        >
          <span className="sr-only">{t("common.label.introduction")}</span>
        </Button>
      )}
      {canToggle && (
        <Button
          aria-controls={contentId}
          aria-expanded={expanded}
          className="bk-intro-more"
          intent="ghost"
          onPress={() => setExpanded(!expanded)}
        >
          <span>
            {t(
              expanded
                ? "resource.detailLayout.intro.collapse"
                : "resource.detailLayout.intro.expand",
            )}
          </span>
          <DownOutlined aria-hidden />
        </Button>
      )}
    </section>
  );
}
