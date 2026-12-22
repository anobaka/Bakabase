import type { BakaState, BakaEvent, IdlePose } from "../types";

import { useEffect } from "react";

import {
  IDLE_POSES,
  IDLE_POSE_INTERVAL_MIN,
  IDLE_POSE_INTERVAL_MAX,
  PEEK_INTERVAL_MIN,
  PEEK_INTERVAL_MAX,
  PEEK_DURATION,
} from "../constants";

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randomIdlePose(current: IdlePose): IdlePose {
  const others = IDLE_POSES.filter((p) => p !== current);

  return others[Math.floor(Math.random() * others.length)];
}

export function useAutonomousBehavior(
  state: BakaState,
  currentIdlePose: IdlePose,
  send: (event: BakaEvent) => void,
) {
  // Each pose/state change schedules its own next transition. In particular,
  // leaving "docked" must not cancel the timer that ends a peek.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    switch (state) {
      case "floating-idle":
        timer = setTimeout(
          () => send({ type: "IDLE_POSE_CHANGE", pose: randomIdlePose(currentIdlePose) }),
          randomBetween(IDLE_POSE_INTERVAL_MIN, IDLE_POSE_INTERVAL_MAX),
        );
        break;
      case "docked":
        timer = setTimeout(
          () => send({ type: "PEEK_START" }),
          randomBetween(PEEK_INTERVAL_MIN, PEEK_INTERVAL_MAX),
        );
        break;
      case "peeking":
        timer = setTimeout(() => send({ type: "PEEK_END" }), PEEK_DURATION);
        break;
      default:
        return;
    }

    return () => clearTimeout(timer);
  }, [state, currentIdlePose, send]);
}
