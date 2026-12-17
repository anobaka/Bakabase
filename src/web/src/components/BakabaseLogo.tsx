"use client";

import markDark from "@/assets/brand/b-dark.svg";
import markLight from "@/assets/brand/b-light.svg";
import wordmarkDark from "@/assets/brand/bakabase-dark.svg";
import wordmarkLight from "@/assets/brand/bakabase-light.svg";
import { Image } from "@/components/bakaui";

interface Props {
  isDarkMode: boolean;
  collapsed?: boolean;
  className?: string;
  alt?: string;
}

export default function BakabaseLogo({
  isDarkMode,
  collapsed,
  className,
  alt = "Bakabase",
}: Props) {
  const mark = isDarkMode ? markDark : markLight;
  const wordmark = isDarkMode ? wordmarkDark : wordmarkLight;

  return (
    <Image
      disableAnimation
      removeWrapper
      alt={alt}
      className={className}
      draggable={false}
      radius="none"
      src={collapsed ? mark : wordmark}
    />
  );
}
