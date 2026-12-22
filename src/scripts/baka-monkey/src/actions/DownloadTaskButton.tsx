import { useState } from 'react';
import { usePreferences } from '../components/Appearance';
import { MarkerButton } from './MarkerButton';
import { MdOutlineFileDownload, MdOutlinePlaylistRemove } from 'react-icons/md';
import type { DownloadTaskAdapter, DownloadTaskState } from '../types';
import { getApiBaseUrl, httpRequest } from '../api';
import { showToast } from '../components/Toast';
import { CoverActionOverlay } from './CoverActionOverlay';
import { t, describeRequestError } from '../i18n';

/** `DownloadTaskDbModelStatus.Complete` — the task finished, nothing is queued anymore. */
const STATUS_COMPLETE = 300;

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function deleteTasks(thirdPartyId: number, taskIds: number[]): Promise<void> {
  return new Promise((resolve, reject) => {
    httpRequest({
      method: 'DELETE',
      url: `${getApiBaseUrl()}/download-task`,
      data: { ids: taskIds, thirdPartyId },
      onSuccess: (result: any) => {
        if (result.code) reject(new Error(result.message));
        else resolve();
      },
      onError: reject,
    });
  });
}

export function DownloadTaskButton({
  adapter,
  element,
  state,
  onChanged,
  overlay,
}: {
  adapter: DownloadTaskAdapter;
  element: HTMLElement;
  /** Backend view of this item, or null while it has not been queried yet. */
  state?: DownloadTaskState | null;
  /** Called after the download list changed, so the marker can re-query. */
  onChanged?: () => void;
  /** Render as the full-cover overlay instead of the small chip button. */
  overlay?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  usePreferences();

  const url = adapter.extractUrl(element);
  const taskIds = state?.taskIds ?? [];
  // A task in the list is the undo handle for an accidental add: clicking again
  // removes it. The permanent download record (`downloadedAt`) is not — it survives
  // task deletion on purpose, and only serves as a "you had this already" warning.
  const isQueued = taskIds.length > 0;
  const downloadedAt = state?.downloadedAt ?? null;

  const handleAdd = async () => {
    if (!url) {
      showToast(t('downloadLinkNotFound'), true);
      return;
    }
    setLoading(true);
    try {
      await adapter.createTask(url);
      showToast(t('addedToDownloadQueue'));
      onChanged?.();
    } catch (error) {
      console.error('[Bakabase] Download task failed', error);
      showToast(`${t('downloadFailed')}\n${describeRequestError(error)}`, true);
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = async () => {
    setLoading(true);
    try {
      await deleteTasks(adapter.thirdPartyId, taskIds);
      showToast(t('removedFromDownloadList'));
      onChanged?.();
    } catch (error) {
      showToast(`${t('requestFailed')}\n${describeRequestError(error)}`, true);
    } finally {
      setLoading(false);
    }
  };

  const handleClick = isQueued ? handleRemove : handleAdd;

  const label = isQueued
    ? (state?.status === STATUS_COMPLETE ? t('removeFromDownloadList') : t('cancelDownloadTask'))
    : t('download');
  const Icon = isQueued ? MdOutlinePlaylistRemove : MdOutlineFileDownload;
  // Red while it sits in the list, muted once it was downloaded but is no longer
  // queued, plain primary for an item the backend has never seen.
  const color = isQueued ? 'danger' : (downloadedAt ? 'default' : 'primary');

  if (overlay) {
    return (
      <CoverActionOverlay
        label={label}
        icon={Icon}
        tone={isQueued ? 'danger' : 'primary'}
        busy={loading}
        href={url || undefined}
        onActivate={handleClick}
      />
    );
  }

  const tooltipLines = [label];
  if (downloadedAt) tooltipLines.push(t('alreadyDownloadedAt', { time: formatTime(downloadedAt) }));
  return <MarkerButton label={tooltipLines.join('\n')} icon={Icon} tone={color} busy={loading} onPress={handleClick} />;
}
