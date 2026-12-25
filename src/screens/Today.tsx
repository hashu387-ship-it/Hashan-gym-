import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Callouts } from '../body/Callouts';
import { useBody } from '../body/control';
import { FoodPicker } from '../components/FoodPicker';
import { IconDrop, IconFlame, IconHeart, IconPill, IconSteps, IconFood } from '../components/icons';
import { CoachBlock, EnergyBlock, energyOf, GoalBlock, HungrySheet, StreakBlock, useCoachLine, WeekReview } from '../components/Motivation';
import { cx, Figure, fmt, fmtMinutes, showToast } from '../components/ui';
import { DayPick, Top } from '../components/Top';
import { VitalSheet } from '../components/VitalSheet';
import { Spark } from '../components/viz';
import { WeighInSheet } from '../components/WeighIn';
import { db, type DayLog } from '../db/db';
import { saveSettings } from '../db/queries';
import { newId, useDay, useDays, useNow, useSyncViews, useWorkout } from '../day';
import { useHub } from '../hub';
import { dayTotals, twoWeekCheck } from '../logic/checks';
import { LIPO_CUTOFF_HOUR } from '../logic/context';
import { diffDays, riyadhHour } from '../logic/dates';
import { plannedHeat, recovery } from '../logic/recovery';
import { clock, clockOf, dayStops, type DayStop } from '../logic/schedule';
import { STATE_TEXT, VITALS, vitalState } from '../logic/vitals';
import { SLOT_LABEL } from '../plan/foods';
import { SESSIONS } from '../plan/program';
import type { DayContext, MealSlot, Settings } from '../plan/types';
import { useApp, useT } from '../state';
import { wakeSound } from '../lib/sound';
import { useVoice } from '../voice';
import { SYNC_MESSAGES } from '../sync/client';
import type { MetricId } from '../sync/metrics';
import { SyncLine } from './Vitals';

const PLACE = { fill: 0.52, middle: 0.457, turn: -10 };

export function TodayScreen() {
  const { settings, date, today, setTab, setLive, sync, syncNow, openPanel } = useApp();
  const t = useT();
  const { ctx, day, change } = useDay(date);
  const hub = useHub();
  const work = useWorkout(date);
  const voice = useVoice(work.sessionId);
  const now = useNow();
  const { logs } = useDays(date, 14);
  const syncOf = useSyncViews();
  const adjustment = useLiveQuery(() => db.adjustments.get(date), [date]);
  const [picker, setPicker] = useState<MealSlot | null>(null);
  const [vital, setVital] = useState<MetricId | null>(null);
  const [weigh, setWeigh] = useState(false);
  const [hungry, setHungry] = useState(false);

  const isToday = date === today;
  const e = energyOf(ctx, day, hub.trained.has(date), hub.forecast.latestKg, settings);
  const session = SESSIONS[work.sessionId];
  const rest = session.kind === 'rest';
  const ids = work.gym.blocks.flatMap((b) => b.steps.flatMap((s) => (s.kind === 'exercise' ? [s.exercise.id] : [])));
  const key = ids.join(',');
  const heat = useMemo(
    () => (rest ? Object.fromEntries(recovery(hub.workouts).map((m) => [m.name, m.heat])) : plannedHeat(key.split(','))),
    [rest, key, hub.workouts],
  );
  useBody({ muscles: heat, warmth: Math.min(1, 0.12 + 0.5 * (e.burn.kcal / e.goal)), ring: e.burn.kcal / e.goal, bpm: day.restingHr?.value ?? null }, PLACE);

  const line = useCoachLine(ctx, hub);
  const stops = useMemo(() => dayStops(ctx, work.gym), [ctx, work.gym]);
  const next = isToday ? stops.find((s) => s.at > now) : undefined;
  const check = adjustment ? null : twoWeekCheck(hub.weighIns, date, settings);
  const backupDue = settings.lastBackupAt ? diffDays(today, settings.lastBackupAt.slice(0, 10)) >= 7 : hub.days.length >= 3;
  const hour = Math.floor(now / 60);
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <header className="hero">
        <Top><DayPick /></Top>
        <h1 tabIndex={-1}>{isToday ? `${t(hello)}, Hashan` : t(ctx.label)}</h1>
        <p className="hero-line">{line}</p>
      </header>
      <Callouts
        items={[
          { id: 'eaten', spot: 'stomach', side: 'left', row: 'a', icon: <IconFood />, onClick: () => setTab('fuel'), body: <><Figure value={e.eaten} share={e.eaten / ctx.kcalTarget} /><small>{t('of {n} kcal eaten', { n: fmt(ctx.kcalTarget) })}</small></> },
          { id: 'pulse', spot: 'heart', side: 'right', row: 'a', icon: <IconHeart />, onClick: () => setVital('restingHr'), body: <><Figure value={day.restingHr?.value ?? null} share={0.4} empty={t('No data')} /><small>{t('resting pulse')}</small></> },
          { id: 'water', spot: 'handR', side: 'left', row: 'b', cool: true, icon: <IconDrop />, onClick: () => setTab('fuel'), body: <><Figure value={day.waterMl / 1000} digits={2} share={day.waterMl / ctx.waterTargetMl} /><small>{t('of {n} L water', { n: ctx.waterTargetMl / 1000 })}</small></> },
          { id: 'steps', spot: 'footL', side: 'right', row: 'b', icon: <IconSteps />, onClick: () => setVital('steps'), body: <><Figure value={day.steps?.value ?? null} share={(day.steps?.value ?? 0) / ctx.stepsTarget} empty={t('No data')} /><small>{t('of {n} steps', { n: fmt(ctx.stepsTarget) })}</small></> },
        ]}
        base={<button className="callout base" onClick={() => setVital('kcal')} aria-label={t('Calories burned')}><IconFlame /><span><Figure value={e.burn.kcal} share={e.burn.kcal / e.goal} /> <small>{t('of {n} kcal burned', { n: fmt(e.goal) })}, {e.burn.measured ? t('from Fitbit') : t('energy.estimated')}</small></span></button>}
      />

      <div className="flow">
        {next && <NextUp stop={next} now={now} title={stopTitle(next, t, session.title)} />}
        {sync.status === 'error' && sync.error && (
          <div className="note">
            <p>{t(SYNC_MESSAGES[sync.error])}</p>
            {sync.error === 'reconnect' ? <a className="btn soft" href="/api/auth/start">{t('Reconnect')}</a> : <button className="btn soft" onClick={() => void syncNow()}>{t('Try again')}</button>}
          </div>
        )}
        {backupDue && <div className="note"><p>{t('No backup in the last 7 days.')}</p><button className="btn soft" onClick={() => openPanel('backup')}>{t('Back up now')}</button></div>}
        {check && <CheckBlock date={date} check={check} settings={settings} />}

        <section className="timeline" aria-label={t('Your day')}>
          <h2>{isToday ? t('Your day') : t('The day')}</h2>
          <ol>
            {stops.map((s) => (
              <Stop key={s.id} stop={s} title={stopTitle(s, t, session.title)} state={stopDone(s, day, hub.trained.has(date), hub.weighIns.some((w) => w.date === date)) ? 'done' : s === next ? 'next' : isToday ? (s.at < now ? 'past' : 'later') : date < today ? 'past' : 'later'}>
                <StopBody stop={s} ctx={ctx} day={day} settings={settings} isToday={isToday} change={change} work={work}
                  onFood={setPicker} onSleep={() => setVital('sleep')} onWeigh={() => setWeigh(true)} onTrain={() => setTab('train')} onLive={() => { wakeSound(); voice.intro(); setTab('train'); setLive(true); }} />
              </Stop>
            ))}
          </ol>
          <button className="btn soft wide" onClick={() => setHungry(true)}>{t('hungry.button')}</button>
        </section>

        <section aria-label={t('Body numbers')}>
          <h2>{t('Body numbers')}</h2>
          <div className="numbers">
            {(['sleep', 'restingHr', 'hrv', 'zoneMin', 'activeMin', 'distance'] as MetricId[]).map((id) => {
              const v = VITALS.find((x) => x.id === id)!;
              const value = v.pick(day);
              const state = vitalState(v, day, syncOf(id));
              return (
                <button key={id} className="number" onClick={() => setVital(id)}>
                  <span>{t(v.name)}</span>
                  {id === 'sleep' && day.sleep ? <b className="figure" style={{ '--p': Math.min(1, day.sleep.minutes / 450) } as CSSProperties}>{fmtMinutes(day.sleep.minutes)}</b> : <span><Figure value={value} digits={v.digits} share={0.5} empty={t('No data')} />{value !== null && <small> {t(v.unit)}</small>}</span>}
                  <Spark values={logs.map((d) => (d ? v.pick(d) : null))} tone={v.group === 'night' ? 'cool' : 'heat'} />
                  <small className="muted">{t(STATE_TEXT[state])}</small>
                </button>
              );
            })}
          </div>
        </section>

        <EnergyBlock ctx={ctx} e={e} />
        <CoachBlock ctx={ctx} day={day} hub={hub} isToday={isToday} />
        <GoalBlock hub={hub} />
        <StreakBlock hub={hub} />
        <WeekReview hub={hub} date={date} />
        <SyncLine />
      </div>

      {vital && <VitalSheet id={vital} date={date} onClose={() => setVital(null)} />}
      {weigh && <WeighInSheet date={date} onClose={() => setWeigh(false)} />}
      {hungry && <HungrySheet onClose={() => setHungry(false)} />}
      {picker && (
        <FoodPicker slot={picker} settings={settings} onClose={() => setPicker(null)} onAdd={async (item) => {
          await change((d) => ({ ...d, meals: [...d.meals, { ...item, id: newId(), slot: picker }] }));
          showToast(t('Added {name}', { name: item.name }));
        }} />
      )}
    </>
  );
}

const TITLES: Record<DayStop['id'], string> = {
  wake: 'Wake up', weigh: 'Weigh-in and photos', lipo: 'Lipo 6, 1 capsule', breakfast: 'Breakfast', lunch: 'Lunch and a 10 minute walk', snack: 'Snack', gym: 'Gym', dinner: 'Dinner',
  screens: 'Screens away', sleep: 'Sleep', suhoor: 'Suhoor', iftar: 'Iftar', main: 'Main meal', afterGym: 'After the gym',
};
const HINTS: Partial<Record<DayStop['id'], string>> = {
  lunch: 'Protein first: tikka, tandoori or grilled fish, salad, 1 chapati.',
  snack: 'Whey shake or Greek yogurt. It is your fuel for the gym.',
  dinner: 'Grilled chicken or fish with vegetables. Finish 2 hours before sleep.',
  suhoor: '3-egg omelette, 2 chapatis, laban and 750 ml of water. Finish before Fajr.',
  iftar: 'Dates, water and lentil soup first. Check your prayer app for the exact time.',
  main: 'Protein first, then vegetables, then a small portion of rice.',
  afterGym: 'Whey shake or laban, and a big glass of water.',
};
const stopTitle = (s: DayStop, t: ReturnType<typeof useT>, session: string) => (s.id === 'gym' ? t(session) : t(TITLES[s.id]));
const isMeal = (id: string): id is MealSlot => id in SLOT_LABEL;

function stopDone(s: DayStop, day: DayLog, trained: boolean, weighed: boolean): boolean {
  if (isMeal(s.id)) return day.meals.some((m) => m.slot === s.id);
  return s.id === 'gym' ? trained : s.id === 'lipo' ? Boolean(day.lipoTakenAt) : s.id === 'weigh' ? weighed : s.id === 'wake' ? Boolean(day.sleep) : false;
}

function NextUp({ stop, now, title }: { stop: DayStop; now: number; title: string }) {
  const t = useT();
  const left = Math.max(1, Math.round(stop.at - now));
  return (
    <section className="next-up" aria-label={t('Next')}>
      <span>{t('Next, in {time}', { time: fmtMinutes(left) })}</span>
      <b>{title}</b>
      <time>{clock(stop.at)}</time>
    </section>
  );
}

function Stop({ stop, title, state, children }: { stop: DayStop; title: string; state: string; children: ReactNode }) {
  const t = useT();
  return (
    <li className={cx('stop', state)}>
      <time>{clock(stop.at)}</time>
      <i className="node" aria-hidden="true" />
      <div>
        <h3>{title}{state === 'done' && <span className="sr"> ({t('done')})</span>}</h3>
        {children}
      </div>
    </li>
  );
}

function StopBody({ stop, ctx, day, settings, isToday, change, work, onFood, onSleep, onWeigh, onTrain, onLive }: {
  stop: DayStop; ctx: DayContext; day: DayLog; settings: Settings; isToday: boolean; change: (fn: (d: DayLog) => DayLog) => Promise<DayLog>; work: ReturnType<typeof useWorkout>;
  onFood: (s: MealSlot) => void; onSleep: () => void; onWeigh: () => void; onTrain: () => void; onLive: () => void;
}) {
  const t = useT();
  const { id } = stop;
  if (isMeal(id)) {
    const items = day.meals.filter((m) => m.slot === id);
    const sum = dayTotals(items);
    const usual = dayTotals(settings.defaultBreakfast.map((b) => ({ ...b, id: '', slot: 'breakfast' as const })));
    return (
      <>
        {items.length > 0 ? <p>{items.map((m) => (m.qty === 1 ? m.name : `${m.name} x${m.qty}`)).join(', ')}. <b>{fmt(sum.kcal)} kcal, {fmt(sum.protein)} g {t('protein')}</b></p> : HINTS[id] && <p className="muted">{t(HINTS[id]!)}</p>}
        <div className="row">
          {id === 'breakfast' && !items.length && (
            <button className="btn" onClick={() => void change((d) => ({ ...d, meals: [...d.meals, ...settings.defaultBreakfast.map((b) => ({ ...b, id: newId(), slot: 'breakfast' as const }))] }))}>{t('Add usual breakfast, {kcal} kcal', { kcal: usual.kcal })}</button>
          )}
          <button className="btn soft" aria-label={`${t('Add food')}: ${t(SLOT_LABEL[id])}`} onClick={() => onFood(id)}>{t('Add food')}</button>
        </div>
      </>
    );
  }
  switch (id) {
    case 'wake':
      return (
        <>
          <p className="muted">{t('A big glass of water and some daylight.')} {day.sleep ? <b>{t('You slept {time}.', { time: fmtMinutes(day.sleep.minutes) })}</b> : null}</p>
          {!day.sleep && <button className="btn soft" onClick={onSleep}>{t('Add your sleep')}</button>}
        </>
      );
    case 'weigh':
      return <><p className="muted">{t('Friday morning, after the toilet and before food or water.')}</p><button className="btn soft" onClick={onWeigh}>{t('Weigh in')}</button></>;
    case 'lipo': {
      const late = isToday && riyadhHour() >= LIPO_CUTOFF_HOUR;
      return (
        <>
          <p className="muted"><IconPill /> {day.lipoTakenAt ? t('Taken at {time}.', { time: clockOf(day.lipoTakenAt) }) : late ? t('Skip today. It is after 10 AM, so it would hurt your sleep.') : t('Before 10 AM, between meals. No tea or coffee after 12.')}</p>
          {day.lipoTakenAt
            ? <button className="btn soft" onClick={() => void change((d) => ({ ...d, lipoTakenAt: undefined }))}>{t('Undo')}</button>
            : !late && <button className="btn soft" onClick={() => void change((d) => ({ ...d, lipoTakenAt: new Date().toISOString() }))}>{t('Taken')}</button>}
        </>
      );
    }
    case 'gym': {
      const session = SESSIONS[work.sessionId];
      const steps = work.gym.blocks.flatMap((b) => b.steps);
      if (session.kind === 'rest') {
        return <><p className="muted">{t('Rest day. A 30 minute walk and 8 minutes of easy stretching, together {steps} steps today.', { steps: fmt(ctx.stepsTarget) })}</p><button className="btn soft" onClick={onTrain}>{t('See every step')}</button></>;
      }
      const started = work.log && (work.log.sets.some((s) => s.done) || (work.log.steps ?? []).length > 0);
      return (
        <>
          <p className="muted">{t(session.focus)}. {t('{n} exercises, about {min} minutes, done by {time}.', { n: steps.filter((s) => s.kind === 'exercise').length, min: Math.round(work.gym.end - work.gym.start), time: clock(work.gym.end) })}</p>
          <div className="row">
            {isToday && <button className="btn" onClick={onLive}>{started ? t('Continue the workout') : t('Start the workout')}</button>}
            <button className="btn soft" onClick={onTrain}>{t('See every step')}</button>
          </div>
        </>
      );
    }
    case 'screens':
      return <p className="muted">{t('Phone away, lights low. No tea or coffee since noon.')}</p>;
    default:
      return <p className="muted">{t('Wake up at {time}.', { time: clock(60 * Number(ctx.wake.slice(0, 2)) + Number(ctx.wake.slice(3))) })}</p>;
  }
}

function CheckBlock({ date, check, settings }: { date: string; check: NonNullable<ReturnType<typeof twoWeekCheck>>; settings: Settings }) {
  const t = useT();
  const save = (accepted: boolean, change: boolean) => db.adjustments.put({ date, fromKcal: check.fromKcal, toKcal: change ? check.toKcal : check.fromKcal, stepsDelta: change ? check.stepsDelta : 0, rate: check.rate, accepted });
  return (
    <section className="note" aria-label={t('Two-week check')}>
      <h2>{t('Two-week check')}</h2>
      <p>{t(check.message)}</p>
      <div className="row">
        {check.suggestion !== 'keep' && (
          <button className="btn" onClick={async () => {
            await save(true, true);
            await saveSettings({ kcalTarget: check.toKcal, stepsBonus: settings.stepsBonus + check.stepsDelta });
            showToast(t('New target saved'));
          }}>{t('Accept')}</button>
        )}
        <button className="btn soft" onClick={() => void save(check.suggestion === 'keep', false)}>{check.suggestion === 'keep' ? 'OK' : t('Ignore')}</button>
      </div>
    </section>
  );
}
