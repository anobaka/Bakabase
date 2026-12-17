"use client";

import mark from "@/assets/brand/stack.svg";
import wordmarkDark from "@/assets/brand/wordmark.svg";
import wordmarkLight from "@/assets/brand/wordmark-light.svg";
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
