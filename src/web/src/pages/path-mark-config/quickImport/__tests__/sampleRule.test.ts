import { describe, expect, it } from "vitest";

import { sampleExtension, sampleMediaCategory, sampleRule } from "../sampleRule";

import { PathFilterFsType } from "@/sdk/constants";

describe("quick import sampleRule", () => {
  it("groups all extensions of the same media category by default for image, audio, video, and archive samples", () => {
    const imgRule = sampleRule("/media", { path: "/media/cover.png", directory: false });

    expect(imgRule?.fsTypeFilter).toBe(PathFilterFsType.File);
    expect(imgRule?.extensions).toContain(".png");
    expect(imgRule?.extensions).toContain(".jpg");
    expect(sampleMediaCategory({ path: "/media/cover.png", directory: false })).toBe("image");

    const audioRule = sampleRule("/media", { path: "/media/track.flac", directory: false });

    expect(audioRule?.extensions).toContain(".flac");
    expect(audioRule?.extensions).toContain(".mp3");
    expect(sampleMediaCategory({ path: "/media/track.flac", directory: false })).toBe("audio");

    const archiveRule = sampleRule("/media", { path: "/media/book.zip", directory: false });

    expect(archiveRule?.extensions).toContain(".zip");
    expect(archiveRule?.extensions).toContain(".cbz");
    expect(sampleMediaCategory({ path: "/media/book.zip", directory: false })).toBe("archive");
  });

  it("restricts strictly to the picked extension when includeSameMediaType is false", () => {
    const exactRule = sampleRule("/media", { path: "/media/cover.png", directory: false }, false);

    expect(exactRule?.extensions).toEqual([".png"]);
    expect(sampleExtension({ path: "/media/cover.PNG", directory: false })).toBe(".png");
  });
});
