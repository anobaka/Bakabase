"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocalStorage, useMeasure } from "react-use";
import dayjs from "dayjs";

import "@/components/bakaui-next/tokens.css";
import "./index.scss";
import "./associations.css";
import { useTranslation } from "react-i18next";
import {
  AppstoreOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  FolderOpenOutlined,
  LayoutOutlined,
  LoadingOutlined,
  PictureOutlined,
  ProfileOutlined,
  ReloadOutlined,
  SettingOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { MdCalendarMonth, MdTranslate, MdTune } from "react-icons/md";
import { TiFlowChildren } from "react-icons/ti";
import { TbColumns1, TbColumns2, TbColumns3 } from "react-icons/tb";

import ChildrenModal from "../ChildrenModal";
import { ListAppearanceIcon } from "../ListAppearanceIndicator";

import BasicInfo from "./BasicInfo";
import Properties from "./Properties";
import MediaLibraryMappings from "./MediaLibraryMappings";
import CollectionMemberships from "./CollectionMemberships";
import IntroductionSummary from "./IntroductionSummary";
import ResourceProfiles from "./ResourceProfiles";
import ResourceHierarchy from "./ResourceHierarchy";
import CustomPropertiesEmptyState from "./CustomPropertiesEmptyState";
import DetailLikeCount from "./DetailLikeCount";
import SimilarResourcesSection from "./SimilarResourcesSection";

import AcquisitionPanel from "@/components/Resource/components/AcquisitionPanel";
import ResourceCover from "@/components/Resource/components/ResourceCover";
import DataCardAssociationPanel from "@/components/DataCardAssociationPanel";

import type { Resource as ResourceModel } from "@/core/models/Resource";

import { isResourceScopePreference } from "@/core/models/Resource";
import {
  Button,
  ButtonGroup,
  Listbox,
  ListboxItem,
  Modal,
  Popover,
  Spinner,
  Tooltip,
  toast,
} from "@/components/bakaui";
import { Button as ActionButton } from "@/components/bakaui-next/base";

import type { DestroyableProps } from "@/components/bakaui/types";

import {
  ResourceOwnerProvider,
  useResourceApi,
  useResourceOwner,
} from "@/features/management/resourceContext";
import { PropertyPool, ReservedProperty, ResourceAdditionalItem } from "@/sdk/constants";
import { convertFromApiValue } from "@/components/StandardValue/helpers";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import ScopePriorityModal from "@/components/Property/ScopePriority";
import PlayControl from "@/components/Resource/components/PlayControl";
import { ResourceDetailPlaybackButton as PlayControlPortal } from "@/components/Resource/components/PlayControl/PlaybackButtons";
import CustomPropertySortModal from "@/components/CustomPropertySortModal";
import AiTranslateModal from "@/components/Resource/components/DetailModal/AiTranslateModal";
import ConflictResolutionModal from "@/components/Resource/components/DetailModal/ConflictResolutionModal";
import ResourceDetailLayoutConfigModal from "@/components/ResourceDetailLayoutConfigModal";
import {
  DETAIL_LAYOUT_PRESETS,
  MasonryViewer,
  PresetThumbnail,
  cloneDetailLayoutConfig,
  hasCompactCustomization,
  matchDetailLayoutPreset,
  normalizeLayoutConfig,
  resolveEffectiveDetailLayout,
  type BlockPlacement,
  type DetailLayoutConfig,
  type DetailLayoutPresetId,
  type SectionId,
} from "@/components/ResourceDetailLayoutEditor";
import { useUiOptionsStore } from "@/stores/options";
import { useOpenResourceDirectory } from "@/hooks/useOpenResourceDirectory";
import { trackAnalyticsEvent } from "@/services/Analytics";
import { subscribeResourcesSeenInList } from "@/services/ResourcesSeenInList";
import { resourceSelectionKey, sameResourceOwner } from "@/features/management/resourceIdentity";
import {
  useResourceEntitiesStore,
  useResourceEntitySignalRSync,
  useResourceMediaToken,
} from "@/stores/resourceEntities";

type ColumnCount = 1 | 2 | 3;
const PROPERTIES_COLUMNS_KEY = "bakabase:properties:columns";
const SHOW_EMPTY_PROPERTIES_KEY = "bakabase:properties:showEmpty";

type DetailCoverSectionProps = {
  resource: ResourceModel;
  mediaToken?: number;
  isHeroSlot: boolean;
  isCompact: boolean;
  isMobile: boolean;
  onReload: (options?: { bustMedia?: boolean }) => Promise<any>;
};

const DetailCoverSection = ({
  resource,
  mediaToken,
  isHeroSlot,
  isCompact,
  isMobile,
  onReload,
}: DetailCoverSectionProps) => {
  const { t } = useTranslation();
  const [measureRef, { width }] = useMeasure<HTMLDivElement>();
  const [coverRatio, setCoverRatio] = useState<number | null>(null);
  const [coverEditorOpen, setCoverEditorOpen] = useState(false);

  useEffect(() => {
    setCoverRatio(null);
  }, [resource.id]);

  const handleRatioChange = useCallback((ratio: number) => {
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    setCoverRatio((prev) => (prev !== null && Math.abs(prev - ratio) < 0.02 ? prev : ratio));
  }, []);

  const maxH = isMobile ? 220 : isCompact ? 260 : isHeroSlot ? 310 : 380;
  const minH = isMobile ? 140 : 160;
  const defaultH = isMobile ? 180 : isCompact ? 210 : isHeroSlot ? 190 : 280;
  const computedHeight =
    coverRatio && width > 0
      ? Math.max(minH, Math.min(maxH, Math.round(width / coverRatio)))
      : defaultH;

  return (
    <div
      ref={measureRef}
      className="bk-detail-cover group/detail-cover relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-default-200/70 bg-default-100/35 shadow-sm transition-[height] duration-150"
      style={{ height: computedHeight }}
    >
      <ResourceCover
        mediaToken={mediaToken}
        preferredHeight={computedHeight}
        resource={resource}
        showBiggerOnHover={false}
        onCoverRatioChange={handleRatioChange}
      />
      <div
        className={`pointer-events-none absolute inset-x-2 bottom-2 z-[2] flex items-center justify-start transition-opacity duration-150 ${
          coverEditorOpen
            ? "opacity-100"
            : "opacity-0 group-hover/detail-cover:opacity-100 group-focus-within/detail-cover:opacity-100 [@media(hover:none)]:opacity-100"
        }`}
      >
        <Popover
          classNames={{ content: "bk-detail-float" }}
          placement="bottom-start"
          trigger={
            <button
              className="bk-cover-manage pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-black/70 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-primary/90"
              type="button"
            >
              <PictureOutlined className="text-xs" />
              <span>{t<string>("resource.detail.manageCover")}</span>
            </button>
          }
          visible={coverEditorOpen}
          onVisibleChange={setCoverEditorOpen}
        >
          <div
            className="bk-root bk-detail-popup min-w-[260px] max-w-[360px] p-2"
            data-bk-density="compact"
            data-bk-theme="app"
          >
            <Properties
              columns={1}
              reload={() => onReload({ bustMedia: true })}
              resource={resource}
              restrictedPropertyIds={[ReservedProperty.Cover]}
              restrictedPropertyPool={PropertyPool.Reserved}
            />
          </div>
        </Popover>
      </div>
    </div>
  );
};

interface Props extends DestroyableProps {
  id: number;
  initialResource?: ResourceModel;
  onRemoved?: () => void;
}
const DetailModal = ({ id, initialResource, onRemoved, ...props }: Props) => {
  const BApi = useResourceApi();
  const analyticsOwner = useResourceOwner();

  useResourceEntitySignalRSync();
  const entityKey = resourceSelectionKey({
    id,
    owner: initialResource?.owner ?? analyticsOwner,
  });
  const storeLikeCount = useResourceEntitiesStore((s) => s.entities[entityKey]?.likeCount);
  const storeSeenInList = useResourceEntitiesStore((s) => s.entities[entityKey]?.seenInList);
  const mediaToken = useResourceMediaToken(entityKey, initialResource);

  useEffect(() => {
    trackAnalyticsEvent("resource_opened", {
      source_scope: analyticsOwner && !analyticsOwner.isLocal ? "managed" : "local",
    });
  }, [id, analyticsOwner?.serverId, analyticsOwner?.libraryEpoch]);
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const folderAction = useOpenResourceDirectory();
  const [resource, setResource] = useState<ResourceModel | undefined>(initialResource);
  const hasScopeOrder = resource?.scopePreferences?.some(
    (preference) => isResourceScopePreference(preference) && preference.priorities?.length,
  );
  const [loading, setLoading] = useState(!initialResource);
  const uiOptions = useUiOptionsStore((state) => state.data);
  const [storedColumns, setStoredColumns] = useLocalStorage<ColumnCount | undefined>(
    PROPERTIES_COLUMNS_KEY,
    undefined,
  );
  const [showEmptyProperties, setShowEmptyProperties] = useLocalStorage<boolean>(
    SHOW_EMPTY_PROPERTIES_KEY,
    false,
  );
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [conflictCount, setConflictCount] = useState<number>(0);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleResize = () => setViewportWidth(window.innerWidth);

    handleResize();
    window.addEventListener("resize", handleResize);

    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const layoutConfig = useMemo<DetailLayoutConfig>(
    () => normalizeLayoutConfig(uiOptions.resourceDetailLayout),
    [uiOptions.resourceDetailLayout],
  );
  const resolvedResponsive = useMemo(
    () => resolveEffectiveDetailLayout(layoutConfig, viewportWidth),
    [layoutConfig, viewportWidth],
  );
  const {
    isCompact: isCompactViewport,
    isMobile: isMobileViewport,
    layout: effectiveLayout,
    modalWidthPercent,
    modalHeightPercent,
  } = resolvedResponsive;
  const compactCustomized = useMemo(() => hasCompactCustomization(layoutConfig), [layoutConfig]);
  const activePreset = useMemo(() => matchDetailLayoutPreset(layoutConfig), [layoutConfig]);
  const hasNameBlock = useMemo(
    () => effectiveLayout.blocks.some((b) => b.id === "name"),
    [effectiveLayout.blocks],
  );
  const isHeroArrangement = useMemo(() => {
    if (isCompactViewport) return false;
    const coverBlock = effectiveLayout.blocks.find((b) => b.id === "cover");
    const nameBlock = effectiveLayout.blocks.find((b) => b.id === "name");

    return (
      !!coverBlock &&
      !!nameBlock &&
      coverBlock.rowStart === 0 &&
      nameBlock.rowStart === 0 &&
      nameBlock.colStart >= coverBlock.colStart + coverBlock.colSpan &&
      coverBlock.colSpan <= 3
    );
  }, [effectiveLayout.blocks, isCompactViewport]);

  const applyPreset = useCallback(
    async (presetId: DetailLayoutPresetId) => {
      const target = DETAIL_LAYOUT_PRESETS.find((p) => p.id === presetId);

      if (!target) return;
      setPresetMenuOpen(false);
      await BApi.options.patchUiOptions({
        resourceDetailLayout: cloneDetailLayoutConfig(target.config),
      });
    },
    [BApi],
  );

  const loadConflictCount = async () => {
    try {
      const r = await BApi.resource.getResourceConflicts(id);

      setConflictCount((r.data || []).length);
    } catch {
      setConflictCount(0);
    }
  };

  const loadResource = async (options?: { bustMedia?: boolean }) => {
    // @ts-ignore
    const r = await BApi.resource.getResourcesByKeys({
      ids: [id],
      additionalItems: ResourceAdditionalItem.All,
    });
    const raw = r.data?.[0] as ResourceModel | undefined;

    if (!raw) {
      setLoading(false);

      return;
    }

    // Write raw (unconverted) API data into the normalized entity store BEFORE converting
    // property values in place for DetailModal's local editor components.
    const rawForStore =
      (initialResource?.owner ?? analyticsOwner)
        ? ({ ...raw, owner: initialResource?.owner ?? analyticsOwner } as ResourceModel)
        : raw;

    useResourceEntitiesStore.getState().upsertMany([rawForStore], {
      mode: "full",
      bustMedia: options?.bustMedia,
    });

    const d = structuredClone(raw);

    if (d.properties) {
      Object.values(d.properties).forEach((a) => {
        Object.values(a).forEach((b) => {
          if (b.values) {
            for (const v of b.values) {
              v.bizValue = convertFromApiValue(v.bizValue, b.bizValueType!);
              v.aliasAppliedBizValue = convertFromApiValue(v.aliasAppliedBizValue, b.bizValueType!);
              v.value = convertFromApiValue(v.value, b.dbValueType!);
            }
          }
        });
      });
    }
    setResource((previous) => ({
      ...(d as ResourceModel),
      seenInList: !!(d.seenInList || previous?.seenInList),
    }));
    setLoading(false);
  };

  useEffect(() => {
    return subscribeResourcesSeenInList((owner, ids) => {
      if (sameResourceOwner(owner, analyticsOwner) && ids.includes(id)) {
        setResource((previous) => previous && { ...previous, seenInList: true });
      }
    });
  }, [id, analyticsOwner]);

  // Keep DetailModal's live interaction fields synchronized with updates written to the entity store
  // (e.g. likes from another tab, cover card, or SignalR interaction patch).
  useEffect(() => {
    if (storeLikeCount === undefined && storeSeenInList === undefined) return;
    setResource((previous) => {
      if (!previous) return previous;
      const nextLikeCount = storeLikeCount !== undefined ? storeLikeCount : previous.likeCount;
      const nextSeenInList = !!(previous.seenInList || storeSeenInList);

      if (nextLikeCount === previous.likeCount && nextSeenInList === previous.seenInList) {
        return previous;
      }

      return { ...previous, likeCount: nextLikeCount, seenInList: nextSeenInList };
    });
  }, [storeLikeCount, storeSeenInList]);

  useEffect(() => {
    // Always load full data, even if initialResource is provided
    // initialResource may be a basic resource without complete properties
    loadResource();
    loadConflictCount();
  }, []);

  const hideTimeInfo = !!uiOptions.resource?.hideResourceTimeInfo;

  const renderSection = useCallback(
    (sectionId: SectionId, placement: BlockPlacement, gridHeight: number): React.ReactNode => {
      if (!resource) return null;
      const gridCols = Math.max(1, effectiveLayout.gridCols);
      const widthRatio = placement.colSpan / gridCols;
      const isWideSlot = widthRatio >= 0.41;
      const showActionLabels = isWideSlot && !isMobileViewport;

      switch (sectionId) {
        case "cover":
          return (
            <DetailCoverSection
              isCompact={isCompactViewport}
              isHeroSlot={!isCompactViewport && placement.rowStart === 0 && widthRatio <= 0.26}
              isMobile={isMobileViewport}
              mediaToken={mediaToken}
              resource={resource}
              onReload={loadResource}
            />
          );
        case "name":
          return (
            <div className="min-w-0">
              <Properties
                hidePropertyName
                columns={1}
                propertyClassNames={{
                  value:
                    "bk-detail-title text-xl font-bold leading-snug tracking-tight text-foreground",
                }}
                reload={loadResource}
                resource={resource}
                restrictedPropertyIds={[ReservedProperty.Name]}
                restrictedPropertyPool={PropertyPool.Reserved}
              />
            </div>
          );
        case "rating":
          return (
            <div className="bk-detail-stat flex min-h-[40px] items-center justify-center rounded-xl border border-default-200/60 bg-default-50/50 px-2 py-1 [&_.rc-rate]:!flex [&_.rc-rate]:!flex-nowrap [&_.rc-rate]:!items-center [&_.rc-rate]:!text-[17px] [&_.rc-rate-star]:!mr-1 [&_.rc-rate-star:last-child]:!mr-0">
              <Properties
                hidePropertyName
                propertyClassNames={{ value: "justify-center" }}
                propertyInnerDirection={"ver"}
                reload={loadResource}
                resource={resource}
                restrictedPropertyIds={[ReservedProperty.Rating]}
                restrictedPropertyPool={PropertyPool.Reserved}
              />
            </div>
          );
        case "likeCount":
          return (
            <div className="bk-detail-stat flex min-h-[40px] items-center justify-center rounded-xl border border-default-200/60 bg-default-50/50 px-2">
              <DetailLikeCount
                count={resource.likeCount ?? 0}
                id={id}
                onCountChange={(likeCount) => {
                  setResource((previous) => previous && { ...previous, likeCount });
                  useResourceEntitiesStore.getState().patchOne(entityKey, { likeCount });
                }}
              />
            </div>
          );
        case "seenInList":
          return (
            <div className="bk-detail-stat flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-default-200/60 bg-default-50/50 px-3 text-xs text-default-600">
              <ListAppearanceIcon seen={!!resource.seenInList} />
              <span className="truncate">
                {t(resource.seenInList ? "resource.seenInList.yes" : "resource.seenInList.no")}
              </span>
            </div>
          );
        case "actions": {
          const secondaryButtons = (
            <>
              {resource.hasLocalPath && (
                <Tooltip content={folderAction.label}>
                  <ActionButton
                    aria-label={folderAction.label}
                    iconOnly={!showActionLabels}
                    intent={isWideSlot ? "secondary" : "ghost"}
                    size="sm"
                    onPress={() => folderAction.open(resource)}
                  >
                    <FolderOpenOutlined className="text-base" />
                    {showActionLabels && <span>{folderAction.label}</span>}
                  </ActionButton>
                </Tooltip>
              )}
              {resource.hasChildren && (
                <Tooltip content={t("common.action.viewChildren")}>
                  <ActionButton
                    aria-label={t<string>("common.action.viewChildren")}
                    iconOnly={!showActionLabels}
                    intent={isWideSlot ? "secondary" : "ghost"}
                    size="sm"
                    onPress={() => {
                      createPortal(ChildrenModal, {
                        resourceId: resource.id,
                        resourceDisplayName: resource.displayName,
                      });
                    }}
                  >
                    <TiFlowChildren className="text-base" />
                    {showActionLabels && <span>{t("common.action.viewChildren")}</span>}
                  </ActionButton>
                </Tooltip>
              )}
              {(resource.dataStates?.length ?? 0) > 0 && (
                <Tooltip content={t("resource.action.refreshCache.tooltip")}>
                  <ActionButton
                    iconOnly
                    aria-label={t<string>("resource.action.refreshCache.tooltip")}
                    intent={isWideSlot ? "secondary" : "ghost"}
                    isDisabled={refreshingCache}
                    size="sm"
                    onPress={async () => {
                      setRefreshingCache(true);
                      try {
                        const rsp = await BApi.cache.refreshResourceCache(resource.id);

                        if (!rsp.code) {
                          toast.success(t<string>("resource.action.refreshCache.success"));
                          await loadResource({ bustMedia: true });
                        }
                      } finally {
                        setRefreshingCache(false);
                      }
                    }}
                  >
                    {refreshingCache ? (
                      <LoadingOutlined spin className="text-base" />
                    ) : (
                      <ReloadOutlined className="text-base" />
                    )}
                  </ActionButton>
                </Tooltip>
              )}
              <Tooltip
                content={
                  hideTimeInfo ? t("common.action.showTimeInfo") : t("common.action.hideTimeInfo")
                }
              >
                <ActionButton
                  iconOnly
                  aria-label={
                    hideTimeInfo
                      ? t<string>("common.action.showTimeInfo")
                      : t<string>("common.action.hideTimeInfo")
                  }
                  aria-pressed={!hideTimeInfo}
                  className={hideTimeInfo ? "opacity-50" : undefined}
                  intent={isWideSlot ? "secondary" : "ghost"}
                  size="sm"
                  onPress={() => {
                    BApi.options.patchUiOptions({
                      ...uiOptions,
                      resource: {
                        ...uiOptions.resource,
                        hideResourceTimeInfo: !hideTimeInfo,
                      },
                    });
                  }}
                >
                  <MdCalendarMonth className="text-base" />
                </ActionButton>
              </Tooltip>
            </>
          );

          if (isWideSlot) {
            return (
              <div className="bk-detail-actions flex flex-wrap items-center gap-2">
                <PlayControl PortalComponent={PlayControlPortal} resource={resource} />
                {secondaryButtons}
              </div>
            );
          }

          return (
            <div className="bk-detail-actions bk-actions-vertical flex flex-col items-center gap-1.5 rounded-xl border border-default-200/60 bg-default-50/40 p-2">
              <div className="flex w-full items-center justify-center">
                <PlayControl PortalComponent={PlayControlPortal} resource={resource} />
              </div>
              <div className="flex flex-wrap items-center justify-center gap-1">
                {secondaryButtons}
              </div>
            </div>
          );
        }
        case "acquisition":
          // Only worth a block while there is something to acquire; once the files are here the
          // filesystem sections say everything.
          return resource.hasLocalPath ? null : (
            <AcquisitionPanel
              resource={resource}
              onChanged={() => loadResource()}
              onNavigate={props.onDestroyed}
            />
          );
        case "basicInfo":
          return hideTimeInfo ? null : <BasicInfo resource={resource} />;
        case "hierarchy":
          return <ResourceHierarchy resource={resource} onReload={loadResource} />;
        case "introduction":
          return (
            <IntroductionSummary
              autoExpand={placement.autoExpand}
              gridHeight={gridHeight}
              resource={resource}
              onReload={loadResource}
            />
          );
        case "playedAt": {
          if (!resource.playedAt) return null;
          const clearBtn = (
            <Tooltip content={t<string>("resource.action.markAsNotPlayed")}>
              <Button
                isIconOnly
                aria-label={t<string>("resource.action.markAsNotPlayed")}
                className="min-w-6 w-6 h-6"
                size="sm"
                variant="light"
                onPress={() => {
                  BApi.resource.markResourceAsNotPlayed(resource.id).then((r) => {
                    if (!r.code) loadResource();
                  });
                }}
              >
                <CloseCircleOutlined className="text-sm opacity-60" />
              </Button>
            </Tooltip>
          );

          const playedDayjs = dayjs(resource.playedAt);
          const formatted = playedDayjs.isValid()
            ? playedDayjs.format("YYYY-MM-DD HH:mm")
            : resource.playedAt;
          const fullFormatted = playedDayjs.isValid()
            ? playedDayjs.format("YYYY-MM-DD HH:mm:ss")
            : resource.playedAt;

          const isCompactPlayedAt =
            widthRatio <= 0.3 ||
            (isCompactViewport && placement.colSpan <= Math.floor(gridCols / 2));

          if (isCompactPlayedAt) {
            return (
              <Tooltip
                content={`${t<string>("resource.label.lastPlayedAt")}: ${fullFormatted}`}
              >
                <div className="bk-detail-stat flex min-h-[40px] items-center justify-between gap-1.5 rounded-xl border border-default-200/60 bg-default-50/50 px-3 text-xs text-default-600">
                  <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
                    <ClockCircleOutlined className="shrink-0 text-default-400" />
                    <span className="truncate">{formatted}</span>
                  </span>
                  {clearBtn}
                </div>
              </Tooltip>
            );
          }

          return (
            <div className="bk-detail-stat flex min-h-[38px] items-center justify-between gap-2 rounded-xl border border-default-200/60 bg-default-50/50 px-3 text-xs text-default-500">
              <span className="flex min-w-0 items-center gap-2">
                <ClockCircleOutlined className="shrink-0 text-default-400" />
                <span className="shrink-0">{t<string>("resource.label.lastPlayedAt")}</span>
                <span className="truncate font-medium tabular-nums text-default-700">
                  {formatted}
                </span>
              </span>
              {clearBtn}
            </div>
          );
        }
        case "properties": {
          const maxColumns: ColumnCount = isMobileViewport ? 1 : isCompactViewport ? 2 : 3;
          const defaultColumns: ColumnCount = isMobileViewport
            ? 1
            : isCompactViewport
              ? 2
              : widthRatio >= 0.65
                ? 3
                : 2;
          const effectiveColumns = Math.min(
            storedColumns ?? defaultColumns,
            maxColumns,
          ) as ColumnCount;
          const columnOptions = [
            { col: 1 as const, icon: <TbColumns1 className="text-base" /> },
            { col: 2 as const, icon: <TbColumns2 className="text-base" /> },
            { col: 3 as const, icon: <TbColumns3 className="text-base" /> },
          ].filter((item) => item.col <= maxColumns);

          return (
            <section className="flex min-w-0 flex-col gap-3">
              <div className="bk-properties-header flex flex-wrap items-center justify-between gap-2 border-b border-default-200/60 pb-2">
                <h3 className="text-sm font-semibold text-default-700">
                  {t<string>("resource.detail.customProperties")}
                </h3>
                {columnOptions.length > 1 && (
                  <div className="flex items-center gap-2">
                    <ButtonGroup
                      aria-label={t<string>("resource.detail.customPropertiesColumns")}
                      className="bk-properties-columns"
                      size="sm"
                    >
                      {columnOptions.map(({ col, icon }) => (
                        <Tooltip
                          key={col}
                          content={t("resource.detail.columnCount", { count: col })}
                        >
                          <Button
                            isIconOnly
                            aria-label={t<string>("resource.detail.columnCount", { count: col })}
                            aria-pressed={effectiveColumns === col}
                            color={effectiveColumns === col ? "primary" : "default"}
                            variant={effectiveColumns === col ? "flat" : "light"}
                            onPress={() => setStoredColumns(col)}
                          >
                            {icon}
                          </Button>
                        </Tooltip>
                      ))}
                    </ButtonGroup>
                  </div>
                )}
              </div>
              <Properties
                card
                collapseEmpty
                columns={effectiveColumns}
                noPropertyContent={<CustomPropertiesEmptyState onNavigate={props.onDestroyed} />}
                reload={loadResource}
                resource={resource}
                restrictedPropertyPool={PropertyPool.Custom}
                showEmpty={!!showEmptyProperties}
                onShowEmptyChange={setShowEmptyProperties}
              />
            </section>
          );
        }
        case "relatedDataCards":
          return (
            <DataCardAssociationPanel
              resourceId={resource.id}
              onBeforeNavigateToSearch={props.onDestroyed}
            />
          );
        case "mediaLibs":
          return (
            <MediaLibraryMappings
              compact
              resourceId={resource.id}
              onMappingsChange={loadResource}
            />
          );
        case "collections":
          return <CollectionMemberships compact resourceId={resource.id} onChange={loadResource} />;
        case "profiles":
          return <ResourceProfiles compact resourceId={resource.id} />;
        default:
          return null;
      }
    },
    [
      resource,
      mediaToken,
      hideTimeInfo,
      storedColumns,
      setStoredColumns,
      showEmptyProperties,
      setShowEmptyProperties,
      uiOptions,
      refreshingCache,
      createPortal,
      folderAction.open,
      folderAction.label,
      t,
      props.onDestroyed,
      id,
      entityKey,
      effectiveLayout.gridCols,
      isCompactViewport,
      isMobileViewport,
    ],
  );

  return (
    <Modal
      defaultVisible
      classNames={{
        base: "bk-root bk-resource-detail max-w-[var(--detail-modal-w)] max-h-[var(--detail-modal-h)] w-[var(--detail-modal-w)] h-[var(--detail-modal-h)]",
        header: isMobileViewport ? "bk-detail-header px-3 py-2.5" : "bk-detail-header",
        body: isMobileViewport ? "bk-detail-body px-3 py-2" : "bk-detail-body",
        closeButton: "bk-detail-close",
        backdrop: "bk-detail-backdrop",
      }}
      data-bk-density={isCompactViewport ? "compact" : "standard"}
      data-bk-theme="app"
      footer={false}
      size={"7xl"}
      style={
        {
          "--detail-modal-w": `${modalWidthPercent}vw`,
          "--detail-modal-h": `${modalHeightPercent}vh`,
        } as React.CSSProperties
      }
      title={
        <div
          className={`flex items-center justify-between pr-8 ${
            isMobileViewport ? "gap-2" : "gap-4"
          }`}
        >
          {/* Left side: Context breadcrumb when `name` block is visible, else resource title */}
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {hasNameBlock && resource ? (
              <>
                <span className="bk-detail-id shrink-0 rounded-md bg-default-100 px-1.5 py-0.5 font-mono text-xs font-normal text-default-500">
                  #{resource.id}
                </span>
                {resource.path ? (
                  <span
                    className="bk-detail-path truncate font-mono text-xs font-normal text-default-500"
                    title={resource.path}
                  >
                    {resource.path}
                  </span>
                ) : (
                  <span className="truncate text-sm font-medium text-default-600">
                    {resource.displayName}
                  </span>
                )}
              </>
            ) : (
              <div className="min-w-0 break-words">{resource?.displayName}</div>
            )}
          </div>
          {/* Right side: Source priority / Conflict / AI translate / Layout / Settings */}
          <div className="bk-detail-tools flex shrink-0 items-center gap-1.5">
            {resource && (
              <Button
                aria-label={t<string>("resource.scopeOrder.title")}
                color={hasScopeOrder ? "primary" : "default"}
                data-scope-override={hasScopeOrder || undefined}
                isDisabled={!resource.properties}
                isIconOnly={isCompactViewport}
                size="sm"
                startContent={<MdTune aria-hidden className="text-base" />}
                title={t<string>("resource.scopeOrder.title")}
                variant={hasScopeOrder ? "flat" : "light"}
                onPress={() =>
                  createPortal(ScopePriorityModal, {
                    resource,
                    onSaved: () => loadResource({ bustMedia: true }),
                  })
                }
              >
                {!isCompactViewport && t<string>("resource.scopeOrder.action")}
              </Button>
            )}
            {resource && conflictCount > 0 && (
              <Tooltip content={t("resource.conflict.tooltip", { count: conflictCount })}>
                <Button
                  isIconOnly
                  aria-label={t<string>("resource.conflict.tooltip", { count: conflictCount })}
                  color={"warning"}
                  size={"sm"}
                  variant={"light"}
                  onPress={() => {
                    createPortal(ConflictResolutionModal, {
                      resourceId: resource.id,
                      onResolved: () => {
                        loadResource();
                        loadConflictCount();
                      },
                    });
                  }}
                >
                  <WarningOutlined className={"text-base"} />
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-warning text-[10px] text-white">
                    {conflictCount}
                  </span>
                </Button>
              </Tooltip>
            )}
            {resource && (
              <Tooltip content={t("resource.action.aiTranslate.tooltip")}>
                <Button
                  isIconOnly
                  aria-label={t<string>("resource.action.aiTranslate.tooltip")}
                  size={"sm"}
                  variant={"light"}
                  onPress={() => {
                    createPortal(AiTranslateModal, {
                      resourceId: resource.id,
                      onTranslationApplied: loadResource,
                    });
                  }}
                >
                  <MdTranslate className={"text-base"} />
                </Button>
              </Tooltip>
            )}
            <Popover
              classNames={{ content: "bk-detail-float" }}
              placement="bottom-end"
              trigger={
                <Button
                  isIconOnly
                  aria-label={t<string>("resource.detailLayout.presetsHeader")}
                  size="sm"
                  title={t<string>("resource.detailLayout.presetsHeader")}
                  variant="light"
                >
                  <LayoutOutlined className="text-base" />
                </Button>
              }
              visible={presetMenuOpen}
              onVisibleChange={setPresetMenuOpen}
            >
              <div
                className="bk-root bk-detail-popup bk-detail-presets flex w-72 flex-col gap-2 p-2"
                data-bk-density="compact"
                data-bk-theme="app"
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-xs font-medium text-default-500">
                    {t<string>("resource.detailLayout.presetsHeader")}
                  </span>
                  {isCompactViewport && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                      {t<string>(
                        compactCustomized
                          ? "resource.detailLayout.compact.activeCustomBadge"
                          : "resource.detailLayout.compact.activeAutoBadge",
                      )}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  {DETAIL_LAYOUT_PRESETS.map((preset) => {
                    const isSelected = activePreset === preset.id;

                    return (
                      <button
                        key={preset.id}
                        aria-pressed={isSelected}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-medium border p-2 text-left transition-colors ${
                          isSelected
                            ? "border-primary bg-primary/10"
                            : "border-default-200 hover:bg-default-100/70"
                        }`}
                        type="button"
                        onClick={() => applyPreset(preset.id)}
                      >
                        <PresetThumbnail id={preset.id} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-xs font-semibold">
                              {t<string>(`resource.detailLayout.preset.${preset.id}.name`)}
                            </span>
                            {isSelected ? (
                              <CheckOutlined className="shrink-0 text-xs text-primary" />
                            ) : (
                              <span className="shrink-0 font-mono text-[10px] text-default-400">
                                {preset.config.modalWidthPercent}%×
                                {preset.config.modalHeightPercent}%
                              </span>
                            )}
                          </div>
                          <div className="line-clamp-2 text-[11px] leading-4 text-default-500">
                            {t<string>(`resource.detailLayout.preset.${preset.id}.description`)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="border-t border-default-200/70 pt-1.5">
                  <Button
                    className="bk-adjust-layout w-full justify-start"
                    size="sm"
                    startContent={<LayoutOutlined className="text-sm" />}
                    variant="light"
                    onPress={() => {
                      setPresetMenuOpen(false);
                      createPortal(ResourceDetailLayoutConfigModal, {});
                    }}
                  >
                    {t<string>("resource.detailLayout.adjustLayout")}
                  </Button>
                </div>
              </div>
            </Popover>
            <Popover
              shouldCloseOnBlur
              classNames={{ content: "bk-detail-float" }}
              placement={"left-start"}
              trigger={
                <Button
                  isIconOnly
                  aria-label={t<string>("common.label.settings")}
                  size={"sm"}
                  variant={"light"}
                >
                  <SettingOutlined className={"text-base"} />
                </Button>
              }
            >
              <div
                className="bk-root bk-detail-popup flex flex-col gap-2 p-2"
                data-bk-density="compact"
                data-bk-theme="app"
              >
                <Listbox
                  aria-label={t<string>("common.label.settings")}
                  onAction={(key) => {
                    switch (key) {
                      case "AdjustPropertyScopePriority": {
                        if (resource) {
                          createPortal(ScopePriorityModal, {
                            resource,
                            initialTarget: "global",
                            onSaved: () => loadResource({ bustMedia: true }),
                          });
                        }
                        break;
                      }
                      case "SortPropertiesGlobally": {
                        BApi.customProperty.getAllCustomProperties().then((r) => {
                          const properties = (r.data || []).sort((a, b) => a.order - b.order);

                          createPortal(CustomPropertySortModal, {
                            properties,
                            onSaved: loadResource,
                          });
                        });
                        break;
                      }
                      case "AdjustDetailLayout": {
                        createPortal(ResourceDetailLayoutConfigModal, {});
                        break;
                      }
                    }
                  }}
                >
                  <ListboxItem
                    key="AdjustPropertyScopePriority"
                    startContent={<AppstoreOutlined className={"text-small"} />}
                  >
                    {t<string>("resource.action.adjustPropertyScopePriority")}
                  </ListboxItem>
                  <ListboxItem
                    key="SortPropertiesGlobally"
                    startContent={<ProfileOutlined className={"text-small"} />}
                  >
                    {t<string>("resource.action.sortPropertiesGlobally")}
                  </ListboxItem>
                  <ListboxItem
                    key="AdjustDetailLayout"
                    startContent={<LayoutOutlined className={"text-small"} />}
                  >
                    {t<string>("resource.detailLayout.adjustLayout")}
                  </ListboxItem>
                </Listbox>
              </div>
            </Popover>
          </div>
        </div>
      }
      onDestroyed={props.onDestroyed}
    >
      {resource ? (
        loading ? (
          <div className="flex h-full min-h-[200px] items-center justify-center">
            <Spinner label={t<string>("common.state.loadingProperties")} />
          </div>
        ) : (
          <div
            className={
              isHeroArrangement ? "bk-detail-hero relative -mx-2 rounded-xl px-2 pt-1" : undefined
            }
          >
            <MasonryViewer config={effectiveLayout} renderSection={renderSection} />
            <SimilarResourcesSection resource={resource} />
          </div>
        )
      ) : null}
    </Modal>
  );
};

DetailModal.displayName = "DetailModal";

export default function OwnedDetailModal(props: Props) {
  const inheritedOwner = useResourceOwner();

  return (
    <ResourceOwnerProvider
      resourceId={props.id}
      source={props.initialResource?.owner ?? inheritedOwner}
    >
      <DetailModal {...props} />
    </ResourceOwnerProvider>
  );
}
