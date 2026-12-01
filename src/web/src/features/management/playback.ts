import type { PlayableItem } from "@/core/models/Resource";
import type { ManagementSource } from "./api";
import type { NativeTransport } from "@/features/playback/playbackPriority";

import i18n from "i18next";

import envConfig from "@/config/env";
import { nativePlaybackError } from "@/features/playback/nativePlaybackError";

/** The URL remains bound to the owner and library generation, even after UI navigation. */
export function managedMediaUrl(source: ManagementSource, resourceId: number, item: PlayableItem) {
  const query = new URLSearchParams({
    libraryEpoch: source.libraryEpoch,
    resourceId: String(resourceId),
    origin: String(item.origin),
    key: item.key,
  });

  return `${envConfig.apiEndpoint}/federation/local/management/${encodeURIComponent(source.serverId)}/media?${query}`;
}

/** The manager launches through its own desktop adapter; this never calls the owner's Play API. */
export async function playManagedResource(
  source: ManagementSource,
  resourceId: number,
  item: PlayableItem,
  explicitChoice = false,
  nativeTransport?: NativeTransport,
) {
  const response = await fetch(
    `${envConfig.apiEndpoint}/federation/local/management/${encodeURIComponent(source.serverId)}/play`,
    {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        libraryEpoch: source.libraryEpoch,
        resourceId,
        origin: item.origin,
        key: item.key,
        explicitChoice,
        nativeTransport,
      }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  const result = await response.json().catch(() => undefined);

  if (!response.ok || result?.code) {
    throw Object.assign(
      new Error(
        nativePlaybackError(result, item.key, i18n.t) ||
          i18n.t("resource.playbackPolicy.nativeFailed"),
      ),
      { reason: result?.reason, serverPath: result?.serverPath, localPath: result?.localPath },
    );
  }
}
