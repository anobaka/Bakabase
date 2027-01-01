import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { siteFixture, withSiteFixtures } from "./siteFixtures";

import { BakaUIProvider } from "@/components/bakaui-next";
import {
  presentation,
  pluginForSlot,
  sourcePage,
  subscriptionLabel,
} from "@/components/PluginHost/contributions";
import { buildContributedEditor } from "@/components/PluginHost/ContributedEditor";
import { getProviderUI } from "@/components/Subscription/Providers";
import { contributedActivity } from "@/components/Workflow/Activities/pluginActivities";
import {
  downloadTaskFields,
  DownloadTaskFieldType,
} from "@/pages/downloader/components/TaskDetailModal/models";
import {
  groupEnhancers,
  PropertyGroup,
} from "@/pages/resource-profile/components/EnhancementConfigPanel/utils";
import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";
import { ThirdPartyId, ResourceSource, EnhancerId } from "@/sdk/constants";

const site = ThirdPartyId;
const { getState } = usePluginsStore;
const subscriptions = [
  "bangumi.subjectRelations",
  "dlsite.circle",
  "dlsite.purchases",
  "exhentai.search",
  "exhentai.gallery",
  "exhentai.favorites",
  "pixiv.followLatest",
  "soulplus.search",
  "vndb.developer",
  "vndb.series",
];

describe("declarative site contributions", () => {
  withSiteFixtures(
    site.Bilibili,
    site.ExHentai,
    site.Pixiv,
    site.DLsite,
    site.SoulPlus,
    site.Vndb,
    site.Bangumi,
    site.Fanbox,
    site.Fantia,
    site.Cien,
    site.Patreon,
  );
  afterEach(cleanup);

  it("derives site actions, groups and forms only from the active set", () => {
    expect(groupEnhancers(PropertyGroup.Anime)).toContain(EnhancerId.Bangumi);
    expect(groupEnhancers(PropertyGroup.VoiceWork)).toEqual([EnhancerId.DLsite]);
    for (const kind of subscriptions) {
      const editor = getProviderUI(kind)!;

      expect(editor).toBeDefined();
      expect(editor.parseTarget("{}")).toEqual(editor.defaultTarget());
      expect(getProviderUI(kind)).toBe(editor);
    }
    expect(subscriptionLabel("exhentai.search", "zh-CN")).toBe("搜索 / Watched 列表");

    const old = getState().descriptors;

    getState().setDescriptors([]);
    for (const kind of subscriptions) expect(getProviderUI(kind)).toBeUndefined();
    expect(groupEnhancers(PropertyGroup.Anime)).not.toContain(EnhancerId.Bangumi);
    expect(groupEnhancers(PropertyGroup.VoiceWork)).toEqual([]);
    expect(contributedActivity("action.downloader.exhentai.enqueue")).toBeUndefined();
    expect(pluginForSlot(ProviderSlotKind.ResourceSource, ResourceSource.DLsite)).toBeUndefined();
    getState().setDescriptors(old);
    expect(getProviderUI("exhentai.search")).toBeDefined();
  });

  it("handles subscription lists and numeric limits without losing old fields", () => {
    const editor = getProviderUI("soulplus.search")!;
    const target = editor.parseTarget(
      '{"url":"https://board.example","futureValue":12,"keywords":["one"]}',
    );

    expect(editor.isValid(target)).toBe(true);
    expect(editor.isValid({ ...target, maxPages: 21 })).toBe(false);
    expect(editor.isValid({ ...target, url: "javascript:alert(0)" })).toBe(false);
    expect(
      JSON.parse(editor.serializeTarget!({ ...target, keywords: "one， two, , three" })),
    ).toEqual({
      ...target,
      keywords: ["one", "two", "three"],
    });

    const step = contributedActivity("action.downloader.exhentai.enqueue")!;

    expect(step.isValid({ intervalMs: 999 })).toBe(false);
    expect(step.defaultConfig()).toEqual({ intervalMs: 1000, autoRetry: true });
  });

  it("renders a package form as controlled input, not private plugin options", () => {
    const editor = getProviderUI("bangumi.subjectRelations")!;
    const value = editor.defaultTarget();
    let current = value;

    expect(editor.isValid(value)).toBe(false);
    render(
      <BakaUIProvider locale="en" theme="dark">
        <editor.Form
          value={value}
          onChange={(next) => {
            current = next;
          }}
        />
      </BakaUIProvider>,
    );
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1234" } });
    expect(editor.isValid(current)).toBe(true);
    expect(current).toMatchObject({ subject: "1234", includeSelf: true, relations: [] });
    expect(screen.queryByText("plugins.schemaForm.save")).toBeNull();
  });

  it("maps nineteen download tasks without putting site rules into the host", () => {
    const plugins = getState().descriptors;
    const total = plugins.reduce(
      (sum, p) => sum + Object.keys(presentation(p).tasks ?? {}).length,
      0,
    );

    expect(total).toBe(19);
    const fields = downloadTaskFields(site.Bilibili, 1, plugins);

    expect(fields.map((field) => field.type)).toContain(DownloadTaskFieldType.Favorites);
    const following = downloadTaskFields(site.Fanbox, 2, plugins);

    expect(following.map((field) => field.type)).not.toContain(DownloadTaskFieldType.Keys);
    const watch = downloadTaskFields(site.ExHentai, 2, plugins);

    expect(watch[0]).toMatchObject({
      type: DownloadTaskFieldType.Key,
      defaultValue: "https://exhentai.org/watched",
    });
    expect(watch.map((field) => field.type)).toContain(DownloadTaskFieldType.DownloadMode);
    expect(downloadTaskFields(site.ExHentai, 2, []).map((field) => field.type)).not.toContain(
      DownloadTaskFieldType.DownloadMode,
    );
  });

  it("rejects malformed metadata and unsafe source targets", () => {
    const plugin = siteFixture(site.DLsite);

    for (const sourceUrl of [
      "file:///{key}",
      "javascript:{key}",
      "https://user:secret@example.org/{key}",
    ]) {
      expect(sourcePage({ ...plugin, ui: { ...plugin.ui, sourceUrl } }, "RJ123")).toBeUndefined();
    }
    expect(presentation({ ...plugin, ui: { version: 1, tasks: { 1: { label: {} } } } })).toEqual(
      {},
    );
    expect(
      buildContributedEditor(plugin, {
        fields: [{ kind: 1, key: "__proto__", label: "Broken", required: true }],
      }),
    ).toBeUndefined();
  });
});
