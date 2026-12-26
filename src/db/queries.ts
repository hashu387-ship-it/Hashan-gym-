import type { SetLog } from '../logic/strength';
import { DEFAULT_SETTINGS, PLAN_FIELDS, PLAN_VERSION } from '../plan/defaults';
import type { SessionId, Settings } from '../plan/types';
import { db as defaultDb, type BandVitals, type DayLog, type FitDB, type SleepLog, type SyncRecord, type WorkoutLog } from './db';

async function readSettings(db: FitDB): Promise<Settings> {
  const s = await db.settings.get('main');
  if (s) {
    const merged = { ...DEFAULT_SETTINGS, ...s };
    // Settings written for the first plan (start 8 Nov, 1,800 kcal) move to the current plan.
    if ((s.planVersion ?? 1) < PLAN_VERSION) {
      const next = { ...merged, ...PLAN_FIELDS };
      await db.settings.put(next);
      return next;
    }
    return merged;
  }
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export function getSettings(db: FitDB = defaultDb): Promise<Settings> {
  return db.transaction('rw', db.settings, () => readSettings(db));
}

/** Reads and writes in one step, so a sync that ends during a tap never puts old settings back. */
export function saveSettings(patch: Partial<Settings>, db: FitDB = defaultDb): Promise<Settings> {
  return db.transaction('rw', db.settings, async () => {
    const next = { ...(await readSettings(db)), ...patch, id: 'main' as const };
    await db.settings.put(next);
    return next;
  });
}

export function emptyDay(date: string): DayLog {
  return { date, meals: [], waterMl: 0 };
}

export async function getDay(date: string, db: FitDB = defaultDb): Promise<DayLog> {
  return (await db.days.get(date)) ?? emptyDay(date);
}

export async function updateDay(date: string, fn: (d: DayLog) => DayLog, db: FitDB = defaultDb): Promise<DayLog> {
  return db.transaction('rw', db.days, async () => {
    const next = fn(structuredClone(await getDay(date, db)));
    await db.days.put(next);
    return next;
  });
}

export function workoutId(date: string, sessionId: SessionId): string {
  return `${date}:${sessionId}`;
}

export async function getWorkout(date: string, sessionId: SessionId, db: FitDB = defaultDb): Promise<WorkoutLog> {
  return (await db.workouts.get(workoutId(date, sessionId))) ?? { id: workoutId(date, sessionId), date, sessionId, sets: [] };
}

/** Sets from the most recent earlier workout that included this exercise. */
export async function lastSetsFor(exerciseId: string, beforeDate: string, db: FitDB = defaultDb): Promise<SetLog[]> {
  const earlier = await db.workouts.where('date').below(beforeDate).reverse().sortBy('date');
  for (const w of earlier) {
    const sets = w.sets.filter((s) => s.exerciseId === exerciseId && s.done);
    if (sets.length) return sets;
  }
  return [];
}

export interface BandDay {
  steps?: number;
  kcalBurned?: number;
  restingHr?: number;
  sleep?: Omit<SleepLog, 'source'>;
  band?: BandVitals;
}

/** Writes synced band values. Manual entries are never overwritten, and a day without data is left as it is. */
export async function applyBandData(updates: Record<string, BandDay>, db: FitDB = defaultDb): Promise<number> {
  let changed = 0;
  await db.transaction('rw', db.days, async () => {
    for (const [date, u] of Object.entries(updates)) {
      const day = await getDay(date, db);
      if (u.steps !== undefined && day.steps?.source !== 'manual') day.steps = { value: u.steps, source: 'band' };
      if (u.kcalBurned !== undefined && day.kcalBurned?.source !== 'manual') day.kcalBurned = { value: u.kcalBurned, source: 'band' };
      if (u.restingHr !== undefined && day.restingHr?.source !== 'manual') day.restingHr = { value: u.restingHr, source: 'band' };
      if (u.sleep !== undefined && day.sleep?.source !== 'manual') day.sleep = { ...u.sleep, source: 'band' };
      if (u.band) {
        // A route that was read once stays, also when it could not be read this time.
        const routes = new Map(day.band?.sessions?.map((s) => [s.start, s.route]));
        const sessions = u.band.sessions?.map((s) => (s.route || !routes.get(s.start) ? s : { ...s, route: routes.get(s.start) }));
        day.band = { ...day.band, ...u.band, ...(sessions && { sessions }) };
      }
      await db.days.put(day);
      changed++;
    }
  });
  return changed;
}

/** Remembers how each measurement did, keeping the last time it worked. */
export async function saveSyncReport(report: Omit<SyncRecord, 'okAt'>[], db: FitDB = defaultDb): Promise<void> {
  await db.transaction('rw', db.syncs, async () => {
    for (const r of report) {
      const before = await db.syncs.get(r.id);
      await db.syncs.put({
        ...r,
        okAt: r.state === 'ok' ? r.checkedAt : before?.okAt,
        latest: r.latest ?? before?.latest,
        info: r.info ?? before?.info,
      });
    }
  });
}
