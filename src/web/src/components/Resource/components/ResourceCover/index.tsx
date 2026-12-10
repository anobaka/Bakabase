"use client";

import type { Resource as ResourceModel } from "@/core/models/Resource";

import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useUpdate, useUpdateEffect } from "react-use";
import { useTranslation } from "react-i18next";
import { AiOutlineEyeInvisible } from "react-icons/ai";

import envConfig from "@/config/env";
import { buildLogger } from "@/components/utils";
import MediaPreviewerPage from "@/components/MediaPreviewer";
import "./index.scss";
import { useAppContextStore } from "@/stores/appContext";
import { useUiOptionsStore } from "@/stores/options";
import { useIsRemoteClient } from "@/stores/remoteAccess";
import { CoverFit } from "@/sdk/constants";
import { Carousel, Tooltip, Image, Spinner } from "@/components/bakaui";
import FallbackCover from "@/components/Resource/components/ResourceCover/components/FallbackCover.tsx";
import { useCoverResolution } from "@/hooks/useCoverResolution";
import BusinessConstants from "@/components/BusinessConstants";
import { useResourceOwner } from "@/features/management/resourceContext";
import { managedResourceCoverUrl } from "@/features/management/resourceApi";

type TooltipPlacement =
  | "top"
  | "bottom"
  | "right"
  | "left"
  | "top-start"
  | "top-end"
  | "bottom-start"
  | "bottom-end"
  | "left-start"
  | "left-end"
  | "right-start"
  | "right-end";

type Props = {
  resource: ResourceModel;
  /** Optional entity-store media cache revision; supersedes legacy `resource.reloadToken`. */
  mediaToken?: number;
  onClick?: () => any;
  showBiggerOnHover?: boolean;
  disableMediaPreviewer?: boolean;
  biggerCoverPlacement?: TooltipPlacement;
  coverFit?: CoverFit;
  disableCarousel?: boolean;
  /** Optional callback receiving natural aspect ratio (width / height) when a cover image loads. */
  onCoverRatioChange?: (ratio: number) => void;
  /** Optional explicit container height override for adaptive cover containers (e.g. DetailModal). */
  preferredHeight?: number;
};

export interface IResourceCoverRef {
  reload: () => void;
}

const ResourceCover = React.forwardRef((props: Props, ref) => {
  const source = useResourceOwner();
  const {
    resource,
    mediaToken,
    onClick: propsOnClick,
    showBiggerOnHover = true,
    disableMediaPreviewer = false,
    biggerCoverPlacement,
    coverFit = CoverFit.Contain,
    disableCarousel = false,
    onCoverRatioChange,
    preferredHeight,
  } = props;

  const { t } = useTranslation();

  const log = buildLogger(`ResourceCover:${resource.id}|${resource.path}`);

  const forceUpdate = useUpdate();
  const [reloadKey, setReloadKey] = useState(0);
  const effectiveMediaToken = mediaToken ?? resource.reloadToken ?? 0;

  // Use cover resolution hook which handles SSE discovery internally
  const coverResolution = useCoverResolution(resource, undefined, effectiveMediaToken + reloadKey);

  const [previewerVisible, setPreviewerVisible] = useState(false);
  const previewerHoverTimerRef = useRef<any>();

  const apiEndpoints = useAppContextStore((state) => state.apiEndpoints);
  const isRemoteClient = useIsRemoteClient();

  const containerRef = useRef<HTMLDivElement>(null);
  const maxCoverRawSizeRef = useRef<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });

  const [failureUrls, setFailureUrls] = useState<Set<string>>(new Set());

  const stableApiEndpoints = useMemo(() => apiEndpoints, [apiEndpoints?.join(",")]);
  const coverPathsKey = coverResolution.covers?.join("\0") ?? "";

  // Build URLs from cover paths using coverResolution
  const urls = useMemo(() => {
    if (coverResolution.status === "loading") {
      return null;
    }
    const bust =
      reloadKey > 0 || effectiveMediaToken > 0 ? `&v=${effectiveMediaToken}.${reloadKey}` : "";

    if (source && !source.isLocal) {
      return (coverResolution.covers ?? []).map(
        (_, index) =>
          managedResourceCoverUrl(
            source,
            resource.id,
            index,
            BusinessConstants.MaxCoverSize,
            BusinessConstants.MaxCoverSize,
          ) + bust,
      );
    }

    // The endpoints pushed by the server are rewritten to localhost, so spreading
    // thumbnail load across them only works on the host. On another device those
    // URLs point back at the device itself and every cover breaks — there, load
    // from the origin the page was served from.
    const serverAddresses = isRemoteClient
      ? [envConfig.apiEndpoint || window.location.origin]
      : (stableApiEndpoints ?? [envConfig.apiEndpoint]);
    const resourceServerAddresses =
      serverAddresses.length === 1 ? serverAddresses : serverAddresses.slice(1);
    // Deterministic shard by resource ID: keeps thumbnail URLs stable across metadata
    // reloads so Carousel/Image never unmount & remount due to random endpoint switches.
    const serverAddress =
      resourceServerAddresses[Math.abs(resource.id) % resourceServerAddresses.length];

    // Use resolved covers, or fall back to resource.path
    const coverPaths = coverResolution.covers?.length
      ? coverResolution.covers
      : resource.path
        ? [resource.path]
        : [];

    // The policy marker bypasses images cached by the old 30-minute response policy,
    // including after a full page reload. The endpoint now revalidates cached images
    // against its source-file ETag. Media tokens still trigger immediate UI reloads.
    return coverPaths.map(
      (coverPath) =>
        `${serverAddress}/tool/thumbnail?path=${encodeURIComponent(coverPath)}` +
        `&w=${BusinessConstants.MaxCoverSize}&h=${BusinessConstants.MaxCoverSize}&cacheVersion=2${bust}`,
    );
  }, [
    coverResolution.status,
    coverPathsKey,
    stableApiEndpoints,
    resource.path,
    reloadKey,
    effectiveMediaToken,
    // Starts out assuming local and flips once the server answers, so the URLs
    // have to be rebuilt when it does.
    isRemoteClient,
    source?.serverId,
    source?.libraryEpoch,
    source?.isLocal,
    resource.id,
    preferredHeight,
  ]);

  useUpdateEffect(() => {
    forceUpdate();
  }, [coverFit]);

  // Reset failure state when URLs change
  useUpdateEffect(() => {
    setFailureUrls((prev) => (prev.size === 0 ? prev : new Set()));
  }, [urls]);

  // Reset state when resource changes
  useUpdateEffect(() => {
    setFailureUrls(new Set());
    maxCoverRawSizeRef.current = { w: 0, h: 0 };
  }, [resource.id]);

  // ResizeObserver for container
  useEffect(() => {
    if (!containerRef.current) return;

    const resizeObserver = new ResizeObserver(() => {
      forceUpdate();
    });

    resizeObserver.observe(containerRef.current);

    return () => resizeObserver.disconnect();
  }, []);

  const reload = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  useImperativeHandle(ref, (): IResourceCoverRef => {
    return { reload };
  }, [reload]);

  const onClick = useCallback(() => {
    if (propsOnClick) {
      propsOnClick();
    }
  }, [propsOnClick]);

  // Compute tooltip content for loading state
  const loadingTooltipContent = useMemo(() => {
    if (coverResolution.status === "loading") {
      return t("resource.cover.tooltip.loading");
    }

    return undefined;
  }, [coverResolution.status, t]);

  const handleImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const img = e.target as HTMLImageElement;

      if (img) {
        const prevW = maxCoverRawSizeRef.current?.w ?? 0;
        const prevH = maxCoverRawSizeRef.current?.h ?? 0;

        if (!maxCoverRawSizeRef.current) {
          maxCoverRawSizeRef.current = {
            w: img.naturalWidth,
            h: img.naturalHeight,
          };
        } else {
          maxCoverRawSizeRef.current.w = Math.max(maxCoverRawSizeRef.current.w, img.naturalWidth);
          maxCoverRawSizeRef.current.h = Math.max(maxCoverRawSizeRef.current.h, img.naturalHeight);
        }

        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          onCoverRatioChange?.(img.naturalWidth / img.naturalHeight);
        }

        if (maxCoverRawSizeRef.current.w !== prevW || maxCoverRawSizeRef.current.h !== prevH) {
          forceUpdate();
        }
      }
    },
    [forceUpdate, onCoverRatioChange],
  );

  const handleImageError = useCallback((url: string) => {
    setFailureUrls((prev) => new Set(prev).add(url));
    log("failed to load url", url);
  }, []);

  const hideCovers = useUiOptionsStore((state) => state.data?.hideResourceCovers ?? false);
  const fallbackName =
    resource.displayName?.trim() ||
    resource.fileName?.trim() ||
    resource.path?.split(/[\\/]/).filter(Boolean).at(-1);

  const renderCover = useCallback(() => {
    // Hide covers mode: show eye-invisible icon to indicate intentional hiding
    if (hideCovers) {
      return (
        <div className="w-full h-full flex items-center justify-center">
          <AiOutlineEyeInvisible className="text-2xl opacity-50" />
        </div>
      );
    }

    // Show loading state with tooltip
    if (coverResolution.status === "loading" || !urls) {
      return (
        <Tooltip content={loadingTooltipContent} isDisabled={!loadingTooltipContent}>
          <div className="w-full h-full flex items-center justify-center bg-default-100">
            <Spinner size="sm" />
          </div>
        </Tooltip>
      );
    }

    // Show not-found state
    if (coverResolution.status === "not-found") {
      return (
        <div className="w-full h-full flex items-center justify-center">
          <FallbackCover afterClearingCache={reload} id={resource.id} name={fallbackName} />
        </div>
      );
    }

    let dynamicClassNames: string[] = [
      coverFit === CoverFit.Cover ? "object-cover" : "object-contain",
    ];

    if (containerRef.current && maxCoverRawSizeRef.current) {
      if (maxCoverRawSizeRef.current.w > containerRef.current.clientWidth) {
        dynamicClassNames.push("w-full");
      }
      if (maxCoverRawSizeRef.current.h > containerRef.current.clientHeight) {
        dynamicClassNames.push("h-full");
      }
    }
    const dynamicClassName = dynamicClassNames.join(" ");

    const renderingUrls = disableCarousel ? urls.slice(0, 1) : urls;

    return (
      <Carousel
        key={renderingUrls.join(",")}
        autoplay={renderingUrls && renderingUrls.length > 1}
        dots={urls && urls.length > 1}
      >
        {renderingUrls?.map((url) => {
          return (
            <div key={url}>
              <div
                className={"flex items-center justify-center"}
                style={{
                  width: containerRef.current?.clientWidth,
                  height: preferredHeight ?? containerRef.current?.clientHeight,
                }}
              >
                {failureUrls.has(url) ? (
                  <FallbackCover afterClearingCache={reload} id={resource.id} name={fallbackName} />
                ) : (
                  <Image
                    key={url}
                    removeWrapper
                    className={`${dynamicClassName} max-w-full max-h-full`}
                    loading={"eager"}
                    src={url}
                    onError={() => handleImageError(url)}
                    onLoad={handleImageLoad}
                    {...({ fetchpriority: "low" } as any)}
                  />
                )}
              </div>
            </div>
          );
        })}
      </Carousel>
    );
  }, [
    urls,
    coverFit,
    disableCarousel,
    failureUrls,
    coverResolution.status,
    loadingTooltipContent,
    handleImageLoad,
    handleImageError,
    hideCovers,
    fallbackName,
    resource.id,
    preferredHeight,
  ]);

  const renderContainer = () => {
    const handleMouseOver = () => {
      if (!disableMediaPreviewer) {
        if (!previewerHoverTimerRef.current) {
          previewerHoverTimerRef.current = setTimeout(() => {
            setPreviewerVisible(true);
          }, 1000);
        }
      }
    };
    const handleMouseLeave = () => {
      if (!disableMediaPreviewer) {
        clearTimeout(previewerHoverTimerRef.current);
        previewerHoverTimerRef.current = undefined;
        if (previewerVisible) {
          setPreviewerVisible(false);
        }
      }
    };

    return (
      <div
        ref={containerRef}
        className="resource-cover-container relative overflow-hidden"
        role="button"
        tabIndex={0}
        onBlur={handleMouseLeave}
        onClick={onClick}
        onFocus={handleMouseOver}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onClick();
          }
        }}
        onMouseLeave={handleMouseLeave}
        onMouseOver={handleMouseOver}
      >
        {previewerVisible && <MediaPreviewerPage resourceId={resource.id} />}
        {renderCover()}
      </div>
    );
  };

  let tooltipWidth: number | undefined;
  let tooltipHeight: number | undefined;

  if (showBiggerOnHover && !hideCovers && typeof window !== "undefined") {
    const containerWidth = containerRef.current?.clientWidth ?? 100;
    const containerHeight = containerRef.current?.clientHeight ?? 100;

    if (
      maxCoverRawSizeRef.current.w > containerWidth &&
      maxCoverRawSizeRef.current.h > containerHeight
    ) {
      const tooltipScale = Math.min(
        (window.innerWidth * 0.6) / maxCoverRawSizeRef.current.w,
        (window.innerHeight * 0.6) / maxCoverRawSizeRef.current.h,
      );

      tooltipWidth = maxCoverRawSizeRef.current.w * tooltipScale;
      tooltipHeight = maxCoverRawSizeRef.current.h * tooltipScale;
    }
  }

  return (
    <Tooltip
      content={
        <div
          style={{
            width: tooltipWidth,
            height: tooltipHeight,
          }}
        >
          <Carousel
            adaptiveHeight
            autoplay={!!(urls && urls.length > 1)}
            dots={!!(urls && urls.length > 1)}
          >
            {urls?.map((url) => {
              return (
                <div key={url}>
                  <div
                    className={"flex items-center justify-center"}
                    style={{
                      maxWidth: tooltipWidth,
                      maxHeight: tooltipHeight,
                      ...(failureUrls.has(url)
                        ? { width: tooltipWidth, height: tooltipHeight }
                        : {}),
                    }}
                  >
                    {failureUrls.has(url) ? (
                      <FallbackCover
                        afterClearingCache={reload}
                        id={resource.id}
                        name={fallbackName}
                      />
                    ) : (
                      <Image
                        key={url}
                        removeWrapper
                        alt={""}
                        loading={"eager"}
                        src={url}
                        style={{
                          maxWidth: tooltipWidth,
                          maxHeight: tooltipHeight,
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </Carousel>
        </div>
      }
      isDisabled={tooltipWidth === undefined}
      placement={biggerCoverPlacement}
    >
      {renderContainer()}
    </Tooltip>
  );
});

const ResourceCoverMemo = React.memo(ResourceCover);

ResourceCoverMemo.displayName = "ResourceCover";

export default ResourceCoverMemo;
