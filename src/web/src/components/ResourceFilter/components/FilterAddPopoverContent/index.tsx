"use client";

import type { ReactNode } from "react";
import type { SearchFilter } from "../../models";
import type { ResourceTag } from "@/sdk/constants";

import { useTranslation } from "react-i18next";
import { AppstoreOutlined, FilterOutlined } from "@ant-design/icons";
import { TbSwitch2 } from "react-icons/tb";

import RecentFilters from "../RecentFilters";

import { Button, Checkbox, CheckboxGroup } from "@/components/bakaui";
import { resourceTags } from "@/sdk/constants";
import { getEnumKey } from "@/i18n";

export interface FilterAddPopoverContentProps {
  resourcePanel?: boolean;
  statusFilters?: ReactNode;
  /** Called when adding a new empty filter */
  onAddFilter: (autoTriggerPropertySelector?: boolean) => void;
  /** Called when adding a filter group */
  onAddFilterGroup: () => void;
  /** Called when selecting filters (may be multiple for range types) */
  onSelectFilters: (filters: SearchFilter[]) => void;
  /** Whether to show tags selection */
  showTags?: boolean;
  /** Current selected tags (only used when showTags is true) */
  selectedTags?: ResourceTag[];
  /** Called when tags change (only used when showTags is true) */
  onTagsChange?: (tags: ResourceTag[]) => void;
  /** Whether to show recent filters */
  showRecentFilters?: boolean;
  /** Called to close the popover */
  onClose?: () => void;
  /** Called to switch to Simple mode (only shown when provided) */
  onSwitchToSimpleMode?: () => void;
}

const FilterAddPopoverContent = ({
  resourcePanel,
  statusFilters,
  onAddFilter,
  onAddFilterGroup,
  onSelectFilters,
  showTags = false,
  selectedTags,
  onTagsChange,
  showRecentFilters = true,
  onClose,
  onSwitchToSimpleMode,
}: FilterAddPopoverContentProps) => {
  const { t } = useTranslation();

  return (
    <div
      className={`w-80 max-w-[calc(100vw-2rem)] max-h-[75vh] space-y-4 overflow-y-auto p-2 ${resourcePanel ? "bk-root bk-filter-palette" : ""}`}
      data-bk-density={resourcePanel ? "standard" : undefined}
      data-bk-theme={resourcePanel ? "app" : undefined}
    >
      <h3 className="text-sm font-semibold">{t<string>("resourceFilter.toolbar.addCondition")}</h3>
      <div className="grid grid-cols-2 gap-2">
        <Button
          className="bk-filter-create h-8 justify-start px-2.5"
          size="sm"
          variant="flat"
          onPress={() => {
            onClose?.();
            onAddFilter(true);
          }}
        >
          <FilterOutlined className="shrink-0 text-base text-primary" />
          <span className="min-w-0">
            <span className="block font-medium">{t<string>("resourceFilter.filter")}</span>
          </span>
        </Button>
        <Button
          className="bk-filter-create h-8 justify-start px-2.5"
          size="sm"
          variant="flat"
          onPress={() => {
            onClose?.();
            onAddFilterGroup();
          }}
        >
          <AppstoreOutlined className="shrink-0 text-base text-primary" />
          <span className="min-w-0">
            <span className="block font-medium">{t<string>("resourceFilter.filterGroup")}</span>
          </span>
        </Button>
      </div>
      {statusFilters}
      {showTags && onTagsChange && (
        <section>
          <h4 className="mb-2 text-xs font-medium text-default-500">
            {t<string>("resourceFilter.specialFilters")}
          </h4>
          <CheckboxGroup
            aria-label={t<string>("resourceFilter.specialFilters")}
            classNames={{ wrapper: resourcePanel ? "bk-filter-tags" : "gap-2" }}
            size="sm"
            value={selectedTags?.map((tag) => tag.toString()) ?? []}
            onChange={(tags) => onTagsChange(tags.map((tag) => parseInt(tag, 10) as ResourceTag))}
          >
            {resourceTags.map((tag) => (
              <Checkbox key={tag.value} value={tag.value.toString()}>
                {t<string>(getEnumKey("ResourceTag", tag.label))}
              </Checkbox>
            ))}
          </CheckboxGroup>
        </section>
      )}
      {showRecentFilters && (
        <section>
          <h4 className="mb-2 text-xs font-medium text-default-500">
            {t<string>("resourceFilter.recentFilters")}
          </h4>
          <RecentFilters
            onSelectFilter={(filter) => {
              onClose?.();
              onSelectFilters([filter]);
            }}
          />
        </section>
      )}
      {onSwitchToSimpleMode && (
        <div className="flex justify-end">
          <Button
            color="primary"
            size="sm"
            variant="light"
            onPress={() => {
              onClose?.();
              onSwitchToSimpleMode();
            }}
          >
            <TbSwitch2 className="text-base" />
            {t<string>("resourceFilter.switchToSimpleMode")}
          </Button>
        </div>
      )}
    </div>
  );
};

FilterAddPopoverContent.displayName = "FilterAddPopoverContent";

export default FilterAddPopoverContent;
