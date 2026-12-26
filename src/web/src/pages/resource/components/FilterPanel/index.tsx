"use client";

import type { SearchForm } from "@/pages/resource/models";

import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { useUpdateEffect } from "react-use";
import {
  AiOutlineExport,
  AiOutlineEye,
  AiOutlineEyeInvisible,
  AiOutlineFilter,
  AiOutlinePlus,
  AiOutlineSearch,
} from "react-icons/ai";
import { MdPlaylistPlay } from "react-icons/md";
import { DeleteOutlined, HistoryOutlined } from "@ant-design/icons";

import OrderSelector from "./OrderSelector";
import ShortcutsButton from "./ShortcutsButton";
import { fullPathMarkEditor } from "@/pages/path-mark-config/quickImport/routes";
import {
  includesMissingFiles,
  matchesStatus,
  resourceStatusOptions,
  setRootStatus,
} from "../../utils/resourceStatusFilters";
import DeviceFilter, { shouldShowDeviceFilter } from "./DeviceFilter";

import { ReferenceValueSearchProvider } from "@/hooks/useReferenceValueResourceCounts";
import BApi from "@/sdk/BApi";
import { PlaylistCollection } from "@/components/Playlist";
import { Button, Modal, Popover, Tooltip, toast } from "@/components/bakaui";
import { Button as ActionButton, Checkbox } from "@/components/bakaui-next/base";
import { serializeStandardValue } from "@/components/StandardValue/helpers";
import {
  PreferenceTier,
  PropertyPool,
  ResourceProperty,
  ResourceSearchSortableProperty,
  SearchCombinator,
  SearchOperation,
  StandardValueType,
} from "@/sdk/constants";
import { GroupCombinator } from "@/components/ResourceFilter/models";
import { useResourceSources } from "@/features/management/resourceSourcesContext";
import { MetadataSyncStatus } from "@/features/management/MetadataSyncStatus";
import { normalizeQueryOwner, resolveQuerySources } from "@/features/management/resourceQuery";
import MiscellaneousOptions from "@/pages/resource/components/FilterPanel/MiscellaneousOptions";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useUiOptionsStore } from "@/stores/options";
import { ResourceFilterController } from "@/components/ResourceFilter";

interface IProps {
  selectedResourceIds?: number[];
  selectedResourceCount?: number;
  searchForm?: SearchForm;
  onSearch?: (form: Partial<SearchForm>, newTab: boolean) => Promise<any>;
  /** Fires on every local search-form change (pre-debounce) so the tab name
   *  can track filter edits live, not wait for the auto-search to fire. */
  onSearchFormLiveChange?: (form: SearchForm) => void;
  reloadResources: (ids: number[]) => any;
  onSelectAllChange: (selected: boolean, includeNotLoaded?: boolean) => any;
  resourceCount?: number;
  totalFilteredResourceCount?: number;
  onOpenRecentlyPlayed?: () => void;
}

const AutoSearchDebounceMs = 1000;
const ToolbarButtonClassName = "resource-toolbar-action";

const defaultSearchForm = (): SearchForm => ({
  page: 1,
  pageSize: 0,
});

const FilterPanel = (props: IProps) => {
  const {
    selectedResourceIds,
    onSearch,
    searchForm: propsSearchForm,
    onSelectAllChange,
    resourceCount,
    totalFilteredResourceCount,
    onOpenRecentlyPlayed,
  } = props;

  const { t } = useTranslation();
  const sourceContext = useResourceSources();
  const sources = sourceContext?.sources ?? [];
  const selectedCount = props.selectedResourceCount ?? selectedResourceIds?.length ?? 0;
  const { createPortal } = useBakabaseContext();

  const [searchForm, setSearchForm] = useState<SearchForm>(
    normalizeQueryOwner(propsSearchForm || defaultSearchForm()),
  );
  // Show empty library/source pickers across page jumps without triggering a new search.
  const initialGroup = useRef(searchForm.group);
  const [defaultGroup, setDefaultGroup] = useState<SearchForm["group"]>();
  const visibleGroup =
    searchForm.group === initialGroup.current ? (defaultGroup ?? searchForm.group) : searchForm.group;
  const [searching, setSearching] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const loadedCount = resourceCount ?? 0;
  const total = totalFilteredResourceCount ?? 0;
  const hasUnloaded = total > loadedCount;
  const allLoadedSelected = loadedCount > 0 && selectedCount >= loadedCount;
  const allSelected = total > 0 && selectedCount >= total;

  useUpdateEffect(() => {
    setSearchForm(normalizeQueryOwner(propsSearchForm || defaultSearchForm()));
  }, [propsSearchForm]);

  const onSearchFormLiveChange = props.onSearchFormLiveChange;

  useEffect(() => {
    onSearchFormLiveChange?.(searchForm);
  }, [searchForm, onSearchFormLiveChange]);

  const search = async (patches: Partial<SearchForm>, newTab: boolean = false) => {
    if (onSearch) {
      setSearching(true);

      try {
        await onSearch(patches, newTab);
      } catch (e) {
        console.error(e);
      } finally {
        setSearching(false);
      }
    }
  };

  const searchFormRef = useRef(searchForm);

  searchFormRef.current = searchForm;

  const autoSearchTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const cancelPendingAutoSearch = () => {
    if (autoSearchTimerRef.current) {
      clearTimeout(autoSearchTimerRef.current);
      autoSearchTimerRef.current = undefined;
    }
  };

  // Debounce filter-driven searches so rapid edits don't each fire a full search.
  const scheduleAutoSearch = () => {
    cancelPendingAutoSearch();
    autoSearchTimerRef.current = setTimeout(() => {
      autoSearchTimerRef.current = undefined;
      search({ ...searchFormRef.current, page: 1 });
    }, AutoSearchDebounceMs);
  };

  useEffect(() => cancelPendingAutoSearch, []);

  const changeGroup = (group: NonNullable<SearchForm["group"]>) => {
    setDefaultGroup(undefined);
    setSearchForm((current) => ({ ...current, group }));
    scheduleAutoSearch();
  };

  const confirmMissingCleanup = () => {
    const ids = [...(selectedResourceIds ?? [])];
    if (!ids.length || ids.length !== selectedCount) return;
    createPortal(Modal, {
      defaultVisible: true,
      title: t("resource.review.confirm", { count: ids.length }),
      children: (
        <>
          <p>{t("resource.review.keepFiles")}</p>
          <p className="mt-2">{t("resource.review.missingHint")}</p>
        </>
      ),
      footer: {
        actions: ["cancel", "ok"],
        okProps: { color: "danger", children: t("resource.review.confirmRemove") },
      },
      onOk: async () => {
        try {
          const response = await BApi.resource.removeFilesMissingResourceRecords(ids);
          if (response.code || response.data == null) throw new Error();
          toast.success(
            t("resource.review.removed", {
              count: response.data,
              kept: ids.length - response.data,
            }),
          );
          onSelectAllChange(false);
          await onSearch?.({ page: 1 }, false);
        } catch {
          toast.danger(t("resource.review.removeError"));
          return false;
        }
      },
    });
  };

  const [playlistPopoverOpen, setPlaylistPopoverOpen] = useState(false);
  const hideResourceCovers = useUiOptionsStore((s) => s.data?.hideResourceCovers ?? false);
  const patchUiOptions = useUiOptionsStore((s) => s.patch);

  return (
    <section
      data-resource-filter-panel=""
      aria-label={t("resource.search.panelTitle")}
      className="flex h-full min-h-0 min-w-0 flex-col"
    >
      <header className="resource-filter-toolbar shrink-0">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
          <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
            <AiOutlineFilter aria-hidden className="shrink-0 text-base text-primary" />
            <span className="truncate" title={t("resource.search.panelTitle")}>
              {t("resource.search.panelTitle")}
            </span>
          </h2>
          <div className="resource-toolbar-tools flex shrink-0 items-center">
            <Tooltip content={t<string>("menu.mediaLibrary.setup")}>
              <Button
                isIconOnly
                as="a"
                href={`#${fullPathMarkEditor()}`}
                aria-label={t("menu.mediaLibrary.setup")}
                className={ToolbarButtonClassName}
                size="sm"
                variant="light"
              >
                <AiOutlinePlus aria-hidden className="text-lg" />
              </Button>
            </Tooltip>
            <ShortcutsButton className={ToolbarButtonClassName} />
            <Popover
              className="w-[340px] max-w-[92vw] p-0"
              isOpen={playlistPopoverOpen}
              placement="bottom-start"
              trigger={
                <Tooltip content={t<string>("resource.search.playlist")}>
                  <Button
                    isIconOnly
                    aria-label={t("resource.search.playlist")}
                    className={ToolbarButtonClassName}
                    color={"default"}
                    size={"sm"}
                    variant={"light"}
                  >
                    <MdPlaylistPlay className={"text-xl"} />
                  </Button>
                </Tooltip>
              }
              onOpenChange={setPlaylistPopoverOpen}
            >
              <PlaylistCollection onRequestClose={() => setPlaylistPopoverOpen(false)} />
            </Popover>
            <Tooltip content={t<string>("resource.search.recentlyPlayed")}>
              <Button
                isIconOnly
                aria-label={t("resource.search.recentlyPlayed")}
                className={ToolbarButtonClassName}
                color={"default"}
                size={"sm"}
                variant={"light"}
                onPress={onOpenRecentlyPlayed}
              >
                <HistoryOutlined className={"text-base"} />
              </Button>
            </Tooltip>
            {sourceContext && (
              <MetadataSyncStatus
                className={ToolbarButtonClassName}
                presentation="popover"
                sources={resolveQuerySources(searchForm, sources)}
                onRefresh={sourceContext.refresh}
              />
            )}
            <Tooltip
              content={t<string>(
                hideResourceCovers
                  ? "resource.search.showCoversTooltip"
                  : "resource.search.hideCoversTooltip",
              )}
            >
              <Button
                isIconOnly
                aria-label={t(
                  hideResourceCovers
                    ? "resource.search.showCoversTooltip"
                    : "resource.search.hideCoversTooltip",
                )}
                aria-pressed={hideResourceCovers}
                className={ToolbarButtonClassName}
                color={hideResourceCovers ? "secondary" : "default"}
                size="sm"
                variant={hideResourceCovers ? "flat" : "light"}
                onPress={() => void patchUiOptions({ hideResourceCovers: !hideResourceCovers })}
              >
                {hideResourceCovers ? (
                  <AiOutlineEyeInvisible className="text-lg" />
                ) : (
                  <AiOutlineEye className="text-lg" />
                )}
              </Button>
            </Tooltip>
            <MiscellaneousOptions
              className={ToolbarButtonClassName}
              sources={sourceContext ? resolveQuerySources(searchForm, sources) : undefined}
            />
          </div>
        </div>
      </header>

      {/* Scrollable Filters Area */}
      <div className="resource-filter-content min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
        <ReferenceValueSearchProvider search={searchForm}>
          <ResourceFilterController
            autoCreateMediaLibraryFilter
            showRecentFilters
            showTags
            editableTree
            statusFilters={
              <fieldset className="resource-filter-status">
                <legend className="mb-1 text-xs font-medium text-default-500">
                  {t("resource.search.rootConditions")}
                </legend>
                {resourceStatusOptions.map((option) => (
                  <Checkbox
                    key={option.label}
                    isSelected={
                      visibleGroup?.filters?.some((filter) => matchesStatus(filter, option)) ?? false
                    }
                    onValueChange={(enabled) =>
                      changeGroup(setRootStatus(visibleGroup, option, enabled))
                    }
                  >
                    {t(option.label)}
                  </Checkbox>
                ))}
              </fieldset>
            }
            filterGroupsPrefix={
              shouldShowDeviceFilter(sources, searchForm) ? (
                <DeviceFilter
                  deviceIds={searchForm.deviceIds}
                  owner={searchForm.owner}
                  sources={sources}
                  onChange={(deviceIds) => {
                    const next = { ...searchForm, owner: undefined, deviceIds, page: 1 };

                    setSearchForm(next);
                    cancelPendingAutoSearch();
                    void search(next);
                  }}
                />
              ) : undefined
            }
            filterLayout="vertical"
            group={visibleGroup}
            keyword={searchForm.keyword}
            keywordPlaceholder={t<string>("resource.search.placeholder")}
            tags={searchForm.tags}
            onGroupChange={changeGroup}
            onInitializeGroup={setDefaultGroup}
            onKeywordChange={(keyword) => {
              setSearchForm({
                ...searchForm,
                keyword,
              });
            }}
            onSearch={() => {
              search({
                ...searchForm,
                page: 1,
              });
            }}
            onTagsChange={(tags) => {
              setSearchForm({
                ...searchForm,
                tags: tags.length > 0 ? tags : undefined,
              });
              scheduleAutoSearch();
            }}
          />
        </ReferenceValueSearchProvider>
      </div>

      {/* Quick Recommendation Tier Pills */}
      <div className="flex shrink-0 flex-wrap items-center gap-1 px-0.5 py-1 text-xs">
        <span className="text-default-500">{t<string>("preference.filter.label")}:</span>
        {(
          [
            { key: "all", label: "preference.filter.all", tiers: null, unplayed: false },
            {
              key: "top",
              label: "preference.filter.topOnly",
              tiers: [PreferenceTier.StronglyRecommended],
              unplayed: false,
            },
            {
              key: "rec",
              label: "preference.filter.recommendedUp",
              tiers: [PreferenceTier.StronglyRecommended, PreferenceTier.Recommended],
              unplayed: false,
            },
            {
              key: "unplayedRec",
              label: "preference.filter.unplayedRecommended",
              tiers: [PreferenceTier.StronglyRecommended, PreferenceTier.Recommended],
              unplayed: true,
            },
            {
              key: "unplayedLow",
              label: "preference.filter.unplayedLow",
              tiers: [PreferenceTier.Low],
              unplayed: true,
            },
          ] as const
        ).map((preset) => (
          <button
            key={preset.key}
            className="cursor-pointer rounded-full border border-default-200 px-2 py-0.5 text-[11px] transition-colors hover:border-primary hover:text-primary"
            type="button"
            onClick={() => {
              const baseFilters = (visibleGroup?.filters ?? []).filter(
                (f) =>
                  !(
                    f.pool === PropertyPool.Internal &&
                    (f.id === ResourceProperty.PreferenceTier ||
                      (preset.unplayed && f.id === ResourceProperty.PlayedAt))
                  ),
              );
              const nextFilters = [...baseFilters];
              if (preset.tiers) {
                nextFilters.push({
                  pool: PropertyPool.Internal,
                  id: ResourceProperty.PreferenceTier,
                  operation: SearchOperation.In,
                  dbValue: serializeStandardValue(
                    preset.tiers.map(String),
                    StandardValueType.ListString,
                  ),
                  disabled: false,
                });
              }
              if (preset.unplayed) {
                nextFilters.push({
                  pool: PropertyPool.Internal,
                  id: ResourceProperty.PlayedAt,
                  operation: SearchOperation.IsNull,
                  disabled: false,
                });
              }
              const nextGroup = {
                combinator: visibleGroup?.combinator ?? GroupCombinator.And,
                disabled: false,
                filters: nextFilters,
                groups: visibleGroup?.groups ?? [],
              };
              const nf = {
                ...searchForm,
                page: 1,
                group: nextGroup,
                orders: preset.tiers
                  ? [
                      {
                        property: ResourceSearchSortableProperty.PreferenceScore,
                        asc: preset.key === "unplayedLow",
                      },
                    ]
                  : searchForm.orders,
              };
              setSearchForm(nf);
              cancelPendingAutoSearch();
              void search(nf);
            }}
          >
            {t<string>(preset.label)}
          </button>
        ))}
      </div>

      {/* Order Selector - Fixed */}
      <div className="resource-filter-order shrink-0">
        <OrderSelector
          value={searchForm.orders}
          onChange={(orders) => {
            const nf = {
              ...searchForm,
              orders,
            };

            setSearchForm(nf);
            cancelPendingAutoSearch();
            search(nf);
          }}
        />
      </div>

      {/* Fixed Bottom Actions */}
      <div className="resource-filter-footer shrink-0">
        {/* Selection Info */}
        <div className="resource-selection-count flex min-w-0 items-center gap-2">
          <Tooltip
            content={
              hasUnloaded
                ? t("resource.search.selectLoadedTooltip", { count: loadedCount })
                : t("resource.search.selectAllFiltered", { count: total })
            }
          >
            <Checkbox
              aria-label={
                hasUnloaded
                  ? t("resource.search.selectLoadedTooltip", { count: loadedCount })
                  : t("resource.search.selectAllFiltered", { count: total })
              }
              isDisabled={!total || selectingAll}
              isIndeterminate={selectedCount > 0 && !allLoadedSelected}
              isSelected={allLoadedSelected}
              onValueChange={async () => {
                setSelectingAll(true);
                try {
                  await onSelectAllChange(!allLoadedSelected, false);
                } catch {
                  toast.danger(t("resource.review.selectionError"));
                } finally {
                  setSelectingAll(false);
                }
              }}
            >
              {selectedCount
                ? t("resource.search.selectedCount", { count: selectedCount })
                : hasUnloaded
                  ? t("resource.search.selectPage")
                  : t("resource.search.selectAll")}
            </Checkbox>
          </Tooltip>
          {selectedCount > 0 &&
            selectedCount === selectedResourceIds?.length &&
            includesMissingFiles(propsSearchForm?.group) && (
              <Button
                isIconOnly
                size="sm"
                variant="light"
                color="danger"
                className="h-6 w-6 min-w-6"
                title={t("resource.review.remove", { count: selectedCount })}
                aria-label={t("resource.review.remove", { count: selectedCount })}
                onPress={confirmMissingCleanup}
              >
                <DeleteOutlined />
              </Button>
            )}
          <span className="ml-auto truncate text-xs tabular-nums text-default-500">
            {t("resource.search.resultCount", {
              loaded: loadedCount,
              total: totalFilteredResourceCount ?? 0,
            })}
          </span>
        </div>

        {/* Two-stage cross-page selection banner (prevents accidental selection of unloaded items) */}
        {hasUnloaded && allLoadedSelected && (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-warning/35 bg-warning/10 px-2.5 py-1.5 text-xs">
            <span className="text-default-700 dark:text-default-300">
              {allSelected
                ? t("resource.search.allFilteredSelectedBanner", { count: total })
                : t("resource.search.loadedSelectedBanner", { count: loadedCount })}
            </span>
            <button
              className="cursor-pointer font-semibold text-primary underline underline-offset-2 disabled:opacity-50"
              disabled={selectingAll}
              type="button"
              onClick={async () => {
                setSelectingAll(true);
                try {
                  await onSelectAllChange(true, !allSelected);
                } catch {
                  toast.danger(t("resource.review.selectionError"));
                } finally {
                  setSelectingAll(false);
                }
              }}
            >
              {allSelected
                ? t("resource.search.switchToLoadedOnly", { count: loadedCount })
                : t("resource.search.selectAllMatchesAction", { count: total })}
            </button>
          </div>
        )}

        {/* Search Buttons */}
        <div className="resource-search-actions">
          <ActionButton
            intent="primary"
            isLoading={searching}
            onPress={async () => {
              cancelPendingAutoSearch();
              await search({
                ...searchForm,
                page: 1,
              });
            }}
          >
            <AiOutlineSearch className={"text-base"} />
            {t<string>("resource.search.button")}
          </ActionButton>
          <ActionButton
            isLoading={searching}
            onPress={async () => {
              await search(
                {
                  ...searchForm,
                  page: 1,
                },
                true,
              );
            }}
          >
            <AiOutlineExport className={"text-base"} />
            {t<string>("resource.search.newTab")}
          </ActionButton>
        </div>
      </div>
    </section>
  );
};

FilterPanel.displayName = "FilterPanel";

export default FilterPanel;
