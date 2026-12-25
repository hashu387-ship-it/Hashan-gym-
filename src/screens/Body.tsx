/** The body: which muscles still recover, how the figure changes on the way to the goal, weight, photos, strength and badges. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useBody } from '../body/control';
import { BodyCheckin } from '../components/BodyCheckin';
import { IconClose, IconScale } from '../components/icons';
import { BadgeBlock, GoalBlock } from '../components/Motivation';
import { Top } from '../components/Top';
import { calm, Figure, fmt, Segmented, showToast } from '../components/ui';
import { Trend } from '../components/viz';
import { WeighInSheet } from '../components/WeighIn';
import { db, type DayLog, type WorkoutLog } from '../db/db';
import { useHub } from '../hub';
import { useMuscleName } from '../i18n/exercises';
import { bmi, dayTotals, planLine, targetWeightAt } from '../logic/checks';
import { dayContext } from '../logic/context';
import { addDays, dayMonth, dayName, diffDays } from '../logic/dates';
import { EASY, recovery, weekVolume } from '../logic/recovery';
import { bestE1rm } from '../logic/strength';
import { CLIPS } from '../plan/clips';
import { EXERCISE_BY_ID } from '../plan/exercises';
import { SESSIONS, WEEK_SCHEDULE } from '../plan/program';
import type { Settings } from '../plan/types';
import { useApp, useT } from '../state';

type View = 'muscles' | 'time';

export function BodyScreen() {
  const { settings, today } = useApp();
  const t = useT();
  const muscleName = useMuscleName();
  const hub = useHub();
  const [view, setView] = useState<View>('muscles');
  const [back, setBack] = useState(false);
  const [muscle, setMuscle] = useState<string | null>(null);
  const now = hub.forecast.latestKg;
  const [kg, setKg] = useState<number | null>(null);
  const [weigh, setWeigh] = useState(false);
  const adjustments = useLiveQuery(() => db.adjustments.orderBy('date').reverse().toArray(), []) ?? [];

  const states = useMemo(() => recovery(hub.workouts), [hub.workouts]);
  const volume = useMemo(() => weekVolume(hub.workouts, today), [hub.workouts, today]);
  const heat = Object.fromEntries(states.map((m) => [m.name, m.heat]));
  const shown = kg ?? now;
  const pick = useCallback((m: string | null) => setMuscle(m), []);
  useBody(
    view === 'time' ? { kg: shown, warmth: 0.3, ring: 0 } : { muscles: muscle ? { ...heat, [muscle]: Math.max(0.55, heat[muscle] ?? 0) } : heat, warmth: 0.16, ring: 0 },
    view === 'time' ? { fill: 0.47, middle: 0.445, turn: 38 } : { fill: 0.5, middle: 0.465, turn: back ? 180 : 0, muscle },
    view === 'muscles' ? pick : undefined,
  );

  const plan = planLine(settings);
  const points = [
    ...(hub.weighIns.some((w) => w.date <= settings.startDate) ? [] : [{ date: settings.startDate, value: settings.startWeightKg }]),
    ...hub.weighIns.map((w) => ({ date: w.date, value: w.kg })),
  ];
  const from = points.reduce((a, p) => (p.date < a ? p.date : a), settings.startDate);
  const waist = hub.weighIns.filter((w) => w.waistCm).map((w) => ({ date: w.date, value: w.waistCm! }));
  const lost = Math.round((settings.startWeightKg - now) * 10) / 10;

  return (
    <>
      <header className="hero body-hero">
        <Top />
        <h1 tabIndex={-1}>{t('Your body')}</h1>
        <Segmented<View> label={t('What the figure shows')} value={view} onChange={(v) => { setView(v); setMuscle(null); }} options={[['muscles', t('Muscles')], ['time', t('Time machine')]]} />
        <div className="hero-foot">
          {view === 'time'
            ? <TimeMachine kg={shown} now={now} settings={settings} onChange={setKg} />
            : muscle
              ? <MuscleCard name={muscle} state={states.find((m) => m.name === muscle)} sets={volume.find((v) => v.name === muscle)?.sets ?? 0} settings={settings} onClose={() => setMuscle(null)} />
              : (
                <div className="hero-note">
                  <div className="ramp" aria-hidden="true"><span>{t('Rested')}</span><i /><span>{t('Just trained')}</span></div>
                  <Segmented<'front' | 'back'> label={t('Turn the figure')} value={back ? 'back' : 'front'} onChange={(v) => setBack(v === 'back')} options={[['front', t('Front')], ['back', t('Back')]]} />
                </div>
              )}
        </div>
      </header>

      <div className="flow">
        <section aria-label={t('Muscle recovery')}>
          <h2>{t('Muscle recovery')}</h2>
          <p>{states.length ? t('Hot muscles are still recovering. {name} needs {h} more hours.', { name: muscleName(states[0].name), h: states[0].hoursLeft }) : t('All muscles are rested. Tap one on the figure to see what trains it.')}</p>
          {states.length ? (
            <ul className="rows recover">
              {states.map((m) => (
                <li key={m.name}><button onClick={() => { setView('muscles'); setMuscle(m.name); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><span>{muscleName(m.name)}</span><i style={{ '--v': m.heat } as CSSProperties} /><small>{m.hoursLeft > 0 ? t('ready in {h} h', { h: m.hoursLeft }) : t('ready')}</small></button></li>
              ))}
            </ul>
          ) : <p className="muted">{t('No sets logged in the last four days, so everything is rested.')}</p>}
          <p className="small muted">{t('Worked out from the sets you log. A guide, not a measurement.')}</p>
        </section>

        <section aria-label={t('Weight')}>
          <div className="spread"><h2>{t('Weight')}</h2><button className="btn" onClick={() => setWeigh(true)}><IconScale />{t('Weigh in')}</button></div>
          <dl className="facts">
            <div><dt>{t('Now')}</dt><dd><Figure value={now} digits={1} share={0.8} className="big" /> kg</dd></div>
            <div><dt>{t('Since {kg} kg', { kg: settings.startWeightKg })}</dt><dd>{lost > 0 ? `-${lost}` : lost < 0 ? `+${-lost}` : 0} kg</dd></div>
            <div><dt>BMI</dt><dd>{bmi(now, settings.heightCm)}</dd></div>
          </dl>
          <Trend label={t('Weight')} points={points} plan={plan.map((p) => ({ date: p.date, value: p.kg }))} planName={t('Plan')} from={from} to={addDays(plan[3].date, 14)} unit="kg" />
          <p className="small muted">{t('The dashed line is the plan: {a} kg before Ramadan, {b} kg after it, and {c} kg by {date}. Target today: {d} kg.', { a: plan[1].kg, b: plan[2].kg, c: settings.goalWeightKg, date: dayMonth(plan[3].date), d: targetWeightAt(today, settings) })}</p>
          {hub.weighIns.length > 0 && (
            <ul className="rows">
              {[...hub.weighIns].reverse().slice(0, 6).map((w) => (
                <li key={w.date}><div><b>{w.kg} kg</b><small>{dayMonth(w.date)}{w.waistCm ? `, ${t('waist')} ${w.waistCm} cm` : ''}</small></div>
                  <button className="btn soft" aria-label={`${t('Delete')} ${w.date}`} onClick={async () => { await db.weighIns.delete(w.date); showToast(t('Weigh-in deleted')); }}>{t('Delete')}</button></li>
              ))}
            </ul>
          )}
        </section>

        <GoalBlock hub={hub} full />

        {waist.length > 1 && (
          <section aria-label={t('Waist')}><h2>{t('Waist')}</h2><Trend label={t('Waist')} points={waist} from={waist[0].date} to={waist.at(-1)!.date} unit="cm" height={150} /></section>
        )}

        <BodyCheckin weighIns={hub.weighIns} />
        <Strength workouts={hub.workouts} />

        <section aria-label={t('Hard sets this week')}>
          <h2>{t('Hard sets this week')}</h2>
          {volume.length ? (
            <ul className="volume">
              {volume.map((v) => <li key={v.name}><span>{muscleName(v.name)}</span><i style={{ '--v': v.sets / Math.max(12, volume[0].sets) } as CSSProperties} /><b>{fmt(v.sets, v.sets % 1 ? 1 : 0)}</b></li>)}
            </ul>
          ) : <p className="muted">{t('Tick off your sets in Train and the last 7 days show here, muscle by muscle.')}</p>}
          {volume.length > 0 && <p className="small muted">{t('8 to 12 hard sets a week keep a muscle while you lose fat. A helping muscle counts for its share.')}</p>}
        </section>

        <BadgeBlock hub={hub} />
        <WeeklyTable days={hub.days} workouts={hub.workouts} />

        {adjustments.length > 0 && (
          <section aria-label={t('Two-week checks')}>
            <h2>{t('Two-week checks')}</h2>
            <ul className="rows">
              {adjustments.map((a) => (
                <li key={a.date}><div><b>{dayMonth(a.date)}</b><small>{t('{kg} kg lost a week', { kg: a.rate })}</small></div>
                  <span>{a.accepted ? (a.toKcal !== a.fromKcal ? t('{a} to {b} kcal', { a: a.fromKcal, b: a.toKcal }) : a.stepsDelta ? t('+{n} steps', { n: a.stepsDelta }) : t('On track')) : t('Ignored')}</span></li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {weigh && <WeighInSheet date={today} onClose={() => setWeigh(false)} />}
    </>
  );
}

/** Slides the outer layer of the figure from the start weight to the goal. */
function TimeMachine({ kg, now, settings, onChange }: { kg: number; now: number; settings: Settings; onChange: (kg: number | null) => void }) {
  const t = useT();
  const plan = planLine(settings);
  const when = plan.reduce<string | null>((found, p, i) => {
    if (found || i === 0) return found;
    const a = plan[i - 1];
    if (kg < p.kg) return null;
    return a.kg === p.kg ? a.date : addDays(a.date, Math.round((diffDays(p.date, a.date) * (a.kg - Math.min(kg, a.kg))) / (a.kg - p.kg)));
  }, null);
  const isNow = Math.abs(kg - now) < 0.05;
  // Shows the whole way once when it opens, then rests on the weight of today.
  const show = useRef<number>();
  const stop = () => cancelAnimationFrame(show.current ?? 0);
  useEffect(() => {
    if (calm()) return;
    const top = Math.max(settings.startWeightKg, now);
    const start = performance.now();
    const step = (at: number) => {
      const p = Math.min(1, (at - start) / 5200);
      const wave = p < 0.55 ? p / 0.55 : 1 - (p - 0.55) / 0.45;
      const smooth = wave * wave * (3 - 2 * wave);
      const from = p < 0.55 ? top : now;
      onChange(p >= 1 ? null : Math.round((from - (from - settings.goalWeightKg) * smooth) * 10) / 10);
      if (p < 1) show.current = requestAnimationFrame(step);
    };
    show.current = requestAnimationFrame(step);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="time">
      <p className="time-now"><Figure value={kg} digits={1} share={(settings.startWeightKg - kg) / (settings.startWeightKg - settings.goalWeightKg)} className="huge" /> kg<br />
        <span className="muted">{isNow ? t('You now') : when ? t('About {date} on the plan', { date: dayMonth(when) }) : t('Goal')}</span></p>
      <input type="range" aria-label={t('Weight to show')} min={settings.goalWeightKg} max={Math.max(settings.startWeightKg, now)} step={0.1} value={kg} className="reverse" onChange={(e) => { stop(); onChange(Number(e.target.value)); }} />
      <div className="spread small"><span>{Math.max(settings.startWeightKg, now)} kg</span>{!isNow && <button className="quiet" onClick={() => { stop(); onChange(null); }}>{t('Back to now')}</button>}<span>{settings.goalWeightKg} kg</span></div>
      <p className="small muted">{t('An illustration, not a scan. Every body loses fat in its own order.')}</p>
    </div>
  );
}

function MuscleCard({ name, state, sets, settings, onClose }: { name: string; state?: { heat: number; hoursLeft: number }; sets: number; settings: Settings; onClose: () => void }) {
  const t = useT();
  const muscleName = useMuscleName();
  // Every day of the week that trains this muscle, with the exercise that hits it most.
  const days = WEEK_SCHEDULE.flatMap((id, wd) => {
    const best = SESSIONS[id].items
      .map((i) => settings.swaps[i.exerciseId] ?? i.exerciseId)
      .filter((ex) => !EASY.has(ex))
      .map((ex) => ({ ex, share: CLIPS[ex]?.muscles.find((m) => m.name === name)?.share ?? 0 }))
      .filter((x) => x.share >= 0.3)
      .sort((a, b) => b.share - a.share)
      .slice(0, 2);
    return best.length ? [{ wd, names: best.map((b) => EXERCISE_BY_ID[b.ex].name) }] : [];
  });
  return (
    <div className="muscle-card">
      <div className="spread"><h2>{muscleName(name)}</h2><button className="icon-btn" aria-label={t('Close')} onClick={onClose}><IconClose /></button></div>
      <p><b>{state && state.hoursLeft > 0 ? t('Ready in {h} hours', { h: state.hoursLeft }) : t('Rested and ready')}</b>. {t('{n} hard sets in the last 7 days.', { n: fmt(sets, sets % 1 ? 1 : 0) })}</p>
      <ul className="plain-list small">{days.map((d) => <li key={d.wd}><b>{t(dayName(addDays('2026-12-27', d.wd)))}</b>: {d.names.join(', ')}</li>)}</ul>
    </div>
  );
}

const MAIN_LIFTS = ['bench-press', 'back-squat', 'lat-pulldown', 'trap-bar-deadlift'];

function Strength({ workouts }: { workouts: WorkoutLog[] }) {
  const { settings } = useApp();
  const t = useT();
  const series = MAIN_LIFTS.map((id) => {
    const actual = settings.swaps[id] ?? id;
    const byWeek = new Map<string, number>();
    for (const w of workouts) {
      const best = bestE1rm(w.sets.filter((s) => s.exerciseId === actual));
      if (best === null) continue;
      const wk = addDays(settings.startDate, Math.floor(diffDays(w.date, settings.startDate) / 7) * 7);
      byWeek.set(wk, Math.max(best, byWeek.get(wk) ?? 0));
    }
    return { ex: EXERCISE_BY_ID[actual], points: [...byWeek.entries()].sort().map(([date, value]) => ({ date, value })) };
  }).filter((s) => s.points.length);
  return (
    <section aria-label={t('Strength')}>
      <h2>{t('Strength')}</h2>
      {!series.length && <p className="muted">{t('Log your main lifts and the most you could lift once shows here each week, as an estimate.')}</p>}
      {series.map((s) => (
        <div key={s.ex.id}>
          <div className="spread"><b>{s.ex.name}</b><span>{t('{kg} kg estimated best', { kg: s.points.at(-1)!.value })}</span></div>
          {s.points.length > 1 && <Trend label={s.ex.name} points={s.points} from={s.points[0].date} to={s.points.at(-1)!.date} unit="kg" height={120} />}
        </div>
      ))}
    </section>
  );
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function WeeklyTable({ days, workouts }: { days: DayLog[]; workouts: WorkoutLog[] }) {
  const { settings, today } = useApp();
  const t = useT();
  const current = Math.floor(diffDays(today, settings.startDate) / 7);
  if (current < 0) {
    return <section><h2>{t('Weekly averages')}</h2><p className="muted">{t('Your weekly numbers appear here once the plan starts on {date}.', { date: `${t(dayName(settings.startDate))} ${dayMonth(settings.startDate)}` })}</p></section>;
  }
  const by = new Map(days.map((d) => [d.date, d]));
  const show = (v: number | null, digits = 0) => (v === null ? t('none') : fmt(v, digits));
  const rows = [];
  for (let w = current; w >= Math.max(0, current - 11); w--) {
    const start = addDays(settings.startDate, w * 7);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => d <= today);
    const logs = dates.map((d) => by.get(d)).filter((d): d is DayLog => !!d);
    const eaten = logs.filter((d) => d.meals.length).map((d) => dayTotals(d.meals));
    const planned = dates.filter((d) => SESSIONS[dayContext(d, settings).sessionId].kind !== 'rest').length;
    const mine = workouts.filter((x) => dates.includes(x.date));
    const done = new Set(mine.filter((x) => x.sets.some((s) => s.done)).map((x) => x.date)).size;
    rows.push([
      t('Week {n}', { n: w + 1 }), show(avg(eaten.map((e) => e.kcal))), show(avg(eaten.map((e) => e.protein))), show(avg(logs.filter((d) => d.steps).map((d) => d.steps!.value))),
      show(avg(logs.filter((d) => d.kcalBurned).map((d) => d.kcalBurned!.value))), show(avg(logs.filter((d) => d.sleep).map((d) => d.sleep!.minutes / 60)), 1), show(avg(logs.filter((d) => d.restingHr).map((d) => d.restingHr!.value))),
      show(avg(logs.filter((d) => d.waterMl).map((d) => d.waterMl / 1000)), 1), `${done}/${planned}`, String(mine.reduce((a, x) => a + x.sets.filter((s) => s.done).length, 0)), String(logs.filter((d) => d.lipoTakenAt).length),
    ]);
  }
  return (
    <section aria-label={t('Weekly averages')}>
      <h2>{t('Weekly averages')}</h2>
      <div className="table-wrap" tabIndex={0} role="group" aria-label={t('Weekly averages')}>
        <table>
          <thead><tr>{['Week', 'Eaten', 'Protein', 'Steps', 'Burned', 'Sleep, h', 'Resting pulse', 'Water, L', 'Gym', 'Sets', 'Lipo 6'].map((h) => <th key={h}>{t(h)}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}
