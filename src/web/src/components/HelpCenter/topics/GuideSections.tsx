"use client";

import type { ReactNode } from "react";
import type { HelpSectionId } from "../types";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { TopicCallout, TopicHeadline, TopicSteps } from "../components/TopicBlocks";

import { Tabs } from "@/components/bakaui-next/advanced/Navigation";

const sections = ["whatIs", "examples", "comparison"] as const;

type Topic = "collection" | "subscription";
type Section = (typeof sections)[number];

export function GuideTabs({
  topic,
  section,
  panels,
}: {
  topic: Topic | "acquisition";
  section?: HelpSectionId;
  panels: Record<Section, ReactNode>;
}) {
  const { t } = useTranslation();
  const initial = sections.find((key) => key === section) ?? "whatIs";
  const [selected, setSelected] = useState<string>(initial);

  useEffect(() => setSelected(initial), [initial]);

  return (
    <Tabs
      items={sections.map((key) => ({
        key,
        label: t(`helpCenter.${topic}.section.${key}`),
        content: <div className="flex min-w-0 flex-col gap-4">{panels[key]}</div>,
      }))}
      label={t(`helpCenter.topic.${topic}`)}
      value={selected}
      onValueChange={setSelected}
    />
  );
}

export function GuideExamples({ topic, examples }: { topic: Topic; examples: string[] }) {
  const { t } = useTranslation();
  const base = `helpCenter.${topic}`;

  return (
    <>
      <TopicHeadline introKey={`${base}.examples.intro`} titleKey={`${base}.examples.title`} />
      {examples.map((id) => {
        const example = `${base}.example.${id}`;

        return (
          <section key={id} className="flex flex-col gap-[var(--bk-gap)]">
            <div>
              <h4 className="font-semibold text-[var(--bk-ink)]">{t(`${example}.title`)}</h4>
              <p className="mt-1 text-[var(--bk-text)]">{t(`${example}.intro`)}</p>
            </div>
            <TopicSteps
              steps={["one", "two", "three"].map((step) => ({
                id: step,
                titleKey: `${example}.step.${step}.title`,
                descKey: `${example}.step.${step}.desc`,
              }))}
            />
            <TopicCallout textKey={`${example}.result`} />
          </section>
        );
      })}
    </>
  );
}

export function GuideComparison({ topic, rows }: { topic: Topic; rows: string[] }) {
  const { t } = useTranslation();
  const base = `helpCenter.${topic}.comparison`;
  const columns = ["approach", "limit", "benefit"];

  return (
    <>
      <TopicHeadline introKey={`${base}.intro`} titleKey={`${base}.title`} />
      <div className="overflow-hidden rounded-[var(--bk-radius)] border border-[var(--bk-line)]">
        <table aria-label={t(`${base}.title`)} className="w-full text-left max-md:block">
          <thead className="bg-[var(--bk-raised)] text-[var(--bk-ink)] max-md:sr-only">
            <tr>
              {columns.map((id) => (
                <th key={id} className="p-[var(--bk-gap)] font-semibold" scope="col">
                  {t(`${base}.column.${id}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="max-md:block">
            {rows.map((id) => (
              <tr
                key={id}
                className="border-t border-[var(--bk-line)] align-top max-md:block max-md:first:border-0"
              >
                <th
                  className="p-[var(--bk-gap)] font-semibold text-[var(--bk-ink)] max-md:block max-md:bg-[var(--bk-raised)] md:w-1/4"
                  scope="row"
                >
                  {t(`${base}.${id}.approach`)}
                </th>
                {["limit", "benefit"].map((column) => (
                  <td
                    key={column}
                    className="p-[var(--bk-gap)] text-[var(--bk-text)] max-md:block last:bg-[var(--bk-selected)]"
                  >
                    <span aria-hidden className="block font-semibold md:hidden">
                      {t(`${base}.column.${column}`)}
                    </span>
                    {t(`${base}.${id}.${column}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TopicCallout textKey={`${base}.tip`} />
    </>
  );
}

export function GuideConcept({ topic, id }: { topic: Topic; id: string }) {
  const { t } = useTranslation();
  const base = `helpCenter.${topic}.concept.${id}`;

  return (
    <div className="flex flex-col gap-4">
      <TopicHeadline introKey={`${base}.short`} titleKey={`${base}.name`} />
      {t(`${base}.long`)
        .split("\n")
        .map((paragraph) => (
          <p key={paragraph} className="text-[var(--bk-text)]">
            {paragraph}
          </p>
        ))}
      <TopicCallout textKey={`${base}.example`} tone="primary" />
    </div>
  );
}
