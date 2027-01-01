import { useEffect, useRef, useState } from 'react';
import { Button } from '@heroui/button';
import { IoArrowBack, IoRemove, IoSettingsOutline } from 'react-icons/io5';
import BakaCharacter from '../../../../web/src/components/FloatingAssistantV2/components/BakaCharacter';
import { getStoredValue, setStoredValue } from '../api';
import { pingNow, type ConnectionState } from '../heartbeat';
import { isTaskSummaryVisible, setTaskSummaryVisible, isBrowsingHistoryChartVisible,
  isBrowsingHistoryNewerVisible, isBrowsingHistoryOlderVisible, isPreferenceTriageEnabled, onSettingsChange } from '../settings';
import type { CoverOverlayConfig, SiteConfig } from '../types';
import type { TaskSummaryTarget } from '../taskSummary';
import type { BrowsingPage } from '../browsingHistory';
import { t } from '../i18n';
import { TaskSummaryPanel } from './TaskSummaryPanel';
import { BrowsingHistoryPanel } from './BrowsingHistoryPanel';
import { PreferenceTriagePanel, type PreferencePageSnapshot } from './PreferenceTriagePanel';
import { IconButton } from './Controls';
import { Settings, type Section } from './Settings';
import { useDock } from './useDock';
import { usePreferences } from './Appearance';

interface PanelProps {
  siteConfig?: SiteConfig;
  coverOverlay?: CoverOverlayConfig;
  taskSummaryTarget?: TaskSummaryTarget;
  browsingPage?: BrowsingPage;
  connection: ConnectionState;
  preferenceSnapshot?: PreferencePageSnapshot;
  eligibleDownloadCount?: number;
  batchDownloadBusy?: boolean;
  onBatchDownload?: () => void;
}

function Character({ checking }: { checking: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <span className="bm-baka" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
      <BakaCharacter state={hover ? 'hovered' : 'floating-idle'} idlePose="breathe" hoverPose="smile"
        clickPose="wave" peekPose="peek-look" dockedEdge="bottom" taskActivity={checking ? 'working' : 'idle'} />
    </span>
  );
}

export function SettingsPanel({ siteConfig, coverOverlay, taskSummaryTarget, browsingPage, connection,
  preferenceSnapshot, eligibleDownloadCount, batchDownloadBusy, onBatchDownload }: PanelProps) {
  const { connected, error } = connection;
  const checking = !!connection.checking || (!connected && !error);
  const state = checking ? 'checking' : connected ? 'connected' : 'offline';
  const status = t(checking ? 'panel.checking' : connected ? 'panel.online' : 'panel.offline');
  const siteKey = siteConfig?.key;
  const site = siteConfig?.displayName ?? 'Bakabase';
  const { dock, handle, corner, setPosition, collapsed, setCollapsed, dragged } = useDock(siteKey ?? 'default');
  const [section, setSection] = useState<Section | null>(null);
  const [markers, setMarkers] = useState(() => getStoredValue('markers_visible_v2', true));
  const [, refresh] = useState(0);
  const settingsOpen = !!section;
  const restore = useRef(false);
  usePreferences(); // Render all labels again when the locale changes.

  useEffect(() => onSettingsChange(() => refresh(n => n + 1)), []);
  useEffect(() => {
    document.body.classList.toggle('bk-hide-markers', !markers);
    return () => document.body.classList.remove('bk-hide-markers');
  }, [markers]);

  function toggleSettings() {
    restore.current = true;
    setSection(settingsOpen ? null : connected ? 'site' : 'connection');
  }
  function toggleDock() {
    restore.current = true;
    setSection(null);
    setCollapsed(!collapsed);
  }

  useEffect(() => {
    if (!restore.current) return;
    restore.current = false;
    dock.current?.querySelector<HTMLElement>('[data-action="settings"], [data-action="expand"]')?.focus({ preventScroll: true });
  }, [settingsOpen, collapsed, dock]);

  useEffect(() => {
    if (!settingsOpen) return;
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(document.getElementById('bk-app')!)) setSection(null);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [settingsOpen]);

  const showTasks = siteKey && taskSummaryTarget && isTaskSummaryVisible(siteKey);
  const showChart = !!siteKey && isBrowsingHistoryChartVisible(siteKey);
  const showOlder = !!siteKey && isBrowsingHistoryOlderVisible(siteKey);
  const showNewer = !!siteKey && isBrowsingHistoryNewerVisible(siteKey);
  const history = browsingPage?.contentIds.length && (showOlder || showNewer || showChart);
  const character = <Character checking={checking} />;
  const settingsLabel = t(settingsOpen ? 'panel.back' : 'panel.settings');
  const moveHint = t('panel.drag');

  return (
    <aside ref={dock} className="bm-dock" data-corner={corner} data-state={state} aria-label="Bakabase"
      data-view={collapsed ? 'collapsed' : section ?? 'overview'}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || collapsed) return;
        event.stopPropagation();
        event.preventDefault();
        if (settingsOpen) toggleSettings();
        else toggleDock();
      }}>
      {collapsed ? (
        <button type="button" className="bm-launch" {...handle} data-action="expand"
          aria-label={`${t('panel.expand')} · ${status}`} title={`${t('panel.expand')} · ${status}\n${moveHint}`}
          onClick={event => { if (event.detail === 0 || !dragged.current) toggleDock(); }}>
          {character}<span className="bm-status-dot" />
        </button>
      ) : (
        <>
          <header className="bm-top">
            <div className="bm-handle" title={moveHint} {...handle}>
              {character}
              <div className="bm-identity">
                <strong>{settingsOpen ? t('panel.settings') : 'Bakabase'}</strong>
                <span><span className="bm-status-dot" />{status}<span className="bm-site">{site}</span></span>
              </div>
            </div>
            <IconButton label={settingsLabel} action="settings" icon={settingsOpen ? IoArrowBack : IoSettingsOutline} onPress={toggleSettings} />
            <IconButton label={t('panel.collapse')} action="collapse" icon={IoRemove} onPress={toggleDock} />
          </header>
          <div className="bm-scroll" hidden={settingsOpen}>
            {!connected ? (
              <div className="bm-connection">
                <strong>{checking ? t('panel.checking') : connection.baseUrl ? t('disconnected') : t('panel.setup')}</strong>
                {connection.baseUrl && <code>{connection.baseUrl}</code>}
                {!checking && <div className="bm-row">
                  <Button className="bm-primary" onPress={toggleSettings}>{t('panel.configure')}</Button>
                  {connection.baseUrl && <Button className="bm-secondary" onPress={pingNow}>{t('panel.retry')}</Button>}
                </div>}
              </div>
            ) : (
              <>
                {siteKey && isPreferenceTriageEnabled(siteKey) && preferenceSnapshot && (
                  <PreferenceTriagePanel
                    siteKey={siteKey}
                    snapshot={preferenceSnapshot}
                    eligibleDownloadCount={eligibleDownloadCount}
                    batchBusy={batchDownloadBusy}
                    onBatchDownload={onBatchDownload}
                  />
                )}
                {siteKey && taskSummaryTarget && showTasks && (
                  <TaskSummaryPanel siteKey={siteKey} target={taskSummaryTarget} connection={connection}
                    onClose={() => setTaskSummaryVisible(siteKey, false)} />
                )}
                {siteKey && browsingPage && !!history && (
                  <BrowsingHistoryPanel siteKey={siteKey} page={browsingPage} connection={connection}
                    showOlder={showOlder} showNewer={showNewer} showChart={showChart} />
                )}
                {!history && !showTasks && (
                  <Button className="bm-empty" onPress={toggleSettings}>{t('panel.customize')}</Button>
                )}
              </>
            )}
          </div>
          {settingsOpen && <Settings siteKey={siteKey} numericSetting={siteConfig?.numericSetting} coverOverlay={coverOverlay} showTasks={!!taskSummaryTarget}
            connection={connection} section={section} setSection={setSection} markers={markers}
            onMarkers={value => { setMarkers(value); setStoredValue('markers_visible_v2', value); }}
            corner={corner} onPosition={setPosition} />}
        </>
      )}
    </aside>
  );
}
