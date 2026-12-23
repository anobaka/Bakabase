import { IoChevronBack, IoChevronForward, IoArrowUp, IoArrowDown } from 'react-icons/io5';
import { IconButton } from './Controls';
import { useEffect, useRef, useState } from 'react';
import {
  fetchDailyHistory,
  fetchPageBoundaries,
  formatBrowsingDistance,
  getPageDay,
  includePagePriorViews,
  shiftHistoryDay,
  type BrowsingPage,
  type DailyHistory,
  type PageBoundaries,
  type PageBoundary,
} from '../browsingHistory';
import type { ConnectionState } from '../heartbeat';
import { getApiAddressGeneration } from '../api';
import { describeRequestError, getLocale, t } from '../i18n';
import { RequestError } from '../requests';
import { getEffectiveTimeZone } from '../timezone';

interface HistoryRequest<T> {
  key: string;
  data: T | null;
  error: unknown;
}

const chartHeight = 34;

function formatPublicationTime(iso: string, precision: 'day' | 'minute'): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  try {
    if (precision === 'day') {
      return date.toLocaleDateString(getLocale() === 'zh' ? 'zh-CN' : 'en', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
      });
    }
    return date.toLocaleString(getLocale() === 'zh' ? 'zh-CN' : 'en', {
      timeZone: getEffectiveTimeZone(),
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
    });
  } catch {
    return date.toISOString();
  }
}

export function BrowsingHistoryPanel({ siteKey, page, connection, showOlder, showNewer, showChart }: {
  siteKey: string;
  page: BrowsingPage;
  connection: ConnectionState;
  showOlder: boolean;
  showNewer: boolean;
  showChart: boolean;
}) {
  const [boundariesRequest, setBoundariesRequest] = useState<HistoryRequest<PageBoundaries> | null>(null);
  const [dailyRequest, setDailyRequest] = useState<HistoryRequest<DailyHistory> | null>(null);
  const [chartWindow, setChartWindow] = useState<{ scope: string; day: string } | null>(null);
  const [point, setPoint] = useState<string>();
  const [attempt, retry] = useState(0);
  const chartRef = useRef<HTMLDivElement>(null);
  const lastWheelAtRef = useRef(0);
  const hasDates = !page.hasMissingDates && page.oldestUpdatedAt !== null && page.newestUpdatedAt !== null &&
    Number.isFinite(Date.parse(page.oldestUpdatedAt)) && Number.isFinite(Date.parse(page.newestUpdatedAt));
  const timeZoneId = page.timePrecision === 'day' ? 'Asia/Shanghai' : getEffectiveTimeZone();
  // Counts change after history queries and this visit's marks; neither moves the chart window.
  const pageScope = JSON.stringify([
    siteKey, page.filter, page.contentIds, page.contentDates, page.oldestUpdatedAt, page.newestUpdatedAt,
    page.chartCenterUpdatedAt, page.hasMissingDates, timeZoneId,
  ]);
  const initialCenterDay = hasDates ? getPageDay(page.chartCenterUpdatedAt ?? page.oldestUpdatedAt!, timeZoneId) : '';
  const pageDays = new Set(page.contentDates.map((date) => getPageDay(date, timeZoneId)));
  const centerDay = chartWindow?.scope === pageScope ? chartWindow.day : initialCenterDay;
  const boundaryKey = JSON.stringify([pageScope, attempt, connection.connected, connection.baseUrl, getApiAddressGeneration(), showOlder || showNewer]);
  const dailyKey = JSON.stringify([pageScope, attempt, connection.connected, connection.baseUrl, getApiAddressGeneration(), showChart, centerDay]);
  const boundaries = boundariesRequest?.key === boundaryKey ? boundariesRequest : null;
  const daily = dailyRequest?.key === dailyKey ? dailyRequest : null;


  useEffect(() => {
    setBoundariesRequest(null);
    if (!(showOlder || showNewer) || !connection.connected || !hasDates || !page.contentIds.length) return;
    let cancelled = false;
    let cancelRequest: (() => void) | undefined;
    try {
      cancelRequest = fetchPageBoundaries({
        page, domainKey: siteKey, filter: page.filter,
        onUpdate: (data) => { if (!cancelled) setBoundariesRequest({ key: boundaryKey, data, error: null }); },
        onError: (error) => { if (!cancelled) setBoundariesRequest({ key: boundaryKey, data: null, error }); },
      });
    } catch (error) {
      setBoundariesRequest({ key: boundaryKey, data: null, error });
    }
    return () => { cancelled = true; cancelRequest?.(); };
  }, [boundaryKey]);

  useEffect(() => {
    setDailyRequest(null);
    if (!showChart || !connection.connected || !hasDates || !page.contentIds.length) return;
    let cancelled = false;
    let cancelRequest: (() => void) | undefined;
    try {
      cancelRequest = fetchDailyHistory({
        page, domainKey: siteKey, filter: page.filter, centerDay, timeZoneId,
        onUpdate: (data) => { if (!cancelled) setDailyRequest({ key: dailyKey, data, error: null }); },
        onError: (error) => { if (!cancelled) setDailyRequest({ key: dailyKey, data: null, error }); },
      });
    } catch (error) {
      setDailyRequest({ key: dailyKey, data: null, error });
    }
    return () => { cancelled = true; cancelRequest?.(); };
  }, [dailyKey]);

  const moveWindow = (offset: number) => setChartWindow({ scope: pageScope, day: shiftHistoryDay(centerDay, offset) });
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const onWheel = (event: WheelEvent) => {
      const delta = event.deltaY || event.deltaX;
      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      // A trackpad gesture emits many events; move once until it pauses.
      const previousWheelAt = lastWheelAtRef.current;
      lastWheelAtRef.current = Date.now();
      if (lastWheelAtRef.current - previousWheelAt < 150) return;
      setChartWindow({ scope: pageScope, day: shiftHistoryDay(centerDay, delta > 0 ? 7 : -7) });
    };
    chart.addEventListener('wheel', onWheel, { passive: false });
    return () => chart.removeEventListener('wheel', onWheel);
  }, [showChart, hasDates, connection.connected, centerDay, pageScope]);

  if (!(showChart || showOlder || showNewer) || !page.contentIds.length) return null;

  const description = t(page.timePrecision === 'day' ? 'browsingHistory.dayDescription' : 'browsingHistory.description');
  const chartDescription = t(page.timePrecision === 'day' ? 'browsingHistory.dayChartDescription' : 'browsingHistory.chartDescription');
  const renderFailure = (error: unknown) => {
    const updateServer = error instanceof RequestError && (error.status === 404 || error.status === 405);
    const detail = error ? describeRequestError(error) : t('disconnected');
    return (
      <div title={`${description}\n${detail}`} className="bm-error" role="status">
        {t(updateServer ? 'browsingHistory.updateServer' : 'browsingHistory.unavailable')}
      </div>
    );
  };
  const renderBoundary = (side: 'older' | 'newer', edge: string, boundary: PageBoundary | null | undefined) => {
    const gap = boundary ? (side === 'older'
      ? formatBrowsingDistance(boundary.updatedAt, edge, page.timePrecision)
      : formatBrowsingDistance(edge, boundary.updatedAt, page.timePrecision)) : null;
    const value = !boundaries?.data ? t('browsingHistory.loading') :
      boundary ? gap ?? t('browsingHistory.unavailable') :
        t(side === 'older' ? 'browsingHistory.noOlder' : 'browsingHistory.noNewer');
    const tooltip = [description, t('browsingHistory.pageEdge', { time: formatPublicationTime(edge, page.timePrecision) }),
      boundary ? t('browsingHistory.neighbor', {
        id: boundary.contentId, time: formatPublicationTime(boundary.updatedAt, page.timePrecision),
      }) : value].join('\n');
    return (
      <div key={side} title={tooltip} className="bm-gap">
        {side === 'older' ? <IoArrowDown aria-hidden /> : <IoArrowUp aria-hidden />}
        <span>{t(side === 'older' ? 'browsingHistory.older' : 'browsingHistory.newer')}</span>
        <strong>{value}</strong>
      </div>
    );
  };
  const chartDays = daily?.data ? includePagePriorViews(daily.data, page, timeZoneId).days : [];
  const maximum = Math.max(1, ...chartDays.map((day) => day.count));
  const dateRange = centerDay ? `${shiftHistoryDay(centerDay, -15)} – ${shiftHistoryDay(centerDay, 15)}` : '';
  const compactDateRange = centerDay ? `${shiftHistoryDay(centerDay, -15).slice(5)} – ${shiftHistoryDay(centerDay, 15).slice(5)}` : '';
  const highlighted = chartDays.find(({ date }) => date === point);
  const failed = !!daily?.error || !!boundaries?.error;

  return (
    <section data-browsing-history={siteKey} className="bm-history">
      <div className="bm-row" title={description}>
        <strong className="bm-title">{t('panel.history')}</strong>
        <span className="bm-meta" role="status" title={page.priorStatusPending ? t('browsingHistory.checkingPage') : description}>
          {page.priorStatusPending ? t('panel.loading') :
            t('panel.previouslyViewed', { count: page.priorViewedCount, total: page.contentIds.length })}
        </span>
      </div>
      {!hasDates ? <p className="bm-note" title={description}>{t('browsingHistory.unavailableDates')}</p> :
        !connection.connected ? renderFailure(connection.error) : (
          <>
            {showChart && (
              <div className="bm-chart">
                <div ref={chartRef} role="group" tabIndex={0} className="bm-plot"
                  aria-label={`${t('browsingHistory.chartLabel')}: ${dateRange}. ${chartDescription}`}
                  title={chartDescription}
                  onKeyDown={event => {
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                    event.preventDefault();
                    event.stopPropagation();
                    moveWindow(event.key === 'ArrowRight' ? 7 : -7);
                  }}
                  onPointerLeave={() => setPoint(undefined)}>
                  {daily?.error ? renderFailure(daily.error) : !daily?.data ? (
                    <span role="status" className="bm-note">{t('browsingHistory.loading')}</span>
                  ) : chartDays.map(({ date, count }) => {
                    const withinPage = pageDays.has(date);
                    const title = `${t('browsingHistory.chartDay', { date, count })}\n${t(withinPage ? 'browsingHistory.currentPage' : 'browsingHistory.noCurrentPageItems')}`;
                    return (
                      <div key={date} role="img" className="bm-bar" title={title} aria-label={title}
                        data-page={withinPage || undefined} data-empty={!count || undefined}
                        onPointerEnter={() => setPoint(date)}>
                        <span style={{ height: count ? Math.max(2, Math.round(count / maximum * chartHeight)) : 2 }} />
                      </div>
                    );
                  })}
                </div>
                <div className="bm-row bm-range">
                  <IconButton label={t('browsingHistory.previous')} icon={IoChevronBack} onPress={() => moveWindow(-7)} />
                  <button type="button" title={`${dateRange}\n${t('browsingHistory.reset')}`}
                    aria-label={`${dateRange}. ${t('browsingHistory.reset')}`} onClick={() => setChartWindow(null)}>
                    {highlighted ? t('browsingHistory.chartDay', { date: highlighted.date.slice(5), count: highlighted.count }) : compactDateRange}
                  </button>
                  <IconButton label={t('browsingHistory.next')} icon={IoChevronForward} onPress={() => moveWindow(7)} />
                </div>
                {daily?.data && !chartDays.some(day => day.count) && <p className="bm-note">{t('panel.none')}</p>}
              </div>
            )}
            {(showOlder || showNewer) && (boundaries?.error ? renderFailure(boundaries.error) : (
              <>
                {showOlder && renderBoundary('older', page.oldestUpdatedAt!, boundaries?.data?.older)}
                {showNewer && renderBoundary('newer', page.newestUpdatedAt!, boundaries?.data?.newer)}
              </>
            ))}
            {failed && <button className="bm-retry" type="button" onClick={() => retry(value => value + 1)}>{t('panel.retry')}</button>}
          </>
        )}
    </section>
  );
}
