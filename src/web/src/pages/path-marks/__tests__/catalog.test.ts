import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import { describe, expect, it } from "vitest";
import { IwFsType } from "@/sdk/constants";
import { buildMarkCatalog, isCatalogDescendant } from "../catalog";

const group = (path: string, fsType?: IwFsType): PathMarkGroup => ({
  path,
  fsType,
  exists: fsType == null ? undefined : fsType !== IwFsType.Invalid,
  marks: [],
});

describe("mark catalog directory source", () => {
  it("compacts unmarked ancestors and supplies the complete expandable tree from its index", () => {
    const tree = buildMarkCatalog([
      group("/media/Albums/Kyoto", IwFsType.Directory),
      group("/media/Albums/Kyoto/cover.jpg", IwFsType.Image),
      group("/media/Albums/snowfall.jpg", IwFsType.Invalid),
    ]);
    const root = tree.listing("");
    const folder = root.entries[0]!;
    expect(root.childCount).toBe(1);
    expect(folder).toMatchObject({ name: "/media/Albums", expanded: true });
    expect(tree.nodes.get(folder.relativePath)?.parentKey).toBe("");
    const contents = tree.listing(folder.relativePath);
    expect(contents.entries).toBe(folder.children);
    expect(contents.entries.map((row) => row.name)).toEqual(["Kyoto", "snowfall.jpg"]);
    const kyoto = contents.entries[0]!;
    expect(tree.getPath(kyoto.relativePath)).toBe("/media/Albums/Kyoto");
    const cover = tree.listing(kyoto.relativePath).entries[0]!;
    expect(cover.isDirectory).toBe(false);
    expect(tree.thumbnailPaths.get(folder.relativePath)).toBe("/media/Albums/Kyoto/cover.jpg");
    expect(tree.thumbnailPaths.get(kyoto.relativePath)).toBe("/media/Albums/Kyoto/cover.jpg");
    expect(tree.thumbnailPaths.has(contents.entries[1]!.relativePath)).toBe(false);
    expect(tree.nodes.get(contents.entries[1]!.relativePath)?.group?.exists).toBe(false);
  });

  it("keeps drive roots, UNC shares, POSIX case, pathless root and escaped segments distinct", () => {
    const rows = [
      group("C:/", IwFsType.Drive),
      group("C:\\Work\\a%23.jpg", IwFsType.Image),
      group("//host/share/archive", IwFsType.Directory),
      group("//host/other/archive", IwFsType.Directory),
      group("/", IwFsType.Directory),
      group("/Photo", IwFsType.Directory),
      group("/photo", IwFsType.Directory),
    ];
    const tree = buildMarkCatalog(rows);
    for (const row of rows) expect(tree.getPath(tree.keysByPath.get(row.path)!)).toBe(row.path);
    expect(tree.getPath("")).toBeUndefined();
    expect(tree.listing("").entries.map((row) => row.name)).toEqual(
      expect.arrayContaining(["C:/", "//host/share/archive", "//host/other/archive", "/"]),
    );
    const drive = tree.keysByPath.get("C:/")!;
    expect(tree.listing(drive).entries[0]?.name).toBe("Work/a%23.jpg");
    const posix = tree.keysByPath.get("/")!;
    expect(tree.listing(posix).entries).toHaveLength(2);
    expect(tree.listing("unknown").childCount).toBe(0);
  });

  it("retains virtual IDs across compressed branches, case aliases and literal POSIX backslashes", () => {
    const paths = [
      group("C:/Work/Media/A", IwFsType.Directory),
      group("/work/file\\name", IwFsType.Unknown),
      group("/work/file/name", IwFsType.Directory),
    ];
    const tree = buildMarkCatalog(paths);
    const expanded = buildMarkCatalog([group("c:/work", IwFsType.Directory), ...paths]);
    const key = tree.keysByPath.get(paths[0].path)!;
    expect(expanded.keysByPath.get(paths[0].path)).toBe(key);
    expect(expanded.nodes.get(key)?.parentKey).toBe(expanded.keysByPath.get("c:/work"));
    expect(tree.keysByPath.get(paths[1].path)).not.toBe(tree.keysByPath.get(paths[2].path));
  });

  it("only includes true descendants in bulk deletion, using the filesystem's case rules", () => {
    expect(isCatalogDescendant("/work", "/workbook/file")).toBe(false);
    expect(isCatalogDescendant("/work", "/Work/file")).toBe(false);
    expect(isCatalogDescendant("/work", "/work/")).toBe(false);
    expect(isCatalogDescendant("/", "/work")).toBe(true);
    expect(isCatalogDescendant("D:\\", "d:/work")).toBe(true);
    expect(isCatalogDescendant("//HOST/share", "\\\\host\\SHARE\\one")).toBe(true);
    expect(isCatalogDescendant("//host/share", "//host/other/work")).toBe(false);
  });
});
