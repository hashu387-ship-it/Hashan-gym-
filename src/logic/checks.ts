import type { MealItem, Settings } from '../plan/types';
import { CALORIE_FLOOR, dayContext } from './context';
import { addDays, diffDays, weekday } from './dates';

export interface WeighIn {
  date: string;
  kg: number;
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
}

export function dayTotals(meals: MealItem[]): { kcal: number; protein: number } {
  let kcal = 0;
  let protein = 0;
  for (const m of meals) {
    kcal += m.kcal * m.qty;
    protein += m.protein * m.qty;
  }
  return { kcal: Math.round(kcal), protein: Math.round(protein * 10) / 10 };
}

export type Suggestion = 'lower' | 'steps' | 'raise' | 'keep';

export interface CheckResult {
  date: string;
  /** kg lost per week over the last two weeks (positive = losing) */
  rate: number;
  suggestion: Suggestion;
  fromKcal: number;
  toKcal: number;
  stepsDelta: number;
  message: string;
}

const CHECK_WEEKS = [4, 6];

/** True when the two-week check runs on this date: Friday of weeks 4 and 6 before Ramadan, then every other Friday after Eid. */
export function isCheckDay(date: string, s: Settings): boolean {
  if (weekday(date) !== 5) return false;
  const ctx = dayContext(date, s);
  if (ctx.phase === 'foundation' || ctx.phase === 'build') return ctx.week !== null && CHECK_WEEKS.includes(ctx.week);
  if (ctx.phase === 'continue') {
    // first Friday on or after the continue phase starts, then every 14 days
    let first = addDays(s.ramadanEnd, 4);
    while (weekday(first) !== 5) first = addDays(first, 1);
    const since = diffDays(date, first);
    return since >= 0 && since % 14 === 0;
  }
  return false;
}

function weighInNear(weighIns: WeighIn[], date: string, tolerance: number): WeighIn | undefined {
  let best: WeighIn | undefined;
  for (const w of weighIns) {
    const gap = Math.abs(diffDays(w.date, date));
    if (gap <= tolerance && (!best || gap < Math.abs(diffDays(best.date, date)))) best = w;
  }
  return best;
}

/** Two-week check (spec A1). Returns null when it is not a check day or a weigh-in is missing. */
export function twoWeekCheck(weighIns: WeighIn[], date: string, s: Settings): CheckResult | null {
  if (!isCheckDay(date, s)) return null;
  const now = weighInNear(weighIns, date, 1);
  const before = weighInNear(weighIns, addDays(date, -14), 2);
  if (!now || !before) return null;
  const days = diffDays(now.date, before.date);
  if (days <= 0) return null;
  const rate = Math.round(((before.kg - now.kg) / (days / 7)) * 100) / 100;
  const fromKcal = s.kcalTarget;

  if (rate < 0.8) {
    if (fromKcal - 150 >= CALORIE_FLOOR) {
      return { date, rate, suggestion: 'lower', fromKcal, toKcal: fromKcal - 150, stepsDelta: 0,
        message: `You lost ${rate} kg a week. Lower calories by 150 to ${fromKcal - 150} kcal.` };
    }
    return { date, rate, suggestion: 'steps', fromKcal, toKcal: fromKcal, stepsDelta: 2000,
      message: `You lost ${rate} kg a week. Calories are at the floor, so add 2,000 steps a day.` };
  }
  if (rate > 1.5) {
    return { date, rate, suggestion: 'raise', fromKcal, toKcal: fromKcal + 150, stepsDelta: 0,
      message: `You lost ${rate} kg a week, faster than needed. Raise calories by 150 to ${fromKcal + 150} kcal.` };
  }
  return { date, rate, suggestion: 'keep', fromKcal, toKcal: fromKcal, stepsDelta: 0,
    message: `You lost ${rate} kg a week. That is right on target. Keep going.` };
}

export interface PlanPoint {
  date: string;
  kg: number;
}

/**
 * The planned weight line: about 1 kg of early water loss plus 1.1 kg a week until Ramadan,
 * 0.5 kg a week in Ramadan, then 1 kg a week to the goal.
 */
export function planLine(s: Settings): PlanPoint[] {
  const round = (v: number) => Math.round(v * 10) / 10;
  const before = Math.max(0, diffDays(s.ramadanStart, s.startDate));
  const atRamadan = Math.max(s.goalWeightKg, s.startWeightKg - (before > 7 ? 1 : 0) - (1.1 * before) / 7);
  const ramadanDays = diffDays(s.ramadanEnd, s.ramadanStart) + 1;
  const afterRamadan = Math.max(s.goalWeightKg, atRamadan - (0.5 * ramadanDays) / 7);
  const weeksLeft = (afterRamadan - s.goalWeightKg) / 1.0;
  const goalDate = addDays(s.ramadanEnd, Math.round(weeksLeft * 7));
  return [
    { date: s.startDate, kg: s.startWeightKg },
    { date: addDays(s.ramadanStart, -1), kg: round(atRamadan) },
    { date: s.ramadanEnd, kg: round(afterRamadan) },
    { date: goalDate, kg: s.goalWeightKg },
  ];
}

/** Target weight on a date, read off the plan line. */
export function targetWeightAt(date: string, s: Settings): number {
  const points = planLine(s);
  if (date <= points[0].date) return points[0].kg;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (date <= b.date) {
      const span = diffDays(b.date, a.date);
      const t = span > 0 ? diffDays(date, a.date) / span : 1;
      return Math.round((a.kg + (b.kg - a.kg) * t) * 10) / 10;
    }
  }
  return s.goalWeightKg;
}

export function bmi(kg: number, heightCm: number): number {
  const m = heightCm / 100;
  return Math.round((kg / (m * m)) * 10) / 10;
}
