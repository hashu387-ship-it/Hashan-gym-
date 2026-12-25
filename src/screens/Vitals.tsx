/** Everything the Fitbit measures: the value, the last two weeks, where it came from and when it was last checked. */
import { useMemo, useState } from 'react';
import { Callouts } from '../body/Callouts';
import { useBody } from '../body/control';
import { IconHeart, IconLock, IconLung, IconMoon, IconSteps, IconSync, IconTemp } from '../components/icons';
import { DayPick, Top } from '../components/Top';
import { cx, Figure, fmt, fmtMinutes, timeAgo } from '../components/ui';
import { SessionList, VitalSheet } from '../components/VitalSheet';
import { Bars, PulseBand, Spark, Split } from '../components/viz';
import { useDay, useDays, useSyncViews } from '../day';
import { dayMonth } from '../logic/dates';
import { clock, clockOf } from '../logic/schedule';
import { STAGE_NAME, STATE_TEXT, VITALS, vitalState, type Vital, type VitalGroup } from '../logic/vitals';
import { useApp, useT } from '../state';
import { SYNC_MESSAGES } from '../sync/client';
import type { MetricId, ScopeId } from '../sync/metrics';

const GROUPS: [VitalGroup, string][] = [['move', 'Movement'], ['heart', 'Heart'], ['night', 'Night'], ['body', 'Body']];
const HOURS = Array.from({ length: 24 }, (_, i) => clock(i * 60));

export const SCOPES: [ScopeId, string, string][] = [
  ['activity', 'Activity and fitness', 'Steps, calories, distance, floors, active and zone minutes, sitting time, workouts and cardio fitness.'],
  ['measurements', 'Health metrics and measurements', 'Pulse, resting pulse, heart rate variability, blood oxygen, breathing, skin temperature and weight.'],
  ['sleep', 'Sleep', 'Time asleep and the sleep stages.'],
];

export const NOT_READ: [string, string][] = [
  ['Food and water', 'Google Health has a separate permission for it. This app keeps its own food and water log.'],
  ['ECG and irregular rhythm', 'Separate medical permissions. Look at them in the Google Health app and show a doctor if something is flagged.'],
  ['Routes on the map', 'Needs the location permission, which this app does not ask for.'],
  ['Stress and mindfulness', 'Separate permission, not needed for this plan.'],
  ['Live pulse during a workout', 'The band sends its data to the phone first, so the app sees it some minutes later.'],
];

export function VitalsScreen() {
  const { date, today, openPanel } = useApp();
  const t = useT();
  const { ctx, day } = useDay(date);
  const { logs } = useDays(date, 14);
  const syncOf = useSyncViews();
  const [open, setOpen] = useState<MetricId | null>(null);
  const pulse = day.restingHr?.value ?? day.band?.heart?.avg ?? null;
  useBody({ bpm: pulse, warmth: 0.18, muscles: {}, ring: (day.steps?.value ?? 0) / ctx.stepsTarget }, { fill: 0.52, middle: 0.457, turn: 0 });

  const counts = useMemo(() => VITALS.filter((v) => v.pick(day) !== null).length, [day]);
  const connected = syncOf('steps').connected;
  const stages = day.sleep?.stages;

  return (
    <>
      <header className="hero">
        <Top><DayPick /></Top>
        <h1 tabIndex={-1}>{t('Vitals')}</h1>
        <p className="hero-line">{connected || counts ? t('{n} of {all} measurements have a value for this day.', { n: counts, all: VITALS.length }) : t('Connect your Fitbit and {all} measurements appear here.', { all: VITALS.length })}</p>
      </header>
      <Callouts
        items={[
          { id: 'sleep', spot: 'head', side: 'left', row: 'a', cool: true, icon: <IconMoon />, onClick: () => setOpen('sleep'), body: <><b className={cx('figure', !day.sleep && 'none')}>{day.sleep ? fmtMinutes(day.sleep.minutes) : t('No data')}</b><small>{t('asleep')}</small></> },
          { id: 'pulse', spot: 'heart', side: 'right', row: 'a', icon: <IconHeart />, onClick: () => setOpen('restingHr'), body: <><Figure value={day.restingHr?.value ?? null} share={0.5} empty={t('No data')} /><small>{t('resting pulse')}</small></> },
          { id: 'breaths', spot: 'stomach', side: 'left', row: 'b', cool: true, icon: <IconLung />, onClick: () => setOpen('breaths'), body: <><Figure value={day.band?.breaths ?? null} digits={1} share={0.4} empty={t('No data')} /><small>{t('breaths a minute')}</small></> },
          { id: 'steps', spot: 'footL', side: 'right', row: 'b', icon: <IconSteps />, onClick: () => setOpen('steps'), body: <><Figure value={day.steps?.value ?? null} share={(day.steps?.value ?? 0) / ctx.stepsTarget} empty={t('No data')} /><small>{t('of {n} steps', { n: fmt(ctx.stepsTarget) })}</small></> },
        ]}
        base={<button className="callout base" onClick={() => setOpen('hrv')}><IconTemp /><span><Figure value={day.band?.hrvMs ?? null} share={0.5} empty={t('No data')} /> <small>{t(day.band?.hrvMs === undefined ? 'heart rate variability' : 'ms heart rate variability')}</small></span></button>}
      />

      <div className="flow">
        <SyncCard />

        {day.band?.heartByHalfHour?.some(Boolean) && (
          <section aria-label={t('Pulse through the day')}><h2>{t('Pulse through the day')}</h2><PulseBand label={t('Heart rate')} values={day.band.heartByHalfHour} rest={day.restingHr?.value} /></section>
        )}
        {day.band?.stepsByHour?.some((x) => x !== null) && (
          <section aria-label={t('Steps by the hour')}><h2>{t('Steps by the hour')}</h2><Bars label={t('Steps')} names={HOURS} every={6} values={day.band.stepsByHour} unit={t('steps')} /></section>
        )}
        {stages && day.sleep && (
          <section aria-label={t('Last night')}>
            <h2>{t('Last night')}</h2>
            <p>{t('You slept {time}.', { time: fmtMinutes(day.sleep.minutes) })} {day.sleep.start && day.sleep.end ? t('Asleep {a}, awake {b}', { a: clockOf(day.sleep.start), b: clockOf(day.sleep.end) }) : ''}</p>
            <Split label={t('Sleep stages')} parts={(['deep', 'light', 'rem', 'awake'] as const).map((k) => ({ key: k, name: t(STAGE_NAME[k]), value: stages[k], text: fmtMinutes(stages[k]) }))} />
          </section>
        )}
        {!!day.band?.sessions?.length && <section aria-label={t('Workouts the band recorded')}><h2>{t('Workouts the band recorded')}</h2><SessionList date={date} /></section>}

        {GROUPS.map(([g, name]) => (
          <section key={g} aria-label={t(name)}>
            <h2>{t(name)}</h2>
            <ul className="vitals">
              {VITALS.filter((v) => v.group === g).map((v) => <Row key={v.id} v={v} onOpen={() => setOpen(v.id)} />)}
            </ul>
          </section>
        ))}
        <WeekOf logs={logs} />

        <section aria-label={t('What the app may read')}>
          <h2>{t('What the app may read')}</h2>
          <p className="muted">{t('Three permissions, all read only. The app can never change anything in Google Health.')}</p>
          <ul className="rows">
            {SCOPES.map(([id, title, text]) => {
              const states = VITALS.filter((v) => v.scope === id).map((v) => syncOf(v.id).record?.state);
              const missing = states.some((s) => s === 'no_permission');
              const known = states.some(Boolean);
              return <li key={id}><div><b>{t(title)}</b><small>{t(text)}</small></div><span className={cx('state', missing ? 'bad' : known && 'good')}>{missing ? t('Missing') : known ? t('Given') : t('Not checked yet')}</span></li>;
            })}
          </ul>
          <h3>{t('What it does not read')}</h3>
          <ul className="rows">
            {NOT_READ.map(([title, text]) => <li key={title}><IconLock /><div><b>{t(title)}</b><small>{t(text)}</small></div></li>)}
          </ul>
          <button className="btn soft" onClick={() => openPanel('fitbit')}>{t('Fitbit settings')}</button>
        </section>
      </div>
      {open && <VitalSheet id={open} date={date > today ? today : date} onClose={() => setOpen(null)} />}
    </>
  );
}

function Row({ v, onOpen }: { v: Vital; onOpen: () => void }) {
  const { date } = useApp();
  const t = useT();
  const { day } = useDay(date);
  const { logs } = useDays(date, 14);
  const sync = useSyncViews()(v.id);
  const value = v.pick(day);
  const state = vitalState(v, day, sync);
  return (
    <li>
      <button onClick={onOpen}>
        <span className="vital-name">{t(v.name)}<small className={cx('state', (state === 'no_permission' || state === 'error') && 'bad')}>{t(STATE_TEXT[state])}</small></span>
        <Spark values={logs.map((d) => (d ? v.pick(d) : null))} tone={v.group === 'night' ? 'cool' : 'heat'} />
        <span className="vital-value"><Figure value={value} digits={v.digits ?? 0} share={0.55} empty={t('No data')} />{value !== null && <small>{v.unit ? t(v.unit) : ''}{v.extra?.(day) && v.id !== 'sessions' ? ` ${t(v.extra(day)!)}` : ''}</small>}</span>
      </button>
    </li>
  );
}

/** Steps and burned calories against their goals, for the last two weeks. */
function WeekOf({ logs }: { logs: ReturnType<typeof useDays>['logs'] }) {
  const { date } = useApp();
  const t = useT();
  const { ctx } = useDay(date);
  const { dates } = useDays(date, 14);
  const names = dates.map((d) => String(Number(d.slice(8))));
  const full = dates.map(dayMonth);
  return (
    <>
      <section aria-label={t('Steps, last 14 days')}><h2>{t('Steps, last 14 days')}</h2><Bars label={t('Steps')} names={names} full={full} every={2} values={logs.map((d) => d?.steps?.value ?? null)} unit={t('steps')} target={ctx.stepsTarget} /></section>
      <section aria-label={t('Calories burned, last 14 days')}><h2>{t('Calories burned, last 14 days')}</h2><Bars label={t('Calories burned')} names={names} full={full} every={2} values={logs.map((d) => d?.kcalBurned?.value ?? null)} unit="kcal" /></section>
    </>
  );
}

/** Connection, last update and the two buttons that matter. */
export function SyncCard() {
  const { settings, sync, syncNow, openPanel } = useApp();
  const t = useT();
  const steps = useSyncViews()('steps');
  const busy = sync.status === 'syncing';
  return (
    <section className={cx('sync-card', busy && 'busy', sync.status === 'error' && 'bad')} aria-label="Fitbit">
      <div>
        <h2>Fitbit</h2>
        <p>{busy ? t('Reading your band data...') : sync.error && sync.status === 'error' ? t(SYNC_MESSAGES[sync.error]) : steps.connected && settings.lastSyncAt ? t('Connected. Last update {time}.', { time: t(timeAgo(settings.lastSyncAt)) }) : t(SYNC_MESSAGES[sync.error ?? 'not_connected'])}</p>
        {steps.connected && steps.record?.latest && <p className="small muted">{t('Newest day in Google Health: {date}.', { date: dayMonth(steps.record.latest) })}</p>}
        <p className="small muted">{t('The band gives its data to the Google Health app first. Open that app near the band, then sync here.')}</p>
      </div>
      <div className="row">
        {steps.connected ? <button className="btn" disabled={busy} onClick={() => void syncNow()}><IconSync />{t('Sync now')}</button> : <button className="btn" onClick={() => openPanel('fitbit')}>{t('Connect Fitbit')}</button>}
        {sync.error === 'reconnect' && <a className="btn" href="/api/auth/start">{t('Reconnect')}</a>}
      </div>
    </section>
  );
}

export function SyncLine() {
  const { settings, sync, syncNow, openPanel } = useApp();
  const t = useT();
  const { connected } = useSyncViews()('steps');
  const busy = sync.status === 'syncing';
  return (
    <p className="sync-line small muted">
      {busy ? t('Fitbit is syncing') : connected ? t('Fitbit synced {time}', { time: t(timeAgo(settings.lastSyncAt!)) }) : t('Fitbit is not connected')}.{' '}
      {!busy && <button className="quiet" onClick={() => (connected ? void syncNow() : openPanel('fitbit'))}>{connected ? t('Sync now') : t('Set up')}</button>}
    </p>
  );
}
