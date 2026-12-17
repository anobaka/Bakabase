import type { Movie, Filters } from "./catalog";

import { useState, useRef } from "react";
import {
  LuArrowLeft,
  LuArrowDownWideNarrow,
  LuCheck,
  LuFilter,
  LuHeart,
  LuLayoutGrid,
  LuPause,
  LuPlay,
  LuStar,
} from "react-icons/lu";

import {
  artwork,
  catalog,
  initialFavorites,
  clean,
  copy,
  filterGroups,
  genres,
  match,
} from "./catalog";

import { Button, Chip, Progress, useBakaUI } from "@/components/bakaui-next";
import { FilterPanel, ResourceCard } from "@/components/bakaui-next/media";

import "./screens.css";

// The sample assets are two six-poster sheets, each with three columns and two rows.
export function Cover({ id }: { id: number }) {
  const src = artwork(id < 6 ? "first.png" : "second.png");

  return (
    <span
      aria-hidden
      className="bk-media-sample-cover"
      style={{
        backgroundImage: `url("${src}")`,
        backgroundPosition: `${(id % 3) * 50}% ${id % 6 < 3 ? 0 : 100}%`,
      }}
    />
  );
}

export function TitleCard({
  movie,
  liked,
  onOpen,
  onLike,
}: {
  movie: Movie;
  liked: boolean;
  onOpen: () => void;
  onLike: (next: boolean) => void;
}) {
  const { locale } = useBakaUI();

  return (
    <ResourceCard
      artwork={<Cover id={movie.id} />}
      description={[movie.year, genres[locale][movie.genre], movie.quality].join(" · ")}
      favorite={liked}
      progress={movie.status === "watching" ? movie.progress : undefined}
      rating={movie.rating}
      title={movie.title}
      onFavoriteChange={onLike}
      onOpen={onOpen}
    />
  );
}

const description = {
  cn: [
    "在海雾常年不散的北岸半岛，一座由废弃灯塔改建的气象站记录着迁徙鲸群与季风的秘密。年轻的观测员在整理旧日志时，发现了十年前未曾发出的晴空预报。",
    "整座城市停电的那个晚上，街边电话亭却响了起来。送信员循着断断续续的音乐，开始寻找一段遗失的记忆。",
    "背包客遇见了藏在古树里的森林守望者。他们要赶在第一场雪落下之前，把一颗种子带回山顶。",
    "太阳再也没有落下的那一年，浪人带着一把断刀踏上寻找月亮的旅程。",
    "车站时钟倒转的那一分钟，一辆银色列车停在了废弃月台。它只在夜里行驶，终点是群星之间的一座小城。",
    "车站旁的樱花树下埋着一只铁盒。久别重逢的三个人终于在约定的日子里打开了它。",
    "开往渔港的电车每到夏天就会多停一站。摄影师在那一站，遇见了童年照片里的街景。",
    "最后一座空间电梯沉入云海。实习机械师从报废的装甲里，收到一条指向地球的信号。",
    "阁楼上的灯在凌晨三点亮起。一只黑猫负责替钟表匠找回那些停在梦里的时间。",
    "夜祭散场后，白狐面具落在了无人的神社外。循着狐火走过山路，她将重新遇见遗忘的故乡。",
    "一封从海底寄来的信，带着潮汐与星光抵达岸边。沉睡的水母正在等待回信。",
    "信号灯亮起，车手必须赶在日落前将一枚特殊的芯片送到城市的另一端。",
  ],
  en: [
    "On a fogbound peninsula, a weather station in a converted lighthouse tracks migrating whales and monsoons. In an old logbook, a young observer finds a forecast for clear skies that was never sent.",
    "The night the city went dark, a pay phone rang. Following a fragment of music, a courier sets out to find a lost memory.",
    "A traveler meets a guardian hidden in an ancient tree. Together they must take a seed to the summit before the first snow.",
    "In a year when the sun never sets, a wanderer takes a broken sword on a quest to find the moon.",
    "As the station clock ticks backwards, a silver train arrives at an abandoned platform. Its destination is a town among the stars.",
    "Three old friends reunite to open the tin they buried beneath the cherry tree by the station.",
    "Every summer, the tram to the fishing port makes one extra stop. There a photographer recognizes a street from a childhood photo.",
    "As the last space elevator sinks below the clouds, an apprentice mechanic finds a signal pointing back to Earth.",
    "An attic lamp lights up at three each morning. A black cat helps a clockmaker retrieve the hours left behind in dreams.",
    "A fox mask lies outside a deserted shrine as the festival ends. Following the lights into the hills, a woman rediscovers her forgotten hometown.",
    "A letter from the ocean floor washes ashore with the starlight. The sleeping jellyfish are waiting for an answer.",
    "The lights change. A driver must get a mysterious chip across the city before sundown.",
  ],
};

export function Details({
  movie,
  liked,
  onLike,
  onBack,
}: {
  movie: Movie;
  liked: boolean;
  onLike: () => void;
  onBack: () => void;
}) {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const [playing, setPlaying] = useState(false);
  const [wide, setWide] = useState(false);
  const values = [
    [t.genre, genres[locale][movie.genre]],
    [t.director, movie.creator],
    [t.status, t[movie.status]],
    [t.year, movie.year],
    [t.quality, movie.quality],
    [t.time, `${movie.duration} ${t.minutes}`],
  ] as const;

  return (
    <section className="bk-media-detail">
      <div className="bk-media-detail-bar">
        <Button intent="ghost" size="sm" onPress={onBack}>
          <LuArrowLeft />
          {t.back}
        </Button>
        <span>
          {t.library} / {movie.title}
        </span>
      </div>
      <div className="bk-media-hero">
        {movie.id === 0 ? <img alt="" src={artwork("whale.png")} /> : <Cover id={movie.id} />}
        <div className="bk-media-info">
          <div className="bk-media-eyebrow">
            {t.library}　/　{movie.quality}
          </div>
          <h1>{movie.title}</h1>
          <div className="bk-media-score">
            <LuStar aria-hidden fill="currentColor" />
            {movie.rating}
            <span>
              {movie.year}　·　{genres[locale][movie.genre]}　·　{movie.duration} {t.minutes}
            </span>
          </div>
          <p>{description[locale][movie.id]}</p>
          <div className="bk-media-actions">
            <Button intent="primary" onPress={() => setPlaying(!playing)}>
              {playing ? <LuPause /> : <LuPlay />}
              {playing ? t.pause : movie.status === "watching" ? t.resume : t.play}
            </Button>
            <Button aria-pressed={liked} intent="secondary" onPress={onLike}>
              <LuHeart fill={liked ? "currentColor" : "none"} />
              {liked ? t.remove : t.add}
            </Button>
          </div>
          {playing && (
            <div className="bk-media-playback" role="status">
              <Progress aria-label={t.position} value={movie.progress || 1} />
              {t.demo}
            </div>
          )}
        </div>
      </div>
      <div className="bk-media-summary">
        <div>
          <div className="bk-media-prop-title">
            <h2>{t.tags}</h2>
            <Button aria-pressed={wide} intent="ghost" size="sm" onPress={() => setWide(!wide)}>
              <LuLayoutGrid />
              {t.layout}
            </Button>
          </div>
          <dl className="bk-media-fields" data-wide={wide}>
            {values.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="bk-media-collections">
          <section>
            <h3>{t.media}</h3>
            <Chip tone="success">{t.library}</Chip>{" "}
            {movie.quality === "4K" && <Chip tone="violet">{t.hq}</Chip>}
          </section>
          <section>
            <h3>{t.collection}</h3>
            <Chip tone="accent">
              {movie.year} {t.watchlist}
            </Chip>
          </section>
        </div>
      </div>
    </section>
  );
}

const tabKeys = ["library", "hq", "favorites"] as const;

export function Titles({
  id,
  onChange: setId,
}: {
  id: number | null;
  onChange: (id: number | null) => void;
}) {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const [filters, setFilters] = useState<Filters>(clean);
  const [likes, setLikes] = useState(new Set(initialFavorites));
  const [tab, setTab] = useState<(typeof tabKeys)[number]>("library");
  const [sort, setSort] = useState(false);
  const [showFilters, setShow] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const all = catalog(locale);
  const items = all.filter((m) =>
    tab === "hq" ? m.quality === "4K" : tab === "favorites" ? likes.has(m.id) : true,
  );
  const visible = items.filter((m) => match(m, filters));

  if (sort) visible.sort((a, b) => b.rating - a.rating);
  function toggle(i: number) {
    const next = new Set(likes);

    if (next.has(i)) next.delete(i);
    else next.add(i);
    setLikes(next);
  }
  if (id !== null)
    return (
      <Details
        liked={likes.has(id)}
        movie={all[id]}
        onBack={() => setId(null)}
        onLike={() => toggle(id)}
      />
    );

  return (
    <div className="bk-media-browser" data-filter={showFilters}>
      <div aria-label={t.media} className="bk-media-tabs" role="group">
        {tabKeys.map((key, i) => (
          <Button
            key={key}
            aria-pressed={tab === key}
            intent="ghost"
            onPress={() => {
              setTab(key);
              setFilters(clean);
            }}
          >
            <i data-tone={i} />
            {t[key]}
          </Button>
        ))}
      </div>
      <div className="bk-media-filter-wrap">
        <FilterPanel
          {...filters}
          groups={filterGroups(items, locale)}
          onApply={() => {
            setShow(false);
            heading.current?.focus();
          }}
          onChange={(query, selected) => setFilters({ query, selected })}
        />
      </div>
      <section className="bk-media-library">
        <div className="bk-media-list-head">
          <h1 ref={heading} tabIndex={-1}>
            {t[tab]}
          </h1>
          <Chip>{visible.length}</Chip>
          <div className="bk-media-mobile-filter">
            <Button
              iconOnly
              aria-label={t.filters}
              aria-pressed={showFilters}
              intent="secondary"
              onPress={() => setShow(!showFilters)}
            >
              <LuFilter />
            </Button>
          </div>
          <Button
            aria-pressed={sort}
            intent="secondary"
            size="sm"
            title={t.byRating}
            onPress={() => setSort(!sort)}
          >
            {sort ? <LuCheck /> : <LuArrowDownWideNarrow />}
            {sort ? t.sort : t.defaultSort}
          </Button>
        </div>
        {visible.length ? (
          <div className="bk-media-grid">
            {visible.map((movie) => (
              <TitleCard
                key={movie.id}
                liked={likes.has(movie.id)}
                movie={movie}
                onLike={() => toggle(movie.id)}
                onOpen={() => setId(movie.id)}
              />
            ))}
          </div>
        ) : (
          <div className="bk-media-empty">
            <p>{t.empty}</p>
            <Button intent="secondary" onPress={() => setFilters(clean)}>
              {t.clear}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
