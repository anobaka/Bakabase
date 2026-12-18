"use client";

import { useTranslation } from "react-i18next";
import { AiOutlineClockCircle, AiOutlineSwap } from "react-icons/ai";

import { TopicCallout, TopicCards, TopicHeadline, TopicSteps } from "../../components/TopicBlocks";

const k = (key: string) => `helpCenter.collectionMemo.${key}`;
const steps = ["target", "range", "review"].map((id) => ({
  id,
  titleKey: k(`step.${id}.title`),
  descKey: k(`step.${id}.desc`),
}));
const settings = [
  {
    id: "start",
    icon: <AiOutlineClockCircle className="text-lg" />,
    titleKey: k("settings.start.title"),
    descKey: k("settings.start.desc"),
  },
  {
    id: "direction",
    icon: <AiOutlineSwap className="text-lg" />,
    titleKey: k("settings.direction.title"),
    descKey: k("settings.direction.desc"),
  },
];

const CollectionMemoTopic = () => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4">
      <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />
      <TopicSteps steps={steps} titleKey={k("steps.title")} />
      <TopicCards cards={settings} titleKey={k("settings.title")} />
      <section className="flex flex-col gap-2">
        <h4 className="font-semibold text-[var(--bk-ink)]">{t(k("timeline.title"))}</h4>
        <dl className="divide-y divide-[var(--bk-line)]">
          {["inspect", "drag", "keyboard", "fill", "retry"].map((id) => (
            <div
              key={id}
              className="grid gap-1 py-[var(--bk-gap)] md:grid-cols-[9em_minmax(0,1fr)]"
            >
              <dt className="font-semibold text-[var(--bk-violet)]">
                {t(k(`timeline.label.${id}`))}
              </dt>
              <dd>{t(k(`timeline.${id}`))}</dd>
            </div>
          ))}
        </dl>
      </section>
      <TopicCallout textKey={k("dates")} />
      <TopicCallout textKey={k("browsingIntegration")} />
    </div>
  );
};

CollectionMemoTopic.displayName = "CollectionMemoTopic";

export default CollectionMemoTopic;
