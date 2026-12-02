import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import { IwFsType } from "@/sdk/constants";
import { useMarkCatalog } from "../useMarkCatalog";

const thumbnail = vi.hoisted(() => vi.fn(() => "cover"));
vi.mock("@/sdk/BApi", () => ({ default: { tool: { getThumbnailUrl: thumbnail } } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("catalog explorer adapter", () => {
  it("resolves virtual rows to original paths and keeps navigation valid after filtering", async () => {
    const album: PathMarkGroup = {
      path: "/albums",
      marks: [],
      exists: true,
      fsType: IwFsType.Directory,
    };
    const image: PathMarkGroup = {
      path: "/albums/1.jpg",
      marks: [],
      exists: true,
      fsType: IwFsType.Image,
    };
    const missing: PathMarkGroup = {
      path: "/offline/folder",
      marks: [],
      exists: false,
      fsType: IwFsType.Invalid,
    };
    const { result, rerender } = renderHook((groups) => useMarkCatalog(groups), {
      initialProps: [album, image, missing],
    });
    const source = result.current.source;
    const albumKey = result.current.index.keysByPath.get(album.path)!;
    act(() => source.onNavigate!(albumKey));
    expect(result.current.source.directoryLabel).toBe("/albums");
    expect(result.current.source.loadChildren).toBe(source.loadChildren);
    const [row] = (await source.loadChildren(albumKey, new AbortController().signal)).entries;
    expect(
      result.current.resolvePath({
        path: row.relativePath,
        name: row.name!,
        isDirectory: row.isDirectory,
      }),
    ).toBe(image.path);
    expect(result.current.getThumbnailUrl(row.relativePath)).toBe("cover");
    expect(thumbnail).toHaveBeenCalledWith({ path: image.path, w: 320, h: 320 });

    rerender([missing]);
    expect(result.current.source.directory).toBe("");
    expect(result.current.source.loadChildren).not.toBe(source.loadChildren);
    const [offline] = result.current.source.entries;
    expect(result.current.getThumbnailUrl(offline.relativePath)).toBeUndefined();
    expect(thumbnail).toHaveBeenCalledTimes(1);
    expect(result.current.index.getPath(offline.relativePath)).toBe(missing.path);
  });
});
