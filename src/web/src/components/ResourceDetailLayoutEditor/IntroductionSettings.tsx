import type { BlockPlacement } from "./types";

import { useTranslation } from "react-i18next";
import { LuChevronDown, LuMinus, LuPlus } from "react-icons/lu";

import { IntroductionBlock } from "./IntroductionBlock";
import { gridSpanSize } from "./masonry";

import { Button, Checkbox } from "@/components/bakaui-next/base";

type Props = {
  block: BlockPlacement;
  onChange: (block: BlockPlacement) => void;
};

export function IntroductionSettings({ block, onChange }: Props) {
  const { t } = useTranslation();
  const { rowSpan: rows, autoExpand = false } = block;
  const select = (value: boolean) => {
    if (value !== autoExpand) onChange({ ...block, autoExpand: value });
  };

  return (
    <section aria-label={t("resource.detailLayout.intro.settings")} className="bk-intro-settings">
      <div className="bk-intro-example">
        <IntroductionBlock
          key={rows}
          autoExpand={autoExpand}
          gridHeight={gridSpanSize(rows, 72, 8)}
          previewRows={rows}
        >
          <p className="whitespace-pre-line">{t("resource.detailLayout.intro.sample")}</p>
        </IntroductionBlock>
        <div className="bk-intro-next">
          {t("resource.detail.customProperties")}
          <span>{t("resource.detailLayout.intro.sampleTag")}</span>
        </div>
      </div>
      <div className="bk-intro-options">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <strong>{t("resource.detailLayout.intro.settings")}</strong>
          <Checkbox isSelected={autoExpand} onValueChange={select}>
            {t("resource.detailLayout.intro.auto")}
          </Checkbox>
        </div>
        <div
          aria-label={t("resource.detailLayout.intro.mode")}
          className="bk-intro-modes"
          role="group"
        >
          {[false, true].map((full) => (
            <Button
              key={String(full)}
              aria-pressed={autoExpand === full}
              className="bk-intro-mode"
              onPress={() => select(full)}
            >
              <span aria-hidden className="bk-intro-sketch">
                <span style={{ height: full ? 56 : 14 + Math.min(rows, 4) * 8 }}>
                  {!full && <LuChevronDown />}
                </span>
              </span>
              {t(full ? "resource.detailLayout.intro.full" : "resource.detailLayout.intro.grid")}
            </Button>
          ))}
        </div>
        <div className="bk-intro-row-count">
          <span>{t("resource.detailLayout.intro.height")}</span>
          <div>
            <Button
              iconOnly
              aria-label={t("resource.detailLayout.intro.decrease")}
              intent="ghost"
              isDisabled={autoExpand || rows <= 1}
              size="sm"
              onPress={() => onChange({ ...block, rowSpan: rows - 1 })}
            >
              <LuMinus />
            </Button>
            <output>{t("resource.detailLayout.intro.rows", { count: rows })}</output>
            <Button
              iconOnly
              aria-label={t("resource.detailLayout.intro.increase")}
              intent="ghost"
              isDisabled={autoExpand || rows >= 4}
              size="sm"
              onPress={() => onChange({ ...block, rowSpan: rows + 1 })}
            >
              <LuPlus />
            </Button>
          </div>
        </div>
        <p className="bk-intro-hint">
          {t(
            autoExpand
              ? "resource.detailLayout.intro.fullHint"
              : "resource.detailLayout.intro.gridHint",
          )}
        </p>
      </div>
    </section>
  );
}
