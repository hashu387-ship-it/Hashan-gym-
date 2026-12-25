/** How much each muscle still has to recover, worked out from the sets that were logged. */
import type { WorkoutLog } from '../db/db';
import { CLIPS } from '../plan/clips';
import type { SetLog } from './strength';
import { addDays, diffDays } from './dates';

/** Hours until a muscle is ready again after a full session. Big leg and back muscles take longer. */
const HOURS: Record<string, number> = {
  Quads: 72, Hamstrings: 72, Glutes: 72, 'Lower Back': 72, Lats: 60, 'Upper Back': 60, Chest: 60, Adductors: 60,
  Calves: 48, Core: 36, Obliques: 36, Forearms: 36,
};
const USUAL = 48;
/** Easy cardio warms muscles but does not count as hard sets. */
export const EASY = new Set(['incline-walk', 'stationary-bike', 'elliptical']);
/** Hard sets that count as a full session for one muscle. */
const FULL = 6;

export interface MuscleState {
  name: string;
  /** 0 rested, 1 just worked hard. */
  heat: number;
  /** Hours until it is ready again. */
  hoursLeft: number;
}

const doneAt = (w: WorkoutLog): number => Date.parse(w.finishedAt ?? w.startedAt ?? `${w.date}T20:30:00+03:00`);

/** Hard sets for each muscle in a list of sets. A muscle that only helps counts for its share. */
export function muscleSets(sets: SetLog[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sets) {
    if (!s.done || EASY.has(s.exerciseId)) continue;
    for (const m of CLIPS[s.exerciseId]?.muscles ?? []) out[m.name] = (out[m.name] ?? 0) + m.share;
  }
  return out;
}

export function recovery(workouts: WorkoutLog[], now = Date.now()): MuscleState[] {
  const heat: Record<string, { heat: number; left: number }> = {};
  for (const w of workouts) {
    const hours = (now - doneAt(w)) / 3_600_000;
    if (hours < -12 || hours > 96) continue;
    for (const [name, sets] of Object.entries(muscleSets(w.sets))) {
      const load = Math.min(1, sets / FULL);
      const need = (HOURS[name] ?? USUAL) * (0.5 + 0.5 * load);
      const left = Math.max(0, need - Math.max(0, hours));
      const h = heat[name] ?? { heat: 0, left: 0 };
      heat[name] = { heat: Math.min(1, h.heat + load * (left / need)), left: Math.max(h.left, left) };
    }
  }
  return Object.entries(heat)
    .filter(([, h]) => h.heat > 0.02)
    .map(([name, h]) => ({ name, heat: Math.round(h.heat * 100) / 100, hoursLeft: Math.round(h.left) }))
    .sort((a, b) => b.heat - a.heat);
}

/** Heat for the muscles that a list of exercises will work. */
export function plannedHeat(exerciseIds: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of exerciseIds) for (const m of CLIPS[id]?.muscles ?? []) out[m.name] = Math.max(out[m.name] ?? 0, m.share);
  return out;
}

/** Hard sets for each muscle in the last seven days, most first. */
export function weekVolume(workouts: WorkoutLog[], today: string): { name: string; sets: number }[] {
  const from = addDays(today, -6);
  const sets = muscleSets(workouts.filter((w) => w.date >= from && diffDays(today, w.date) >= 0).flatMap((w) => w.sets));
  return Object.entries(sets).map(([name, n]) => ({ name, sets: Math.round(n * 10) / 10 })).sort((a, b) => b.sets - a.sets);
}
