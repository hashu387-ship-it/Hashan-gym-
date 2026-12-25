import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { db, type DayLog, type WorkoutLog } from './db/db';
import type { WeighIn } from './logic/checks';
import { badges, type Badge } from './logic/badges';
import { forecastGoal, type Forecast } from './logic/forecast';
import { streaks, type Streak, type StreakKind } from './logic/streaks';
import { useApp } from './state';

export interface Hub {
  loaded: boolean;
  days: DayLog[];
  weighIns: WeighIn[];
  workouts: WorkoutLog[];
  trained: Set<string>;
  streaks: Record<StreakKind, Streak>;
  badges: Badge[];
  forecast: Forecast;
}

/** Everything the motivation features need, computed once from the on-phone data. */
export function useHub(): Hub {
  const { settings, today } = useApp();
  const days = useLiveQuery(() => db.days.toArray(), []);
  const weighIns = useLiveQuery(() => db.weighIns.orderBy('date').toArray(), []);
  const workouts = useLiveQuery(() => db.workouts.toArray(), []);
  return useMemo(() => {
    const d = days ?? [];
    const w = weighIns ?? [];
    const wk = workouts ?? [];
    const st = streaks(d, wk, settings, today);
    return {
      loaded: days !== undefined && weighIns !== undefined && workouts !== undefined,
      days: d,
      weighIns: w,
      workouts: wk,
      trained: new Set(wk.filter((x) => x.sets.some((s) => s.done)).map((x) => x.date)),
      streaks: st,
      badges: badges({ weighIns: w, workouts: wk, days: d, streaks: st }, settings),
      forecast: forecastGoal(w, today, settings),
    };
  }, [days, weighIns, workouts, settings, today]);
}
