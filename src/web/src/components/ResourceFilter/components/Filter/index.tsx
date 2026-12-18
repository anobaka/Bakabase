"use client";

"use strict";

import type { ReactNode } from "react";
import type { SearchFilter } from "../../models";

import { useEffect, useState } from "react";
import { useUpdateEffect } from "react-use";
import { useTranslation } from "react-i18next";

import { useFilterConfig } from "../../context/FilterContext";
import { getSimpleFilterOperation } from "../../utils/simpleFilterOperations";

import PropertyField from "./PropertyField";
import OperationSelector from "./OperationSelector";
import DeleteButton from "./DeleteButton";
import DisableButton from "./DisableButton";
import { isCompactValueType } from "./utils";

import { FilterDisplayMode, PropertyType, SearchOperation } from "@/sdk/constants";
import { buildLogger } from "@/components/utils";
import { useResourceOwner } from "@/features/management/resourceContext";
import { useResourceSources } from "@/features/management/resourceSourcesContext";
import {
  hasQualifiedMediaLibraryChoices,
  isMediaLibraryFilter,
} from "@/features/management/mediaLibraryFilter";

export type FilterLayout = "horizontal" | "vertical";

interface IProps {
  filter: SearchFilter;
  onRemove?: () => any;
  onChange?: (filter: SearchFilter) => any;
  isReadonly?: boolean;
  isNew?: boolean;
  removeBackground?: boolean;
  /** Auto trigger property selector on mount (for newly added filters) */
  autoTriggerPropertySelector?: boolean;
  /** Called when user cancels property selection for a new filter */
  onCancelNewFilter?: () => void;
  /** Simple mode keeps inline value editors open and the selected property fixed. */
  filterDisplayMode?: FilterDisplayMode;
  /** Layout: horizontal (default) keeps all in one row, vertical puts value on new line */
  layout?: FilterLayout;
  /** Hide the built-in disable/delete buttons (when host renders its own) */
  hideInternalActions?: boolean;
  /** Inline values with independently editable property and operation controls. */
  inlineValueEditor?: boolean;
  leadingControl?: ReactNode;
  trailingControl?: ReactNode;
}

const log = buildLogger("Filter");

const Filter = ({
  filter: propsFilter,
  onRemove,
  onChange,
  isReadonly,
  isNew,
  removeBackground,
  autoTriggerPropertySelector,
  onCancelNewFilter,
  filterDisplayMode,
  layout = "horizontal",
  hideInternalActions,
  inlineValueEditor,
  leadingControl,
  trailingControl,
}: IProps) => {
  const config = useFilterConfig();
  const { t } = useTranslation();
  const [filter, setFilter] = useState<SearchFilter>(propsFilter);
  const viewOwner = useResourceOwner();
  const sources = useResourceSources()?.sources;
  // Default and restored filters may already contain a native property before sources arrive.
  // Upgrade their editor only, keeping numeric values/owner semantics until the user edits.
  const unifiedMediaLibraries =
    !viewOwner &&
    isMediaLibraryFilter(filter) &&
    (!!filter.valueProperty?.unifiedMediaLibraries ||
      !!sources?.some((source) => !source.isLocal) ||
      hasQualifiedMediaLibraryChoices({ filters: [filter] }) ||
      (!!filter.owner &&
        !!sources &&
        !sources.some(
          (source) =>
            source.serverId === filter.owner?.serverId &&
            source.libraryEpoch === filter.owner?.libraryEpoch,
        )));
  const legacyLibraryOwner = filter.owner
    ? (sources?.find(
        (source) =>
          source.serverId === filter.owner?.serverId &&
          source.libraryEpoch === filter.owner?.libraryEpoch,
      ) ??
      filter.valueProperty?.owner ?? {
        ...filter.owner,
        name: filter.owner.serverId,
        isLocal: false,
        available: false,
        contractVersion: 1,
      })
    : undefined;

  // Keep the existing operation visible in both modes; Simple opens inline value editors.
  const isSimpleMode = filterDisplayMode === FilterDisplayMode.Simple;
  const editInline = inlineValueEditor || isSimpleMode;
  const isVertical = layout === "vertical";

  // One-shot: open property selector for filters added by the user.
  // Other lazy-fill behaviors live in their own keyed effects below so they
  // re-run whenever propsFilter is replaced (e.g., the parent reloaded data
  // from the server and reset us to a bare filter without property/valueProperty).
  useEffect(() => {
    if (!isReadonly && (isNew || autoTriggerPropertySelector) && !filter.propertyId) {
      openPropertySelector();
    }
  }, []);

  // Lazily fill in property + valueProperty when missing. Re-fires whenever
  // the identifying tuple changes — important when propsFilter gets replaced
  // by a fresh fetch, because useUpdateEffect below resets local state and
  // wipes the previously-fetched property/valueProperty.
  useEffect(() => {
    if (!filter.propertyPool || !filter.propertyId || !filter.operation) return;
    if (filter.property && filter.valueProperty) return;
    let cancelled = false;

    // An operation may change only the editor's type (SingleChoice In uses a
    // MultipleChoice editor). Keep that separate from the original property.
    Promise.all([
      filter.property ? Promise.resolve(filter.property) : config.api.getProperty?.(filter),
      filter.valueProperty
        ? Promise.resolve(filter.valueProperty)
        : config.api.getValueProperty(filter),
    ])
      .then(([property, valueProperty]) => {
        if (cancelled || !valueProperty || (!property && config.api.getProperty)) return;
        setFilter((prev) => ({
          ...prev,
          property: property ?? valueProperty,
          valueProperty,
        }));
      })
      .catch((error) => log("Failed to restore filter property", error));

    return () => {
      cancelled = true;
    };
  }, [
    config.api,
    filter.owner?.serverId,
    filter.owner?.libraryEpoch,
    filter.propertyPool,
    filter.propertyId,
    filter.operation,
    filter.property,
    filter.valueProperty,
  ]);

  // Auto-fetch availableOperations once the property type is known.
  // The mount-time effect above can run before getValueProperty resolves
  // (for filters restored from storage with no pre-populated property),
  // leaving availableOperations empty and the operation selector stuck
  // showing "Can not operate on this property". Watching property.type
  // closes that gap.
  useEffect(() => {
    const type = filter.property?.type;

    if (!type) return;
    if (filter.availableOperations?.length) return;
    config.api.getAvailableOperationsByPropertyType(type).then((ops) => {
      if (ops?.length) {
        setFilter((prev) => ({
          ...prev,
          availableOperations: ops,
        }));
      }
    });
  }, [filter.property?.type, filter.availableOperations?.length]);

  useUpdateEffect(() => {
    setFilter(propsFilter);
  }, [propsFilter]);

  const changeFilter = (newFilter: SearchFilter) => {
    setFilter(newFilter);
    onChange?.(newFilter);
    if (newFilter.propertyPool && newFilter.propertyId && newFilter.operation) {
      config.api.saveRecentFilter(newFilter);
    }
  };

  log(propsFilter, filter);

  const openPropertySelector = () => {
    config.renderers.openPropertySelector(
      filter.propertyId == undefined
        ? undefined
        : {
            id: filter.propertyId,
            pool: filter.propertyPool!,
            ...(filter.owner ? { owner: filter.owner } : {}),
          },
      (property, availableOperations) => {
        handlePropertySelect(property, availableOperations);
      },
      onCancelNewFilter,
    );
  };

  const handlePropertySelect = (property: any, availableOperations: SearchOperation[]) => {
    // In Simple mode, use the predefined operation based on property type
    const preferred =
      editInline && property.type ? getSimpleFilterOperation(property.type) : undefined;
    const operation =
      preferred !== undefined && availableOperations.includes(preferred)
        ? preferred
        : availableOperations[0];

    const nf: SearchFilter = {
      ...filter,
      propertyId: property.id,
      propertyPool: property.pool,
      dbValue: undefined,
      bizValue: undefined,
      property,
      owner: property.owner
        ? { serverId: property.owner.serverId, libraryEpoch: property.owner.libraryEpoch }
        : undefined,
      availableOperations,
      operation,
    };

    refreshValue(nf);
  };

  const refreshValue = (filter: SearchFilter) => {
    if (
      unifiedMediaLibraries &&
      (filter.operation === SearchOperation.IsNull ||
        filter.operation === SearchOperation.IsNotNull)
    ) {
      filter = {
        ...filter,
        owner: undefined,
        property: filter.property
          ? { ...filter.property, owner: undefined, unifiedMediaLibraries: true }
          : undefined,
      };
    }
    if (!filter.propertyPool || !filter.propertyId || !filter.operation) {
      filter.valueProperty = undefined;
      filter.dbValue = undefined;
      filter.bizValue = undefined;
      changeFilter({
        ...filter,
      });
    } else {
      // Clear value for operations that don't need it (IsNull, IsNotNull)
      if (
        filter.operation === SearchOperation.IsNull ||
        filter.operation === SearchOperation.IsNotNull
      ) {
        filter.dbValue = undefined;
        filter.bizValue = undefined;
      }
      config.api.getValueProperty(filter).then((p) => {
        filter.valueProperty = p;
        changeFilter({
          ...filter,
        });
      });
    }
  };

  const renderValue = () => {
    if (!filter.valueProperty) {
      return null;
    }

    if (
      filter.operation == SearchOperation.IsNull ||
      filter.operation == SearchOperation.IsNotNull
    ) {
      return null;
    }

    // In Simple mode, always show editing UI (isEditing: true)
    // For inline editing renderers (Choice, Tags, Multilevel), they automatically show options when !isReadonly
    // For text/number inputs, isEditing makes them always show the input field

    const valueElement = config.renderers.renderValueInput(
      unifiedMediaLibraries
        ? { ...filter.valueProperty, unifiedMediaLibraries: true, owner: legacyLibraryOwner }
        : filter.valueProperty,
      filter.dbValue,
      filter.bizValue,
      (dbValue, bizValue) => {
        changeFilter({
          ...filter,
          dbValue: dbValue,
          bizValue: bizValue,
          ...(unifiedMediaLibraries
            ? {
                owner: undefined,
                property: filter.property
                  ? { ...filter.property, owner: undefined, unifiedMediaLibraries: true }
                  : undefined,
                valueProperty: {
                  ...filter.valueProperty!,
                  owner: undefined,
                  unifiedMediaLibraries: true,
                },
              }
            : {}),
        });
      },
      {
        size: "sm",
        variant: "light",
        isReadonly,
        operation: filter.operation,
        // In Simple mode, always show editing UI (isEditing: true)
        // In Advanced mode, don't pass isEditing (keep undefined) to allow click-to-edit
        isEditing: editInline && !isReadonly ? true : undefined,
      },
    );

    // For compact value types in Simple mode (editing mode), constrain the input width
    // In display mode (Advanced mode without isEditing), no width constraint needed
    if (editInline && isCompactValueType(filter.property?.type)) {
      const propertyType = filter.property?.type;
      // Date/DateTime/Time need more width than Number/Rating/Percentage/Boolean
      const isDateTimeType =
        propertyType === PropertyType.Date ||
        propertyType === PropertyType.DateTime ||
        propertyType === PropertyType.Time;
      const widthClass = isDateTimeType ? "max-w-full" : "w-24 max-w-full";

      return <div className={widthClass}>{valueElement}</div>;
    }

    return valueElement;
  };

  log("rendering filter", filter);

  const toggleDisabled = () => {
    changeFilter({
      ...filter,
      disabled: !filter.disabled,
    });
  };

  // In Simple mode, compact value types (Number, Rating, Percentage, Boolean) use single row
  const isCompact = editInline && isCompactValueType(filter.property?.type);
  const useVerticalLayout = isVertical && !isCompact;
  const actionsVisible = !isReadonly && !hideInternalActions;

  return (
    <div
      className={`bk-filter-row grid min-w-0 max-w-full items-start gap-x-2 gap-y-1 rounded-xl p-2 text-sm ${actionsVisible ? "grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-1"} ${isVertical ? "w-full" : ""} ${removeBackground ? "" : "bg-default-100/60"}`}
    >
      <div className={`min-w-0 flex-1 ${filter.disabled ? "opacity-60" : ""}`}>
        <div className="bk-filter-heading flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {leadingControl}
          <PropertyField
            isReadonly={isReadonly || isSimpleMode}
            property={
              unifiedMediaLibraries && filter.property
                ? { ...filter.property, owner: undefined }
                : filter.property
            }
            onCancel={onCancelNewFilter}
            onSelect={handlePropertySelect}
          />
          <OperationSelector
            availableOperations={filter.availableOperations}
            hasProperty={filter.propertyId !== undefined}
            isReadonly={isReadonly}
            operation={filter.operation}
            propertyType={filter.property?.type}
            onSelect={(op) => refreshValue({ ...filter, operation: op })}
          />
          {!useVerticalLayout && (
            <div className="min-w-0 max-w-full break-words whitespace-normal">{renderValue()}</div>
          )}
          {filter.disabled && (
            <span className="text-xs text-default-500">
              {t("resourceFilter.condition.disabled")}
            </span>
          )}
        </div>
      </div>
      {actionsVisible && (
        <div className="flex shrink-0 items-center gap-0.5">
          {trailingControl ?? (
            <>
              <DisableButton disabled={filter.disabled} onToggle={toggleDisabled} />
              <DeleteButton onDelete={onRemove} />
            </>
          )}
        </div>
      )}
      {useVerticalLayout && (
        <div
          className={`col-span-full min-w-0 max-w-full break-words whitespace-normal ${filter.disabled ? "opacity-60" : ""}`}
        >
          {renderValue()}
        </div>
      )}
    </div>
  );
};

Filter.displayName = "Filter";

export default Filter;
