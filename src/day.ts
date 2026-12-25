/** Shared hooks for one day of logs and one workout. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { db, type DayLog, type SyncRecord, type WorkoutLog } from './db/db';
import { emptyDay, getWorkout, lastSetsFor, updateDay, workoutId } from './db/queries';
import { dayContext } from './logic/context';
import { addDays, riyadhMinutes } from './logic/dates';
import { gymDay, usualStart, type GymDay } from './logic/schedule';
import type { SetLog } from './logic/strength';
import type { SyncView } from './logic/vitals';
import type { DayContext, SessionId } from './plan/types';
import { useApp } from './state';

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

export interface DayView {
  ctx: DayContext;
  day: DayLog;
  change: (fn: (d: DayLog) => DayLog) => Promise<DayLog>;
}

export function useDay(date: string): DayView {
  const { settings } = useApp();
  const day = useLiveQuery(() => db.days.get(date), [date]);
  const ctx = useMemo(() => dayContext(date, settings), [date, settings]);
  return { ctx, day: day?.date === date ? day : emptyDay(date), change: (fn) => updateDay(date, fn) };
}

/** The last `n` days up to `date`, with a hole where nothing was logged. */
export function useDays(date: string, n: number): { dates: string[]; logs: (DayLog | undefined)[] } {
  const found = useLiveQuery(() => db.days.where('date').between(addDays(date, 1 - n), date, true, true).toArray(), [date, n]);
  return useMemo(() => {
    const dates = Array.from({ length: n }, (_, i) => addDays(date, i + 1 - n));
    const by = new Map((found ?? []).map((d) => [d.date, d]));
    return { dates, logs: dates.map((d) => by.get(d)) };
  }, [found, date, n]);
}

/** Minutes after midnight in Riyadh, refreshed twice a minute. */
export function useNow(): number {
  const [now, setNow] = useState(() => riyadhMinutes());
  useEffect(() => {
    const id = window.setInterval(() => setNow(riyadhMinutes()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function useSyncViews(): (id: string) => SyncView {
  const { settings, sync } = useApp();
  const records = useLiveQuery(() => db.syncs.toArray(), []);
  const connected = Boolean(settings.lastSyncAt) && !['not_connected', 'reconnect', 'not_configured'].includes(sync.error ?? '');
  return useMemo(() => {
    const by = new Map((records ?? []).map((r: SyncRecord) => [r.id, r]));
    return (id) => ({ connected, syncing: sync.status === 'syncing', lastSyncAt: settings.lastSyncAt, record: by.get(id) });
  }, [records, connected, sync.status, settings.lastSyncAt]);
}

export interface WorkoutView {
  log: WorkoutLog | undefined;
  /** The saved workout has been read. Without a log it means that nothing is saved yet. */
  loaded: boolean;
  gym: GymDay;
  sessionId: SessionId;
  /** Sets from the last time, by exercise. */
  last: Record<string, SetLog[]>;
  save: (fn: (w: WorkoutLog) => WorkoutLog) => Promise<void>;
  logSet: (s: SetLog) => Promise<void>;
  toggleStep: (id: string, on?: boolean) => Promise<void>;
  start: () => Promise<void>;
}

/** The session of the date in view, with its minute plan and everything that was ticked off. */
export function useWorkout(date: string): WorkoutView {
  const { settings, picked } = useApp();
  const ctx = useMemo(() => dayContext(date, settings), [date, settings]);
  const sessionId = picked[date] ?? ctx.sessionId;
  const id = workoutId(date, sessionId);
  const found = useLiveQuery(async () => ({ id, log: await db.workouts.get(id) }), [id]);
  const loaded = found?.id === id;
  const log = loaded ? found.log : undefined;
  const gym = useMemo(() => {
    const begun = log?.startedAt ? riyadhMinutes(new Date(log.startedAt)) : usualStart({ phase: ctx.phase, sessionId });
    return gymDay(ctx, sessionId, settings, begun);
  }, [ctx, sessionId, settings, log?.startedAt]);
  const ids = gym.blocks.flatMap((b) => b.steps.flatMap((s) => (s.kind === 'exercise' ? [s.exercise.id] : []))).join(',');
  const last = useLiveQuery(async () => {
    const out: Record<string, SetLog[]> = {};
    for (const id of ids.split(',').filter(Boolean)) out[id] = await lastSetsFor(id, date);
    return out;
  }, [ids, date]) ?? {};
  const save = async (fn: (w: WorkoutLog) => WorkoutLog) => {
    await db.transaction('rw', db.workouts, async () => {
      await db.workouts.put(fn(await getWorkout(date, sessionId)));
    });
  };
  return {
    log, loaded, gym, sessionId, last, save,
    logSet: (s) => save((w) => ({ ...w, sets: [...w.sets.filter((x) => !(x.exerciseId === s.exerciseId && x.setIndex === s.setIndex)), s] })),
    toggleStep: (id, on) => save((w) => {
      const has = w.steps?.includes(id) ?? false;
      const want = on ?? !has;
      return want === has ? w : { ...w, steps: want ? [...(w.steps ?? []), id] : (w.steps ?? []).filter((x) => x !== id) };
    }),
    start: () => save((w) => (w.startedAt ? w : { ...w, startedAt: new Date().toISOString() })),
  };
}
