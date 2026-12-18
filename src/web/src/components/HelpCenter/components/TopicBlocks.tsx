"use client";

import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";

export const TopicHeadline = ({ titleKey, introKey }: { titleKey: string; introKey: string }) => {
  const { t } = useTranslation();

  return (
    <div className="bk-guide-lead">
      <h3>{t(titleKey)}</h3>
      <p>{t(introKey)}</p>
    </div>
  );
};

export interface TopicStep {
  id: string;
  titleKey: string;
  descKey: string;
}

interface StepListProps {
  titleKey?: string;
  steps: TopicStep[];
}

/** Flows use a horizontal sequence where there is room. Instructions stay vertical. */
export const TopicSteps = ({ titleKey, steps, flow }: StepListProps & { flow?: boolean }) => {
  const { t } = useTranslation();

  return (
    <section className="bk-guide-section">
      {titleKey && <h4>{t(titleKey)}</h4>}
      <ol className={flow ? "bk-guide-flow" : "bk-guide-steps"}>
        {steps.map((step, index) => (
          <li key={step.id}>
            <span aria-hidden className="bk-guide-number">
              {index + 1}
            </span>
            <div>
              <strong>{t(step.titleKey)}</strong>
              <p>{t(step.descKey)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
};

export const TopicFlow = (props: StepListProps) => <TopicSteps {...props} flow />;

export interface TopicCard {
  id: string;
  icon: ReactNode;
  titleKey: string;
  descKey: string;
  /** Semantic icon color, defaults to the theme accent. */
  tone?: string;
}

export const TopicCards = ({
  titleKey,
  subtitleKey,
  cards,
  columns = 2,
}: {
  titleKey?: string;
  subtitleKey?: string;
  cards: TopicCard[];
  columns?: 1 | 2 | 3;
}) => {
  const { t } = useTranslation();

  return (
    <section className="bk-guide-section">
      {titleKey && <h4>{t(titleKey)}</h4>}
      {subtitleKey && <p>{t(subtitleKey)}</p>}
      <ul className="bk-guide-cards" data-columns={columns}>
        {cards.map((card) => (
          <li key={card.id}>
            <span aria-hidden className="bk-guide-symbol" data-tone={card.tone}>
              {card.icon}
            </span>
            <div>
              <strong>{t(card.titleKey)}</strong>
              <p>{t(card.descKey)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

export const TopicCallout = ({
  icon,
  textKey,
  tone = "default",
}: {
  icon?: ReactNode;
  textKey: string;
  tone?: "default" | "primary" | "warning";
}) => {
  const { t } = useTranslation();

  return (
    <aside className="bk-guide-tip" data-tone={tone}>
      {icon && <span aria-hidden>{icon}</span>}
      <span>{t(textKey)}</span>
    </aside>
  );
};
