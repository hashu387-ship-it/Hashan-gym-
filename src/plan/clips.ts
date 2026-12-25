/** Links the plan to the 3D clips: which clip, which muscles, which mistakes, and where a rep starts. */
import type { Coach } from '../motion/engine';
import { DETAILS } from './details';
import catalog from './motion3d-catalog.json';

export interface ClipInfo {
  clip: string;
  name: string;
  muscles: { name: string; share: number }[];
  mistakes: { id: string; region: string; label: string }[];
}

export const CLIPS = catalog as Record<string, ClipInfo>;

/** In these the first half of the clip is the way down. All others start with the lift or the pull. */
const LOWER_FIRST = new Set([
  'bench-press', 'incline-db-press', 'back-squat', 'db-rdl', 'leg-press', 'bulgarian-split-squat', 'goblet-squat', 'push-up',
  'dead-bug', 'db-bench', 'hack-squat', 'smith-squat', 'barbell-rdl', 'incline-push-up',
]);

/** How the figure moves: at the gym tempo of the exercise, or at its own pace for holds, walks and stretches. */
export function coachFor(id: string): Coach {
  const tempo = DETAILS[id]?.tempo;
  return tempo ? { style: 'rep', tempo, first: LOWER_FIRST.has(id) ? 'lower' : 'lift' } : { style: 'flow' };
}

export const posterOf = (id: string): string => `/3d/posters/${CLIPS[id]?.clip ?? id}.webp`;
