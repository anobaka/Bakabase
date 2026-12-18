"use client";

import type {
  BakabaseAbstractionsModelsDomainMediaLibraryResourceMapping,
  BakabaseAbstractionsModelsDomainMediaLibraryV2,
} from "@/sdk/Api";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { PlusOutlined, CloseOutlined, LinkOutlined } from "@ant-design/icons";

import { useResourceApi } from "@/features/management/resourceContext";
import {
  Button,
  Chip,
  Popover,
  Spinner,
  Tooltip,
  Listbox,
  ListboxItem,
  toast,
} from "@/components/bakaui";

interface Props {
  resourceId: number;
  onMappingsChange?: () => void;
  /** Compact mode: only show chips without label */
  compact?: boolean;
}

interface MappingWithLibrary extends BakabaseAbstractionsModelsDomainMediaLibraryResourceMapping {
  mediaLibrary?: BakabaseAbstractionsModelsDomainMediaLibraryV2;
}

const MediaLibraryMappings: React.FC<Props> = ({
  resourceId,
  onMappingsChange,
  compact = false,
}) => {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [mappings, setMappings] = useState<MappingWithLibrary[]>([]);
  const [allLibraries, setAllLibraries] = useState<
    BakabaseAbstractionsModelsDomainMediaLibraryV2[]
  >([]);
  const [addPopoverOpen, setAddPopoverOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [mappingsRsp, librariesRsp] = await Promise.all([
        BApi.mediaLibraryResourceMapping.getMappingsByResourceId(resourceId),
        BApi.mediaLibraryV2.getAllMediaLibraryV2(),
      ]);

      const libs = librariesRsp.data || [];

      setAllLibraries(libs);

      const mappingsData = mappingsRsp.data || [];
      const mappingsWithLib: MappingWithLibrary[] = mappingsData.map((m) => ({
        ...m,
        mediaLibrary: libs.find((lib) => lib.id === m.mediaLibraryId),
      }));

      setMappings(mappingsWithLib);
    } catch (error) {
      console.error("Failed to load mappings:", error);
    } finally {
      setLoading(false);
    }
  }, [resourceId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddMapping = useCallback(
    async (mediaLibraryId: number) => {
      try {
        await BApi.mediaLibraryResourceMapping.addMediaLibraryResourceMapping({
          id: 0,
          mediaLibraryId,
          resourceId,
          createDt: new Date().toISOString(),
        });
        toast.success(t("resource.success.mediaLibraryAdded"));
        await loadData();
        onMappingsChange?.();
        setAddPopoverOpen(false);
      } catch (error) {
        console.error("Failed to add mapping:", error);
        toast.danger(t("resource.error.failedToAddMediaLibrary"));
      }
    },
    [resourceId, t, loadData, onMappingsChange],
  );

  const handleRemoveMapping = useCallback(
    async (mappingId: number) => {
      try {
        await BApi.mediaLibraryResourceMapping.deleteMediaLibraryResourceMapping(mappingId);
        toast.success(t("resource.success.mediaLibraryRemoved"));
        await loadData();
        onMappingsChange?.();
      } catch (error) {
        console.error("Failed to remove mapping:", error);
        toast.danger(t("resource.error.failedToRemoveMediaLibrary"));
      }
    },
    [t, loadData, onMappingsChange],
  );

  // Get libraries not yet assigned to this resource
  const availableLibraries = allLibraries.filter(
    (lib) => !mappings.some((m) => m.mediaLibraryId === lib.id),
  );

  if (loading) {
    return compact ? (
      <div className="bk-detail-association flex flex-col gap-2 rounded-xl border border-default-200/60 bg-default-50/50 p-3">
        <div className="bk-association-label flex items-center gap-1.5 text-xs font-medium text-default-500">
          <LinkOutlined />
          <span>{t("common.label.mediaLibraries")}</span>
        </div>
        <Spinner size="sm" />
      </div>
    ) : (
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 text-sm text-default-500 shrink-0">
          <LinkOutlined className="text-base" />
          <span>{t("common.label.mediaLibraries")}</span>
        </div>
        <Spinner size="sm" />
      </div>
    );
  }

  const chips = (
    <div className="flex flex-wrap items-center gap-1.5 flex-1">
      {mappings.length === 0 ? (
        <span className="text-xs text-default-400">{t("common.label.none")}</span>
      ) : (
        mappings.map((mapping) => (
          <Chip
            key={mapping.id}
            className="bk-association-chip group/libchip"
            classNames={{ content: "bk-association-content" }}
            endContent={
              <Tooltip content={t("resource.tip.removeFromMediaLibrary")}>
                <button
                  aria-label={t<string>("resource.tip.removeFromMediaLibrary")}
                  className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full opacity-45 transition-all hover:bg-danger/20 hover:text-danger hover:opacity-100 group-hover/libchip:opacity-90 focus-visible:opacity-100"
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveMapping(mapping.id);
                  }}
                >
                  <CloseOutlined className="text-[10px]" />
                </button>
              </Tooltip>
            }
            size="sm"
            style={{
              backgroundColor: mapping.mediaLibrary?.color
                ? `${mapping.mediaLibrary.color}20`
                : undefined,
              color: mapping.mediaLibrary?.color,
            }}
            variant="flat"
          >
            <span>{mapping.mediaLibrary?.name || t("common.state.unknown")}</span>
          </Chip>
        ))
      )}
      <Popover
        placement="bottom-end"
        trigger={
          <Button
            isIconOnly
            aria-label={t<string>("resource.modal.selectMediaLibrary")}
            className="bk-association-add min-w-6 w-6 h-6 rounded-full border border-dashed border-default-300/80 text-default-500 hover:border-primary hover:text-primary"
            isDisabled={availableLibraries.length === 0}
            size="sm"
            variant="light"
          >
            <PlusOutlined className="text-xs" />
          </Button>
        }
        visible={addPopoverOpen}
        onOpenChange={setAddPopoverOpen}
      >
        <div className="max-h-60 overflow-y-auto min-w-[200px]">
          <Listbox
            aria-label={t("resource.modal.selectMediaLibrary")}
            onAction={(key) => {
              const id = parseInt(key as string, 10);

              handleAddMapping(id);
            }}
          >
            {availableLibraries.map((lib) => (
              <ListboxItem key={lib.id} textValue={lib.name}>
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: lib.color || "#888" }}
                  />
                  <span>{lib.name}</span>
                </div>
              </ListboxItem>
            ))}
          </Listbox>
        </div>
      </Popover>
    </div>
  );

  if (compact) {
    return (
      <div className="bk-detail-association flex flex-col gap-2 rounded-xl border border-default-200/60 bg-default-50/50 p-3">
        <div className="bk-association-label flex items-center gap-1.5 text-xs font-medium text-default-500">
          <LinkOutlined />
          <span>{t("common.label.mediaLibraries")}</span>
        </div>
        {chips}
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2">
      <div className="flex items-center gap-1 text-sm text-default-500 shrink-0 pt-0.5">
        <LinkOutlined className="text-base" />
        <span>{t("common.label.mediaLibraries")}</span>
      </div>
      {chips}
    </div>
  );
};

MediaLibraryMappings.displayName = "MediaLibraryMappings";

export default MediaLibraryMappings;
