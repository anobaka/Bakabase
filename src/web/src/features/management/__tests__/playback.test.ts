import type { ManagementSource } from "../api";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "i18next";

import { managedMediaUrl, playManagedResource } from "../playback";

import { DataOrigin } from "@/sdk/constants";
import cn from "@/locales/cn/components/resource.json";
import en from "@/locales/en/components/resource.json";

beforeAll(async () => {
  await i18n.init({
    lng: "cn",
    interpolation: { escapeValue: false },
    resources: { cn: { translation: cn }, en: { translation: en } },
  });
});

const source: ManagementSource = {
  serverId: "owner",
  name: "Owner",
  libraryEpoch: "epoch",
  isLocal: false,
  available: true,
  contractVersion: 1,
};
const item = { origin: DataOrigin.FileSystem, key: "/library/a & b/映像.mkv" };

afterEach(() => vi.unstubAllGlobals());

describe("owner-bound playback transport", () => {
  it("encodes the owner, generation and exact candidate without interpreting its filename as a URL", () => {
    const url = new URL(managedMediaUrl(source, 42, item), window.location.origin);

    expect(url.pathname).toBe("/federation/local/management/owner/media");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      libraryEpoch: "epoch",
      resourceId: "42",
      origin: String(DataOrigin.FileSystem),
      key: item.key,
    });
  });
  it("requests local manager execution with owner identity, never the remote resource's execution API", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ code: 0 }), { status: 200 }));

    vi.stubGlobal("fetch", fetch);
    await playManagedResource(source, 42, item, true, "mapped");
    expect(fetch.mock.calls[0][0]).toBe("/federation/local/management/owner/play");
    const options = fetch.mock.calls[0][1];

    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      libraryEpoch: "epoch",
      resourceId: 42,
      origin: item.origin,
      key: item.key,
      explicitChoice: true,
      nativeTransport: "mapped",
    });
  });
  it.each([200, 409])(
    "surfaces native launch failures even when the HTTP status is %s",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ code: 409, message: "Map this library first" }), {
            status,
          }),
        ),
      );
      await expect(playManagedResource(source, 42, item)).rejects.toThrow("Map this library first");
    },
  );
  it.each([
    ["cn", cn],
    ["en", en],
  ] as const)(
    "explains each path failure in %s, including replies from older desktops",
    async (language, words) => {
      await i18n.changeLanguage(language);
      const localPath = "Z:\\Shared\\cover.jpg";
      const serverPath = "/library/cover.jpg";
      const legacyMessage =
        "This file needs an accessible local path. Connect its shared folder and configure a path mapping on this device before opening it. HTTP playback is available for audio and video only.";
      const cases = [
        [
          { reason: "PlaybackMappedFileUnavailable", localPath },
          "resource.playbackPath.localFileUnavailable",
          localPath,
        ],
        [
          { reason: "PlaybackMappedFileUnavailable" },
          "resource.playbackPath.mappedFileUnavailable",
          serverPath,
        ],
        [{ reason: "PlaybackPathNotMapped" }, "resource.playbackPath.unmapped", serverPath],
        [{ message: legacyMessage }, "resource.playbackPath.localPathRequired", serverPath],
      ] as const;
      for (const [body, key, displayedPath] of cases) {
        vi.stubGlobal(
          "fetch",
          vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 409 })),
        );
        await expect(playManagedResource(source, 42, { ...item, key: serverPath })).rejects.toThrow(
          words[key].replace("{{path}}", displayedPath),
        );
      }
    },
  );
});
