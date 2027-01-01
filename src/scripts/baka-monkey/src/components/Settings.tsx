import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@heroui/button';
import { Select, SelectItem } from '@heroui/select';
import { getApiBaseUrl, getApiAddressGeneration, httpRequest, setApiBaseUrl } from '../api';
import { pingNow, type ConnectionState } from '../heartbeat';
import { t, describeRequestError, getLocale, setLocale } from '../i18n';
import { getOverlayRoot } from '../overlay';
import { isCoverOverlayEnabled, setCoverOverlayEnabled, isTaskSummaryVisible, setTaskSummaryVisible,
  isBrowsingHistoryOlderVisible, setBrowsingHistoryOlderVisible, isBrowsingHistoryNewerVisible,
  setBrowsingHistoryNewerVisible, isBrowsingHistoryChartVisible, setBrowsingHistoryChartVisible,
  isPreferenceTriageEnabled, setPreferenceTriageEnabled } from '../settings';
import { AUTO_TIMEZONE, getBrowserTimeZone, getSupportedTimeZones, getTimeZonePreference, setTimeZonePreference } from '../timezone';
import type { CoverOverlayConfig, NumericSiteSetting } from '../types';
import { usePreferences } from './Appearance';
import { SaveField, Segments, Toggle } from './Controls';
import { showToast } from './Toast';
import type { Corner } from './useDock';

export type Section = 'site' | 'connection' | 'appearance';

function Server({ connection }: { connection: ConnectionState }) {
  const [address, setAddress] = useState(getApiBaseUrl);
  const [invalid, setInvalid] = useState(false);
  const save = () => {
    try {
      setAddress(setApiBaseUrl(address));
      setInvalid(false);
      pingNow();
      showToast(t('apiUrlSaved'));
    } catch {
      setInvalid(true);
    }
  };

  return (
    <div className="bm-form">
      <SaveField label={t('apiUrlLabel')} value={address}
        onChange={value => { setAddress(value); setInvalid(false); }}
        onSave={save} action={t('panel.connect')} busy={connection.checking}
        error={invalid ? t('connection.invalidUrl.description') : undefined} />
      <p className="bm-note">{t('apiUrlDescription')}</p>
      <div className="bm-notice" role="status" data-error={!!connection.error && !connection.checking}>
        {connection.checking ? t('panel.checking') : connection.connected ? t('panel.online') :
          !connection.baseUrl ? t('panel.setup') : connection.error ? describeRequestError(connection.error) : t('disconnected')}
      </div>
      <details className="bm-note">
        <summary>{t('panel.diagnostics')}</summary>
        <p>{t('connection.backgroundRequest.description')}</p>
      </details>
    </div>
  );
}

function SiteNumber({ connection, setting }: { connection: ConnectionState; setting: NumericSiteSetting }) {
  const labels = setting.labels[getLocale()];
  const [amount, setAmount] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const [invalid, setInvalid] = useState(false);
  const [phase, setPhase] = useState<'loading' | 'failed' | 'ready' | 'saving'>('loading');
  const [retry, setRetry] = useState(0);
  const { connected, baseUrl } = connection;

  useEffect(() => {
    if (!connected) return;
    const generation = getApiAddressGeneration();
    let active = true;
    const fail = (error: unknown) => {
      if (!active || generation !== getApiAddressGeneration()) return;
      setFailure(error);
      setPhase('failed');
    };
    setPhase('loading');
    setFailure(null);
    httpRequest<{ code?: number; data?: Record<string, number> }>({
      method: 'GET', url: `${baseUrl}/options/${encodeURIComponent(setting.endpoint)}`,
      onSuccess: result => {
        if (!active || generation !== getApiAddressGeneration()) return;
        if (result.code || !result.data) return fail(new Error(t('requestFailed')));
        setAmount(String(result.data[setting.field] ?? setting.defaultValue));
        setPhase('ready');
      },
      onError: fail,
    });
    return () => { active = false; };
  }, [baseUrl, connected, retry, setting]);

  const save = () => {
    const value = Number(amount);
    if (!/^\d+$/.test(amount) || !Number.isSafeInteger(value)) {
      setInvalid(true);
      return;
    }
    if (phase !== 'ready') return;
    const generation = getApiAddressGeneration();
    setPhase('saving');
    setFailure(null);
    const fail = (error: unknown) => {
      if (generation !== getApiAddressGeneration()) return;
      setPhase('ready');
      setFailure(error);
    };
    httpRequest<{ code?: number; message?: string }>({
      method: 'PATCH', url: `${baseUrl}/options/${encodeURIComponent(setting.endpoint)}`, data: { [setting.field]: value },
      onSuccess: result => {
        if (generation !== getApiAddressGeneration()) return;
        if (result.code) return fail(new Error(result.message || t('requestFailed')));
        showToast(labels.saved);
        setPhase('ready');
      },
      onError: fail,
    });
  };

  return (
    <div className="bm-form">
      <strong>{labels.title}</strong>
      {!connected ? <p className="bm-note">{t('disconnected')}</p> : phase === 'failed' ? (
        <>
          <p className="bm-error" role="alert">{describeRequestError(failure)}</p>
          <Button className="bm-secondary" onPress={() => setRetry(n => n + 1)}>{t('panel.retry')}</Button>
        </>
      ) : (
        <SaveField numeric label={labels.name} value={amount} busy={phase !== 'ready'}
          onChange={text => { setAmount(text); setInvalid(false); setFailure(null); }} onSave={save}
          error={invalid ? t('panel.invalidAmount') : failure ? describeRequestError(failure) : undefined} />
      )}
      <p className="bm-note">{labels.description}</p>
    </div>
  );
}

function AppearanceSettings({ corner, onPosition }: { corner: Corner; onPosition: (corner: Corner) => void }) {
  const { locale, theme, changeTheme, density, changeDensity } = usePreferences();
  const [zone, setZone] = useState(getTimeZonePreference);
  const [open, setOpen] = useState(false);
  const zoneTrigger = useRef<HTMLSelectElement>(null);
  const options = useMemo(() => Array.from(new Set(['UTC', ...getSupportedTimeZones()])), []);
  return (
    <div className="bm-form" onKeyDownCapture={event => {
      // A pointer-opened list can leave focus on its trigger in a shadow tree.
      if (open && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        zoneTrigger.current?.focus({ preventScroll: true });
      }
    }}>
      <strong>{t('language')}</strong>
      <Segments label={t('language')} options={[[ 'zh', '中文' ], [ 'en', 'English' ]]} value={locale} onChange={setLocale} />
      <strong>{t('panel.theme')}</strong>
      <Segments label={t('panel.theme')} value={theme} onChange={changeTheme}
        options={[[ 'auto', t('panel.auto') ], [ 'light', t('panel.light') ], [ 'dark', t('panel.dark') ]]} />
      <strong>{t('panel.density')}</strong>
      <Segments label={t('panel.density')} value={density} onChange={changeDensity}
        options={[[ 'compact', t('panel.compact') ], [ 'standard', t('panel.standard') ], [ 'comfortable', t('panel.comfortable') ]]} />
      <strong>{t('panel.position')}</strong>
      <Segments label={t('panel.position')} value={corner} onChange={onPosition}
        options={[[ 'top-left', '↖' ], [ 'top-right', '↗' ], [ 'bottom-left', '↙' ], [ 'bottom-right', '↘' ]]} />
      <Select ref={zoneTrigger} label={t('timezone')} labelPlacement="outside" size="sm" disallowEmptySelection
        isOpen={open} onOpenChange={setOpen}
        classNames={{ base: 'bm-zone', label: 'bm-label', trigger: 'bm-zone-trigger', value: 'bm-zone-value' }}
        popoverProps={{ portalContainer: getOverlayRoot(), classNames: { content: 'bm-zone-list' } }}
        selectedKeys={[zone]} onSelectionChange={keys => {
          const key = [...keys][0];
          if (typeof key === 'string') { setZone(key); setTimeZonePreference(key); }
        }}>
        {[
          <SelectItem key={AUTO_TIMEZONE}>{t('timezoneAuto', { tz: getBrowserTimeZone() })}</SelectItem>,
          ...options.map(tz => <SelectItem key={tz}>{tz}</SelectItem>),
        ]}
      </Select>
      <p className="bm-note">{t('timezoneDescription')}</p>
    </div>
  );
}

interface Props {
  siteKey?: string;
  numericSetting?: NumericSiteSetting;
  coverOverlay?: CoverOverlayConfig;
  showTasks: boolean;
  connection: ConnectionState;
  markers: boolean;
  onMarkers: (value: boolean) => void;
  section: Section;
  setSection: (section: Section) => void;
  corner: Corner;
  onPosition: (corner: Corner) => void;
}

export function Settings({ siteKey, numericSetting, coverOverlay, showTasks, connection, markers, onMarkers,
  section, setSection, corner, onPosition }: Props) {
  return (
    <>
      <Segments label={t('panel.settings')} options={[
        ['site', t('panel.site')], ['connection', t('panel.connection')], ['appearance', t('panel.appearance')],
      ]} value={section} onChange={setSection} />
      {/* Keep drafts while switching sections. A new server gets its own settings. */}
      <div className="bm-scroll bm-settings">
        <div hidden={section !== 'site'}>
          <Toggle label={t('panel.markers')} checked={markers} onChange={onMarkers} />
          {siteKey && coverOverlay && (
            <Toggle label={coverOverlay.label()} checked={isCoverOverlayEnabled(siteKey)}
              onChange={value => setCoverOverlayEnabled(siteKey, value)} description={coverOverlay.description()} />
          )}
          {siteKey && (
            <div className="bm-section">
              <strong>{t('panel.overview')}</strong>
              {showTasks && <Toggle label={t('panel.tasks')} checked={isTaskSummaryVisible(siteKey)}
                onChange={value => setTaskSummaryVisible(siteKey, value)} />}
              <Toggle label={t('browsingHistory.showChart')} checked={isBrowsingHistoryChartVisible(siteKey)}
                onChange={value => setBrowsingHistoryChartVisible(siteKey, value)} />
              <Toggle label={t('browsingHistory.showOlder')} checked={isBrowsingHistoryOlderVisible(siteKey)}
                onChange={value => setBrowsingHistoryOlderVisible(siteKey, value)} />
              <Toggle label={t('browsingHistory.showNewer')} checked={isBrowsingHistoryNewerVisible(siteKey)}
                onChange={value => setBrowsingHistoryNewerVisible(siteKey, value)} />
              <Toggle label={t('preference.enableTriage')} checked={isPreferenceTriageEnabled(siteKey)}
                onChange={value => setPreferenceTriageEnabled(siteKey, value)} />
            </div>
          )}
          {numericSetting && <SiteNumber key={connection.baseUrl} setting={numericSetting} connection={connection} />}
        </div>
        <div hidden={section !== 'connection'}><Server connection={connection} /></div>
        {section === 'appearance' && <AppearanceSettings corner={corner} onPosition={onPosition} />}
      </div>
    </>
  );
}
