import { getStoredValue, setStoredValue } from './api';

/**
 * Per-site preferences that several components need to read and react to.
 * Values live in GM storage; listeners keep the UI in sync without a reload.
 */

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

export function onSettingsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// The overlay takes over the cover's own click target, so it stays off until the
// user asks for it, and the choice is per site: someone may want it on exhentai
// covers but not on soulplus post thumbnails.
const coverOverlayKey = (siteKey: string) => `cover_overlay_enabled.${siteKey}`;

export function isCoverOverlayEnabled(siteKey: string): boolean {
  return getStoredValue(coverOverlayKey(siteKey), false);
}

export function setCoverOverlayEnabled(siteKey: string, enabled: boolean): void {
  setStoredValue(coverOverlayKey(siteKey), enabled);
  notify();
}

const taskSummaryKey = (siteKey: string) => `task_summary_visible.${siteKey}`;

export function isTaskSummaryVisible(siteKey: string): boolean {
  return getStoredValue(taskSummaryKey(siteKey), true);
}

export function setTaskSummaryVisible(siteKey: string, visible: boolean): void {
  setStoredValue(taskSummaryKey(siteKey), visible);
  notify();
}

const browsingHistoryKey = (siteKey: string, side: 'older' | 'newer' | 'chart') =>
  `browsing_history_${side}_visible.${siteKey}`;

export function isBrowsingHistoryOlderVisible(siteKey: string): boolean {
  return getStoredValue(browsingHistoryKey(siteKey, 'older'), true);
}

export function setBrowsingHistoryOlderVisible(siteKey: string, visible: boolean): void {
  setStoredValue(browsingHistoryKey(siteKey, 'older'), visible);
  notify();
}

export function isBrowsingHistoryNewerVisible(siteKey: string): boolean {
  return getStoredValue(browsingHistoryKey(siteKey, 'newer'), false);
}

export function setBrowsingHistoryNewerVisible(siteKey: string, visible: boolean): void {
  setStoredValue(browsingHistoryKey(siteKey, 'newer'), visible);
  notify();
}

export function isBrowsingHistoryChartVisible(siteKey: string): boolean {
  return getStoredValue(browsingHistoryKey(siteKey, 'chart'), true);
}

export function setBrowsingHistoryChartVisible(siteKey: string, visible: boolean): void {
  setStoredValue(browsingHistoryKey(siteKey, 'chart'), visible);
  notify();
}

const preferenceTriageKey = (siteKey: string) => `preference_triage_enabled.${siteKey}`;
const preferenceTierKey = (siteKey: string) => `preference_target_tier.${siteKey}`;

export function isPreferenceTriageEnabled(siteKey: string): boolean {
  return getStoredValue(preferenceTriageKey(siteKey), false);
}

export function setPreferenceTriageEnabled(siteKey: string, enabled: boolean): void {
  setStoredValue(preferenceTriageKey(siteKey), enabled);
  notify();
}

/** 2 = Maybe (broad recall), 3 = Recommended, 4 = StronglyRecommended */
export function getPreferenceTargetTier(siteKey: string): 2 | 3 | 4 {
  const v = getStoredValue<number>(preferenceTierKey(siteKey), 2);
  return v === 4 ? 4 : v === 3 ? 3 : 2;
}

export function setPreferenceTargetTier(siteKey: string, tier: 2 | 3 | 4): void {
  setStoredValue(preferenceTierKey(siteKey), tier);
  notify();
}
