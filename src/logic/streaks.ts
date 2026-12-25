import type { DayLog, WorkoutLog } from '../db/db';
import { SESSIONS } from '../plan/program';
import type { Settings } from '../plan/types';
import { dayContext } from './context';
import { dayTotals } from './checks';
import { addDays } from './dates';

export type StreakKind = 'protein' | 'steps' | 'workouts' | 'logging';

export interface Streak {
  current: number;
  best: number;
}

type DayResult = 'hit' | 'miss' | 'skip';

function judge(kind: StreakKind, date: string, day: DayLog | undefined, workedOut: boolean, s: Settings): DayResult {
  const ctx = dayContext(date, s);
  switch (kind) {
    case 'protein':
      return day && dayTotals(day.meals).protein >= 0.9 * ctx.proteinTarget ? 'hit' : 'miss';
    case 'steps':
      return day?.steps && day.steps.value >= ctx.stepsTarget ? 'hit' : 'miss';
    case 'logging':
      return day && new Set(day.meals.map((m) => m.slot)).size >= 2 ? 'hit' : 'miss';
    case 'workouts':
      // Rest days neither count nor break the streak.
      if (SESSIONS[ctx.sessionId].kind === 'rest') return 'skip';
      return workedOut ? 'hit' : 'miss';
  }
}

/**
 * Current and best streaks, counted in days from the plan start up to today.
 * Today only adds to the current streak once it is hit, so an unfinished day never breaks it.
 */
export function streaks(days: DayLog[], workouts: WorkoutLog[], s: Settings, today: string): Record<StreakKind, Streak> {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const trained = new Set(workouts.filter((w) => w.sets.some((x) => x.done)).map((w) => w.date));
  const out = {} as Record<StreakKind, Streak>;
  for (const kind of ['protein', 'steps', 'workouts', 'logging'] as StreakKind[]) {
    let run = 0;
    let best = 0;
    for (let d = s.startDate; d <= today; d = addDays(d, 1)) {
      const r = judge(kind, d, byDate.get(d), trained.has(d), s);
      if (r === 'hit') run++;
      else if (r === 'miss' && d !== today) run = 0;
      best = Math.max(best, run);
    }
    out[kind] = { current: run, best };
  }
  return out;
}
