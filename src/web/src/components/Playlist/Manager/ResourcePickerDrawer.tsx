"use client";

import type { PlaylistResource } from "../utils";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineCheck, AiOutlineClose, AiOutlinePlus, AiOutlineSearch } from "react-icons/ai";

import PlaylistItemThumbnail from "../components/PlaylistItemThumbnail";
import { PLAYLIST_RESOURCE_ADDITIONAL_ITEMS, extractErrorMessage } from "../utils";

import { Button, Input, Spinner } from "@/components/bakaui";
import { serializeStandardValue } from "@/components/StandardValue";
import { useResourceApi } from "@/features/management/resourceContext";
import {
  PlaylistItemType,
  PropertyPool,
  ResourceProperty,
  SearchCombinator,
  SearchOperation,
  StandardValueType,
} from "@/sdk/constants";

type MediaLibraryOption = {
  id: number;
  name: string;
};

type Props = {
  playlistName: string;
  existingResourceIds: Set<number>;
  onAddResource: (resource: PlaylistResource) => void;
  onClose: () => void;
};

const PAGE_SIZE = 20;

export default function ResourcePickerDrawer({
  playlistName,
  existingResourceIds,
  onAddResource,
  onClose,
}: Props) {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const tRef = useRef(t);

  tRef.current = t;

  const [keyword, setKeyword] = useState("");
  const [debouncedKeyword, setDebouncedKeyword] = useState("");
  const [selectedLibraryId, setSelectedLibraryId] = useState<number | null>(null);
  const [libraries, setLibraries] = useState<MediaLibraryOption[]>([]);

  const [resources, setResources] = useState<PlaylistResource[]>([]);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrySeed, setRetrySeed] = useState(0);

  // Debounce keyword input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedKeyword(keyword.trim());
    }, 220);

    return () => window.clearTimeout(timer);
  }, [keyword]);

  // Load media library filter pills once
  useEffect(() => {
    let active = true;

    BApi.mediaLibraryV2
      .getAllMediaLibraryV2()
      .then((rsp) => {
        if (!active) return;
        const list = (rsp.data ?? [])
          .filter((lib) => lib.id != null && lib.name)
          .map((lib) => ({ id: lib.id!, name: lib.name! }));

        setLibraries(list);
      })
      .catch(() => {
        if (active) setLibraries([]);
      });

    return () => {
      active = false;
    };
  }, [BApi]);

  // Reset pagination when search criteria changes
  useEffect(() => {
    setPage(1);
  }, [debouncedKeyword, selectedLibraryId]);

  const fetchPage = useCallback(
    async (targetPage: number, append: boolean, signal: AbortSignal) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const group =
          selectedLibraryId != null
            ? {
                combinator: SearchCombinator.And,
                disabled: false,
                filters: [
                  {
                    propertyPool: PropertyPool.Internal,
                    propertyId: ResourceProperty.MediaLibraryV2Multi,
                    operation: SearchOperation.In,
                    dbValue: serializeStandardValue(
                      [String(selectedLibraryId)],
                      StandardValueType.ListString,
                    ),
                    disabled: false,
                  },
                ],
              }
            : undefined;

        const rsp = await BApi.resource.searchResources(
          {
            page: targetPage,
            pageSize: PAGE_SIZE,
            keyword: debouncedKeyword || undefined,
            group,
          },
          {
            saveSearch: false,
            additionalItems: PLAYLIST_RESOURCE_ADDITIONAL_ITEMS,
          },
          { signal },
        );

        if (signal.aborted) return;
        if (rsp.code) {
          throw new Error(rsp.message || tRef.current<string>("playlist.label.pickerLoadFailed"));
        }

        const nextItems = rsp.data ?? [];

        setTotalCount(rsp.totalCount ?? nextItems.length);
        setResources((prev) => (append ? [...prev, ...nextItems] : nextItems));
      } catch (failure) {
        if (signal.aborted) return;
        const message = await extractErrorMessage(
          failure,
          tRef.current<string>("playlist.label.pickerLoadFailed"),
        );

        if (!signal.aborted) setError(message);
      } finally {
        if (!signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [BApi, debouncedKeyword, selectedLibraryId],
  );

  useEffect(() => {
    const controller = new AbortController();

    void fetchPage(page, page > 1, controller.signal);

    return () => controller.abort();
  }, [fetchPage, page, retrySeed]);

  const hasMore = resources.length < totalCount;

  return (
    <aside
      aria-label={t<string>("playlist.label.pickerTitle", { name: playlistName })}
      className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[380px] flex-col border-l border-default-200 bg-content1 shadow-2xl"
    >
      {/* Drawer Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-default-200/80 px-3.5 py-2.5">
        <span className="truncate text-sm font-semibold">
          {t<string>("playlist.label.pickerTitle", { name: playlistName })}
        </span>
        <Button
          isIconOnly
          aria-label={t<string>("common.action.close")}
          className="h-7 w-7 min-w-7"
          size="sm"
          variant="light"
          onPress={onClose}
        >
          <AiOutlineClose aria-hidden className="text-base" />
        </Button>
      </div>

      {/* Search & Library Pills */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-default-200/70 px-3.5 py-2.5">
        <Input
          isClearable
          aria-label={t<string>("playlist.label.pickerSearchPlaceholder")}
          placeholder={t<string>("playlist.label.pickerSearchPlaceholder")}
          size="sm"
          startContent={<AiOutlineSearch aria-hidden className="text-default-400" />}
          value={keyword}
          onClear={() => setKeyword("")}
          onValueChange={setKeyword}
        />

        {libraries.length > 0 && (
          <div className="flex max-h-16 flex-wrap gap-1 overflow-y-auto">
            <Button
              className="h-6 min-w-0 rounded-full px-2.5 text-xs"
              color={selectedLibraryId === null ? "primary" : "default"}
              size="sm"
              variant={selectedLibraryId === null ? "flat" : "light"}
              onPress={() => setSelectedLibraryId(null)}
            >
              {t<string>("playlist.label.pickerAllLibraries")}
            </Button>
            {libraries.map((lib) => (
              <Button
                key={lib.id}
                className="h-6 min-w-0 rounded-full px-2.5 text-xs"
                color={selectedLibraryId === lib.id ? "primary" : "default"}
                size="sm"
                variant={selectedLibraryId === lib.id ? "flat" : "light"}
                onPress={() => setSelectedLibraryId(lib.id)}
              >
                {lib.name}
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* Results List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Spinner size="sm" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <p className="text-xs text-danger">{error}</p>
            <Button size="sm" variant="flat" onPress={() => setRetrySeed((prev) => prev + 1)}>
              {t<string>("common.action.retry")}
            </Button>
          </div>
        ) : resources.length === 0 ? (
          <div className="py-10 text-center text-xs text-default-400">
            {t<string>("playlist.label.pickerEmpty")}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {resources.map((resource) => {
              const isAdded = existingResourceIds.has(resource.id);

              return (
                <div
                  key={resource.id}
                  className="flex items-center gap-2.5 rounded-lg border border-default-200/70 bg-default-50/40 px-2.5 py-2 transition-colors hover:border-default-300 hover:bg-default-100/60"
                >
                  <PlaylistItemThumbnail
                    itemType={PlaylistItemType.Resource}
                    resource={resource}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-xs font-medium text-foreground"
                      title={resource.displayName || resource.fileName || `#${resource.id}`}
                    >
                      {resource.displayName || resource.fileName || `#${resource.id}`}
                    </div>
                    {resource.mediaLibraryName && (
                      <span className="mt-0.5 inline-block max-w-full truncate rounded bg-default-100 px-1.5 py-0.5 text-[10px] text-default-500">
                        {resource.mediaLibraryName}
                      </span>
                    )}
                  </div>
                  {isAdded ? (
                    <Button
                      className="h-7 min-w-0 shrink-0 px-2 text-xs"
                      color="success"
                      size="sm"
                      startContent={<AiOutlineCheck aria-hidden className="text-xs" />}
                      title={t<string>("playlist.action.addAnother")}
                      variant="flat"
                      onPress={() => onAddResource(resource)}
                    >
                      {t<string>("playlist.label.alreadyAdded")}
                    </Button>
                  ) : (
                    <Button
                      className="h-7 min-w-0 shrink-0 px-2 text-xs"
                      color="primary"
                      size="sm"
                      startContent={<AiOutlinePlus aria-hidden className="text-xs" />}
                      variant="flat"
                      onPress={() => onAddResource(resource)}
                    >
                      {t<string>("playlist.label.addItHere")}
                    </Button>
                  )}
                </div>
              );
            })}

            {hasMore && (
              <div className="pt-1 text-center">
                <Button
                  isLoading={loadingMore}
                  size="sm"
                  variant="light"
                  onPress={() => setPage((p) => p + 1)}
                >
                  {t<string>("playlist.action.loadMore")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Drawer Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-default-200/80 px-3.5 py-2.5">
        <span className="text-xs text-default-500">{t<string>("playlist.label.pickerHint")}</span>
        <Button color="primary" size="sm" onPress={onClose}>
          {t<string>("playlist.action.done")}
        </Button>
      </div>
    </aside>
  );
}
