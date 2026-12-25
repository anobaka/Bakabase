import { Button } from '@heroui/button';
import { t } from '../i18n';
import { getPreferenceTargetTier, setPreferenceTargetTier } from '../settings';
import { Segments } from './Controls';

export interface PreferenceThresholdsDto {
  stronglyRecommended: number;
  recommended: number;
  maybe: number;
}

export interface PreferenceCandidateEval {
  key: string;
  score: number;
  tier: number;
  liked?: boolean;
  dismissed?: boolean;
}

export interface PreferencePageSnapshot {
  thresholds: PreferenceThresholdsDto;
  items: Map<string, PreferenceCandidateEval>;
  loading: boolean;
}

export function getActiveCutoff(thresholds: PreferenceThresholdsDto, tier: 2 | 3 | 4): number {
  if (tier === 4) return thresholds.stronglyRecommended ?? 68;
  if (tier === 3) return thresholds.recommended ?? 50;
  return thresholds.maybe ?? 32;
}

export function isCandidatePicked(item: PreferenceCandidateEval, cutoff: number): boolean {
  if (item.dismissed) return false;
  return !!item.liked || item.score >= cutoff;
}

export function PreferenceTriagePanel({
  siteKey,
  snapshot,
  eligibleDownloadCount,
  batchBusy,
  onBatchDownload,
}: {
  siteKey: string;
  snapshot: PreferencePageSnapshot;
  eligibleDownloadCount?: number;
  batchBusy?: boolean;
  onBatchDownload?: () => void;
}) {
  const targetTier = getPreferenceTargetTier(siteKey);
  const cutoff = Math.round(getActiveCutoff(snapshot.thresholds, targetTier));

  let recCount = 0;
  let edgeCount = 0;
  for (const item of snapshot.items.values()) {
    if (isCandidatePicked(item, cutoff)) recCount++;
    if (!item.dismissed && !item.liked && Math.abs(item.score - cutoff) <= 4.5) edgeCount++;
  }

  return (
    <section className="bm-card" aria-label={t('preference.panelTitle')}>
      <div className="bm-card-head">
        <strong>{t('preference.panelTitle')}</strong>
      </div>
      <Segments
        label={t('preference.panelTitle')}
        options={[
          ['2', t('preference.tier.maybe')],
          ['3', t('preference.tier.rec')],
          ['4', t('preference.tier.top')],
        ]}
        value={String(targetTier)}
        onChange={(val) => setPreferenceTargetTier(siteKey, Number(val) as 2 | 3 | 4)}
      />
      <p className="bm-note" style={{ marginTop: 6 }}>
        {snapshot.loading
          ? t('panel.loading')
          : t('preference.summary', { cutoff, rec: recCount, edge: edgeCount })}
      </p>
      {onBatchDownload && eligibleDownloadCount != null && (
        <Button
          size="sm"
          className="bm-primary"
          isDisabled={batchBusy || eligibleDownloadCount <= 0}
          onPress={onBatchDownload}
          style={{ marginTop: 6, width: '100%' }}
        >
          {t('preference.batchDownload', { count: eligibleDownloadCount })}
        </Button>
      )}
    </section>
  );
}
