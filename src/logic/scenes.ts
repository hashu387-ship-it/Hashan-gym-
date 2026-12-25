/** Turns the day plan into one scene after another for the live workout. */
import type { ExerciseInfo } from '../plan/types';
import { ROUND_REST, warmSets, type Block, type CardioPart, type GymDay, type Step } from './schedule';
import type { SetLog } from './strength';

type ExerciseStep = Extract<Step, { kind: 'exercise' }>;

export type Scene = { key: string; block: Block['id']; id: string; name: string } & (
  | { type: 'timer'; stepId: string; seconds: number; step: Step }
  | { type: 'warm'; stepId: string; exercise: ExerciseInfo; step: ExerciseStep; kg: number; reps: number; rest: number }
  | { type: 'set'; exercise: ExerciseInfo; step: ExerciseStep; set: number; rest: number; round: boolean }
  | { type: 'cardio'; exercise: ExerciseInfo; parts: CardioPart[]; seconds: number }
);

/** `kgOf` gives the weight for today, or null for body weight. */
export function scenes(gym: GymDay, kgOf: (s: ExerciseStep) => number | null): Scene[] {
  const out: Scene[] = [];
  for (const b of gym.blocks) {
    const sets = b.steps.filter((s): s is ExerciseStep => s.kind === 'exercise');
    const set = (s: ExerciseStep, i: number, rest: number): Scene => ({
      key: `${s.exercise.id}:${i}`, block: b.id, type: 'set', id: s.exercise.id, name: s.exercise.name, exercise: s.exercise, step: s, set: i, rest, round: s.round,
    });
    if (b.id === 'circuit') {
      const rounds = Math.max(...sets.map((s) => s.dose.sets));
      for (let r = 0; r < rounds; r++) {
        sets.forEach((s, i) => {
          if (r < s.dose.sets) out.push(set(s, r, i === sets.length - 1 ? ROUND_REST : s.rest));
        });
      }
      continue;
    }
    for (const s of b.steps) {
      if (s.kind === 'walk') out.push({ key: s.id, block: b.id, type: 'timer', id: 'incline-walk', name: s.slope ? 'Walk on the treadmill' : 'Easy walk', stepId: s.id, seconds: s.seconds, step: s });
      if (s.kind === 'move') out.push({ key: s.id, block: b.id, type: 'timer', id: s.id, name: s.move.name, stepId: s.id, seconds: s.seconds, step: s });
      if (s.kind === 'cardio') out.push({ key: `cardio:${s.exercise.id}`, block: b.id, type: 'cardio', id: s.exercise.id, name: s.exercise.name, exercise: s.exercise, parts: s.parts, seconds: s.seconds });
      if (s.kind === 'exercise') {
        const kg = kgOf(s);
        if (s.item.main && kg !== null) {
          warmSets(s.exercise, kg).forEach((w, i) => out.push({
            key: `warm:${s.exercise.id}:${i}`, block: b.id, type: 'warm', id: s.exercise.id, name: s.exercise.name, exercise: s.exercise, step: s, stepId: `warm:${s.exercise.id}:${i}`, ...w, rest: 45,
          }));
        }
        for (let i = 0; i < s.dose.sets; i++) out.push(set(s, i, s.rest));
      }
    }
  }
  return out;
}

export function sceneDone(s: Scene, sets: SetLog[], ticked: string[]): boolean {
  if (s.type === 'set') return sets.some((x) => x.exerciseId === s.exercise.id && x.setIndex === s.set && x.done);
  if (s.type === 'cardio') return sets.some((x) => x.exerciseId === s.exercise.id && x.done);
  return ticked.includes(s.stepId);
}

/** Where to go on: right after the last scene that was done, so nothing is repeated. */
export function resumeAt(list: Scene[], sets: SetLog[], ticked: string[]): number {
  let last = -1;
  list.forEach((s, i) => {
    if (sceneDone(s, sets, ticked)) last = i;
  });
  return Math.min(list.length - 1, last + 1);
}
