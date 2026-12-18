"use client";

import type { HelpTopicContentProps } from "../../types";

import { useTranslation } from "react-i18next";
import { AiOutlineArrowRight, AiOutlineRight } from "react-icons/ai";

import { Button } from "@/components/bakaui-next/base";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";

export const localResourceQuestions = [
  {
    id: "library",
    actions: [
      { key: "preview", path: quickImportPath() },
      { key: "resources", path: "/resource" },
    ],
  },
  { id: "unit", actions: [{ key: "preview", path: quickImportPath() }] },
  { id: "old", actions: [{ key: "marks", path: "/path-marks" }] },
  { id: "missing", actions: [{ key: "missing", path: "/resource?filesMissing=1" }] },
] as const;

export const LocalResourceHelpArticle = ({
  conceptId,
  onNavigate,
}: {
  conceptId: string;
  onNavigate?: HelpTopicContentProps["onNavigate"];
}) => {
  const { t } = useTranslation();
  const question = localResourceQuestions.find(({ id }) => id === conceptId);

  if (!question) return null;

  const prefix = `helpCenter.localResource.${question.id}`;

  return (
    <article className="flex min-w-0 flex-col gap-4">
      <h3 className="text-xl font-semibold">{t(`${prefix}.title`)}</h3>
      <p className="text-sm leading-relaxed">{t(`${prefix}.intro`)}</p>
      <div className="bk-guide-case @container">
        <p className="break-words text-sm font-medium text-[var(--bk-violet)]">
          {t(`${prefix}.example`)}
        </p>
        <dl className="mt-2 flex flex-col divide-y divide-[var(--bk-line)]">
          {["first", "second"].map((row) => (
            <div key={row} className="grid gap-1 py-2 text-sm @lg:grid-cols-2 @lg:gap-3">
              <dt className="break-words font-medium">{t(`${prefix}.${row}.label`)}</dt>
              <dd className="break-words text-[var(--bk-text)]">{t(`${prefix}.${row}.detail`)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="text-sm leading-relaxed text-[var(--bk-text)]">{t(`${prefix}.note`)}</p>
      {onNavigate && (
        <div className="flex flex-wrap gap-2">
          {question.actions.map((action, index) => (
            <Button
              key={action.key}
              endContent={<AiOutlineArrowRight />}
              intent={index === 0 ? "primary" : "secondary"}
              size="sm"
              onPress={() => onNavigate(action.path)}
            >
              {t(`helpCenter.localResource.action.${action.key}`)}
            </Button>
          ))}
        </div>
      )}
    </article>
  );
};

export const LocalResourceQuestions = ({ onOpenTopic }: HelpTopicContentProps) => {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-2">
      <h3 className="bk-guide-faq-title">{t("helpCenter.topic.localResourceHelp")}</h3>
      <div className="bk-guide-questions">
        {localResourceQuestions.map(({ id }) => (
          <Button
            key={id}
            className="bk-guide-question"
            endContent={<AiOutlineRight className="shrink-0" />}
            size="sm"
            onPress={() => onOpenTopic?.({ topic: "localResourceHelp", concept: id })}
          >
            {t(`helpCenter.localResource.${id}.title`)}
          </Button>
        ))}
      </div>
    </section>
  );
};
