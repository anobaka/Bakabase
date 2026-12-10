import type { TFunction } from "i18next";

import { describe, expect, it } from "vitest";

import { formatResourceProfileName } from "../resourceProfileDisplayName";

const makeT =
  (template: string): TFunction =>
  ((key: string, opts?: { name?: string; defaultValue?: string }) => {
    if (key === "resourceProfile.legacyMigratedName" && opts?.name) {
      return template.replace("{{name}}", opts.name);
    }

    return opts?.defaultValue ?? key;
  }) as unknown as TFunction;

describe("formatResourceProfileName", () => {
  it("localizes legacy V220Migrator profile names in Chinese", () => {
    const t = makeT("来自 {{name}} 的配置");

    expect(formatResourceProfileName("Profile from AV", t)).toBe("来自 AV 的配置");
    expect(formatResourceProfileName("Profile from Live Action Image", t)).toBe(
      "来自 Live Action Image 的配置",
    );
  });

  it("keeps English format for legacy profile names in English", () => {
    const t = makeT("Profile from {{name}}");

    expect(formatResourceProfileName("Profile from Movie", t)).toBe("Profile from Movie");
  });

  it("leaves custom user profile names untouched", () => {
    const t = makeT("来自 {{name}} 的配置");

    expect(formatResourceProfileName("临时图片资源", t)).toBe("临时图片资源");
    expect(formatResourceProfileName("4K HDR 增强", t)).toBe("4K HDR 增强");
    expect(formatResourceProfileName("", t)).toBe("");
    expect(formatResourceProfileName(undefined, t)).toBe("");
  });
});
