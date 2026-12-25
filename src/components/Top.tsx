/** The line at the top of every screen: Fitbit state, the day, and the way to the settings. */
import type { ReactNode } from 'react';
import { addDays, shortDate } from '../logic/dates';
import { useApp, useT } from '../state';
import { IconChevronLeft, IconChevronRight, IconSync } from './icons';
import { cx, timeAgo } from './ui';

export function Top({ children }: { children?: ReactNode }) {
  const { settings, sync, syncNow, openPanel } = useApp();
  const t = useT();
  const off = !settings.lastSyncAt || ['not_connected', 'not_configured', 'reconnect'].includes(sync.error ?? '');
  const busy = sync.status === 'syncing';
  const label = busy ? t('Fitbit is syncing') : off ? t('Fitbit is not connected') : `${t('Fitbit synced {time}', { time: t(timeAgo(settings.lastSyncAt!)) })}. ${t('Sync now')}`;
  return (
    <div className="top">
      <button className={cx('icon-btn', 'sync-btn', busy && 'busy', off ? 'off' : sync.status === 'error' ? 'bad' : 'ok')} aria-label={label} title={label} onClick={() => (off ? openPanel('fitbit') : void syncNow())}><IconSync /></button>
      {children ?? <span className="brand">Hashan Fit</span>}
      <button className="icon-btn avatar" aria-label={t('Settings')} onClick={() => openPanel('settings')}>H</button>
    </div>
  );
}

export function DayPick() {
  const { date, setDate, today } = useApp();
  const t = useT();
  const isToday = date === today;
  return (
    <div className="day-pick">
      <button className="icon-btn" aria-label={t('Previous day')} onClick={() => setDate(addDays(date, -1))}><IconChevronLeft /></button>
      <button className="day-name" onClick={() => setDate(today)} aria-label={isToday ? shortDate(date) : `${shortDate(date)}. ${t('Back to today')}`}>{isToday ? t('Today, {date}', { date: shortDate(date) }) : shortDate(date)}</button>
      <button className="icon-btn" aria-label={t('Next day')} onClick={() => setDate(addDays(date, 1))}><IconChevronRight /></button>
    </div>
  );
}
