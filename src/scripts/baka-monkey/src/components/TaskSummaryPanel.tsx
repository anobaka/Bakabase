import { useEffect, useState } from 'react';
import { IconButton } from './Controls';
import { IoClose, IoOpenOutline } from 'react-icons/io5';
import { getApiBaseUrl } from '../api';
import type { ConnectionState } from '../heartbeat';
import { t } from '../i18n';
import { normalizeApiBaseUrl } from '../requests';
import {
  getTaskPageUrl,
  startTaskSummaryPolling,
  type TaskSummary,
  type TaskSummaryTarget,
} from '../taskSummary';

export function TaskSummaryPanel({
  siteKey,
  target,
  connection,
  onClose,
}: {
  siteKey: string;
  target: TaskSummaryTarget;
  connection: ConnectionState;
  onClose: () => void;
}) {
  const [summary, setSummary] = useState<TaskSummary | null>();
  const [attempt, retry] = useState(0);


  useEffect(() => {
    let stopPolling: (() => void) | undefined;
    const syncVisibility = () => {
      stopPolling?.();
      stopPolling = undefined;
      setSummary(undefined);
      if (connection.connected && document.visibilityState !== 'hidden') {
        stopPolling = startTaskSummaryPolling({
          target, onUpdate: (result, loading) => setSummary(loading ? undefined : result),
        });
      }
    };

    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      stopPolling?.();
    };
  }, [target, connection.connected, connection.baseUrl, attempt]);

  let taskPageUrl: string | undefined;
  try {
    taskPageUrl = getTaskPageUrl(normalizeApiBaseUrl(connection.baseUrl || getApiBaseUrl()), target);
  } catch {
    // An invalid saved address still leaves the close and settings controls usable.
  }

  const title = t(target.kind === 'download' ? 'taskSummary.downloadTasks' : 'taskSummary.parseTasks');
  const items = [
    { label: t('taskSummary.completed'), value: summary?.completed, tone: 'done' },
    { label: t('taskSummary.failed'), value: summary?.failed, tone: 'failed' },
    { label: t('taskSummary.total'), value: summary?.total, tone: 'total' },
  ];
  const description = summary === undefined ? t('panel.loading') : summary === null ? t('taskSummary.unavailable')
    : items.map(({ label, value }) => `${label}: ${value?.toLocaleString()}`).join(', ');

  return (
    <section className="bm-summary" data-task-summary={siteKey}>
      <a href={taskPageUrl} target="_blank" rel="noopener noreferrer"
        aria-label={`${title} · ${description} · ${t('taskSummary.openTasks')}`}
        title={t('taskSummary.openTasks')} aria-disabled={!taskPageUrl}>
        <strong className="bm-title">{title}<IoOpenOutline size={14} aria-hidden /></strong>
        <div className="bm-numbers">
          {items.map(({ label, value, tone }) => (
            <div key={tone} data-tone={tone}>
              <b>{value === undefined ? '—' : value.toLocaleString()}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
        {summary?.total ? (
          <div className="bm-progress" aria-hidden>
            <span style={{ width: `${summary.completed * 100 / summary.total}%` }} />
            <span style={{ width: `${summary.failed * 100 / summary.total}%` }} />
          </div>
        ) : <p className="bm-note">{summary ? t('panel.empty') : description}</p>}
      </a>
      {summary === null && <button className="bm-retry" type="button" onClick={() => retry(n => n + 1)}>{t('panel.retry')}</button>}
      <IconButton label={t('taskSummary.close')} icon={IoClose} onPress={onClose} />
    </section>
  );
}
