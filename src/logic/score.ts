import type { DayLog } from '../db/db';
import type { DayContext } from '../plan/types';
import { dayTotals } from './checks';

export type ScorePart = 'calories' | 'protein' | 'steps' | 'workout' | 'water';

export const SCORE_MAX: Record<ScorePart, number> = { calories: 25, protein: 25, steps: 20, workout: 20, water: 10 };

export interface DayScore {
  total: number;
  parts: Record<ScorePart, number>;
  /** The part furthest from its maximum, for the tip */
  weakest: ScorePart;
}

/**
 * A day out of 100: calories near target (25), protein (25), steps (20), workout done or rest day (20), water (10).
 * Eating far below target loses calorie points too, because it costs muscle and energy.
 */
export function dayScore(day: DayLog, ctx: DayContext, workoutDone: boolean): DayScore {
  const eaten = dayTotals(day.meals);
  const logged = day.meals.length > 0;
  const diff = eaten.kcal - ctx.kcalTarget;
  const calories = !logged ? 0 : diff > 0 ? Math.max(0, 25 * (1 - diff / 400)) : Math.max(0, 25 * (1 - Math.max(0, -diff - 150) / 500));
  const protein = 25 * Math.min(1, eaten.protein / ctx.proteinTarget);
  const steps = 20 * Math.min(1, (day.steps?.value ?? 0) / ctx.stepsTarget);
  const workout = ctx.sessionId === 'rest' || workoutDone ? 20 : 0;
  const water = 10 * Math.min(1, day.waterMl / ctx.waterTargetMl);
  const parts: Record<ScorePart, number> = {
    calories: Math.round(calories),
    protein: Math.round(protein),
    steps: Math.round(steps),
    workout,
    water: Math.round(water),
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  const weakest = (Object.keys(parts) as ScorePart[]).reduce((w, k) => (parts[k] / SCORE_MAX[k] < parts[w] / SCORE_MAX[w] ? k : w), 'calories' as ScorePart);
  return { total, parts, weakest };
}
