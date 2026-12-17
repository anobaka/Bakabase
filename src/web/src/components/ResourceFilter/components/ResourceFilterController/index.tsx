"use client";

import type { ReactNode } from "react";
import type { FilterConfig, SearchFilter, SearchFilterGroup } from "../../models";
import type { FilterLayout } from "../Filter";
import type { ResourceTag } from "@/sdk/constants";

import { useMemo, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { SearchOutlined } from "@ant-design/icons";

import FilterPortal from "../FilterPortal";
import FilterGroupWithContext from "../FilterGroupWithContext";
import { FilterProvider } from "../../context/FilterContext";
import { createDefaultFilterConfig } from "../../presets/DefaultFilterPreset";
import { appendItems } from "../../utils/filterTree";
import { GroupCombinator } from "../../models";

import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { useResourceSources } from "@/features/management/resourceSourcesContext";
import ResourceKeywordAutocomplete from "@/components/ResourceKeywordAutocomplete";
import { FilterDisplayMode } from "@/sdk/constants";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import "./resourceFilter.css";

export interface ResourceFilterControllerProps {
  /** Optional adapters for hosts with their own property catalog and value renderer. */
  config?: FilterConfig;
  /** Hide keyword autocomplete when the host scope is expressed only by filters. */
  showKeyword?: boolean;
  /** Show a single editable condition tree and a compact toolbar on the resource page. */
  editableTree?: boolean;
  statusFilters?: ReactNode;
  /** Current keyword value */
  keyword?: string;
  /** Called when keyword changes */
  onKeywordChange?: (keyword: string | undefined) => void;
  /** Called when Enter is pressed in keyword input */
  onSearch?: () => void;

  /** Current filter group */
  group?: SearchFilterGroup;
  /** Called when filter group changes */
  onGroupChange: (group: SearchFilterGroup) => void;
  onInitializeGroup?: (group: SearchFilterGroup) => void;

  /** Current selected tags */
  tags?: ResourceTag[];
  /** Called when tags change */
  onTagsChange?: (tags: ResourceTag[]) => void;

  /** Current filter display mode (controlled). If provided, component is controlled. */
  filterDisplayMode?: FilterDisplayMode;
  /** Default filter display mode (uncontrolled). Used as initial value when filterDisplayMode is not provided. */
  defaultFilterDisplayMode?: FilterDisplayMode;
  /** Called when filter display mode changes */
  onFilterDisplayModeChange?: (mode: FilterDisplayMode) => void;

  /** Filter layout - horizontal or vertical */
  filterLayout?: FilterLayout;

  /** Index of filter that should auto-trigger property selector */
  externalNewFilterIndex?: number | null;
  /** Called when external new filter index is consumed */
  onExternalNewFilterConsumed?: () => void;

  /** Whether to show recent filters in filter portal */
  showRecentFilters?: boolean;
  /** Whether to show tags selection in filter portal */
  showTags?: boolean;

  /**
   * Container element for keyword search.
   * If provided, KeywordSearch will be rendered into this container via portal.
   * If not provided, KeywordSearch will be rendered inline.
   */
  keywordContainer?: HTMLElement | null;

  /**
   * Container element for filter portal (add filter button).
   * If provided, FilterPortal will be rendered into this container via portal.
   * If not provided, FilterPortal will be rendered inline.
   */
  filterPortalContainer?: HTMLElement | null;

  /**
   * Container element for filter groups.
   * If provided, FilterGroupWithContext will be rendered into this container via portal.
   * If not provided, FilterGroupWithContext will be rendered inline.
   */
  filterGroupsContainer?: HTMLElement | null;

  /** Custom class name for keyword search */
  keywordClassName?: string;
  /** Custom class name for filter groups */
  filterGroupsClassName?: string;

  /** Scope controls displayed with the conditions, before their editable logic group. */
  filterGroupsPrefix?: ReactNode;

  /** Placeholder for keyword search */
  keywordPlaceholder?: string;

  /**
   * Whether to auto-create a media library filter when group is empty or has no content.
   * Defaults to false.
   */
  autoCreateMediaLibraryFilter?: boolean;

  /** Readonly mode - hides all action buttons and makes filters readonly */
  isReadonly?: boolean;
}

/**
 * Unified resource filter controller component.
 * Manages filter state and allows rendering different parts to different containers.
 *
 * This component combines:
 * - KeywordSearch: for text search
 * - FilterPortal: for adding filters (with mode switching)
 * - FilterGroupWithContext: for displaying filter groups
 *
 * Each part can be rendered to a different container via the *Container props,
 * allowing flexible layouts.
 */
const ResourceFilterControllerInner = ({
  showKeyword = true,
  editableTree = false,
  statusFilters,
  keyword: externalKeyword,
  onKeywordChange: externalOnKeywordChange,
  onSearch,
  group,
  onGroupChange,
  onInitializeGroup,
  tags,
  onTagsChange,
  filterDisplayMode: externalFilterDisplayMode,
  defaultFilterDisplayMode = FilterDisplayMode.Simple,
  onFilterDisplayModeChange,
  filterLayout = "vertical",
  externalNewFilterIndex,
  onExternalNewFilterConsumed,
  showRecentFilters = true,
  showTags = true,
  keywordContainer,
  filterPortalContainer,
  filterGroupsContainer,
  keywordClassName = "",
  filterGroupsClassName = "",
  filterGroupsPrefix,
  keywordPlaceholder,
  autoCreateMediaLibraryFilter = false,
  isReadonly = false,
}: ResourceFilterControllerProps) => {
  const { t } = useTranslation();
  const [internalNewFilterIndex, setInternalNewFilterIndex] = useState<number | null>(null);

  // Internal keyword state for uncontrolled mode
  const [internalKeyword, setInternalKeyword] = useState<string | undefined>(undefined);

  // Use external keyword if provided, otherwise use internal state
  const keyword = externalKeyword !== undefined ? externalKeyword : internalKeyword;
  const onKeywordChange = externalOnKeywordChange ?? setInternalKeyword;

  // Internal filterDisplayMode state for uncontrolled mode
  const [internalFilterDisplayMode, setInternalFilterDisplayMode] =
    useState<FilterDisplayMode>(defaultFilterDisplayMode);

  // Use external filterDisplayMode if provided, otherwise use internal state
  const filterDisplayMode = externalFilterDisplayMode ?? internalFilterDisplayMode;

  // Combine internal and external new filter index
  const newFilterIndex = internalNewFilterIndex ?? externalNewFilterIndex ?? null;

  const addFilter = useCallback(
    (filter: SearchFilter, autoTriggerPropertySelector = false) => {
      const newGroup: SearchFilterGroup = group ?? {
        combinator: GroupCombinator.And,
        disabled: false,
        filters: [],
        groups: [],
      };

      const filters = newGroup.filters ?? [];
      if (autoTriggerPropertySelector) setInternalNewFilterIndex(filters.length);
      onGroupChange(
        editableTree
          ? appendItems(newGroup, [{ kind: "filter", node: filter }])
          : { ...newGroup, filters: [...filters, filter] },
      );
    },
    [group, onGroupChange, editableTree],
  );

  const addFilters = useCallback(
    (filters: SearchFilter[]) => {
      const newGroup: SearchFilterGroup = group ?? {
        combinator: GroupCombinator.And,
        disabled: false,
        filters: [],
        groups: [],
      };

      onGroupChange(
        editableTree
          ? appendItems(
              newGroup,
              filters.map((filter) => ({ kind: "filter", node: { ...filter } })),
            )
          : { ...newGroup, filters: [...(newGroup.filters ?? []), ...filters] },
      );
    },
    [group, onGroupChange, editableTree],
  );

  const addFilterGroup = useCallback(() => {
    const newSubGroup: SearchFilterGroup = {
      combinator: GroupCombinator.And,
      disabled: false,
      filters: [],
      groups: [],
    };

    const newGroup: SearchFilterGroup = group ?? {
      combinator: GroupCombinator.And,
      disabled: false,
      filters: [],
      groups: [],
    };

    onGroupChange(
      editableTree
        ? appendItems(newGroup, [{ kind: "group", node: newSubGroup }])
        : { ...newGroup, groups: [...(newGroup.groups ?? []), newSubGroup] },
    );
  }, [group, onGroupChange, editableTree]);

  const handleModeChange = useCallback(
    (mode: FilterDisplayMode) => {
      // When switching from Advanced to Simple, clean up
      if (mode === FilterDisplayMode.Simple && filterDisplayMode === FilterDisplayMode.Advanced) {
        const currentGroup = group;

        if (currentGroup) {
          const cleanedFilters = (currentGroup.filters || [])
            .filter((f) => !f.disabled)
            .map((f) => ({ ...f, disabled: false }));

          onGroupChange({
            ...currentGroup,
            filters: cleanedFilters,
            groups: [], // Remove all sub-groups in Simple mode
            combinator: GroupCombinator.And,
            disabled: false,
          });
        }
      }

      // Update internal state (for uncontrolled mode)
      setInternalFilterDisplayMode(mode);
      // Notify external callback
      onFilterDisplayModeChange?.(mode);
    },
    [onFilterDisplayModeChange, filterDisplayMode, group, onGroupChange],
  );

  // Render keyword search with autocomplete
  const keywordElement = showKeyword ? (
    <ResourceKeywordAutocomplete
      isClearable
      aria-label={t<string>("resourceFilter.toolbar.keyword")}
      className={`bk-filter-keyword min-w-0 ${keywordClassName} ${!keywordContainer && !filterPortalContainer ? (editableTree ? "flex-1" : "flex-1 basis-52") : ""}`}
      placeholder={keywordPlaceholder}
      size="sm"
      startContent={<SearchOutlined className="text-base text-default-400" />}
      value={keyword}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          onSearch?.();
        }
      }}
      onValueChange={onKeywordChange}
    />
  ) : null;

  // Render filter portal
  const filterPortalElement = (
    <FilterPortal
      editableTree={editableTree}
      statusFilters={statusFilters}
      currentFilters={group?.filters}
      mode={filterDisplayMode}
      selectedTags={tags}
      showRecentFilters={showRecentFilters}
      showTags={showTags}
      onAddFilter={(autoTrigger) => addFilter({ disabled: false }, autoTrigger)}
      onAddFilterGroup={addFilterGroup}
      onModeChange={handleModeChange}
      onSelectFilters={addFilters}
      onTagsChange={onTagsChange}
    />
  );

  // Render filter groups
  const filterGroupElement = (
    <FilterGroupWithContext
      editableTree={editableTree}
      autoCreateMediaLibraryFilter={autoCreateMediaLibraryFilter}
      onInitializeGroup={onInitializeGroup}
      className={`min-w-0 ${filterGroupsClassName}`}
      externalNewFilterIndex={newFilterIndex}
      filterDisplayMode={editableTree ? undefined : filterDisplayMode}
      filterLayout={filterLayout}
      group={group}
      isReadonly={isReadonly}
      onChange={onGroupChange}
      onExternalNewFilterConsumed={() => {
        setInternalNewFilterIndex(null);
        onExternalNewFilterConsumed?.();
      }}
    />
  );
  const filterGroupsElement = filterGroupsPrefix ? (
    <div className="flex min-w-0 flex-col gap-2">
      {filterGroupsPrefix}
      {filterGroupElement}
    </div>
  ) : (
    filterGroupElement
  );

  // Helper to render element to container or inline
  const renderToContainer = (element: ReactNode, container: HTMLElement | null | undefined) => {
    if (container) {
      return createPortal(element, container);
    }

    return element;
  };

  // Determine if keyword and filter portal should be rendered together on same line
  const shouldRenderKeywordAndFilterPortalTogether = !keywordContainer && !filterPortalContainer;

  // Check if there's content in the filter groups (for gap spacing)
  const hasFilterGroupContent =
    !!filterGroupsPrefix ||
    (group &&
      ((group.filters && group.filters.length > 0) || (group.groups && group.groups.length > 0)));

  return (
    <>
      {!isReadonly &&
        (shouldRenderKeywordAndFilterPortalTogether ? (
          <div
            className={`flex min-w-0 items-center gap-2 ${editableTree ? "" : "flex-wrap"} ${hasFilterGroupContent && !filterGroupsContainer ? "mb-3" : ""}`}
          >
            {keywordElement}
            {filterPortalElement}
          </div>
        ) : (
          <>
            {renderToContainer(keywordElement, keywordContainer)}
            {renderToContainer(filterPortalElement, filterPortalContainer)}
          </>
        ))}
      {renderToContainer(filterGroupsElement, filterGroupsContainer)}
    </>
  );
};

/**
 * ResourceFilterController with FilterProvider wrapper.
 */
const ResourceFilterController = (props: ResourceFilterControllerProps) => {
  const { createPortal } = useBakabaseContext();
  const api = useResourceApi();
  const owner = useResourceOwner();
  const sources = useResourceSources()?.sources;
  const filterConfig = useMemo(
    () => createDefaultFilterConfig(createPortal, api, sources, owner),
    [createPortal, api, sources, owner],
  );

  return (
    <FilterProvider config={props.config ?? filterConfig}>
      <ResourceFilterControllerInner {...props} />
    </FilterProvider>
  );
};

ResourceFilterController.displayName = "ResourceFilterController";

export default ResourceFilterController;
