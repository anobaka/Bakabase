"use client";

import { useTranslation } from "react-i18next";
import { AiOutlineCheck, AiOutlineClose, AiOutlineMinus } from "react-icons/ai";

type SupportLevel = "yes" | "partial" | "no";

interface ComparisonRow {
  id: string;
  /** [scraper-style manager, manual tagging tool, Bakabase path marks] */
  levels: [SupportLevel, SupportLevel, SupportLevel];
}

const rows: ComparisonRow[] = [
  { id: "noRestructure", levels: ["no", "yes", "yes"] },
  { id: "anyLevel", levels: ["no", "partial", "yes"] },
  { id: "regexMatch", levels: ["no", "no", "yes"] },
  { id: "dynamicProperty", levels: ["partial", "no", "yes"] },
  { id: "dynamicLibrary", levels: ["no", "no", "yes"] },
  { id: "stackedRules", levels: ["no", "partial", "yes"] },
  { id: "preview", levels: ["no", "no", "yes"] },
  { id: "anyFileType", levels: ["partial", "partial", "yes"] },
  { id: "keepDataOnMove", levels: ["partial", "no", "yes"] },
  { id: "portableRules", levels: ["no", "no", "yes"] },
];

const supportIcons = {
  yes: { Icon: AiOutlineCheck, tone: "text-[var(--bk-success)]" },
  partial: { Icon: AiOutlineMinus, tone: "text-[var(--bk-warning)]" },
  no: { Icon: AiOutlineClose, tone: "text-[var(--bk-muted)]" },
};
const columns = ["scraper", "manual", "bakabase"] as const;
const k = (key: string) => `helpCenter.pathMark.comparison.${key}`;

const ComparisonSection = () => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3">
      <p>{t(k("intro"))}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {Object.entries(supportIcons).map(([level, { Icon, tone }]) => (
          <span key={level} className="flex items-center gap-1">
            <Icon aria-hidden className={tone} />
            {t(k(`legend.${level}`))}
          </span>
        ))}
      </div>

      <div className="@container overflow-hidden rounded-lg border border-[var(--bk-line)]">
        <table
          aria-label={t("helpCenter.pathMark.section.comparison")}
          className="w-full border-collapse text-sm @max-[32rem]:block"
        >
          <thead className="bg-[var(--bk-bg)] @max-[32rem]:sr-only">
            <tr>
              <th className="w-2/5 p-3 text-left font-medium" scope="col">
                {t(k("column.capability"))}
              </th>
              {columns.map((name) => (
                <th
                  key={name}
                  className={`w-1/5 p-2 font-medium ${name === "bakabase" ? "bg-[var(--bk-selected)] text-[var(--bk-accent)]" : ""}`}
                  scope="col"
                >
                  {t(k(`column.${name}`))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="@max-[32rem]:block">
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-t border-[var(--bk-line)] @max-[32rem]:block @max-[32rem]:first:border-0"
              >
                <th
                  className="px-3 py-2 text-left font-normal @max-[32rem]:block @max-[32rem]:bg-[var(--bk-raised)] @max-[32rem]:font-semibold"
                  scope="row"
                >
                  {t(k(`row.${row.id}`))}
                </th>
                {row.levels.map((level, index) => {
                  const { Icon, tone } = supportIcons[level];

                  return (
                    <td
                      key={columns[index]}
                      className={`@max-[32rem]:flex @max-[32rem]:items-center @max-[32rem]:justify-between @max-[32rem]:gap-2 @max-[32rem]:px-3 @max-[32rem]:py-1.5 ${columns[index] === "bakabase" ? "bg-[var(--bk-selected)]" : ""}`}
                    >
                      <span aria-hidden className="hidden @max-[32rem]:inline">
                        {t(k(`column.${columns[index]}`))}
                      </span>
                      <Icon
                        aria-hidden
                        className={`shrink-0 text-base @min-[32rem]:mx-auto ${tone}`}
                      />
                      <span className="sr-only">{t(k(`legend.${level}`))}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-sm text-[var(--bk-muted)]">{t(k("note"))}</p>
    </div>
  );
};

ComparisonSection.displayName = "ComparisonSection";

export default ComparisonSection;
