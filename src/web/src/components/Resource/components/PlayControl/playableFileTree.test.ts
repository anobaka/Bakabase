import { describe, expect, it } from "vitest";

import { buildPlayableFileTree } from "./playableFileTree";
import { DataOrigin } from "@/sdk/constants";

const file = (key: string) => ({ origin: DataOrigin.FileSystem, key });

describe("playable file tree", () => {
  it("exposes every file in a large shared directory directly at the root", () => {
    const items = Array.from({ length: 600 }, (_, i) => file(`/library/album/scans/${i}.jpg`));
    const tree = buildPlayableFileTree(items, "/library/album");
    const root = tree.listing("");

    expect(root.childCount).toBe(items.length);
    expect(root.entries).toHaveLength(items.length);
    expect(root.entries.every(row => !row.isDirectory)).toBe(true);
    expect(tree.itemsByPath.get("599.jpg")).toBe(items[599]);
  });

  it("preserves case-sensitive siblings on a filesystem with no resource path hint", () => {
    const upper = file("/album/Vol/001.JPG");
    const lower = file("/album/vol/001.JPG");
    const tree = buildPlayableFileTree([upper, lower]);

    expect(tree.listing("").entries.map(row => row.relativePath).sort()).toEqual(["Vol", "vol"]);
    expect(tree.itemsByPath.get("Vol/001.JPG")).toBe(upper);
    expect(tree.itemsByPath.get("vol/001.JPG")).toBe(lower);
  });

  it("uses the first discovered image for its ancestor folders and keeps its playback identity", () => {
    const first = { ...file("/album/vol 1/extras/First #.JPG"), displayName: "Cover" };
    const second = file("/album/vol 1/second.jpg");
    const movie = { ...file("/album/vol 2/movie.mkv"), displayName: "poster.jpg" };
    const tree = buildPlayableFileTree([file("/album/vol 1/readme.txt"), first, second, movie]);

    expect(tree.thumbnailPaths.get("vol 1")).toBe(first.key);
    expect(tree.thumbnailPaths.get("vol 1/extras")).toBe(first.key);
    expect(tree.thumbnailPaths.get("vol 1/extras/First #.JPG")).toBe(first.key);
    expect(tree.thumbnailPaths.get("vol 1/second.jpg")).toBe(second.key);
    expect(tree.thumbnailPaths.has("vol 2")).toBe(false);
    expect(tree.thumbnailPaths.has("vol 2/movie.mkv")).toBe(false);
    expect(tree.itemsByPath.get("vol 1/extras/First #.JPG")).toBe(first);
  });
});
