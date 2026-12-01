import type { TFunction } from "i18next";

// Older desktops return only this message, without saying whether a mapping matched.
const legacyPathFailure =
  "This file needs an accessible local path. Connect its shared folder and configure a path mapping on this device before opening it. HTTP playback is available for audio and video only.";

/** Accepts either the playback envelope or the SDK's rejected Response with its parsed envelope. */
export function nativePlaybackError(failure: unknown, requestedPath: string, t: TFunction) {
  if (typeof failure === "string") return failure;
  if (!failure || typeof failure !== "object") return;
  const body = "error" in failure ? failure.error : failure;

  if (!body || typeof body !== "object") return;
  const path =
    "serverPath" in body && typeof body.serverPath === "string" ? body.serverPath : requestedPath;

  if ("reason" in body) {
    if (body.reason === "PlaybackHttpUnsupported") return t("resource.playOrder.httpUnsupported");
    if (body.reason === "PlaybackPlayerUnavailable") return t("resource.playOrder.playerUnavailable");
    if (body.reason === "PlaybackPathNotMapped")
      return t("resource.playbackPath.unmapped", { path });
    if (body.reason === "PlaybackMappedFileUnavailable") {
      if ("localPath" in body && typeof body.localPath === "string" && body.localPath)
        return t("resource.playbackPath.localFileUnavailable", { path: body.localPath });

      return t("resource.playbackPath.mappedFileUnavailable", { path });
    }
  }
  if ("message" in body && typeof body.message === "string") {
    if (body.message === legacyPathFailure)
      return t("resource.playbackPath.localPathRequired", { path });
    return body.message;
  }
}
