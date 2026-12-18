import type { DockedEdge } from "../types";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { BAKA_SIZE } from "../constants";

import ChatView from "./ChatView";

interface Props {
  visible: boolean;
  position: { x: number; y: number };
  dockedEdge: DockedEdge;
  onClose: () => void;
}

const gap = 8;

function viewport() {
  // The software keyboard can reduce the visual viewport without resizing the layout.
  const view = window.visualViewport;

  return {
    x: view?.offsetLeft ?? 0,
    y: view?.offsetTop ?? 0,
    width: view?.width ?? window.innerWidth,
    height: view?.height ?? window.innerHeight,
  };
}

function OpenPanel({ position, dockedEdge, onClose }: Omit<Props, "visible">) {
  const { t } = useTranslation();
  const [view, setView] = useState(viewport);

  useEffect(() => {
    const update = () => setView(viewport());
    const visual = window.visualViewport;

    window.addEventListener("resize", update);
    visual?.addEventListener("resize", update);
    visual?.addEventListener("scroll", update);

    return () => {
      window.removeEventListener("resize", update);
      visual?.removeEventListener("resize", update);
      visual?.removeEventListener("scroll", update);
    };
  }, []);

  const width = Math.min(384, view.width - 2 * gap);
  const height = Math.min(480, view.height - 2 * gap);
  const x = position.x - view.x;
  const y = position.y - view.y;
  const vertical = dockedEdge === "top" || dockedEdge === "bottom";
  const after = x + BAKA_SIZE + gap;
  const before = x - width - gap;
  const left = vertical
    ? x + (BAKA_SIZE - width) / 2
    : after + width + gap <= view.width
      ? after
      : before >= gap
        ? before
        : (view.width - width) / 2;
  const top = vertical ? (dockedEdge === "top" ? y + BAKA_SIZE + gap : y - height - gap) : y - 40;

  return (
    <div
      aria-label={t("bakaChat.title")}
      className="baka-chat-panel bk-root bk-workspace bk-dialog"
      data-bk-density="standard"
      data-bk-host=""
      data-bk-theme="app"
      role="dialog"
      style={{
        position: "fixed",
        left: view.x + Math.max(gap, Math.min(left, view.width - width - gap)),
        top: view.y + Math.max(gap, Math.min(top, view.height - height - gap)),
        width,
        height,
        zIndex: 50,
      }}
    >
      <ChatView mode="popover" onClose={onClose} />
    </div>
  );
}

const ChatPanel: React.FC<Props> = ({ visible, ...props }) =>
  visible ? <OpenPanel {...props} /> : null;

export default React.memo(ChatPanel);
