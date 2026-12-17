import { useBakaUI } from "@/components/bakaui-next";

export function useStoryHref() {
  const { theme, density, locale } = useBakaUI();
  const globals = `bkTheme:${theme};bkDensity:${density};bkLocale:${locale}`;

  return (id: string) => `./?path=/story/${encodeURIComponent(id)}&globals=${globals}`;
}
