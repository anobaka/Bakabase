"use client";

import type { CSSProperties } from "react";
import type { IResourceCoverRef } from "@/components/Resource/components/ResourceCover";
import type SimpleSearchEngine from "@/core/models/SimpleSearchEngine";
import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { TagValue } from "@/components/StandardValue/models";
import type { PlayControlRef } from "@/components/Resource/components/PlayControl";
import type { OwnerResourceSelection } from "@/features/management/resourceSelection";
import type { ManagementSource } from "@/features/management/api";
import type { ResourceSelectionKey } from "@/features/management/resourceIdentity";
import type {
  ResourceCardSelectionContext,
  TooltipPlacement,
} from "@/components/Resource/components/CardSlices/types";

import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { CheckCircleFilled } from "@ant-design/icons";

import "./index.css";

import ResourceCoverLayer from "@/components/Resource/components/CardSlices/ResourceCoverLayer";
import ResourceCoverBadges from "@/components/Resource/components/CardSlices/ResourceCoverBadges";
import ResourceDisplayProperties from "@/components/Resource/components/CardSlices/ResourceDisplayProperties";
import ResourceDisplayNameAndTags from "@/components/Resource/components/CardSlices/ResourceDisplayNameAndTags";
import ResourcePlayControlSlot from "@/components/Resource/components/CardSlices/ResourcePlayControlSlot";
import ResourceOperationsSlot from "@/components/Resource/components/CardSlices/ResourceOperationsSlot";
import ResourceMoveOverlay from "@/components/Resource/components/CardSlices/ResourceMoveOverlay";
import ResourceContextMenu from "@/components/Resource/components/ContextMenu";
import { moveSourceContextError } from "@/components/ResourceMovePanel/sourceContext";
import {
  ResourceOwnerProvider,
  useResourceApi,
  useResourceOwner,
} from "@/features/management/resourceContext";
import { resourceSelectionKey, sameResourceOwner } from "@/features/management/resourceIdentity";
import { selectResourceMovingTask, useBTasksStore } from "@/stores/bTasks";
import {
  normalizedMovePath,
  selectPanelResourceReservation,
  useResourceMovePanelStore,
} from "@/stores/resourceMovePanel";
import { useUiOptionsStore } from "@/stores/options";
import { resourceDiscoveryChannel } from "@/services/ResourceDiscoveryChannel";
import {
  reloadResourceEntity,
  resolveLatestResource,
  useResourceEntityShallowSlice,
} from "@/stores/resourceEntities";

export type { ResourceCardSelectionContext };

export interface IResourceHandler {
  id: number;
  reload: (ct?: AbortSignal, options?: { bustMedia?: boolean }) => Promise<any>;
  select: (selected: boolean) => void;
}

type Props = {
  /**
   * Preferred hot path inside virtualized grids: bind to the normalized entity store by key
   * so single-field updates (likes, seenInList, ratings, properties) only re-render the exact
   * slice that subscribes to that field.
   */
  resourceKey?: ResourceSelectionKey;
  /** Backward-compatible standalone prop (for modals, previews, and tests). */
  resource?: ResourceModel;
  /** Grid overscan can measure a card before its media enters the active viewport. */
  deferMedia?: boolean;
  observeListCard?: (node: Element, resource: ResourceModel) => () => void;
  onCardResize?: () => void;
  sourceTabId?: string;
  sourceTabName?: string;
  biggerCoverPlacement?: TooltipPlacement;
  searchEngines?: SimpleSearchEngine[] | null;
  ct?: AbortSignal;
  onTagClick?: (propertyId: number, value: TagValue) => any;
  style?: CSSProperties;
  className?: string;
  selected?: boolean;
  selectionModeRef?: React.RefObject<boolean>;
  /** Stable selection handler receiving the owner-qualified selection key (preferred in grids). */
  onSelectKey?: (key: ResourceSelectionKey, shiftKey?: boolean) => any;
  onSelected?: (id: number, shiftKey?: boolean) => any;
  /**
   * Stable ref carrying selection groups & list-level mutation handlers for the virtualized grid.
   * Read lazily when the context menu opens or a card deletes itself, keeping React.memo effective.
   */
  selectionContextRef?: React.RefObject<ResourceCardSelectionContext>;
  selectedResourceIds?: number[];
  selectedResources?: ResourceModel[];
  selectedResourceIdsRef?: React.RefObject<number[]>;
  selectedResourcesRef?: React.RefObject<ResourceModel[]>;
  selectedResourceGroups?: OwnerResourceSelection[];
  onSelectedResourceGroupChanged?: (owner: ManagementSource | undefined, ids: number[]) => any;
  onResourceGroupDeleted?: (owner: ManagementSource | undefined, ids: number[]) => any;
  onSelectedResourcesChanged?: (ids: number[]) => any;
  /** Called after resources are deleted so the parent can prune them from the list. */
  onResourcesDeleted?: (ids: number[]) => any;
  debug?: boolean;
  /** Disable cover click to prevent opening DetailModal */
  disableCoverClick?: boolean;
};

const EmptyStyle: CSSProperties = {};

const Resource = React.forwardRef<IResourceHandler, Props>((props, ref) => {
  const BApi = useResourceApi();
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const {
    resourceKey,
    resource: fallbackResource,
    observeListCard,
    onCardResize,
    sourceTabId,
    sourceTabName,
    biggerCoverPlacement,
    onTagClick,
    style: propStyle = EmptyStyle,
    className,
    selected = false,
    selectionModeRef,
    onSelectKey,
    onSelected,
    selectionContextRef,
    selectedResourceIds: propsSelectedResourceIds,
    selectedResources: propsSelectedResources,
    selectedResourceIdsRef,
    selectedResourcesRef,
    selectedResourceGroups,
    onSelectedResourceGroupChanged,
    onResourceGroupDeleted,
    onSelectedResourcesChanged,
    onResourcesDeleted,
    disableCoverClick = false,
  } = props;

  // Shell subscribes ONLY to minimal structural fields; volatile fields (likeCount, rating,
  // properties, covers, playableItems, moving percentage) live in memoized child slices.
  const shell = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    id: r?.id,
    owner: r?.owner,
    path: r?.path,
    seenInList: !!r?.seenInList,
    displayName: r?.displayName,
  }));

  const resourceId = shell.id;
  const resourcePath = shell.path;
  const effectiveKey =
    resourceKey ??
    (resourceId != null
      ? resourceSelectionKey({ id: resourceId, owner: shell.owner ?? owner })
      : undefined);

  // Boolean lock selectors: moving task percentage ticks only re-render `ResourceMoveOverlay`,
  // never the card shell or any sibling slices.
  const hasMovingTask = useBTasksStore((state) =>
    isRemoteOwner || resourceId == null ? false : Boolean(selectResourceMovingTask(resourceId)(state)),
  );
  const hasMoveReservation = useResourceMovePanelStore((state) =>
    isRemoteOwner || resourceId == null
      ? false
      : Boolean(selectPanelResourceReservation(resourceId, resourcePath)(state)),
  );
  const pendingMoveSource = useResourceMovePanelStore((state) => {
    const payload = state.explicitPayload;

    if (
      isRemoteOwner ||
      resourceId == null ||
      !state.panelEnabled ||
      state.sourceContextInvalidated ||
      !payload ||
      (payload.sourceTabId && payload.sourceTabId !== sourceTabId) ||
      (payload.sourceContext &&
        state.sourceContext &&
        moveSourceContextError(payload.sourceContext, state.sourceContext))
    ) {
      return false;
    }

    return payload.resources.some(
      (source) =>
        source.id === resourceId &&
        (!source.path ||
          !resourcePath ||
          normalizedMovePath(source.path) === normalizedMovePath(resourcePath)),
    );
  });
  const moveLocked = hasMovingTask || hasMoveReservation;

  const inlineDisplayName = useUiOptionsStore((s) => s.data?.resource?.inlineDisplayName);
  const hideResourceBorder = useUiOptionsStore((s) => s.data?.resource?.hideResourceBorder);

  const coverRef = useRef<IResourceCoverRef>(null);
  const playControlRef = useRef<PlayControlRef>(null);
  const likeWritesRef = useRef(Promise.resolve());
  const cardRef = useRef<HTMLDivElement>(null);
  // Keep both subscriptions and their results when a visible card moves into overscan.
  const [mediaStarted, setMediaStarted] = React.useState(!props.deferMedia);
  const showMedia = mediaStarted || !props.deferMedia;

  useEffect(() => {
    if (!props.deferMedia) setMediaStarted(true);
  }, [props.deferMedia]);

  useEffect(() => {
    if (isRemoteOwner || resourceId == null || props.deferMedia !== false) return;

    return resourceDiscoveryChannel.requestPriority(resourceId);
  }, [resourceId, isRemoteOwner, props.deferMedia]);

  useEffect(() => {
    const el = cardRef.current;

    if (!el || !onCardResize || typeof ResizeObserver === "undefined") return;
    // Skip the initial ResizeObserver fire on mount when the height already matches
    // what CellMeasurer just measured synchronously, avoiding full-grid re-measures on append.
    let lastHeight = Math.ceil(el.offsetHeight);
    const observer = new ResizeObserver(() => {
      const nextHeight = Math.ceil(el.offsetHeight);

      if (nextHeight !== lastHeight) {
        lastHeight = nextHeight;
        onCardResize();
      }
    });

    observer.observe(el);

    return () => observer.disconnect();
  }, [onCardResize]);

  // Only re-register IntersectionObserver when card identity or seenInList flips,
  // never when unrelated fields produce a new resource object reference.
  useEffect(() => {
    if (!cardRef.current || !observeListCard || shell.seenInList || resourceId == null) return;
    const latest = resolveLatestResource(resourceKey, fallbackResource);

    if (!latest || latest.seenInList) return;

    return observeListCard(cardRef.current, latest);
  }, [observeListCard, resourceKey, resourceId, shell.seenInList]);

  const reload = useCallback(
    async (_ct?: AbortSignal, options?: { bustMedia?: boolean }) => {
      if (resourceId == null) return;
      await reloadResourceEntity(resourceId, {
        api: BApi,
        owner: shell.owner ?? owner,
        bustMedia: options?.bustMedia,
      });
    },
    [BApi, resourceId, shell.owner, owner],
  );

  useImperativeHandle(
    ref,
    (): IResourceHandler => ({
      id: resourceId ?? 0,
      reload,
      select: () => {},
    }),
    [resourceId, reload],
  );

  const handleCoverMouseEnter = useCallback(() => {
    playControlRef.current?.triggerDiscovery();
  }, []);

  // Lazy context-menu resolver for the grid hot path (zero per-render allocation).
  const resolveContextMenuProps = useCallback(() => {
    const latest = resolveLatestResource(resourceKey, fallbackResource);
    const ctx = selectionContextRef!.current!;
    const selectionGroups = ctx.getSelectionGroups();
    const currentOwner = latest?.owner ?? owner;
    const ownedSelection = selectionGroups.find((group) =>
      sameResourceOwner(group.owner, currentOwner),
    );
    const ownedIds = ownedSelection?.ids ?? [];
    const ownedResources = ownedSelection?.resources ?? [];
    const id = latest?.id ?? resourceId ?? 0;

    const selectedResourceIds = ownedIds.includes(id) ? ownedIds : [...ownedIds, id];
    const selectedResources = ownedResources.some((r) => r.id === id)
      ? ownedResources
      : latest
        ? [...ownedResources, latest]
        : ownedResources;

    return {
      contextResource: latest,
      moveResourceIds: ownedIds.includes(id) ? ownedIds : [id],
      selectedResourceIds,
      selectedResources,
      selectedResourceGroups: selectionGroups,
      sourceTabId,
      sourceTabName,
      onSelectedResourcesChanged: (ids: number[]) =>
        ctx.onSelectedResourcesChanged(currentOwner, ids),
      onResourcesDeleted: (ids: number[]) => ctx.onResourcesDeleted(currentOwner, ids),
      onSelectedResourceGroupChanged: ctx.onSelectedResourceGroupChanged,
      onResourceGroupDeleted: ctx.onResourceGroupDeleted,
    };
  }, [resourceKey, fallbackResource, selectionContextRef, owner, resourceId, sourceTabId, sourceTabName]);

  // Legacy direct context-menu props (when `selectionContextRef` is omitted by standalone callers/tests).
  const legacyContextMenuProps = useMemo(() => {
    if (selectionContextRef || resourceId == null) return undefined;
    const latest = resolveLatestResource(resourceKey, fallbackResource);
    const resolvedSelectedResourceIds = selectedResourceIdsRef
      ? (selectedResourceIdsRef.current ?? [])
      : (propsSelectedResourceIds ?? []);
    const resolvedSelectedResources = selectedResourcesRef
      ? (selectedResourcesRef.current ?? [])
      : (propsSelectedResources ?? []);
    const selectedIdsWithSelf = resolvedSelectedResourceIds.includes(resourceId)
      ? resolvedSelectedResourceIds
      : [...resolvedSelectedResourceIds, resourceId];
    const selectedResourcesWithSelf = resolvedSelectedResources.some((r) => r.id === resourceId)
      ? resolvedSelectedResources
      : latest
        ? [...resolvedSelectedResources, latest]
        : resolvedSelectedResources;

    return {
      contextResource: latest,
      moveResourceIds: resolvedSelectedResourceIds.includes(resourceId)
        ? resolvedSelectedResourceIds
        : [resourceId],
      selectedResourceIds: selectedIdsWithSelf,
      selectedResources: selectedResourcesWithSelf,
      selectedResourceGroups,
      sourceTabId,
      sourceTabName,
      onSelectedResourceGroupChanged,
      onResourceGroupDeleted,
      onResourcesDeleted,
      onSelectedResourcesChanged,
    };
  }, [
    selectionContextRef,
    resourceId,
    resourceKey,
    fallbackResource,
    selectedResourceIdsRef,
    propsSelectedResourceIds,
    selectedResourcesRef,
    propsSelectedResources,
    selectedResourceGroups,
    sourceTabId,
    sourceTabName,
    onSelectedResourceGroupChanged,
    onResourceGroupDeleted,
    onResourcesDeleted,
    onSelectedResourcesChanged,
  ]);

  if (resourceId == null) return null;

  const elementId = `resource-${owner?.serverId ?? "local"}-${resourceId}`;
  const enableEngagement = Boolean(observeListCard);

  const cardBody = (
    <div className="relative">
      <div
        className="resource-cover-rectangle relative w-full min-w-0 rounded group/cover @container"
        id={elementId}
        onMouseEnter={handleCoverMouseEnter}
      >
        {showMedia && (
          <ResourceCoverLayer
            ref={coverRef}
            biggerCoverPlacement={biggerCoverPlacement}
            deferMedia={props.deferMedia}
            disableCoverClick={disableCoverClick}
            fallbackResource={fallbackResource}
            resourceKey={resourceKey}
          />
        )}
        <div className="resource-cover-header">
          <ResourceCoverBadges
            enableEngagement={enableEngagement}
            fallbackResource={fallbackResource}
            likeWritesRef={likeWritesRef}
            moveLocked={moveLocked}
            pendingMoveSource={pendingMoveSource}
            resourceKey={resourceKey}
          />
          {!moveLocked && (
            <ResourceOperationsSlot
              fallbackResource={fallbackResource}
              resourceKey={resourceKey}
              selectionContextRef={selectionContextRef}
              sourceTabId={sourceTabId}
              sourceTabName={sourceTabName}
              onResourcesDeleted={onResourcesDeleted}
            />
          )}
        </div>
        <div className="resource-cover-footer">
          <div className="resource-cover-info">
            <ResourceDisplayProperties
              fallbackResource={fallbackResource}
              resourceKey={resourceKey}
            />
            {inlineDisplayName && (
              <ResourceDisplayNameAndTags
                highContrastBackground
                fallbackResource={fallbackResource}
                resourceKey={resourceKey}
                onTagClick={onTagClick}
              />
            )}
          </div>
          <div className="resource-cover-actions">
            {showMedia && (
              <ResourcePlayControlSlot
                ref={playControlRef}
                deferMedia={props.deferMedia}
                fallbackResource={fallbackResource}
                resourceKey={resourceKey}
              />
            )}
          </div>
        </div>
      </div>
      {!inlineDisplayName && (
        <ResourceDisplayNameAndTags
          fallbackResource={fallbackResource}
          highContrastBackground={false}
          resourceKey={resourceKey}
          onTagClick={onTagClick}
        />
      )}
    </div>
  );

  return (
    <div
      key={resourceId}
      ref={cardRef}
      className={`flex flex-col p-1 rounded relative group/resource resource ${className ?? ""} ${
        hideResourceBorder ? "" : "border-2"
      } ${
        selected
          ? "border-primary ring-2 ring-primary/30 bg-primary/5"
          : pendingMoveSource
            ? "border-warning ring-2 ring-warning/40 bg-warning/5"
            : hideResourceBorder
              ? ""
              : "border-default-200"
      }`}
      data-border={!hideResourceBorder}
      data-id={resourceId}
      data-inline-name={inlineDisplayName || undefined}
      data-move-source={pendingMoveSource || undefined}
      data-resource-owner={owner?.serverId}
      data-selected={selected || undefined}
      style={propStyle}
      onClickCapture={(e) => {
        if (moveLocked) {
          // The overlay's own controls (the stop button) must stay clickable.
          if ((e.target as HTMLElement).closest?.("[data-moving-overlay]")) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();

          return;
        }
        if (selectionModeRef?.current || e.shiftKey) {
          if (onSelectKey && effectiveKey !== undefined) {
            onSelectKey(effectiveKey, e.shiftKey);
          } else {
            onSelected?.(resourceId, e.shiftKey);
          }
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      {selected && (
        <div className="resource-selection-indicator absolute top-2 right-2 z-20 text-primary">
          <CheckCircleFilled className="text-xl drop-shadow-md" />
        </div>
      )}
      {moveLocked && (
        <ResourceMoveOverlay
          resourceId={resourceId}
          resourcePath={resourcePath}
          sourceTabId={sourceTabId}
          sourceTabName={sourceTabName}
        />
      )}
      {selectionContextRef ? (
        <ResourceContextMenu
          disabled={moveLocked}
          resolveItemsProps={resolveContextMenuProps}
          resourceDisplayName={shell.displayName}
        >
          {cardBody}
        </ResourceContextMenu>
      ) : (
        <ResourceContextMenu disabled={moveLocked} {...legacyContextMenuProps!}>
          {cardBody}
        </ResourceContextMenu>
      )}
    </div>
  );
});

const ResourceWithOwner = React.forwardRef<IResourceHandler, Props>((props, ref) => {
  const inheritedOwner = useResourceOwner();
  const identity = useResourceEntityShallowSlice(props.resourceKey, props.resource, (r) => ({
    id: r?.id,
    owner: r?.owner,
  }));
  const source = identity.owner ?? inheritedOwner;

  if (identity.id == null) return null;

  return (
    <ResourceOwnerProvider resourceId={identity.id} source={source}>
      <Resource {...props} ref={ref} />
    </ResourceOwnerProvider>
  );
});

const ResourceMemo = React.memo(ResourceWithOwner);

ResourceMemo.displayName = "Resource";

export default ResourceMemo;
