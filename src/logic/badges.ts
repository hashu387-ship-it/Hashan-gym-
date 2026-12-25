import type { DayLog, WorkoutLog } from '../db/db';
import type { Settings } from '../plan/types';
import type { WeighIn } from './checks';
import { dayContext } from './context';
import { dayScore } from './score';
import { bestE1rm } from './strength';
import type { Streak, StreakKind } from './streaks';

export type BadgeIcon = 'scale' | 'dumbbell' | 'flame' | 'steps' | 'food' | 'trophy' | 'star';

export interface Badge {
  id: string;
  icon: BadgeIcon;
  /** i18n key of the title, plus values for it */
  title: string;
  vars?: Record<string, string | number>;
  earned: boolean;
}

const MAIN_LIFTS = ['bench-press', 'back-squat', 'lat-pulldown', 'trap-bar-deadlift', 'db-bench', 'hack-squat', 'deadlift', 'assisted-pullup', 'single-arm-pulldown', 'smith-squat', 'barbell-rdl'];

/** Each time a main lift beats its earlier best estimated 1-rep max (from the second session on). */
export function personalBests(workouts: WorkoutLog[]): { date: string; exerciseId: string; kg: number }[] {
  const out: { date: string; exerciseId: string; kg: number }[] = [];
  const best = new Map<string, number>();
  for (const w of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const id of MAIN_LIFTS) {
      const v = bestE1rm(w.sets.filter((s) => s.exerciseId === id));
      if (v === null) continue;
      const prev = best.get(id);
      if (prev !== undefined && v > prev) out.push({ date: w.date, exerciseId: id, kg: v });
      if (prev === undefined || v > prev) best.set(id, v);
    }
  }
  return out;
}

export interface BadgeData {
  weighIns: WeighIn[];
  workouts: WorkoutLog[];
  days: DayLog[];
  streaks: Record<StreakKind, Streak>;
}

/** All badges, earned or not, in the order they are usually reached. */
export function badges(d: BadgeData, s: Settings): Badge[] {
  const lowest = Math.min(s.startWeightKg, ...d.weighIns.filter((w) => w.date >= s.startDate).map((w) => w.kg));
  const trainedDays = new Set(d.workouts.filter((w) => w.sets.some((x) => x.done)).map((w) => w.date)).size;
  const trained = new Set(d.workouts.filter((w) => w.sets.some((x) => x.done)).map((w) => w.date));
  const bestScore = Math.max(0, ...d.days.filter((day) => day.date >= s.startDate).map((day) => dayScore(day, dayContext(day.date, s), trained.has(day.date)).total));
  const pbs = personalBests(d.workouts).length;

  const list: Badge[] = [
    { id: 'first-workout', icon: 'dumbbell', title: 'badge.firstWorkout', earned: trainedDays >= 1 },
  ];
  // A badge every 2 kg lost, ending at the goal.
  for (let kg = Math.ceil(s.startWeightKg) - 2; kg >= s.goalWeightKg; kg -= 2) {
    list.push({ id: `kg-${kg}`, icon: 'scale', title: 'badge.weight', vars: { kg }, earned: lowest <= kg });
  }
  list.push(
    { id: 'protein-7', icon: 'food', title: 'badge.protein7', earned: d.streaks.protein.best >= 7 },
    { id: 'steps-7', icon: 'steps', title: 'badge.steps7', earned: d.streaks.steps.best >= 7 },
    { id: 'logging-14', icon: 'food', title: 'badge.logging14', earned: d.streaks.logging.best >= 14 },
    { id: 'workouts-12', icon: 'flame', title: 'badge.workoutStreak12', earned: d.streaks.workouts.best >= 12 },
    { id: 'workouts-10', icon: 'dumbbell', title: 'badge.workouts', vars: { n: 10 }, earned: trainedDays >= 10 },
    { id: 'workouts-25', icon: 'dumbbell', title: 'badge.workouts', vars: { n: 25 }, earned: trainedDays >= 25 },
    { id: 'workouts-50', icon: 'dumbbell', title: 'badge.workouts', vars: { n: 50 }, earned: trainedDays >= 50 },
    { id: 'first-pb', icon: 'trophy', title: 'badge.firstPb', earned: pbs >= 1 },
    { id: 'pb-10', icon: 'trophy', title: 'badge.pbs', vars: { n: 10 }, earned: pbs >= 10 },
    { id: 'score-90', icon: 'star', title: 'badge.score90', earned: bestScore >= 90 },
    { id: 'goal', icon: 'trophy', title: 'badge.goal', vars: { kg: s.goalWeightKg }, earned: lowest <= s.goalWeightKg },
  );
  return list;
}
