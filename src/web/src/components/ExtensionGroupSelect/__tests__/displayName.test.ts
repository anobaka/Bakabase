import type { TFunction } from "i18next";

import { describe, expect, it } from "vitest";

import { extensionGroupName } from "../displayName";

import cn from "@/locales/cn/pages/extensionGroup.json";
import en from "@/locales/en/pages/extensionGroup.json";

describe("default extension groups", () => {
  it("translates the same stored names and leaves renamed groups alone", () => {
    const translate = (messages: Record<string, string>) =>
      ((key: string) => messages[key]) as TFunction;

    expect(extensionGroupName("bakabase:video", translate(cn))).toBe("视频");
    expect(extensionGroupName("bakabase:video", translate(en))).toBe("Video");
    for (const name of ["Video", "视频", "bakabase:personal"]) {
      expect(extensionGroupName(name, translate(cn))).toBe(name);
      expect(extensionGroupName(name, translate(en))).toBe(name);
    }
  });
});
