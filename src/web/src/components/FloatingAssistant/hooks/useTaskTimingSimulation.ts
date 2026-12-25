import type { BTask } from "@/core/models/BTask";

import { useEffect, useRef, useState } from "react";
import dayjs from "dayjs";
import moment from "moment";

import { BTaskStatus } from "@/sdk/constants";

interface TimingRecord {
  baseElapsedMs?: number;
  baseRemainingMs?: number;
  lastSeenAt: number;
  lastStatus: number;
  lastRawElapsedMs?: number;
  lastRawRemainingMs?: number;
}

const isActivelyRunning = (status: number) =>
  status === BTaskStatus.Running ||
  status === BTaskStatus.Pausing ||
  status === BTaskStatus.Resuming;

const pad2 = (value: number) => String(Math.max(0, Math.floor(value))).padStart(2, "0");

/** Formats an elapsed duration cleanly, including runs longer than 24 hours. */
export function formatElapsedDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${pad2(minutes)}m ${pad2(seconds)}s`;
  }

  return `${pad2(minutes)}:${pad2(seconds)}`;
}

/** Formats remaining time with live second-by-second countdown even under one minute. */
export function formatRemainingDuration(ms: number, finishingLabel: string): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));

  if (totalSeconds === 0) {
    return finishingLabel;
  }

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `~${hours}h ${minutes}m`;
  }

  if (minutes > 0) {
    return `~${minutes}m ${pad2(seconds)}s`;
  }

  return `~${seconds}s`;
}

/** Formats a future timestamp's countdown relative to `nowMs`. */
export function formatCountdown(targetIso: string, nowMs: number, dueNowLabel: string): string {
  const targetMs = dayjs(targetIso).valueOf();

  if (Number.isNaN(targetMs)) return "";

  const diffSeconds = Math.floor((targetMs - nowMs) / 1000);

  if (diffSeconds <= 0) {
    return dueNowLabel;
  }

  const days = Math.floor(diffSeconds / 86400);
  const hours = Math.floor((diffSeconds % 86400) / 3600);
  const minutes = Math.floor((diffSeconds % 3600) / 60);
  const seconds = diffSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours}h`;
  }

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  if (minutes > 0) {
    return `${minutes}m ${pad2(seconds)}s`;
  }

  return `${seconds}s`;
}

export function formatClockWithDay(iso: string, nowMs: number, includeSeconds: boolean): string {
  const target = dayjs(iso);

  if (!target.isValid()) return includeSeconds ? "--:--:--" : "--:--";
  const sameDay = target.isSame(dayjs(nowMs), "day");
  const timeFmt = includeSeconds ? "HH:mm:ss" : "HH:mm";

  return sameDay ? target.format(timeFmt) : target.format(`MM-DD ${timeFmt}`);
}

export function useTaskTimingSimulation(tasks: BTask[]) {
  const simTimingRef = useRef<Map<string, TimingRecord>>(new Map());
  const [now, setNow] = useState(() => Date.now());

  // Synchronize incoming baselines before reading so the very first render has
  // accurate elapsed/remaining values without flashing placeholders.
  const syncNow = Date.now();
  const map = simTimingRef.current;
  const existingIds = new Set(map.keys());

  for (const task of tasks) {
    const rawElapsedMs = task.elapsed ? moment.duration(task.elapsed).asMilliseconds() : undefined;
    const rawRemainingMs = task.estimateRemainingTime
      ? moment.duration(task.estimateRemainingTime).asMilliseconds()
      : undefined;

    const rec = map.get(task.id);

    if (!rec) {
      map.set(task.id, {
        baseElapsedMs: rawElapsedMs,
        baseRemainingMs: rawRemainingMs,
        lastSeenAt: syncNow,
        lastStatus: task.status,
        lastRawElapsedMs: rawElapsedMs,
        lastRawRemainingMs: rawRemainingMs,
      });
    } else {
      const incomingChanged =
        rec.lastRawElapsedMs !== rawElapsedMs || rec.lastRawRemainingMs !== rawRemainingMs;

      if (incomingChanged) {
        rec.baseElapsedMs = rawElapsedMs;
        rec.baseRemainingMs = rawRemainingMs;
        rec.lastSeenAt = syncNow;
        rec.lastRawElapsedMs = rawElapsedMs;
        rec.lastRawRemainingMs = rawRemainingMs;
        rec.lastStatus = task.status;
      } else if (task.status !== rec.lastStatus) {
        const delta = Math.max(0, syncNow - rec.lastSeenAt);

        if (isActivelyRunning(rec.lastStatus)) {
          if (rec.baseElapsedMs != null) {
            rec.baseElapsedMs += delta;
          }
          if (rec.baseRemainingMs != null) {
            rec.baseRemainingMs = Math.max(0, rec.baseRemainingMs - delta);
          }
        }
        rec.lastSeenAt = syncNow;
        rec.lastStatus = task.status;
      }
    }

    existingIds.delete(task.id);
  }

  for (const id of existingIds) {
    map.delete(id);
  }

  const needsTick = tasks.some(
    (task) => isActivelyRunning(task.status) || Boolean(task.nextTimeStartAt),
  );

  useEffect(() => {
    if (!needsTick) return;

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [needsTick]);

  const effectiveNow = Math.max(now, syncNow);

  const computeDisplayElapsedMs = (task: BTask): number | undefined => {
    const rec = simTimingRef.current.get(task.id);
    const baseMs = rec?.baseElapsedMs;

    if (baseMs == null) return undefined;
    if (isActivelyRunning(task.status)) {
      return baseMs + Math.max(0, effectiveNow - (rec?.lastSeenAt ?? effectiveNow));
    }

    return baseMs;
  };

  const computeDisplayRemainingMs = (task: BTask): number | undefined => {
    const rec = simTimingRef.current.get(task.id);
    const baseMs = rec?.baseRemainingMs;

    if (baseMs == null) return undefined;
    if (isActivelyRunning(task.status)) {
      return Math.max(0, baseMs - Math.max(0, effectiveNow - (rec?.lastSeenAt ?? effectiveNow)));
    }

    return baseMs;
  };

  return {
    now: effectiveNow,
    computeDisplayElapsedMs,
    computeDisplayRemainingMs,
  };
}
