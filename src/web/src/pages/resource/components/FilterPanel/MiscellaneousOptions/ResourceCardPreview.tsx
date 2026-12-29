import type { CSSProperties } from "react";
import type { BakabaseInsideWorldModelsConfigsUIOptionsUIResourceOptions as ResourceOptions } from "@/sdk/Api";

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlinePlayCircle } from "react-icons/ai";
import { LuChevronDown, LuEye, LuImage, LuStar } from "react-icons/lu";

import previewImage from "./resource-card-preview.jpg";
import "@/components/Resource/index.css";
import { Button, Chip, SegmentedControl } from "@/components/bakaui-next";
import HealthScoreBadge from "@/components/HealthScoreBadge";
import PreferenceBadge from "@/components/PreferenceBadge";
import { PreferenceTier } from "@/sdk/constants";
import { CoverLikeCountBadge, CoverLikeIcon } from "@/components/Resource/components/CoverEngagement";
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
  showHoverActions?: boolean;
};

export default function ResourceCardPreview({
  options, columns, fontSize, properties, hasImage, setHasImage, expanded, setExpanded, showHoverActions,
}: Props) {
  const { t } = useTranslation();
  const previewId = useId();
  const title = t<string>("resource.settings.card.sampleTitle");
  const sampleTags = t<string>("resource.settings.card.sampleTags");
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
        className="resource-card-settings__preview-toggle" size="sm" intent="ghost"
        onPress={() => setExpanded(!expanded)}
      >
        <LuEye aria-hidden />{previewTitle}<LuChevronDown aria-hidden />
      </Button>
      <div id={previewId} className="resource-card-settings__preview-content">
        <article
          aria-label={title} className="resource-card-settings__sample"
          data-border={!options?.hideResourceBorder}
        >
          <div
            className="resource-card-settings__cover"
            data-show-hover-actions={showHoverActions || undefined}
          >
            {hasImage ? (
              <img alt={t<string>("resource.settings.card.photoAlt")} src={previewImage}
                style={{ objectFit: options?.coverFit === CoverFit.Cover ? "cover" : "contain" }} />
            ) : options?.useNameAsCover ? <NameCover name={title} /> : <LuImage aria-hidden className="resource-card-settings__placeholder" />}
            <div className="resource-card-settings__badges">
              {options?.displayResourceId && <Chip>2048</Chip>}
              {!options?.hideHealthScore && (
                <span title={t<string>("healthScore.label.scoreTip", { score: 92 })}>
                  <HealthScoreBadge score={92} />
                </span>
              )}
              {!options?.hidePreferenceBadge && (
                <span>
                  <PreferenceBadge mode="tier" tier={PreferenceTier.StronglyRecommended} />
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
              {!options?.hideCoverLikeCount && <CoverLikeCountBadge count={sampleLikeCount} />}
              {!options?.hideCoverLikeButton && (
                <span
                  aria-label={t<string>("resource.settings.card.likeButton")}
                  className="resource-cover-badge resource-cover-like-badge resource-cover-like"
                  role="img"
                  title={t<string>("resource.settings.card.likeButton")}
                >
                  <CoverLikeIcon />
                </span>
              )}
            </div>
            <div className="resource-card-settings__cover-footer">
              <div className="resource-cover-info">
                {properties.map(p => (
                  <span className="resource-card-settings__sample-property" key={p.key} style={{ fontSize }} title={p.name}>
                    {p.sample}
                  </span>
                ))}
                {options?.inlineDisplayName && (
                  <>
                    <strong className="resource-card-settings__inline-title">{title}</strong>
                    {!options?.hideCaptionTags && (
                      <span className="resource-card-settings__inline-tags">{sampleTags}</span>
                    )}
                  </>
                )}
              </div>
              <div className="resource-cover-actions">
                <span aria-hidden className="resource-cover-playback">
                  <span className="resource-cover-action-button inline-flex items-center justify-center rounded-medium bg-default text-default-foreground">
                    <AiOutlinePlayCircle className="text-2xl" />
                  </span>
                </span>
              </div>
            </div>
          </div>
          {!options?.inlineDisplayName && (
            <div className="resource-card-settings__caption">
              <strong>{title}</strong>
              {!options?.hideCaptionTags && (
                <div className="resource-card-settings__sample-tags">{sampleTags}</div>
              )}
            </div>
          )}
        </article>
        <SegmentedControl
          className="resource-card-settings__sample-selector"
          label={t<string>("resource.settings.card.sampleCover")}
          options={[{ value: true, label: hasImageText }, { value: false, label: noImageText }]}
          value={hasImage}
          onValueChange={setHasImage}
        />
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
