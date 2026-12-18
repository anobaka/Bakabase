import type { HelpTopicId } from "./types";

// Only these editorial destinations may leave the app. No search term, resource
// path, device name or other user data is included in an external URL.
const chapters = {
  library: "/guide/walkthrough/#library",
  browse: "/guide/walkthrough/#browse",
  movies: "/best-practices/movies/",
  rules: "/best-practices/movies/#part-1",
  drive: "/best-practices/drives/#part-3",
  seasons: "/best-practices/seasons/",
  seasonTitle: "/best-practices/seasons/#part-1",
  boundary: "/best-practices/cuts/#part-2",
  footage: "/best-practices/footage/",
  workflow: "/guide/workflow/",
  rename: "/best-practices/rename/",
  playback: "/best-practices/cuts/#part-1",
  metadata: "/guide/metadata/",
  collection: "/best-practices/collection/",
  memo: "/best-practices/collection/",
  associate: "/best-practices/collection/#part-1",
  handoff: "/best-practices/collection/#part-2",
  bangumi: "/best-practices/anime/",
  steam: "/best-practices/steam/#part-3",
  anime: "/best-practices/anime/",
  devices: "/guide/walkthrough/#devices",
  nas: "/guide/nas-playback/",
};

type Entry = HelpTopicId | `${HelpTopicId}.${string}`;
type Chapter = keyof typeof chapters;

// A concept inherits the topic's reading list unless a narrower example exists.
const reading: Partial<Record<Entry, Chapter[]>> = {
  gettingStarted: ["library", "browse"],
  localResourceHelp: ["movies", "drive"],
  "localResourceHelp.library": ["library", "rules"],
  "localResourceHelp.unit": ["movies"],
  "localResourceHelp.old": ["rules"],
  "localResourceHelp.missing": ["drive"],
  pathMark: ["rules", "seasons"],
  "pathMark.mediaLibrary": ["library", "rules"],
  "pathMark.boundary": ["boundary"],
  "pathMark.regex": ["footage"],
  "pathMark.dynamicValue": ["seasonTitle", "footage"],
  workflow: ["workflow", "rename"],
  "workflow.twoPhase": ["rename"],
  resourceProfile: ["playback", "metadata"],
  unmaterializedResource: ["collection", "associate"],
  collection: ["collection"],
  collectionMemo: ["memo"],
  subscription: ["bangumi", "steam"],
  acquisition: ["handoff", "associate"],
  "acquisition.inbox": ["handoff"],
  resourceNaming: ["anime"],
  multiDevice: ["devices", "nas"],
  "multiDevice.dataSync": ["devices"],
  "multiDevice.pathMapping": ["nas"],
};

const site = (language: string) =>
  "https://www.bakabase.com" + (language?.startsWith("en") ? "/en" : "");

export const guideHomeUrl = (language: string) => site(language) + "/guide/";

export function getGuideLinks(topic: HelpTopicId, language: string, conceptId?: string) {
  const entry: Entry = conceptId ? `${topic}.${conceptId}` : topic;

  return (reading[entry] ?? reading[topic] ?? []).map((chapter) => ({
    labelKey: `helpCenter.guide.${chapter}`,
    href: site(language) + chapters[chapter],
  }));
}
