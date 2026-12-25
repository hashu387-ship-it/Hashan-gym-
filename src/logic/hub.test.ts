import { describe, expect, it } from 'vitest';
import type { DayLog, WorkoutLog } from '../db/db';
import { DEFAULT_SETTINGS } from '../plan/defaults';
import type { MealItem } from '../plan/types';
import { EN, TA, translate, type Key } from '../i18n/strings';
import { badges, personalBests } from './badges';
import { eveningTip, morningCard, weekParts } from './coach';
import { dayContext } from './context';
import { addDays } from './dates';
import { bmr, burnGoal, burned, kgPerWeek } from './energy';
import { forecastGoal } from './forecast';
import { dayScore } from './score';
import { streaks } from './streaks';

const s = DEFAULT_SETTINGS;
const meal = (kcal: number, protein: number): MealItem => ({ id: String(kcal + protein), slot: 'lunch', name: 'x', kcal, protein, qty: 1 });
const day = (date: string, opts: Partial<DayLog> & { kcal?: number; protein?: number } = {}): DayLog => ({
  date,
  meals: opts.kcal !== undefined ? [meal(opts.kcal, opts.protein ?? 0), { ...meal(0, 0), id: 'b', slot: 'breakfast' }] : [],
  waterMl: opts.waterMl ?? 0,
  steps: opts.steps,
});
const workout = (date: string, sets: WorkoutLog['sets'] = [{ exerciseId: 'bench-press', setIndex: 0, kg: 40, reps: 10, done: true }]): WorkoutLog =>
  ({ id: `${date}:upperA`, date, sessionId: 'upperA', sets });

describe('energy', () => {
  it('computes resting burn and burn goals', () => {
    expect(bmr(96, s)).toBe(1836);
    expect(burnGoal(dayContext('2027-01-03', s))).toBe(2850); // Sunday, gym
    expect(burnGoal(dayContext('2027-01-08', s))).toBe(2450); // Friday rest
  });
  it('uses the Fitbit total when synced, otherwise estimates', () => {
    expect(burned({ fitbitKcal: 2901.4, workoutDone: false, kg: 96, s })).toEqual({ kcal: 2901, measured: true });
    expect(burned({ steps: 10000, workoutDone: true, kg: 96, s })).toEqual({ kcal: Math.round(1836 * 1.15 + 400 + 300), measured: false });
    expect(kgPerWeek(1100)).toBe(1);
  });
});

describe('goal forecast', () => {
  it('uses the plan date until there are two weigh-ins 10+ days apart', () => {
    const f = forecastGoal([{ date: '2027-01-01', kg: 95 }], '2027-01-03', s);
    expect(f.basis).toBe('plan');
    expect(f.date).toBe('2027-04-21');
  });
  it('projects the goal date from the weigh-in trend', () => {
    const w = [{ date: '2027-01-01', kg: 95 }, { date: '2027-01-08', kg: 93.9 }, { date: '2027-01-15', kg: 92.8 }];
    const f = forecastGoal(w, '2027-01-15', s);
    expect(f.basis).toBe('weighins');
    expect(f.rate).toBe(1.1);
    // 12.8 kg left at 1.1 kg a week is about 82 days after 15 Jan
    expect(f.date).toBe(addDays('2027-01-15', Math.ceil(12.8 / (1.1 / 7))));
  });
  it('says the trend is flat when weight is not going down', () => {
    const f = forecastGoal([{ date: '2027-01-01', kg: 95 }, { date: '2027-01-15', kg: 95.2 }], '2027-01-15', s);
    expect(f.date).toBeNull();
  });
});

describe('day score', () => {
  const ctx = dayContext('2027-01-17', s); // Sunday, week 4: 1650 kcal, 160 g, 10000 steps, 3000 ml
  it('gives 100 for a perfect day', () => {
    expect(dayScore(day('2027-01-17', { kcal: 1650, protein: 160, steps: { value: 10000, source: 'band' }, waterMl: 3000 }), ctx, true).total).toBe(100);
  });
  it('takes points for overeating, under-eating, missed protein and missed workout', () => {
    const over = dayScore(day('2027-01-17', { kcal: 2050, protein: 160, steps: { value: 10000, source: 'band' }, waterMl: 3000 }), ctx, true);
    expect(over.parts.calories).toBe(0);
    expect(over.weakest).toBe('calories');
    const low = dayScore(day('2027-01-17', { kcal: 1000, protein: 80, waterMl: 0 }), ctx, false);
    expect(low.parts.protein).toBe(13);
    expect(low.parts.workout).toBe(0);
    expect(low.total).toBeLessThan(40);
  });
  it('gives the workout points on a rest day', () => {
    expect(dayScore(day('2027-01-22'), dayContext('2027-01-22', s), false).parts.workout).toBe(20);
  });
});

describe('streaks', () => {
  it('counts protein days and keeps the streak alive through an unfinished today', () => {
    const days = ['2026-12-27', '2026-12-28', '2026-12-29'].map((d) => day(d, { kcal: 1600, protein: 150 }));
    const r = streaks(days, [], s, '2026-12-30');
    expect(r.protein).toEqual({ current: 3, best: 3 });
    expect(streaks(days, [], s, '2026-12-31').protein).toEqual({ current: 0, best: 3 });
  });
  it('skips Friday rest days for the workout streak', () => {
    const w = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-02'].map((d) => workout(d));
    expect(streaks([], w, s, '2027-01-02').workouts).toEqual({ current: 6, best: 6 });
  });
});

describe('badges', () => {
  it('awards a badge every 2 kg and for first workout and personal bests', () => {
    const w = [workout('2026-12-27'), workout('2027-01-03', [{ exerciseId: 'bench-press', setIndex: 0, kg: 42.5, reps: 10, done: true }])];
    const st = streaks([], w, s, '2027-01-03');
    const list = badges({ weighIns: [{ date: '2027-01-08', kg: 91.8 }], workouts: w, days: [], streaks: st }, s);
    const earned = list.filter((b) => b.earned).map((b) => b.id);
    expect(list.filter((b) => b.id.startsWith('kg-')).map((b) => b.id)).toEqual(['kg-94', 'kg-92', 'kg-90', 'kg-88', 'kg-86', 'kg-84', 'kg-82', 'kg-80']);
    expect(earned).toEqual(expect.arrayContaining(['first-workout', 'kg-94', 'kg-92', 'first-pb']));
    expect(earned).not.toContain('kg-90');
    expect(personalBests(w)).toEqual([{ date: '2027-01-03', exerciseId: 'bench-press', kg: 56.7 }]);
  });
});

describe('coach', () => {
  it('plans the gym or rest day and picks the weakest area as the focus', () => {
    const ctx = dayContext('2027-01-17', s);
    expect(morningCard(ctx, null).plan).toEqual({ key: 'coach.planGym', vars: { session: 'Upper A', time: '7 PM' } });
    expect(morningCard(dayContext('2027-01-22', s), null).plan.key).toBe('coach.planRest');
    const days = ['2027-01-14', '2027-01-15', '2027-01-16'].map((d) => day(d, { kcal: 1650, protein: 80, steps: { value: 10000, source: 'band' }, waterMl: 3000 }));
    const parts = weekParts(days, new Set(days.map((d) => d.date)), '2027-01-17', s)!;
    expect(morningCard(ctx, parts).focus.key).toBe('coach.focus.protein');
    expect(eveningTip({ total: 95, parts: { calories: 25, protein: 25, steps: 20, workout: 20, water: 5 }, weakest: 'water' }).key).toBe('coach.tipGreat');
    expect(eveningTip({ total: 60, parts: { calories: 25, protein: 5, steps: 20, workout: 0, water: 10 }, weakest: 'protein' }).key).toBe('coach.tip.protein');
  });
});

describe('i18n', () => {
  it('fills values and falls back to English', () => {
    expect(translate('en', 'goal.toGo', { kg: 12 })).toBe('12 kg to go');
    expect(translate('ta', 'goal.toGo', { kg: 12 })).toBe('இன்னும் 12 kg');
  });
  it('has a Tamil text for every key, with the same placeholders', () => {
    const missing = (Object.keys(EN) as Key[]).filter((k) => !TA[k]);
    expect(missing).toEqual([]);
    for (const k of Object.keys(EN) as Key[]) {
      const vars = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort().join(',');
      expect(vars(TA[k]!), k).toBe(vars(EN[k]));
    }
  });
  it('has coach texts for every score part', () => {
    for (const part of ['calories', 'protein', 'steps', 'workout', 'water']) {
      expect(EN).toHaveProperty(`coach.focus.${part}`);
      expect(EN).toHaveProperty(`coach.tip.${part}`);
    }
  });
});
