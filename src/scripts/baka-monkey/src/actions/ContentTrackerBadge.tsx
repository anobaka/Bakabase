import { usePreferences } from '../components/Appearance';
import { MarkerButton } from './MarkerButton';
import { MdOutlineHistory } from 'react-icons/md';
import type { ContentStatus } from '../types';
import { t } from '../i18n';

function formatTime(date: Date | null, locale: string, timeZone: string): string {
  if (!date) return '-';
  // Timestamps are stored in UTC; render them in the user's timezone (detected
  // from the browser, or overridden in the settings panel).
  try {
    return date.toLocaleString(locale, {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  } catch {
    return date.toLocaleString();
  }
}

export function ContentTrackerBadge({ status }: { status: ContentStatus }) {
  const { locale, timeZone } = usePreferences();

  if (!status.isViewed) return null;

  const tooltip = `${t('lastViewedAt')}: ${formatTime(status.viewedAt, locale, timeZone)}`;

  return (
    <MarkerButton label={status.hasUpdate ? t('updated') + ' · ' + tooltip : tooltip}
      icon={MdOutlineHistory} tone={status.hasUpdate ? 'warning' : 'seen'} />
  );
}
