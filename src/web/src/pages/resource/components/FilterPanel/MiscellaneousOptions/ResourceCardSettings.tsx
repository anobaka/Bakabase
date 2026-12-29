import type { ReactNode } from "react";
import type { IProperty, ChoiceOption, TagOption } from "@/components/Property/models";
import type { BakabaseInsideWorldModelsConfigsUIOptionsPropertyKey as PropertyKey } from "@/sdk/Api";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Slider } from "@heroui/react";
import { LuGrid, LuMinus, LuPlus, LuType, LuX } from "react-icons/lu";

import ResourceCardPreview from "./ResourceCardPreview";
import useCardPropertyFont from "./useCardPropertyFont";
import { useResourceSettings } from "./resourceSettingsState";
import "./resourceCardSettings.scss";

import { Accordion, AccordionItem } from "@/components/bakaui";
import { Button, SegmentedControl, Switch } from "@/components/bakaui-next";
import BusinessConstants from "@/components/BusinessConstants";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import PropertySelector from "@/components/PropertySelector";
import { CoverFit, PropertyPool, PropertyType } from "@/sdk/constants";
import BApi from "@/sdk/BApi";

const MIN_COLUMNS = 3;
const MAX_COLUMNS = 12;
const propertyKey = (p: PropertyKey) => `${p.pool}:${p.id}`;

function previewValue(property: IProperty): string {
  const options = property.options;
  if (property.type === PropertyType.Tags && Array.isArray(options?.tags))
    return options.tags.find((tag: TagOption) => !tag.hide && tag.name)?.name || property.name;
  if ((property.type === PropertyType.SingleChoice || property.type === PropertyType.MultipleChoice) && Array.isArray(options?.choices))
    return options.choices.find((choice: ChoiceOption) => !choice.hide && choice.label)?.label || property.name;
  return property.name;
}

function Row({ label, description, children }: { label: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="card-setting-row">
      <div className="card-setting-row__text">
        <span className="card-setting-label">{label}</span>
        {description && <div className="card-setting-description">{description}</div>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ label, selected, onChange, description, disabled }: {
  label: string; selected: boolean; onChange: (value: boolean) => void; description?: string; disabled?: boolean;
}) {
  return (
    <Row label={label} description={description}>
      <Switch aria-label={label} className="m-0 shrink-0" isDisabled={disabled} isSelected={selected} onValueChange={onChange} />
    </Row>
  );
}

function MoreOptions({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Accordion className="card-settings-disclosure" isCompact>
      <AccordionItem key="more" aria-label={label} title={label} classNames={{ title: "text-xs text-default-600", trigger: "py-2.5" }}>
        {children}
      </AccordionItem>
    </Accordion>
  );
}

export default function ResourceCardSettings({ onClose }: { onClose?: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const { options, patch } = useResourceSettings();
  const font = useCardPropertyFont();
  const [hasImage, setHasImage] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [showHoverActions, setShowHoverActions] = useState(false);
  const [catalog, setCatalog] = useState<IProperty[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const hasSelectedProperties = !!options?.displayProperties?.length;

  useEffect(() => {
    if (!hasSelectedProperties) return;
    const controller = new AbortController();
    setLoadError(false);
    // These display keys are saved on the current service, even when opened from a remote resource.
    BApi.property.getPropertiesByPool(PropertyPool.All, {}, { signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        if (response.code) throw new Error(response.message);
        setCatalog(response.data ?? []);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [reload, hasSelectedProperties]);

  const byKey = useMemo(() => new Map(catalog.map(property => [propertyKey(property), property])), [catalog]);
  const selection = options?.displayProperties ?? [];
  const selected = selection.map(p => {
    const key = propertyKey(p);
    const definition = byKey.get(key);
    const name = definition?.name || t<string>("resource.settings.card.unknownProperty", { id: p.id, pool: p.pool });
    return { key, name, sample: definition ? previewValue(definition) : name };
  });
  const chooseProperties = () => createPortal(PropertySelector, {
    v2: true, multiple: true, pool: PropertyPool.All, selection,
    onSubmit: async (properties: IProperty[]) => {
      setShowHoverActions(false);
      // The selector reads the current catalog itself, so newly created or renamed properties also appear here.
      setCatalog(previous => [...previous.filter(p => !properties.some(next => propertyKey(next) === propertyKey(p))), ...properties]);
      await patch({ displayProperties: properties.map(({ pool, id }) => ({ pool, id })) });
    },
  });
  const columns = Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, options?.colCount || BusinessConstants.DefaultResourceColumnCount));
  const coverFit = options?.coverFit === CoverFit.Cover ? CoverFit.Cover : CoverFit.Contain;
  const fontLabel = t<string>("resource.settings.card.font");
  const fitLabel = t<string>("resource.settings.card.fit");
  const columnsLabel = t<string>("resource.settings.card.columns");
  const previewOptions = (
    <MoreOptions label={t<string>("resource.settings.card.moreCover")}>
      <Toggle label={t<string>("resource.display.useNameAsCover")} selected={!!options?.useNameAsCover}
        onChange={enabled => {
          setHasImage(false);
          setExpanded(true);
          void patch({ useNameAsCover: enabled });
        }} />
      <Toggle label={t<string>("resource.display.hoverLargeCover")} selected={!!options?.showBiggerCoverWhileHover}
        onChange={enabled => void patch({ showBiggerCoverWhileHover: enabled })} />
      <Toggle label={t<string>("resource.display.coverCarousel")} selected={!options?.disableCoverCarousel}
        onChange={enabled => void patch({ disableCoverCarousel: !enabled })} />
      <Toggle label={t<string>("resource.display.useCoverCache")} selected={!options?.disableCoverCache}
        description={t<string>("resource.display.useCacheDesc")} onChange={enabled => void patch({ disableCoverCache: !enabled })} />
      <Button className="mb-2" size="sm" intent="ghost" onPress={() => { onClose?.(); navigate("/cache"); }}>
        {t("resource.display.manageCache")}
      </Button>
    </MoreOptions>
  );

  return (
    <div className="resource-card-settings">
      <div className="resource-card-settings__layout">
        <div className="resource-card-settings__controls">
          <section>
            <h3><LuGrid aria-hidden />{t("resource.settings.card.arrangement")}</h3>
            <Row label={columnsLabel} description={t<string>("resource.settings.card.columnRange")}>
              <div aria-label={columnsLabel} className="card-setting-stepper" role="group">
                <Button aria-label={t<string>("resource.settings.card.fewerColumns")} isDisabled={columns <= MIN_COLUMNS} iconOnly
                  size="sm" intent="ghost" onPress={() => void patch({ colCount: columns - 1 })}><LuMinus /></Button>
                <output>{columns}</output>
                <Button aria-label={t<string>("resource.settings.card.moreColumns")} isDisabled={columns >= MAX_COLUMNS} iconOnly
                  size="sm" intent="ghost" onPress={() => void patch({ colCount: columns + 1 })}><LuPlus /></Button>
              </div>
            </Row>
            <Row label={fitLabel}>
              <SegmentedControl
                label={fitLabel}
                options={[CoverFit.Contain, CoverFit.Cover].map(fit => ({
                  value: fit,
                  label: t(fit === CoverFit.Cover ? "resource.settings.card.fitCover" : "resource.settings.card.fitContain"),
                }))}
                value={coverFit}
                onValueChange={(fit) => void patch({ coverFit: fit })}
              />
            </Row>
            {previewOptions}
          </section>
          <section>
            <h3><LuType aria-hidden />{t("resource.settings.card.information")}</h3>
            <Row label={t<string>("resource.display.properties")} description={
              <div className="card-setting-properties">
                {selected.length ? selected.map(p => (
                  <span key={p.key} className="card-setting-property">
                    <span>{p.name}</span>
                    <Button aria-label={t<string>("resource.settings.card.removeProperty", { name: p.name })} iconOnly size="sm" intent="ghost"
                      onPress={() => {
                        setShowHoverActions(false);
                        void patch({ displayProperties: selection.filter(item => propertyKey(item) !== p.key) });
                      }}>
                      <LuX aria-hidden />
                    </Button>
                  </span>
                )) : t("resource.settings.card.noProperties")}
                {loadError && <Button size="sm" intent="ghost" onPress={() => setReload(r => r + 1)}>
                  {t("resource.settings.card.retryProperties")}
                </Button>}
              </div>
            }>
              <Button size="sm" onPress={chooseProperties}>{t("resource.display.selectProperties")}</Button>
            </Row>
            <Row label={fontLabel}>
              <div className="card-setting-font">
                <Slider aria-label={fontLabel} maxValue={font.definition.max} minValue={font.definition.min}
                  size="sm" step={font.definition.step} value={font.size}
                  onChange={value => {
                    setShowHoverActions(false);
                    font.change(value);
                  }}
                  onChangeEnd={font.commit} />
                <output>{font.size} px</output>
              </div>
            </Row>
            <Toggle label={t<string>("resource.settings.card.captionTags")}
              description={t<string>("resource.settings.card.captionTagsDesc")}
              selected={!options?.hideCaptionTags}
              onChange={enabled => {
                setShowHoverActions(false);
                void patch({ hideCaptionTags: !enabled });
              }} />
            <Toggle label={t<string>("resource.display.inlineNameTags")} selected={!!options?.inlineDisplayName}
              description={!selection.length ? t<string>("resource.display.inlineNameTagsDesc") : undefined}
              disabled={!selection.length && !options?.inlineDisplayName}
              onChange={value => {
                setShowHoverActions(false);
                void patch({ inlineDisplayName: value });
              }} />
            <MoreOptions label={t<string>("resource.settings.card.markers")}>
              <Toggle label={t<string>("resource.detailLayout.section.rating")} selected={!options?.hideCoverRating}
                onChange={enabled => void patch({ hideCoverRating: !enabled })} />
              <Toggle label={t<string>("resource.settings.card.likeButton")} selected={!options?.hideCoverLikeButton}
                onChange={enabled => {
                  setShowHoverActions(true);
                  setExpanded(true);
                  void patch({ hideCoverLikeButton: !enabled });
                }} />
              <Toggle label={t<string>("resource.settings.card.likeCount")} selected={!options?.hideCoverLikeCount}
                onChange={enabled => void patch({ hideCoverLikeCount: !enabled })} />
              <Toggle label={t<string>("resource.detailLayout.section.seenInList")} selected={!options?.hideCoverSeenInList}
                onChange={enabled => void patch({ hideCoverSeenInList: !enabled })} />
              <Toggle label={t<string>("resource.settings.card.border")} selected={!options?.hideResourceBorder}
                onChange={enabled => void patch({ hideResourceBorder: !enabled })} />
              <Toggle label={t<string>("resource.settings.card.health")} selected={!options?.hideHealthScore}
                onChange={enabled => void patch({ hideHealthScore: !enabled })} />
              <Toggle label={t<string>("resource.settings.card.preference")} selected={!options?.hidePreferenceBadge}
                onChange={enabled => void patch({ hidePreferenceBadge: !enabled })} />
              <Toggle label={t<string>("resource.label.resourceId")} selected={!!options?.displayResourceId}
                onChange={enabled => void patch({ displayResourceId: enabled })} />
            </MoreOptions>
          </section>
        </div>
        <ResourceCardPreview options={options} columns={columns} properties={selected} fontSize={font.size}
          hasImage={hasImage} setHasImage={setHasImage} expanded={expanded} setExpanded={setExpanded}
          showHoverActions={showHoverActions} />
      </div>
    </div>
  );
}
