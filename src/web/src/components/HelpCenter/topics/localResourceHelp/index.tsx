"use client";

import type { HelpTopicContentProps } from "../../types";

import { useTranslation } from "react-i18next";
import { AiOutlineArrowRight, AiOutlineRight } from "react-icons/ai";

import { Button } from "@/components/bakaui";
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
      <h3 className="text-lg font-semibold">{t(`${prefix}.title`)}</h3>
      <p className="text-sm leading-relaxed">{t(`${prefix}.intro`)}</p>
      <div className="rounded-lg border border-default-200 bg-default-50 p-3">
        <p className="break-words text-xs font-medium text-default-500">{t(`${prefix}.example`)}</p>
        <dl className="mt-2 flex flex-col divide-y divide-default-200">
          {["first", "second"].map((row) => (
            <div key={row} className="grid gap-1 py-2 text-sm sm:grid-cols-2 sm:gap-3">
              <dt className="break-words font-medium">{t(`${prefix}.${row}.label`)}</dt>
              <dd className="break-words text-default-600">{t(`${prefix}.${row}.detail`)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="text-sm leading-relaxed text-default-600">{t(`${prefix}.note`)}</p>
      {onNavigate && (
        <div className="flex flex-wrap gap-2">
          {question.actions.map((action, index) => (
            <Button
              key={action.key}
              color={index === 0 ? "primary" : "default"}
              endContent={<AiOutlineArrowRight />}
              size="sm"
              variant={index === 0 ? "solid" : "flat"}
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
      <h3 className="text-sm font-semibold">{t("helpCenter.topic.localResourceHelp")}</h3>
      <div className="grid gap-2 md:grid-cols-2">
        {localResourceQuestions.map(({ id }) => (
          <Button
            key={id}
            className="h-auto min-h-10 justify-between whitespace-normal px-3 py-2 text-start"
            endContent={<AiOutlineRight className="shrink-0" />}
            size="sm"
            variant="bordered"
            onPress={() => onOpenTopic?.({ topic: "localResourceHelp", concept: id })}
          >
            {t(`helpCenter.localResource.${id}.title`)}
          </Button>
        ))}
      </div>
    </section>
  );
};
