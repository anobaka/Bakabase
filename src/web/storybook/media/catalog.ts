import type { FilterGroup, FilterPanelProps } from "@/components/bakaui-next/media";

export const artwork = (file: string) => new URL("art/" + file, document.baseURI).href;

export const movies = [
  ["蓝鲸气象站", "Blue Whale Station", 2025, "fantasy", "4K", 4.8, 118, 36],
  ["霓虹信使", "Neon Courier", 2024, "sciFi", "4K", 4.6, 107, 65],
  ["森之守望者", "Keepers of the Forest", 2023, "adventure", "4K", 4.7, 102, 100],
  ["赤日行", "Crimson Sun", 2025, "action", "1080p", 4.5, 121, 0],
  ["银河末班车", "Midnight Express", 2024, "fantasy", "4K", 4.9, 114, 100],
  ["花开那一天", "Blossom Day", 2022, "slice", "1080p", 4.5, 94, 100],
  ["海边电车", "The Coastal Tram", 2024, "slice", "1080p", 4.6, 99, 0],
  ["钢铁回响", "Echoes of Steel", 2025, "sciFi", "4K", 4.4, 126, 100],
  ["猫与钟表匠", "The Cat and the Clockmaker", 2023, "fantasy", "4K", 4.8, 90, 18],
  ["狐火夜话", "Tales of Foxfire", 2025, "adventure", "1080p", 4.7, 112, 100],
  ["深海来信", "Letters from the Sea", 2024, "fantasy", "4K", 4.9, 116, 78],
  ["极昼追速", "Race to the Sun", 2023, "action", "1080p", 4.6, 103, 100],
] as const;

export type Locale = "cn" | "en";
export type Genre = (typeof movies)[number][3];
export type Movie = {
  id: number;
  title: string;
  year: number;
  genre: Genre;
  quality: string;
  rating: number;
  duration: number;
  progress: number;
  creator: string;
  status: "complete" | "watching" | "unseen";
};
export const genres = {
  cn: { fantasy: "奇幻", sciFi: "科幻", adventure: "冒险", action: "动作", slice: "日常" },
  en: {
    fantasy: "Fantasy",
    sciFi: "Sci-fi",
    adventure: "Adventure",
    action: "Action",
    slice: "Slice of life",
  },
};
export const copy = {
  cn: {
    library: "动画电影",
    hq: "4K 典藏",
    favorites: "个人收藏",
    genre: "题材风格",
    quality: "画质规格",
    year: "发行年份",
    status: "观影状态",
    complete: "已看",
    watching: "观看中",
    unseen: "待看",
    empty: "没有符合条件的作品",
    clear: "清空筛选",
    sort: "评分优先",
    defaultSort: "默认排序",
    byRating: "按评分排序",
    back: "返回资源",
    show: "查看详情",
    minutes: "分钟",
    director: "导演",
    tags: "自定义属性",
    media: "媒体库",
    collection: "所属集合",
    play: "播放",
    resume: "继续播放",
    pause: "暂停演示",
    position: "演示进度",
    add: "收藏",
    remove: "取消收藏",
    time: "片长",
    missing: "暂无封面",
    watchlist: "年度片单",
    demo: "仅模拟本地播放进度",
    filters: "筛选资源",
    layout: "布局",
  },
  en: {
    library: "Animated films",
    hq: "4K picks",
    favorites: "Favorites",
    genre: "Genre",
    quality: "Quality",
    year: "Year",
    status: "Viewing status",
    complete: "Watched",
    watching: "In progress",
    unseen: "Unwatched",
    empty: "No titles match these filters",
    clear: "Clear filters",
    sort: "Top rated",
    defaultSort: "Default order",
    byRating: "Sort by rating",
    back: "Back to library",
    show: "View details",
    minutes: "min",
    director: "Director",
    tags: "Custom fields",
    media: "Library",
    collection: "Collection",
    play: "Play",
    resume: "Resume",
    pause: "Pause demo",
    position: "Demo progress",
    add: "Favorite",
    remove: "Remove favorite",
    time: "Runtime",
    missing: "Missing cover",
    watchlist: "Watchlist",
    demo: "Simulates local playback only",
    filters: "Filter resources",
    layout: "Layout",
  },
};
export const initialFavorites = [0, 2, 4, 8, 10];
export function catalog(locale: Locale): Movie[] {
  const authors =
    locale === "cn"
      ? ["白石遥", "宫川凛", "南川实", "风间诚"]
      : ["Haru Shiraishi", "Rin Miyagawa", "Minoru Minamikawa", "Makoto Kazama"];

  return movies.map(([cn, en, year, genre, quality, rating, duration, progress], id) => ({
    id,
    title: locale === "cn" ? cn : en,
    year,
    genre,
    quality,
    rating,
    duration,
    progress,
    creator: authors[id % authors.length],
    status: progress === 100 ? "complete" : progress ? "watching" : "unseen",
  }));
}

export function filterGroups(items: Movie[], locale: Locale): FilterGroup[] {
  const labels = copy[locale];
  const group = (
    id: "genre" | "quality" | "status" | "year",
    choices: [string, string][],
  ): FilterGroup => ({
    id,
    label: labels[id],
    options: choices.map(([value, label]) => ({
      value,
      label,
      count: items.filter((m) => String(m[id]) === value).length,
    })),
  });

  return [
    group("quality", [
      ["4K", "4K"],
      ["1080p", "1080p"],
    ]),
    group(
      "status",
      (["unseen", "watching", "complete"] as const).map((k) => [k, labels[k]]),
    ),
    group("genre", Object.entries(genres[locale])),
    group(
      "year",
      ["2025", "2024", "2023", "2022"].map((year) => [year, year]),
    ),
  ];
}

export interface Filters {
  query: string;
  selected: FilterPanelProps["selected"];
}
export const clean: Filters = { query: "", selected: {} };

export function match(m: Movie, { query, selected }: Filters) {
  const q = query.trim().toLowerCase();
  const groupKeys = ["genre", "quality", "status", "year"] as const;

  return (
    (m.title.toLowerCase().includes(q) || m.creator.toLowerCase().includes(q)) &&
    groupKeys.every((key) => !selected[key]?.length || selected[key].includes(String(m[key])))
  );
}
