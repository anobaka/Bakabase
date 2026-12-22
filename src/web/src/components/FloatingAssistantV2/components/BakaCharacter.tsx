import type {
  BakaState,
  ClickPose,
  DockedEdge,
  HoverPose,
  IdlePose,
  PeekPose,
  TaskActivity,
} from "../types";

import React from "react";

import { BAKA_SIZE } from "../constants";

interface Props {
  state: BakaState;
  idlePose: IdlePose;
  hoverPose: HoverPose;
  clickPose: ClickPose;
  peekPose: PeekPose;
  dockedEdge: DockedEdge;
  taskActivity?: TaskActivity;
}

type Pose = IdlePose | HoverPose | ClickPose | PeekPose | TaskActivity | "dragging" | "chatting";

function poseFor({ state, idlePose, hoverPose, clickPose, peekPose, taskActivity }: Props): Pose {
  // Running tasks take precedence over autonomous gestures, but never over user input.
  switch (state) {
    case "docked":
    case "peeking":
    case "floating-idle":
      if (taskActivity && taskActivity !== "idle") return taskActivity;
      if (state === "peeking") return peekPose;

      return state === "docked" ? "idle" : idlePose;
    case "hovered":
      return hoverPose;
    case "clicked":
      return clickPose;
    case "waving-bye":
      return "wave";
    default:
      return state;
  }
}

// Two CSS pixels per cell. Keep the palette fixed on both themes, like the navigation artwork.
const lime = "var(--bk-lime, #baf600)";
const violet = "var(--bk-glow, #a84cf7)";
const turns: Record<DockedEdge, number> = { left: 90, right: -90, top: 180, bottom: 0 };

const foot = (
  <>
    <path d="M6 20h5v1h1v3h-1v1H6v-1H5v-3h1Z" />
    <path d="M7 21h3v1h1v1h-1v1H7v-1H6v-1h1Z" fill="#702ac0" />
    <path d="M7 21h4v1h-1v1H6v-1h1Z" fill={violet} />
    <path d="M7 22h2v1H7Z" fill="#d296ff" />
  </>
);

const handheld = (
  <>
    {foot}
    <g transform="translate(26 0) scale(-1 1)">{foot}</g>
    {/* Cartridge */}
    <path d="M7 0h10v1h1v4H6V1h1Z" />
    <path d="M7 1h10v4H7Z" fill="#702ac0" />
    <path d="M7 1h9v3H7Z" fill={violet} />
    <path d="M9 1h6v2H9Z" fill="#f1d9ff" />
    <path d="M10 2h3v1h-3Z" fill="#ff67af" />
    {/* Shell and screen */}
    <path d="M5 3h16v1h1v1h1v16h-1v1h-1v1H5v-1H4v-1H3V5h1V4h1Z" />
    <path d="M6 4h14v1h1v1h1v14h-1v1h-1v1H6v-1H5v-1H4V6h1V5h1Z" fill="#57951c" />
    <path d="M6 4h14v1h1v1h1v13h-1v1h-1v1H6v-1H5v-1H4V6h1V5h1Z" fill="#8fcd18" />
    <path d="M6 4h13v1h1v1h1v12h-1v1h-1v1H6v-1H5v-1H4V6h1V5h1Z" fill={lime} />
    <path d="M6 4h14v1H6ZM5 5h2v1H5ZM4 6h1v13H4Zm2 13h4v1H6Z" fill="#f1ffad" />
    <path d="M6 4h5v1H6ZM5 5h1v1H5Z" fill="white" />
    <path d="M6 5h14v1h1v9h-1v1H6v-1H5V6h1Z" />
    <path d="M7 6h12v1h1v7h-1v1H7v-1H6V7h1Z" fill="#272046" />
    <path d="M7 6h4v1H9v1H8v1H7v1H6V7h1Zm11 8h1v1h-1Zm1-1h1v1h-1Z" fill="#3e3568" />
    <path d="M7 6h2v1H7ZM6 7h1v1H6Z" fill="#7864ad" />
    {/* D-pad and buttons */}
    <path d="M7 17h3v1h1v3h-1v1H7v-1H6v-3h1Zm7 1h1v1h1v1h-1v1h-1v-1h-1v-1h1Zm4-1h1v1h1v1h-1v1h-1v-1h-1v-1h1Z" />
    <path d="M7 19h3v1H7Z" fill={violet} />
    <path d="M8 18h1v1H8Z" fill="#f1d9ff" />
    <path d="M8 20h1v1H8Z" fill="#702ac0" />
    <path d="M14 19h1v1h-1Z" fill="#d296ff" />
    <path d="M18 18h1v1h-1Z" fill="#ff67af" />
  </>
);

const hand = (
  <>
    <path d="M1 0h3v1h1v3H4v1H1V4H0V1h1Z" />
    <path d="M1 1h3v3H1Z" fill="#b9a3ee" />
    <path d="M1 1h3v2H1Z" fill="#e5ddff" />
    <path d="M1 1h2v1H1Z" fill="white" />
  </>
);

const raisedHand = (
  <>
    {hand}
    <path d="M2 4h3v2H2Z" />
    <path d="M3 4h1v1H3Z" fill="#b9a3ee" />
  </>
);

function Hands({ pose }: { pose: Pose }) {
  if (pose === "working") {
    return (
      <g className="baka-typing">
        <g transform="translate(4 17)">
          <g>{hand}</g>
        </g>
        <g transform="translate(17 17)">
          <g>{hand}</g>
        </g>
      </g>
    );
  }
  const lifted = pose === "dragging";
  const waving = pose === "wave" || pose === "smile";

  return (
    <>
      <g transform={lifted ? "translate(0 7)" : "translate(1 16)"}>{lifted ? raisedHand : hand}</g>
      <g transform="translate(26 0) scale(-1 1)">
        <g transform={lifted ? "translate(0 7)" : waving ? "translate(0 8)" : "translate(1 16)"}>
          <g className={waving ? "baka-wave" : undefined}>{lifted || waving ? raisedHand : hand}</g>
        </g>
      </g>
    </>
  );
}

// The edge drawing has ten visible rows. Place the eyes and mouth independently
// so the progress lights still fit between the two hands.
function Face({ pose, docked }: { pose: Pose; docked: boolean }) {
  const working = pose === "working";
  const sleepy = pose === "yawn";
  const wave = pose === "wave" || pose === "smile" || pose === "peek-wave";
  const wink = pose === "completed" || pose === "curious";
  const alert = working || pose === "notice" || pose === "chatting";
  let eyes = <path d="M8 9h3v1h-1v1H8Zm7 0h3v1h-1v1h-2Z" />;
  let mouth = <path d="M12 12h2v1h-2Z" />;

  if (alert) eyes = <path d="M8 8h2v3H8Zm8 0h2v3h-2Z" />;
  if (sleepy) eyes = <path d="M8 10h3v1H8Zm7 0h3v1h-3Z" />;
  if (wave || wink) {
    eyes = <path d={wave ? "M8 8h2v3H8Zm7 1h3v1h-3Z" : "M8 9h3v1H8Zm8-1h2v3h-2Z"} />;
    mouth = <path d="M11 12h3v-1h1v1h-1v1h-3Z" />;
  }
  if (pose === "dragging") {
    eyes = (
      <path
        d="M8 7h2v1h1v2h-1v1H8v-1H7V8h1ZM8 8h2v2H8ZM16 7h2v1h1v2h-1v1h-2v-1h-1V8h1ZM16 8h2v2h-2Z"
        fillRule="evenodd"
      />
    );
  }
  if (pose === "heart") {
    eyes = <path d="M7 8h1v1h1V8h1v2H9v1H8v-1H7Zm9 0h1v1h1V8h1v2h-1v1h-1v-1h-1Z" fill="#ff67af" />;
  }
  if (working) {
    mouth = (
      <g className="baka-lights" fill={lime}>
        <path d="M9 13h2v1H9Z" />
        <path d="M12 13h2v1h-2Z" />
        <path d="M15 13h2v1h-2Z" />
      </g>
    );
  } else if (pose === "chatting") {
    mouth = <path className="baka-speech" d="M11 12h4v1h-4Zm1 1h2v1h-2Z" />;
  }

  return (
    <g className="baka-face" fill={sleepy ? "#9486cd" : "#74ffe7"}>
      <g transform={docked ? "translate(0 -4)" : undefined}>
        <g className="baka-eyes">{eyes}</g>
      </g>
      <g transform={docked ? "translate(0 -5)" : undefined}>{mouth}</g>
    </g>
  );
}

const edgeShell = (
  <>
    <path d="M5 0h16v1h1v1h1v8H3V2h1V1h1Z" />
    <path d="M5 1h16v1h1v8H4V2h1Z" fill={lime} />
    <path d="M6 1h7v1H6Z" fill="#f1ffad" />
    <path d="M6 2h14v1h1v7H5V3h1Z" />
    <path d="M7 3h12v1h1v6H6V4h1Z" fill="#272046" />
    <path d="M7 3h3v1H8v1H6V4h1Z" fill="#3e3568" />
    <path d="M2 4h2v1h1v4H4v1H2V9H1V5h1Zm20 0h2v1h1v4h-1v1h-2V9h-1V5h1Z" />
    <path d="M2 5h2v4H2Zm20 0h2v4h-2Z" fill="#702ac0" />
    <path d="M2 5h1v3H2Zm21 0h1v3h-1Z" fill="#d296ff" />
  </>
);

function BakaCharacter(props: Props) {
  const pose = poseFor(props);
  const docked = props.state === "docked" || props.state === "peeking";

  return (
    <svg
      aria-hidden="true"
      className="baka-character"
      data-pose={pose}
      fill="#171029"
      height={BAKA_SIZE}
      shapeRendering="crispEdges"
      viewBox="0 0 26 26"
      width={BAKA_SIZE}
    >
      {docked ? (
        <g transform={`rotate(${turns[props.dockedEdge]} 13 13)`}>
          {edgeShell}
          <Face docked pose={pose} />
          <g transform="translate(3 7)">{hand}</g>
          <g transform="translate(23 7) scale(-1 1)">
            <g className={pose === "peek-wave" ? "baka-wave" : undefined}>{hand}</g>
          </g>
        </g>
      ) : (
        <>
          {handheld}
          <Face docked={false} pose={pose} />
          <Hands pose={pose} />
        </>
      )}
    </svg>
  );
}

export default React.memo(BakaCharacter);
