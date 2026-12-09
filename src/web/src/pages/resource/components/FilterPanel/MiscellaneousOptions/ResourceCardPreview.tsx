import type { CSSProperties } from "react";
import type { BakabaseInsideWorldModelsConfigsUIOptionsUIResourceOptions as ResourceOptions } from "@/sdk/Api";

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { LuChevronDown, LuEye, LuImage, LuStar, LuThumbsUp } from "react-icons/lu";

import previewImage from "./resource-card-preview.jpg";
import { Button, ButtonGroup } from "@/components/bakaui";
import HealthScoreBadge from "@/components/HealthScoreBadge";
import NameCover from "@/components/Resource/components/ResourceCover/components/NameCover";
import { CoverFit } from "@/sdk/constants";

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
            {options?.displayResourceId && <span className="resource-card-settings__id">#2048</span>}
            {!options?.hideHealthScore && (
              <span className="resource-card-settings__health" title={t<string>("healthScore.label.scoreTip", { score: 92 })}>
                <HealthScoreBadge score={92} />
              </span>
            )}
            <div className="resource-card-settings__engagement">
              {!options?.hideCoverRating && <span title={t<string>("resource.detailLayout.section.rating")}><LuStar aria-hidden />4.5</span>}
              {!options?.hideCoverLikes && <span title={t<string>("resource.detailLayout.section.likeCount")}><LuThumbsUp aria-hidden />3</span>}
              {!options?.hideCoverSeenInList && <span title={t<string>("resource.seenInList.yes")}><LuEye aria-hidden /></span>}
            </div>
          </div>
          <div className="resource-card-settings__caption" data-inline={!!options?.inlineDisplayName}>
            <strong>{title}</strong>
            {properties.length > 0 && (
              <div className="resource-card-settings__sample-properties" style={{ fontSize }}>
                {properties.map(p => <span key={p.key} title={p.name}>{p.sample}</span>)}
              </div>
            )}
          </div>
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
