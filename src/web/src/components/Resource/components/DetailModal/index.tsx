"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocalStorage } from "react-use";

import "./index.scss";
import { useTranslation } from "react-i18next";
import {
  AppstoreOutlined,
  CloseCircleOutlined,
  FolderOpenOutlined,
  LayoutOutlined,
  LoadingOutlined,
  ProfileOutlined,
  ReloadOutlined,
  SettingOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { MdCalendarMonth } from "react-icons/md";
import { TiFlowChildren } from "react-icons/ti";
import { TbColumns1, TbColumns2, TbColumns3 } from "react-icons/tb";
import { MdTranslate } from "react-icons/md";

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
import DetailTimestamp from "./DetailTimestamp";
import DetailLikeCount from "./DetailLikeCount";

import AcquisitionPanel from "@/components/Resource/components/AcquisitionPanel";
import ResourceCover from "@/components/Resource/components/ResourceCover";
import DataCardAssociationPanel from "@/components/DataCardAssociationPanel";

import type { Resource as ResourceModel } from "@/core/models/Resource";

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

import type { DestroyableProps } from "@/components/bakaui/types";

import {
  ResourceOwnerProvider,
  useResourceApi,
  useResourceOwner,
} from "@/features/management/resourceContext";
import { PropertyPool, ReservedProperty, ResourceAdditionalItem } from "@/sdk/constants";
import { convertFromApiValue } from "@/components/StandardValue/helpers";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import PropertyValueScopePicker from "@/components/Resource/components/DetailModal/PropertyValueScopePicker";
import PlayControl from "@/components/Resource/components/PlayControl";
import { ResourceDetailPlaybackButton as PlayControlPortal } from "@/components/Resource/components/PlayControl/PlaybackButtons";

import CustomPropertySortModal from "@/components/CustomPropertySortModal";
import AiTranslateModal from "@/components/Resource/components/DetailModal/AiTranslateModal";
import ConflictResolutionModal from "@/components/Resource/components/DetailModal/ConflictResolutionModal";
import ResourceDetailLayoutConfigModal from "@/components/ResourceDetailLayoutConfigModal";
import {
  MasonryViewer,
  normalizeLayoutConfig,
  type DetailLayoutConfig,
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
  const [loading, setLoading] = useState(!initialResource);
  const uiOptions = useUiOptionsStore((state) => state.data);
  const [columns, setColumns] = useLocalStorage<ColumnCount>(PROPERTIES_COLUMNS_KEY, 2);
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [conflictCount, setConflictCount] = useState<number>(0);

  const layoutConfig = useMemo<DetailLayoutConfig>(
    () => normalizeLayoutConfig(uiOptions.resourceDetailLayout),
    [uiOptions.resourceDetailLayout],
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
      initialResource?.owner ?? analyticsOwner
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
    (sectionId: SectionId): React.ReactNode => {
      if (!resource) return null;
      switch (sectionId) {
        case "cover":
          return (
            <div
              className="h-[400px] max-h-[400px] overflow-hidden rounded flex items-center justify-center border-1"
              style={{ borderColor: "var(--bakaui-overlap-background)" }}
            >
              <ResourceCover
                mediaToken={mediaToken}
                resource={resource}
                showBiggerOnHover={false}
              />
            </div>
          );
        case "name":
          return (
            <Properties
              columns={1}
              reload={loadResource}
              resource={resource}
              restrictedPropertyIds={[ReservedProperty.Name]}
              restrictedPropertyPool={PropertyPool.Reserved}
            />
          );
        case "rating":
          return (
            <Properties
              hidePropertyName
              propertyClassNames={{ value: "justify-center" }}
              propertyInnerDirection={"ver"}
              reload={loadResource}
              resource={resource}
              restrictedPropertyIds={[ReservedProperty.Rating]}
              restrictedPropertyPool={PropertyPool.Reserved}
            />
          );
        case "likeCount":
          return (
            <DetailLikeCount
              id={id}
              count={resource.likeCount ?? 0}
              onCountChange={(likeCount) => {
                setResource((previous) => previous && { ...previous, likeCount });
                useResourceEntitiesStore.getState().patchOne(entityKey, { likeCount });
              }}
            />
          );
        case "seenInList":
          return (
            <div className="flex min-h-8 items-center justify-center gap-1.5 text-sm text-default-600">
              <ListAppearanceIcon seen={!!resource.seenInList} />
              {t(resource.seenInList ? "resource.seenInList.yes" : "resource.seenInList.no")}
            </div>
          );
        case "actions":
          return (
            <div className="flex items-center justify-center">
              <ButtonGroup size={"sm"}>
                <PlayControl PortalComponent={PlayControlPortal} resource={resource} />
                {resource.hasLocalPath && (
                  <Tooltip content={folderAction.label}>
                    <Button
                      isIconOnly
                      aria-label={folderAction.label}
                      color="default"
                      variant="light"
                      onPress={() => folderAction.open(resource)}
                    >
                      <FolderOpenOutlined className="text-lg" />
                    </Button>
                  </Tooltip>
                )}
                {resource.hasChildren && (
                  <Tooltip content={t("common.action.viewChildren")}>
                    <Button
                      isIconOnly
                      color="default"
                      onPress={() => {
                        createPortal(ChildrenModal, {
                          resourceId: resource.id,
                          resourceDisplayName: resource.displayName,
                        });
                      }}
                    >
                      <TiFlowChildren className="text-lg" />
                    </Button>
                  </Tooltip>
                )}
                {(resource.dataStates?.length ?? 0) > 0 && (
                  <Tooltip content={t("resource.action.refreshCache.tooltip")}>
                    <Button
                      isIconOnly
                      color="default"
                      isDisabled={refreshingCache}
                      variant="light"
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
                        <LoadingOutlined spin className="text-lg" />
                      ) : (
                        <ReloadOutlined className="text-lg" />
                      )}
                    </Button>
                  </Tooltip>
                )}
                <Tooltip
                  content={
                    hideTimeInfo ? t("common.action.showTimeInfo") : t("common.action.hideTimeInfo")
                  }
                >
                  <Button
                    isIconOnly
                    className={hideTimeInfo ? "opacity-40" : undefined}
                    color="default"
                    variant={"light"}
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
                    <MdCalendarMonth className={"text-lg"} />
                  </Button>
                </Tooltip>
              </ButtonGroup>
            </div>
          );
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
          return <IntroductionSummary resource={resource} onReload={loadResource} />;
        case "playedAt":
          return resource.playedAt ? (
            <DetailTimestamp
              action={
                <Tooltip content={t<string>("resource.action.markAsNotPlayed")}>
                  <Button
                    isIconOnly
                    aria-label={t<string>("resource.action.markAsNotPlayed")}
                    size={"sm"}
                    variant={"light"}
                    onPress={() => {
                      BApi.resource.markResourceAsNotPlayed(resource.id).then((r) => {
                        if (!r.code) loadResource();
                      });
                    }}
                  >
                    <CloseCircleOutlined className={"text-base opacity-60"} />
                  </Button>
                </Tooltip>
              }
              label={t<string>("resource.label.lastPlayedAt")}
              value={resource.playedAt}
            />
          ) : null;
        case "properties":
          return (
            <div className="flex min-w-0 flex-col gap-4">
              <Properties
                columns={1}
                reload={loadResource}
                resource={resource}
                restrictedPropertyIds={[ReservedProperty.Cover]}
                restrictedPropertyPool={PropertyPool.Reserved}
              />
              <section className="min-w-0 border-t border-default-200/60 pt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-default-700">
                    {t<string>("resource.detail.customProperties")}
                  </h3>
                  <ButtonGroup
                    aria-label={t<string>("resource.detail.customPropertiesColumns")}
                    size="sm"
                  >
                    {[
                      { col: 1 as const, icon: <TbColumns1 className="text-base" /> },
                      { col: 2 as const, icon: <TbColumns2 className="text-base" /> },
                      { col: 3 as const, icon: <TbColumns3 className="text-base" /> },
                    ].map(({ col, icon }) => (
                      <Tooltip key={col} content={t("resource.detail.columnCount", { count: col })}>
                        <Button
                          isIconOnly
                          aria-label={t<string>("resource.detail.columnCount", { count: col })}
                          aria-pressed={columns === col}
                          color={columns === col ? "primary" : "default"}
                          variant={columns === col ? "flat" : "light"}
                          onPress={() => setColumns(col)}
                        >
                          {icon}
                        </Button>
                      </Tooltip>
                    ))}
                  </ButtonGroup>
                </div>
                <Properties
                  columns={columns}
                  noPropertyContent={<CustomPropertiesEmptyState onNavigate={props.onDestroyed} />}
                  reload={loadResource}
                  resource={resource}
                  restrictedPropertyPool={PropertyPool.Custom}
                />
              </section>
            </div>
          );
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
      hideTimeInfo,
      columns,
      setColumns,
      uiOptions,
      refreshingCache,
      createPortal,
      folderAction.open,
      folderAction.label,
      t,
      props.onDestroyed,
    ],
  );

  return (
    <Modal
      defaultVisible
      classNames={{
        base: "max-w-[var(--detail-modal-w)] max-h-[var(--detail-modal-h)] w-[var(--detail-modal-w)] h-[var(--detail-modal-h)]",
      }}
      footer={false}
      size={"7xl"}
      style={
        {
          "--detail-modal-w": `${layoutConfig.modalWidthPercent}vw`,
          "--detail-modal-h": `${layoutConfig.modalHeightPercent}vh`,
        } as React.CSSProperties
      }
      title={
        <div className={"flex items-start justify-between gap-4 flex-wrap"}>
          {/* Left side: Title (allow wrapping) */}
          <div className="flex-shrink min-w-0 break-words">{resource?.displayName}</div>
          {/* Right side: Conflict / AI translate / Settings */}
          <div className="flex items-center gap-3 flex-shrink-0">
            {resource && conflictCount > 0 && (
              <Tooltip content={t("resource.conflict.tooltip", { count: conflictCount })}>
                <Button
                  isIconOnly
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
                  <span className="absolute -top-1 -right-1 bg-warning text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center">
                    {conflictCount}
                  </span>
                </Button>
              </Tooltip>
            )}
            {resource && (
              <Tooltip content={t("resource.action.aiTranslate.tooltip")}>
                <Button
                  isIconOnly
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
              shouldCloseOnBlur
              placement={"left-start"}
              trigger={
                <Button isIconOnly size={"sm"} variant={"light"}>
                  <SettingOutlined className={"text-base"} />
                </Button>
              }
            >
              <div className="flex flex-col gap-2 p-2">
                <Listbox
                  aria-label="Actions"
                  onAction={(key) => {
                    switch (key) {
                      case "AdjustPropertyScopePriority": {
                        if (resource) {
                          createPortal(PropertyValueScopePicker, { resource });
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
          <div className="flex items-center justify-center h-full min-h-[200px]">
            <Spinner label={t<string>("common.state.loadingProperties")} />
          </div>
        ) : (
          <MasonryViewer config={layoutConfig} renderSection={renderSection} />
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
      source={props.initialResource?.owner ?? inheritedOwner}
      resourceId={props.id}
    >
      <DetailModal {...props} />
    </ResourceOwnerProvider>
  );
}
