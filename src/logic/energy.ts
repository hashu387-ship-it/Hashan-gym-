import type { DayContext, Settings } from '../plan/types';

/** Resting burn (Mifflin-St Jeor, male). */
export function bmr(kg: number, s: Pick<Settings, 'heightCm' | 'age'>): number {
  return Math.round(10 * kg + 6.25 * s.heightCm - 5 * s.age + 5);
}

/** Calories to burn in a day: the intake target plus the planned gap (1,200 kcal on training days, 800 on rest days). */
export function burnGoal(ctx: Pick<DayContext, 'kcalTarget' | 'sessionId' | 'phase'>): number {
  if (ctx.phase === 'ramadan') return ctx.kcalTarget + 600;
  return ctx.kcalTarget + (ctx.sessionId === 'rest' ? 800 : 1200);
}

export interface Burn {
  kcal: number;
  /** true when it comes from the Fitbit, false when estimated from steps and the workout */
  measured: boolean;
}

/**
 * Calories burned in a day. Uses the Fitbit total when synced; otherwise estimates:
 * resting burn x 1.15 (desk job) + steps x 0.04 kcal (scaled to body weight) + 300 kcal for a finished workout.
 */
export function burned(opts: { fitbitKcal?: number; steps?: number; workoutDone: boolean; kg: number; s: Pick<Settings, 'heightCm' | 'age'> }): Burn {
  if (opts.fitbitKcal && opts.fitbitKcal > 0) return { kcal: Math.round(opts.fitbitKcal), measured: true };
  const base = bmr(opts.kg, opts.s) * 1.15;
  const walk = (opts.steps ?? 0) * 0.04 * (opts.kg / 96);
  return { kcal: Math.round(base + walk + (opts.workoutDone ? 300 : 0)), measured: false };
}

/** kg of fat per week for a daily calorie gap (7,700 kcal per kg). */
export function kgPerWeek(dailyGap: number): number {
  return Math.round(((dailyGap * 7) / 7700) * 100) / 100;
}
