/** One Fitbit measurement in full: the day, the last two weeks, where it came from, and a way to type it in. */
import { useState } from 'react';
import { useDay, useDays, useSyncViews } from '../day';
import { dayMonth, shortDate } from '../logic/dates';
import { clock, clockOf } from '../logic/schedule';
import { ACTIVE_NAME, ecgResult, FOOD_NAME, NO_VALUE, STAGE_NAME, stateText, VITALS, vitalState, ZONE_NAME } from '../logic/vitals';
import type { MetricId } from '../sync/metrics';
import { useT } from '../state';
import { Bars, PulseBand, RouteShape, Split } from './viz';
import { Figure, fmt, fmtMinutes, NumInput, Sheet, showToast, timeAgo } from './ui';

const HOURS = Array.from({ length: 24 }, (_, i) => clock(i * 60));

export function VitalSheet({ id, date, onClose }: { id: MetricId; date: string; onClose: () => void }) {
  const t = useT();
  const v = VITALS.find((x) => x.id === id)!;
  const { ctx, day } = useDay(date);
  const { dates, logs } = useDays(date, 14);
  const sync = useSyncViews()(id);
  const value = v.pick(day);
  const state = vitalState(v, day, sync);
  const series = logs.map((d) => (d ? v.pick(d) : null));
  const band = day.band;
  const past = series.slice(0, -1).filter((x): x is number => x !== null);
  const usual = past.length >= 3 ? past.reduce((a, b) => a + b, 0) / past.length : null;
  const goal = id === 'steps' ? ctx.stepsTarget : id === 'sleep' ? 7 : undefined;
  const cool = v.group === 'night';
  return (
    <Sheet title={t(v.name)} onClose={onClose} full>
      <div className="vital-top">
        <div>
          <Figure value={value} digits={v.digits ?? 0} share={goal && value !== null ? value / goal : 0.6} className="huge" empty={t(NO_VALUE[state] ?? 'No data')} />
          {value !== null && v.unit && <span className="unit">{t(v.unit)}</span>}
        </div>
        <p className="muted">{shortDate(date)}{value !== null && v.extra?.(day) ? `, ${t(v.extra(day)!)}` : ''}</p>
        {usual !== null && value !== null && <p>{t('Your usual is {n}.', { n: `${fmt(usual, v.digits ?? 0)} ${t(v.unit)}`.trim() })}</p>}
      </div>

      {id === 'steps' && band?.stepsByHour?.some((x) => x !== null) && (
        <section><h3>{t('Hour by hour')}</h3><Bars label={t('Steps')} names={HOURS} every={6} values={band.stepsByHour} unit={t('steps')} /></section>
      )}
      {(id === 'heart' || id === 'restingHr') && band?.heartByHalfHour && (
        <section><h3>{t('Through the day')}</h3><PulseBand label={t('Heart rate')} values={band.heartByHalfHour} rest={day.restingHr?.value} /></section>
      )}
      {id === 'sleep' && day.sleep?.stages && (
        <section>
          <h3>{t('Sleep stages')}</h3>
          <Split label={t('Sleep stages')} parts={(['deep', 'light', 'rem', 'awake'] as const).map((k) => ({ key: k, name: t(STAGE_NAME[k]), value: day.sleep!.stages![k], text: fmtMinutes(day.sleep!.stages![k]) }))} />
          {day.sleep.start && day.sleep.end && <p className="small muted">{t('Asleep {a}, awake {b}', { a: clockOf(day.sleep.start), b: clockOf(day.sleep.end) })}</p>}
        </section>
      )}
      {id === 'activeMin' && band?.activeMin && (
        <section><Split label={t('Active minutes')} parts={(['light', 'moderate', 'vigorous'] as const).map((k) => ({ key: k, name: t(ACTIVE_NAME[k]), value: band.activeMin![k], text: `${band.activeMin![k]} min` }))} /></section>
      )}
      {id === 'zoneMin' && band?.zoneMin && (
        <section><Split label={t('Zone minutes')} parts={(['fatBurn', 'cardio', 'peak'] as const).map((k) => ({ key: k, name: t(ZONE_NAME[k]), value: band.zoneMin![k], text: `${band.zoneMin![k]} min` }))} /></section>
      )}
      {(id === 'sessions' || id === 'route') && band?.sessions && <SessionList date={date} onlyRoutes={id === 'route'} />}
      {id === 'ecg' && band?.ecg && (
        <ul className="rows">{band.ecg.map((e) => <li key={e.at}><div><b>{t(ecgResult(e.result))}</b><small>{clockOf(e.at)}</small></div>{e.bpm !== undefined && <span className="small">{e.bpm} bpm</span>}</li>)}</ul>
      )}
      {id === 'rhythm' && band?.rhythm && (
        <ul className="rows">{band.rhythm.map((at) => <li key={at}><div><b>{t('Irregular rhythm alert')}</b><small>{clockOf(at)}</small></div></li>)}</ul>
      )}
      {id === 'food' && band?.food && (['protein', 'carbs', 'fat'] as const).some((k) => band.food![k]) && (
        <section><Split label={t('Food')} parts={(['protein', 'carbs', 'fat'] as const).map((k) => ({ key: k, name: t(FOOD_NAME[k]), value: band.food![k] ?? 0, text: band.food![k] === undefined ? t('No data') : `${band.food![k]} g` }))} /></section>
      )}

      <section>
        <h3>{t('Last 14 days')}</h3>
        {series.some((n) => n !== null) ? (
          <Bars label={t(v.name)} names={dates.map((d) => String(Number(d.slice(8))))} full={dates.map(dayMonth)} every={2} values={series} unit={t(v.unit)} digits={v.digits} target={goal} tone={cool ? 'cool' : 'heat'} />
        ) : <p className="muted">{t('No data yet')}</p>}
      </section>

      <p>{t(v.why)}</p>
      {value === null && v.needs && <p className="muted">{t(v.needs)}</p>}
      <dl className="facts">
        <div><dt>{t('Source')}</dt><dd>{state === 'typed' ? t('Typed in by you') : v.group === 'log' ? t('From Google Health') : t('Fitbit, through Google Health')}</dd></div>
        <div><dt>{t('Status')}</dt><dd>{t(stateText(v, state))}</dd></div>
        <div><dt>{t('Last checked')}</dt><dd>{sync.record ? t(timeAgo(sync.record.checkedAt)) : t('Never')}</dd></div>
        <div><dt>{t('Newest day with data')}</dt><dd>{sync.record?.latest ? dayMonth(sync.record.latest) : t('None yet')}</dd></div>
      </dl>
      {id === 'steps' && <StepsForm key={date} date={date} />}
      {id === 'sleep' && <SleepForm key={date} date={date} />}
    </Sheet>
  );
}

export function SessionList({ date, onlyRoutes = false }: { date: string; onlyRoutes?: boolean }) {
  const t = useT();
  const { day } = useDay(date);
  const list = (day.band?.sessions ?? []).filter((s) => !onlyRoutes || s.route);
  if (!list.length) return null;
  return (
    <ul className="rows">
      {list.map((s) => (
        <li key={s.start} className={s.route && 'with-route'}>
          <div><b>{s.name}</b><small>{clockOf(s.start)}, {s.minutes} min</small></div>
          <span className="small">{[s.kcal !== undefined && `${fmt(s.kcal)} kcal`, s.avgHr !== undefined && `${s.avgHr} bpm`, s.distanceM !== undefined && `${fmt(s.distanceM / 1000, 1)} km`].filter(Boolean).join(', ') || t('No details')}</span>
          {s.route && <RouteShape points={s.route} label={t('Shape of the route')} />}
        </li>
      ))}
    </ul>
  );
}

function StepsForm({ date }: { date: string }) {
  const t = useT();
  const { day, change } = useDay(date);
  // A sync may bring a new number while he types, so his own text wins until it is saved.
  const [typed, setTyped] = useState<{ v?: number } | null>(null);
  const v = typed ? typed.v : day.steps?.value;
  const save = async (value: number | undefined) => {
    await change((d) => ({ ...d, steps: value === undefined ? undefined : { value: Math.round(value), source: 'manual' } }));
    setTyped(null);
    showToast(t('Steps saved'));
  };
  return (
    <section className="form">
      <h3>{t('Type the steps yourself')}</h3>
      <p className="small muted">{t('A typed number is never replaced by a sync. Clear it to use the Fitbit number again.')}</p>
      <div className="row">
        <NumInput ariaLabel={t('Steps')} value={v} onChange={(n) => setTyped({ v: n })} step="1" min={0} />
        <button className="btn" disabled={v === undefined} onClick={() => void save(v)}>{t('Save')}</button>
        {day.steps?.source === 'manual' && <button className="btn soft" onClick={() => void save(undefined)}>{t('Clear')}</button>}
      </div>
    </section>
  );
}

function SleepForm({ date }: { date: string }) {
  const t = useT();
  const { day, change } = useDay(date);
  const [typed, setTyped] = useState<{ h?: number; m?: number } | null>(null);
  const { h, m } = typed ?? (day.sleep ? { h: Math.floor(day.sleep.minutes / 60), m: day.sleep.minutes % 60 } : { h: undefined, m: undefined });
  const save = async (minutes: number | undefined) => {
    await change((d) => ({ ...d, sleep: minutes === undefined ? undefined : { minutes, source: 'manual' } }));
    setTyped(null);
    showToast(t('Sleep saved'));
  };
  return (
    <section className="form">
      <h3>{t('Type the sleep yourself')}</h3>
      <p className="small muted">{t('Time asleep last night. A typed number is never replaced by a sync.')}</p>
      <div className="row">
        <label className="field">{t('Hours')}<NumInput ariaLabel={t('Sleep hours')} value={h} onChange={(n) => setTyped({ h: n, m })} step="1" min={0} /></label>
        <label className="field">{t('Minutes')}<NumInput ariaLabel={t('Sleep minutes')} value={m} onChange={(n) => setTyped({ h, m: n })} step="1" min={0} /></label>
      </div>
      <div className="row">
        <button className="btn" disabled={h === undefined && m === undefined} onClick={() => void save((h ?? 0) * 60 + (m ?? 0))}>{t('Save')}</button>
        {day.sleep?.source === 'manual' && <button className="btn soft" onClick={() => void save(undefined)}>{t('Clear')}</button>}
      </div>
    </section>
  );
}
