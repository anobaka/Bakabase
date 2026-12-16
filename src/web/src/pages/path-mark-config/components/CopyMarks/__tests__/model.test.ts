import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { afterEach, describe, expect, it } from "vitest";

import {
  copyItem,
  joinFolder,
  readSets,
  relativeTo,
  rulesAt,
  setStorageKey,
  snapshot,
  sourceFolders,
} from "../model";

import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

const mark = (path: string, id: number) =>
  ({
    path,
    id,
    type: PathMarkType.Resource,
    priority: 22,
    expiresInSeconds: 600,
    configJson: '{"MatchMode":2,"Regex":"^Chapter-[0-9]+$","Layer":0}',
    syncStatus: PathMarkSyncStatus.Synced,
  }) as PathMark;

afterEach(() => localStorage.clear());

describe("directory mark copy plans", () => {
  it("includes only descendants, with counts on ancestors and no pending deletes", () => {
    const marks = [
      mark("/top/Source", 1),
      mark("/top/Source/Drafts", 2),
      mark("/top/Source-old", 3),
      mark("/top/source", 4),
      { ...mark("/top/Source/Old", 5), isDeleted: true },
      { ...mark("/top/Source/Older", 6), syncStatus: PathMarkSyncStatus.PendingDelete },
    ];

    expect(sourceFolders(marks)).toMatchObject([
      {
        path: "/top",
        count: 4,
        children: [
          { path: "/top/Source", count: 2, children: [{ path: "/top/Source/Drafts", count: 1 }] },
          { path: "/top/Source-old", count: 1 },
          { path: "/top/source", count: 1 },
        ],
      },
    ]);
    expect(rulesAt(marks, "/top/Source").map((r) => r.relative)).toEqual(["", "Drafts"]);
    expect(relativeTo("/top/Source", "/top/Source-old")).toBeUndefined();
  });
  it("preserves server spelling across Windows aliases, UNC shares, POSIX roots and literal backslashes", () => {
    expect(relativeTo("C:/Media", "c:\\media\\Works\\Cover")).toBe("Works/Cover");
    expect(relativeTo("//Server/Share", "\\\\server\\share\\Works")).toBe("Works");
    expect(relativeTo("/books", "/books/odd\\name")).toBe("odd\\name");
    expect(relativeTo("/books", "/Books/Chapter")).toBeUndefined();
    expect(joinFolder("/", "sub")).toBe("/sub");
    expect(joinFolder("D:/", "Review")).toBe("D:/Review");
    expect(joinFolder("//Server/Share", "Folder")).toBe("//Server/Share/Folder");
  });
  it("stores an independent copy without the source identity or absolute path and rejects damaged entries", () => {
    const key = setStorageKey("server", "epoch")!;

    expect(setStorageKey("server", "")).toBeUndefined();
    expect(setStorageKey("", "epoch")).toBeUndefined();
    const source = rulesAt([mark("/private/Original/Drafts", 41)], "/private/Original")[0];
    const saved = snapshot(source);

    expect(copyItem(source, "/dest/Drafts")).toMatchObject({
      sourceId: 41,
      sourcePath: "/private/Original/Drafts",
    });
    expect(saved).toEqual({
      relative: "Drafts",
      type: PathMarkType.Resource,
      priority: 22,
      expiresInSeconds: 600,
      configJson: source.configJson,
    });
    const store = (rule: object) =>
      localStorage.setItem(key, JSON.stringify([{ name: "Art", rules: [rule] }]));

    store(source);
    expect(copyItem(readSets(key)[0].rules[0], "/dest/Drafts")).not.toHaveProperty("sourceId");
    expect(readSets(setStorageKey("server", "new")!)).toEqual([]);
    expect(readSets(setStorageKey("other", "epoch")!)).toEqual([]);
    store({ ...source, relative: "../../out" });
    expect(() => readSets(key)).toThrow();
  });
});
