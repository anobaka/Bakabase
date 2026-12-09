import type { CSSProperties } from "react";
import type { BakabaseInsideWorldModelsConfigsUIOptionsUIResourceOptions as ResourceOptions } from "@/sdk/Api";

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlinePlayCircle } from "react-icons/ai";
import { LuChevronDown, LuEye, LuImage, LuStar } from "react-icons/lu";

import previewImage from "./resource-card-preview.jpg";
import "@/components/Resource/index.css";
import { Button, ButtonGroup, Chip } from "@/components/bakaui";
import HealthScoreBadge from "@/components/HealthScoreBadge";
import { CoverLikeContents } from "@/components/Resource/components/CoverEngagement";
import ListAppearanceIndicator from "@/components/Resource/components/ListAppearanceIndicator";
import NameCover from "@/components/Resource/components/ResourceCover/components/NameCover";
import { CoverFit } from "@/sdk/constants";

const sampleLikeCount = 3;

type Props = {
  options?: ResourceOptions;
  columns: number;
  fontSize: number;
  properties: { key: string; name: string; sample: string }[];
  hasImage: boolean;
  setHasImage: (value: boolean) => void;
  expanded: boolean;
  setExpanded: (value: boolean) => void;
};

export default function ResourceCardPreview({
  options, columns, fontSize, properties, hasImage, setHasImage, expanded, setExpanded,
}: Props) {
  const { t } = useTranslation();
  const previewId = useId();
  const title = t<string>("resource.settings.card.sampleTitle");
  const previewTitle = t<string>("resource.settings.card.preview");
  const hasImageText = t<string>("resource.settings.card.hasImage");
  const noImageText = t<string>("resource.settings.card.noImage");

  return (
    <aside aria-label={previewTitle} className="resource-card-settings__preview" data-expanded={expanded}>
      <div className="resource-card-settings__preview-heading">
        <LuEye aria-hidden /><strong>{previewTitle}</strong>
        <span>{t("resource.settings.card.sample")}</span>
      </div>
      <Button
        aria-controls={previewId} aria-expanded={expanded}
        className="resource-card-settings__preview-toggle" size="sm" variant="light"
        onPress={() => setExpanded(!expanded)}
      >
        <LuEye aria-hidden />{previewTitle}<LuChevronDown aria-hidden />
      </Button>
      <div id={previewId} className="resource-card-settings__preview-content">
        <article
          aria-label={title} className="resource-card-settings__sample"
          data-border={!options?.hideResourceBorder}
        >
          <div className="resource-card-settings__cover">
            {hasImage ? (
              <img alt={t<string>("resource.settings.card.photoAlt")} src={previewImage}
                style={{ objectFit: options?.coverFit === CoverFit.Cover ? "cover" : "contain" }} />
            ) : options?.useNameAsCover ? <NameCover name={title} /> : <LuImage aria-hidden className="resource-card-settings__placeholder" />}
            <div className="resource-card-settings__badges">
              {options?.displayResourceId && <Chip radius="sm" size="sm" variant="flat">2048</Chip>}
              {!options?.hideHealthScore && (
                <span title={t<string>("healthScore.label.scoreTip", { score: 92 })}>
                  <HealthScoreBadge score={92} />
                </span>
              )}
              {!options?.hideCoverRating && (
                <span className="resource-cover-badge" title={t<string>("resource.detailLayout.section.rating")}>
                  <LuStar aria-hidden className="text-warning" />4.5
                </span>
              )}
              {!options?.hideCoverSeenInList && (
                <ListAppearanceIndicator seen className="resource-cover-badge" />
              )}
            </div>
            <div className="resource-card-settings__cover-footer">
              <div className="resource-cover-actions">
                {(properties.length > 0 || options?.inlineDisplayName) && (
                  <div className="resource-card-settings__sample-properties resource-cover-properties" style={{ fontSize }}>
                    {properties.map(p => <span key={p.key} title={p.name}>{p.sample}</span>)}
                    {options?.inlineDisplayName && <strong className="resource-card-settings__inline-title">{title}</strong>}
                  </div>
                )}
                <span aria-hidden className="resource-cover-playback">
                  <span className="resource-cover-action-button inline-flex items-center justify-center rounded-medium bg-default text-default-foreground">
                    <AiOutlinePlayCircle className="text-2xl" />
                  </span>
                </span>
                {!options?.hideCoverLikes && (
                  <span
                    aria-label={t<string>("resource.detail.likes", { count: sampleLikeCount })}
                    className="resource-cover-action-button resource-cover-like rounded-medium"
                    data-liked="true"
                    role="img"
                    title={t<string>("resource.detailLayout.section.likeCount")}
                  >
                    <CoverLikeContents count={sampleLikeCount} />
                  </span>
                )}
              </div>
            </div>
          </div>
          {!options?.inlineDisplayName && <div className="resource-card-settings__caption"><strong>{title}</strong></div>}
        </article>
        <ButtonGroup aria-label={t<string>("resource.settings.card.sampleCover")} className="resource-card-settings__sample-selector" radius="sm" size="sm">
          <Button aria-pressed={hasImage} variant={hasImage ? "solid" : "light"} onPress={() => setHasImage(true)}>{hasImageText}</Button>
          <Button aria-pressed={!hasImage} variant={!hasImage ? "solid" : "light"} onPress={() => setHasImage(false)}>{noImageText}</Button>
        </ButtonGroup>
        <div className="resource-card-settings__density">
          <span>{t("resource.settings.card.density")}</span>
          <span>{t("resource.settings.card.columnsCount", { count: columns })}</span>
          <div aria-hidden className="resource-card-settings__density-grid" style={{ "--columns": columns } as CSSProperties}>
            {Array.from({ length: columns }, (_, i) => <i key={i} />)}
          </div>
        </div>
      </div>
    </aside>
  );
}
