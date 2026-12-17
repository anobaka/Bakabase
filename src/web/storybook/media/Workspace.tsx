import { useState } from "react";

import { artwork } from "./catalog";
import { Ingest } from "./Ingest";
import { Titles } from "./Titles";

import { Button, useBakaUI } from "@/components/bakaui-next";
import "./screens.css";

const items = [
  ["library", "resource", "资源", "Resources"],
  ["marks", "media", "收录与归类", "Add & organize"],
  ["detail", "collection", "作品详情", "Title details"],
] as const;

type Page = (typeof items)[number][0];

export function Workspace({ initial }: { initial: Page }) {
  const [page, setPage] = useState(initial);
  const [movie, setMovie] = useState(0);
  const { locale, theme } = useBakaUI();
  const dark = theme === "dark";

  return (
    <div className="bk-media-studio">
      <div className="bk-media-workspace">
        <nav
          aria-label={locale === "cn" ? "媒体库示例" : "Library examples"}
          className="bk-media-rail"
        >
          <img
            alt="Bakabase"
            className="bk-media-brand"
            src={dark ? "./brand/wordmark.svg" : "./brand/wordmark-light.svg"}
          />
          <img alt="Bakabase" className="bk-media-tiny-brand" src="./brand/stack.svg" />
          {items.map(([key, icon, cn, en]) => (
            <Button
              key={key}
              aria-pressed={page === key}
              intent="ghost"
              title={locale === "cn" ? cn : en}
              onPress={() => setPage(key)}
            >
              <img alt="" height={22} src={artwork(`pixel/${icon}.svg`)} width={22} />
              {locale === "cn" ? cn : en}
            </Button>
          ))}
          <img alt="" className="bk-media-shop" src={artwork(dark ? "night.png" : "day.png")} />
        </nav>
        {page === "marks" ? (
          <Ingest />
        ) : (
          <Titles
            id={page === "library" ? null : movie}
            onChange={(id) => {
              if (id !== null) setMovie(id);
              setPage(id === null ? "library" : "detail");
            }}
          />
        )}
      </div>
    </div>
  );
}
