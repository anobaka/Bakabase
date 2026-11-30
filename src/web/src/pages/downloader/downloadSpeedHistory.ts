import type { CenterTask } from "./downloadCenter";

export const DOWNLOAD_CENTER_POLL_MS = 3000;
export const DOWNLOAD_SPEED_WINDOW_MS = 5 * 60 * 1000;

export type DownloadSpeedSample = {
  at: number;
  /** A failed refresh has no observation. An empty array is an observed idle snapshot. */
  tasks: { id: string; name: string; speed: number }[] | null;
};

export function recordDownloadSpeeds(
  history: DownloadSpeedSample[],
  tasks: CenterTask[] | null,
  at: number,
): DownloadSpeedSample[] {
  const rates = tasks?.flatMap((task) => {
    // Execution speed on a site row repeats the BT jobs already present in this snapshot.
    const speed = task.speedBytesPerSecond;
    if (
      task.execution?.speedBytesPerSecond != null ||
      speed == null ||
      !Number.isFinite(speed) ||
      speed <= 0
    )
      return [];
    return [{ id: task.id, name: task.name || task.key || task.id, speed }];
  });
  return [
    ...history.filter((sample) => sample.at >= at - DOWNLOAD_SPEED_WINDOW_MS && sample.at < at),
    { at, tasks: rates ?? null },
  ];
}
