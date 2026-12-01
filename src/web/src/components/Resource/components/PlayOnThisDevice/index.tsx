"use client";

import type { DevicePlatform } from "./playerSchemes";
import type { DestroyableProps } from "@/components/bakaui/types";
import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { ManagementSource } from "@/features/management/api";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineCopy, AiOutlinePlayCircle } from "react-icons/ai";

import { DesktopPlaybackGuideButton } from "../PlayControl/DesktopPlaybackGuide";
import { pathMediaType } from "../PlayControl/playbackPolicy";

import {
  preferredDevicePlatform,
  PlatformPreferenceKey,
  isNativePlayerMediaType,
  schemesForPlatform,
} from "./playerSchemes";

import { Button, Chip, Modal, Select, toast } from "@/components/bakaui";
import { copyTextToClipboard } from "@/core/clipboard";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { managedMediaUrl } from "@/features/management/playback";
import { createResourceApi } from "@/features/management/resourceApi";
import RemotePathMappingHint from "@/features/playback/RemotePathMappingHint";
import { DataOrigin, MediaType } from "@/sdk/constants";
import { trackAnalyticsEvent } from "@/services/Analytics";

const platformOptions: DevicePlatform[] = ["android", "ios", "windows", "macos", "linux"];

type Props = DestroyableProps & {
  resource: ResourceModel;
  /** Captured before a detached chooser leaves the resource owner's React tree. */
  source?: ManagementSource;
  filePath: string;
  isMixed?: boolean;
  onPlayVideos?: () => void;
  onPlayInBrowser: () => void;
  /** The desktop/relay's existing configured-player action, never a browser URI handler. */
  onPlayNative?: () => void;
  unavailableReason?: string;
  allowExternalPlayers?: boolean;
  /** Only offer guidance after an actual file candidate has been discovered. */
  offerDesktopGuidance?: boolean;
};

const PlayOnThisDevice = ({
  resource,
  source: providedSource,
  filePath,
  isMixed = false,
  onPlayVideos,
  onPlayInBrowser,
  onPlayNative,
  onDestroyed,
  unavailableReason,
  allowExternalPlayers = true,
  offerDesktopGuidance = false,
}: Props) => {
  const inheritedApi = useResourceApi();
  const contextSource = useResourceOwner();
  const source = providedSource ?? contextSource;
  const BApi = useMemo(
    () => (providedSource ? createResourceApi(providedSource, resource.id) : inheritedApi),
    [providedSource, resource.id, inheritedApi],
  );
  const { t } = useTranslation();
  const [copyFeedback, setCopyFeedback] = useState<string>();
  const [platform, setPlatform] = useState<DevicePlatform>(preferredDevicePlatform);
  const mediaType = useMemo(
    () => (isMixed ? MediaType.Unknown : pathMediaType(filePath)),
    [filePath, isMixed],
  );
  const nativePlaybackSupported = isNativePlayerMediaType(mediaType);
  const streamUrl = useMemo(
    () =>
      new URL(
        source && !source.isLocal
          ? managedMediaUrl(source, resource.id, { origin: DataOrigin.FileSystem, key: filePath })
          : BApi.file.getRawFileUrl({ fullname: filePath }),
        window.location.origin,
      ).href,
    [BApi, source, resource.id, filePath],
  );
  const schemes = useMemo(() => schemesForPlatform(platform, mediaType), [platform, mediaType]);
  const title = resource.displayName ?? filePath.split(/[/\\]/).pop() ?? "";
  const openIn = (build: (url: string, title: string, mediaType: MediaType) => string) => {
    // Protocol dispatch is observable; playback inside another application is not.
    trackAnalyticsEvent("playback_handoff", {
      playback_mode: "external_player",
      outcome: "pending",
    });
    BApi.resource.markResourceAsPlayed(resource.id, { item: filePath }).catch(() => {});
    // Keep custom protocol navigation within the click gesture.
    window.location.href = build(streamUrl, title, mediaType);
  };
  const copyStreamUrl = async () => {
    setCopyFeedback(undefined);
    try {
      await copyTextToClipboard(streamUrl);
      trackAnalyticsEvent("playback_handoff", { playback_mode: "clipboard", outcome: "success" });
      setCopyFeedback(t("resource.playOnThisDevice.copied"));
      toast.success(t("resource.playOnThisDevice.copied"));
    } catch {
      setCopyFeedback(t("resource.playOnThisDevice.copyFailed"));
      toast.danger(t("resource.playOnThisDevice.copyFailed"));
    }
  };

  return (
    <Modal
      defaultVisible
      footer={false}
      size="md"
      title={t("resource.playOnThisDevice.title")}
      onDestroyed={onDestroyed}
    >
      <div className="flex flex-col gap-3">
        {unavailableReason && (
          <p className="break-words rounded-lg bg-warning-50 p-3 text-sm text-warning-700" role="alert">
            {unavailableReason}
          </p>
        )}
        <Button
          fullWidth
          color="primary"
          startContent={<AiOutlinePlayCircle />}
          onPress={() => {
            onPlayInBrowser();
            onDestroyed?.();
          }}
        >
          {t(
            nativePlaybackSupported
              ? "resource.playOnThisDevice.playInBrowser"
              : "resource.playOnThisDevice.viewInBrowser",
          )}
        </Button>
        {onPlayVideos && (
          <Button
            fullWidth
            variant="flat"
            onPress={() => {
              onPlayVideos();
              onDestroyed?.();
            }}
          >
            {t("resource.playback.playVideos")}
          </Button>
        )}
        {onPlayNative ? (
          <Button
            fullWidth
            variant="flat"
            onPress={() => {
              onPlayNative();
              onDestroyed?.();
            }}
          >
            {t("resource.playOnThisDevice.desktopPlayer")}
          </Button>
        ) : (
          allowExternalPlayers && !isMixed &&
          nativePlaybackSupported && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {t("resource.playOnThisDevice.nativePlayers")}
                </span>
                <Select
                  className="w-[140px]"
                  dataSource={platformOptions.map((p) => ({
                    label: t(`resource.playOnThisDevice.platform.${p}`),
                    value: p,
                  }))}
                  multiple={false}
                  placeholder={t("resource.playOnThisDevice.choosePlatform")}
                  selectedKeys={platform === "unknown" ? [] : [platform]}
                  size="sm"
                  onSelectionChange={(keys) => {
                    const value = Array.from(keys)[0]?.toString() as DevicePlatform | undefined;

                    if (value) {
                      setPlatform(value);
                      try {
                        localStorage.setItem(PlatformPreferenceKey, value);
                      } catch {
                        /* Best-effort system fallback. */
                      }
                    }
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {schemes.map((scheme) => (
                  <Button
                    key={scheme.id}
                    className="justify-start"
                    size="sm"
                    variant="flat"
                    onPress={() => openIn(scheme.build)}
                  >
                    <span className="truncate">{scheme.name}</span>
                    {scheme.needsSetup && (
                      <Chip color="warning" size="sm" variant="flat">
                        {t("resource.playOnThisDevice.needsSetup")}
                      </Chip>
                    )}
                    {scheme.unofficial && (
                      <Chip size="sm" variant="flat">
                        {t("resource.playOnThisDevice.unofficial")}
                      </Chip>
                    )}
                  </Button>
                ))}
              </div>
            </div>
          )
        )}
        {!onPlayNative && offerDesktopGuidance && <DesktopPlaybackGuideButton />}
        <RemotePathMappingHint filePath={filePath} source={source} />
        <details className="rounded-lg border border-default-200 px-3 py-2">
          <summary className="cursor-pointer text-sm text-foreground-500">
            {t("resource.playOnThisDevice.moreOptions")}
          </summary>
          <div className="flex flex-col gap-2 pt-3">
            <p className="text-xs text-foreground-400">
              {t(
                isMixed
                  ? "resource.playback.mixedHint"
                  : nativePlaybackSupported
                    ? "resource.playOnThisDevice.nativePlayersHint"
                    : "resource.playOnThisDevice.fileBrowserHint",
              )}
            </p>
            {!isMixed && (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  <span>
                    {t(
                      nativePlaybackSupported
                        ? "resource.playOnThisDevice.streamUrl"
                        : "resource.playOnThisDevice.fileUrl",
                    )}
                  </span>
                  <textarea
                    readOnly
                    className="w-full resize-none rounded-lg border border-default-200 bg-default-100 p-2 font-mono text-xs"
                    rows={2}
                    value={streamUrl}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </label>
                <Button
                  fullWidth
                  size="sm"
                  startContent={<AiOutlineCopy />}
                  variant="light"
                  onPress={copyStreamUrl}
                >
                  {t("resource.playOnThisDevice.copyStreamUrl")}
                </Button>
                <div aria-live="polite" className="text-xs">
                  {copyFeedback}
                </div>
              </>
            )}
          </div>
        </details>
      </div>
    </Modal>
  );
};

PlayOnThisDevice.displayName = "PlayOnThisDevice";
export default PlayOnThisDevice;
