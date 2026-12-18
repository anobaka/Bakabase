import { describe, expect, it } from "vitest";

import { getGuideLinks, guideHomeUrl } from "../guideLinks";
import { helpTopics } from "../topics";

import cn from "@/locales/cn/components/helpCenter.json";
import en from "@/locales/en/components/helpCenter.json";

describe("help center reading links", () => {
  it.each([
    ["zh-CN", ""],
    ["cn", ""],
    ["en-US", "/en"],
    ["en", "/en"],
  ])("opens the %s handbook and preserves the walkthrough section", (language, prefix) => {
    const base = `https://www.bakabase.com${prefix}/guide/`;

    expect(guideHomeUrl(language)).toBe(base);
    expect(getGuideLinks("gettingStarted", language)[0]?.href).toBe(base + "walkthrough/#library");
  });

  it("links to the relevant answer and never forwards unknown concept text", () => {
    expect(getGuideLinks("localResourceHelp", "cn", "missing")).toEqual([
      {
        labelKey: "helpCenter.guide.drive",
        href: "https://www.bakabase.com/best-practices/drives/#part-3",
      },
    ]);
    expect(getGuideLinks("pathMark", "en", "mediaLibrary")).toEqual(
      getGuideLinks("localResourceHelp", "en", "library"),
    );
    expect(getGuideLinks("multiDevice", "en", "?private=folder")).toEqual(
      getGuideLinks("multiDevice", "en"),
    );
    expect(getGuideLinks("notices", "cn")).toEqual([]);
  });

  it("keeps suggestions short, distinct and translated for every registered entry", () => {
    for (const { id, concepts } of helpTopics) {
      for (const concept of [undefined, ...(concepts ?? [])]) {
        const links = getGuideLinks(id, "cn", concept?.id);

        expect(links.length).toBeLessThanOrEqual(2);
        expect(new Set(links.map((link) => link.href)).size).toBe(links.length);
        for (const { labelKey } of links) {
          expect(cn).toHaveProperty([labelKey], expect.stringMatching(/\S/));
          expect(en).toHaveProperty([labelKey], expect.stringMatching(/\S/));
        }
      }
    }
  });
});
