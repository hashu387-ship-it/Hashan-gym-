/**
 * The living body lives outside React: one figure stays on screen while the tabs change around it.
 * Screens say what it should show with `useBody`; the figure moves there by itself.
 */
import { useEffect } from 'react';
import type { BodyStage, BodyState, Place, Spot } from './stage';

type Spots = Record<Spot, { x: number; y: number }>;

let stage: BodyStage | null = null;
let state: Partial<BodyState> = {};
let place: Place = { fill: 0.6, middle: 0.42, turn: 0 };
let pick: ((muscle: string | null) => void) | null = null;
let spots: ((at: Spots) => void) | null = null;
let hidden = false;
/** On a wide screen the body has its own column, so it always stands there in full. */
const wide = typeof matchMedia === 'undefined' ? null : matchMedia('(min-width: 960px)');
const stand = (at: Place): Place => (wide?.matches && !at.muscle ? { ...at, fill: 0.8, middle: 0.5 } : at);
wide?.addEventListener('change', () => stage?.look(stand(place)));

const REST: BodyState = { muscles: {}, warmth: 0.2, ring: 0, cool: false, water: null, bpm: null, kg: null };

/** Called once by the backdrop when the 3D code has loaded. */
export function connect(next: BodyStage | null): void {
  stage = next;
  if (!stage) return;
  stage.onPick = (m) => pick?.(m);
  stage.onSpots = (at) => spots?.(at);
  stage.set({ ...REST, ...state });
  stage.look(stand(place));
  stage.sleep(hidden);
}

/** Pauses the figure while it cannot be seen, to save battery. */
export function hideBody(v: boolean): void {
  if (hidden === v) return;
  hidden = v;
  stage?.sleep(v);
}

export function onSpots(fn: ((at: Spots) => void) | null): void {
  spots = fn;
}

/** What the body shows and where it stands while this screen is open. */
export function useBody(show: Partial<BodyState>, at: Place, onPick?: (muscle: string | null) => void): void {
  const a = JSON.stringify(show);
  const b = JSON.stringify(at);
  useEffect(() => {
    state = JSON.parse(a) as Partial<BodyState>;
    stage?.set({ ...REST, ...state });
  }, [a]);
  useEffect(() => {
    place = JSON.parse(b) as Place;
    stage?.look(stand(place));
  }, [b]);
  useEffect(() => {
    pick = onPick ?? null;
    return () => {
      pick = null;
    };
  }, [onPick]);
}
