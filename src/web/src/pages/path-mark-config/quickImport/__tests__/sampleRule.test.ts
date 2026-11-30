import { describe, expect, it } from "vitest";

import { sampleRule } from "../sampleRule";
import { fullPathMarkEditor, quickImportPath } from "../routes";

import { PathFilterFsType } from "@/sdk/constants";

describe("quick import from an example", () => {
  it("recognizes work folders or videos at the chosen depth, excluding subtitles", () => {
    expect(
      sampleRule("/media/Movies", { path: "/media/Movies/Arrival", directory: true }),
    ).toMatchObject({ layer: 1, fsTypeFilter: PathFilterFsType.Directory });
    const video = sampleRule("/media/Movies", {
      path: "/media/Movies/Arrival/Feature.MKV",
      directory: false,
    });

    expect(video).toMatchObject({ layer: 2, fsTypeFilter: PathFilterFsType.File });
    expect(video?.extensions).toEqual(expect.arrayContaining([".mp4", ".mkv"]));
    expect(video?.extensions).not.toContain(".srt");
  });
  it("stays below the chosen root, preserving Unix case and Windows path separators", () => {
    expect(
      sampleRule("/media/Movies", { path: "/media/movies/Arrival", directory: true }),
    ).toBeUndefined();
    expect(
      sampleRule("/media/Movie", { path: "/media/Movies/Arrival", directory: true }),
    ).toBeUndefined();
    expect(
      sampleRule("D:\\Books", { path: "d:/books/Author/Work.CBZ", directory: false }),
    ).toMatchObject({ layer: 2, extensions: [".cbz"] });
    expect(sampleRule("//NAS/Books", { path: "//nas/Books/Work", directory: true })).toMatchObject({
      layer: 1,
    });
    expect(
      sampleRule("//NAS/Books", { path: "//Other/Books/Work", directory: true }),
    ).toBeUndefined();
    expect(sampleRule("/", { path: "/media/Books", directory: true })).toMatchObject({ layer: 2 });
  });
  it("preserves the server path and media library through link encoding", () => {
    const path = "/media/50% & #1";
    const quick = new URL(quickImportPath({ path, libraryId: 12 }), "http://localhost");

    expect(quick.searchParams.get("path")).toBe(path);
    expect(quick.searchParams.get("libraryId")).toBe("12");
    const editor = new URL(fullPathMarkEditor(path, 7), "http://localhost");

    expect(editor.searchParams.get("path")).toBe(path);
    expect(editor.searchParams.get("editMark")).toBe("7");
  });
});
