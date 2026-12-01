export const DEFAULT_PLAYBACK_PRIORITY = [
  "localNative",
  "remoteMapped",
  "remoteHttp",
  "builtIn",
] as const;
export type PlaybackMethod = (typeof DEFAULT_PLAYBACK_PRIORITY)[number];
export type NativeTransport = "mapped" | "http";

export type PlaybackConditions = {
  desktop: boolean;
  remote: boolean;
  hasMappings?: boolean;
  canStream?: boolean;
  canPreview?: boolean;
};

export function playbackMethodAvailability(method: PlaybackMethod, context: PlaybackConditions) {
  switch (method) {
    case "builtIn":
      return context.canPreview !== false;
    case "localNative":
      return context.desktop && !context.remote;
    case "remoteMapped":
      return context.desktop && context.remote && context.hasMappings !== false;
    case "remoteHttp":
      return context.desktop && context.remote && context.canStream !== false;
  }
}

export function availablePlaybackMethods(
  order: readonly PlaybackMethod[],
  context: PlaybackConditions,
  nativeOnly: boolean,
) {
  return order.filter(
    (method) =>
      (!nativeOnly || method !== "builtIn") && playbackMethodAvailability(method, context),
  );
}

export function nativeTransportFor(method: PlaybackMethod): NativeTransport | undefined {
  return method === "remoteMapped" ? "mapped" : method === "remoteHttp" ? "http" : undefined;
}

const fallbackReasons = new Set([
  "PlaybackPathNotMapped",
  "PlaybackMappedFileUnavailable",
  "PlaybackHttpUnsupported",
  "PlaybackPlayerUnavailable",
]);

/** Only the launcher can confirm that the OS never received a launch. Transport errors are ambiguous. */
export async function runPlaybackPriority(
  methods: readonly PlaybackMethod[],
  open: (method: PlaybackMethod) => Promise<void>,
) {
  for (const [index, method] of methods.entries()) {
    try {
      await open(method);
      return;
    } catch (error) {
      const body = error && typeof error === "object" && "error" in error ? error.error : error;
      const reason = body && typeof body === "object" && "reason" in body ? body.reason : undefined;
      if (
        index === methods.length - 1 ||
        method === "builtIn" ||
        typeof reason !== "string" ||
        !fallbackReasons.has(reason)
      )
        throw error;
    }
  }
}
