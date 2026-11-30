import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as ReactI18next from "react-i18next";

import EpisodeGuideEvidence from "../EpisodeGuideEvidence";
import type { NamingPlan } from "../NamingReview";
import i18n from "@/i18n";
import { ClientMode } from "@/sdk/constants";
import { useRemoteAccessStore } from "@/stores/remoteAccess";

vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof ReactI18next>()),
  useTranslation: () => ({ t: i18n.getFixedT("zh-CN"), i18n }),
}));

const guide: NonNullable<NamingPlan["items"][number]["episodeGuide"]> = {
  seriesTitle: "僕の心のヤバイやつ",
  season: 2,
  firstAbsoluteNumber: 13,
  lastAbsoluteNumber: 25,
  episodes: [3, 1, 4].map((number) => ({
    source: `Pack/S01E${number + 12}.mkv`,
    number,
    absoluteNumber: number + 12,
    numbering: "releaseAbsolute",
    evidenceUrl:
      number === 1
        ? "https://bokuyaba-anime.com/news/detail/?id=1113589"
        : "https://bokuyaba-anime.com/story/",
  })),
};

const initialClientMode = useRemoteAccessStore.getState().clientMode;
beforeEach(() => useRemoteAccessStore.setState({ clientMode: ClientMode.RemoteBrowser }));
afterEach(() => {
  cleanup();
  useRemoteAccessStore.setState({ clientMode: initialClientMode });
});

it("distinguishes the scanned episodes from the season boundary and links each file to official evidence", async () => {
  const edit = vi.fn();
  render(<EpisodeGuideEvidence guide={guide} disabled={false} onEdit={edit} />);
  expect(screen.getByText("本组含季内第 1, 3–4 集")).toBeVisible();
  expect(screen.getByText("对应总第 13, 15–16 集")).toBeVisible();
  expect(screen.getByText(/官方分集表目前将总第 13–25 集/)).toBeVisible();
  expect(screen.getByRole("link", { name: "查看官方分集依据" })).toHaveAttribute(
    "href",
    guide.episodes[1].evidenceUrl,
  );
  fireEvent.click(screen.getByRole("button", { name: /逐集核对来源/ }));
  expect(await screen.findByText("Pack/S01E13.mkv")).toBeInTheDocument();
  expect(screen.getByText("S02E01")).toBeInTheDocument();
  expect(screen.getByText("总第 13 集")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "查看 S02E03 的官方依据" })).toHaveAttribute(
    "href",
    "https://bokuyaba-anime.com/story/",
  );
  fireEvent.click(screen.getByRole("button", { name: "调整这组的文件归属" }));
  expect(edit).toHaveBeenCalledOnce();
});

it("leaves unknown absolute numbers and season boundaries unstated", () => {
  const episode = {
    ...guide.episodes[0],
    absoluteNumber: undefined,
    evidenceUrl: "javascript:void(0)",
    numbering: "season",
  };
  render(
    <EpisodeGuideEvidence
      guide={{
        ...guide,
        firstAbsoluteNumber: undefined,
        lastAbsoluteNumber: undefined,
        episodes: [episode],
      }}
      disabled={false}
    />,
  );
  expect(screen.getByText("本组含季内第 3 集")).toBeVisible();
  expect(screen.queryByText(/总第/)).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("button", { name: "调整这组的文件归属" })).toBeNull();
});
