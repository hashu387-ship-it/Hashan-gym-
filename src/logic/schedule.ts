/**
 * Builds one day of the plan minute by minute: when to start, what to do, how long it takes and when to rest.
 * Times are minutes after midnight in Riyadh time and may pass 1440 in Ramadan.
 */
import { DETAILS, MOVE_BY_ID, type Move } from '../plan/details';
import { EXERCISE_BY_ID } from '../plan/exercises';
import { prescription, restSeconds, sessionItems, SESSIONS } from '../plan/program';
import type { DayContext, Dose, ExerciseInfo, SessionId, SessionItem, Settings } from '../plan/types';
import { riyadhMinutes, weekday } from './dates';

export interface CardioPart {
  /** Minutes from the start of the cardio. */
  from: number;
  to: number;
  /** i18n key of the name. */
  name: 'easy' | 'climb' | 'steady' | 'push' | 'cool';
  /** Treadmill: km/h and slope. Bike and elliptical: level and turns a minute. */
  speed: number;
  slope: number;
}

export interface WarmSet {
  kg: number;
  reps: number;
}

export type Step =
  | { kind: 'walk'; id: string; at: number; seconds: number; speed: number; slope: number }
  | { kind: 'move'; id: string; at: number; seconds: number; move: Move }
  | { kind: 'exercise'; id: string; at: number; seconds: number; item: SessionItem; exercise: ExerciseInfo; dose: Dose; rest: number; round: boolean }
  | { kind: 'cardio'; id: string; at: number; seconds: number; item: SessionItem; exercise: ExerciseInfo; parts: CardioPart[] };

export interface Block {
  id: 'warmup' | 'weights' | 'circuit' | 'core' | 'cardio' | 'stretch' | 'mobility' | 'walk';
  at: number;
  seconds: number;
  steps: Step[];
}

export interface GymDay {
  sessionId: SessionId;
  start: number;
  end: number;
  blocks: Block[];
}

const WARM: Partial<Record<SessionId, string[]>> = {
  upperA: ['arm-circles-front-back', 'cat-camel', 'quadruped-thoracic-rotation'],
  upperB: ['arm-circles-front-back', 'cat-camel', 'quadruped-thoracic-rotation'],
  lowerA: ['leg-swings-front-to-back', 'hip-circles', 'bodyweight-squat'],
  lowerB: ['leg-swings-front-to-back', 'hip-hinge-drill', 'walking-knee-hugs'],
  circuit: ['arm-circles-front-back', 'hip-hinge-drill', 'bodyweight-squat'],
  fullBody: ['arm-circles-front-back', 'leg-swings-front-to-back', 'bodyweight-squat'],
};
const STRETCH: Partial<Record<SessionId, string[]>> = {
  upperA: ['standing-wall-shoulder-opening-stretch', 'seated-thoracic-extension-chest-opener', 'open-book-rotation'],
  upperB: ['standing-wall-shoulder-opening-stretch', 'open-book-rotation', 'seated-thoracic-extension-chest-opener'],
  lowerA: ['half-kneeling-hip-flexor-rock', 'adductor-groin-stretch', 'knee-to-wall-ankle-dorsiflexion-test'],
  lowerB: ['half-kneeling-hip-flexor-rock', 'adductor-groin-stretch', 'prone-press-up-spinal-extension'],
  circuit: ['half-kneeling-hip-flexor-rock', 'standing-wall-shoulder-opening-stretch', 'prone-press-up-spinal-extension'],
  fullBody: ['half-kneeling-hip-flexor-rock', 'seated-thoracic-extension-chest-opener', 'adductor-groin-stretch'],
  cardio: ['half-kneeling-hip-flexor-rock', 'knee-to-wall-ankle-dorsiflexion-test', 'adductor-groin-stretch'],
  ramadanWalk: ['half-kneeling-hip-flexor-rock', 'knee-to-wall-ankle-dorsiflexion-test'],
};
/** Ten easy minutes for the rest day. */
const MOBILITY = ['cat-camel', 'open-book-rotation', 'frog-rock-backs', 'half-kneeling-hip-flexor-rock', 'adductor-groin-stretch', 'standing-wall-shoulder-opening-stretch', 'knee-to-wall-ankle-dorsiflexion-test', 'prone-press-up-spinal-extension'];

/** Easy zone for burning fat: 60 to 70 percent of the highest pulse (220 minus age). */
export function easyPulse(age: number): [number, number] {
  return [Math.round((220 - age) * 0.6), Math.round((220 - age) * 0.7)];
}

/** What to set on the machine, minute by minute. Walking faster is never needed: the slope does the work. */
export function cardioParts(minutes: number, exerciseId: string): CardioPart[] {
  const treadmill = exerciseId === 'incline-walk';
  const at = (name: CardioPart['name'], from: number, to: number): CardioPart => {
    const [speed, slope] = treadmill
      ? { easy: [4.5, 1], climb: [5, 4], steady: [5.2, 6], push: [5.5, 8], cool: [4, 1] }[name]
      : { easy: [60, 3], climb: [70, 5], steady: [75, 6], push: [80, 8], cool: [55, 2] }[name];
    return { name, from, to, speed, slope };
  };
  const cool = minutes >= 30 ? 5 : 2;
  const easy = minutes >= 30 ? 5 : 2;
  const parts = [at('easy', 0, easy), at('climb', easy, easy + 3)];
  let now = easy + 3;
  const end = minutes - cool;
  // Longer sessions alternate six steady minutes with two harder ones, so the time passes quickly.
  while (now < end) {
    const steady = Math.min(end, now + (minutes >= 30 ? 6 : end - now - 2 > 2 ? end - now - 2 : end - now));
    parts.push(at('steady', now, steady));
    now = steady;
    if (now < end) {
      const push = Math.min(end, now + 2);
      parts.push(at('push', now, push));
      now = push;
    }
  }
  parts.push(at('cool', end, minutes));
  return parts;
}

/** Lighter sets before the first heavy lift. */
export function warmSets(ex: ExerciseInfo, kg: number): WarmSet[] {
  if (!ex.start || !kg) return [];
  const { kind } = ex.start;
  const step = kind === 'bar' ? 2.5 : kind === 'machine' ? 5 : 2;
  const at = (share: number) => Math.max(kind === 'bar' ? 20 : step, Math.round((kg * share) / step) * step);
  const plan: [number, number][] = kind === 'bar' ? [[0, 10], [0.6, 6], [0.8, 3]] : kind === 'assist' ? [[1.4, 6]] : [[0.5, 10], [0.75, 5]];
  const sets: WarmSet[] = [];
  for (const [share, reps] of plan) {
    const w = at(share);
    if (kind !== 'assist' && w >= kg) continue;
    if (sets.some((s) => s.kg === w)) continue;
    sets.push({ kg: w, reps });
  }
  return sets;
}

export const BAR_KG = 20;
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

/** Plates for each side of a 20 kg bar, biggest first. Null when the weight cannot be made. */
export function platesPerSide(kg: number): number[] | null {
  let side = (kg - BAR_KG) / 2;
  if (side < 0) return null;
  const out: number[] = [];
  for (const p of PLATES) while (side >= p - 1e-6) {
    out.push(p);
    side -= p;
  }
  return side > 1e-6 ? null : out;
}

/** Seconds that one set takes. */
export function setSeconds(item: SessionItem, exerciseId: string, dose: Dose): number {
  switch (item.unit) {
    case 'seconds': return dose.high * (exerciseId === 'side-plank' ? 2 : 1);
    case 'minutes': return dose.high * 60;
    case 'metres': return Math.round(dose.high * 1.1);
    default: {
      const rep = Math.max(2.4, (DETAILS[exerciseId]?.tempo ?? [1.5, 0, 1.5, 0]).reduce((a, b) => a + b, 0));
      return Math.round(dose.high * rep * (item.unit === 'perSide' ? 2 : 1));
    }
  }
}

/** Time to walk over, set the machine and get in position. */
const CHANGE = 75;
const CHANGE_CIRCUIT = 15;
export const ROUND_REST = 90;

const parse = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return 60 * h + m;
};
export const clock = (minutes: number): string => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export const usualStart = (ctx: Pick<DayContext, 'phase' | 'sessionId'>): number =>
  ctx.sessionId === 'rest' ? parse('17:00') : ctx.phase !== 'ramadan' ? parse('19:00') : ctx.sessionId === 'ramadanWalk' ? parse('19:30') : parse('21:45');

/** The whole session for a day, starting at `start` minutes after midnight. */
export function gymDay(ctx: DayContext, sessionId: SessionId, settings: Pick<Settings, 'swaps'>, start = usualStart({ ...ctx, sessionId })): GymDay {
  const session = SESSIONS[sessionId];
  const items = sessionItems(session, ctx.phase);
  let now = 0;
  const blocks: Block[] = [];
  const block = (id: Block['id'], fill: (add: (s: Step, takes?: number) => void) => void) => {
    const from = now;
    const steps: Step[] = [];
    fill((s, takes = s.seconds) => {
      steps.push(s);
      now += takes;
    });
    if (steps.length) blocks.push({ id, at: start + from / 60, seconds: now - from, steps });
  };
  const at = () => start + now / 60;
  const moves = (ids: string[] = []) => (add: (s: Step, takes?: number) => void) => ids.forEach((id) => {
    const move = MOVE_BY_ID[id];
    add({ kind: 'move', id, at: at(), seconds: move.seconds, move }, move.seconds + 10);
  });
  const chosen = (it: SessionItem) => EXERCISE_BY_ID[settings.swaps[it.exerciseId] ?? it.exerciseId];

  if (session.kind === 'rest') {
    block('walk', (add) => add({ kind: 'walk', id: 'rest-walk', at: at(), seconds: 30 * 60, speed: 5, slope: 0 }));
    block('mobility', moves(MOBILITY));
    return { sessionId, start, end: start + now / 60, blocks };
  }

  const strength = items.filter((it) => it.unit !== 'minutes');
  const cardio = items.filter((it) => it.unit === 'minutes');
  if (strength.length) {
    block('warmup', (add) => {
      add({ kind: 'walk', id: 'warm-walk', at: at(), seconds: 5 * 60, speed: 5, slope: 1 });
      moves(WARM[sessionId])(add);
    });
  }
  const exercise = (it: SessionItem, round: boolean): Extract<Step, { kind: 'exercise' }> => {
    const ex = chosen(it);
    const dose = prescription(it, ctx.phase);
    const rest = round ? CHANGE_CIRCUIT : restSeconds(it);
    const work = setSeconds(it, ex.id, dose);
    return { kind: 'exercise', id: it.exerciseId, at: at(), seconds: dose.sets * work + (dose.sets - 1) * rest, item: it, exercise: ex, dose, rest, round };
  };
  if (session.kind === 'circuit') {
    const loop = strength.slice(0, 5);
    block('circuit', (add) => {
      const rounds = prescription(loop[0], ctx.phase).sets;
      const steps = loop.map((it) => exercise(it, true));
      const round = steps.reduce((sum, s) => sum + setSeconds(s.item, s.exercise.id, s.dose) + CHANGE_CIRCUIT, 0);
      steps.forEach((s, i) => add({ ...s, at: at() }, i === steps.length - 1 ? rounds * round + (rounds - 1) * ROUND_REST + CHANGE - steps.slice(0, -1).reduce((sum, x) => sum + setSeconds(x.item, x.exercise.id, x.dose) + CHANGE_CIRCUIT, 0) : setSeconds(s.item, s.exercise.id, s.dose) + CHANGE_CIRCUIT));
    });
    block('core', (add) => strength.slice(5).forEach((it) => {
      const s = exercise(it, false);
      add({ ...s, rest: 45, seconds: s.dose.sets * setSeconds(it, s.exercise.id, s.dose) + (s.dose.sets - 1) * 45 }, s.dose.sets * setSeconds(it, s.exercise.id, s.dose) + s.dose.sets * 45);
    }));
  } else {
    block('weights', (add) => strength.forEach((it) => {
      const s = exercise(it, false);
      // Warm-up sets before the main lift take about four minutes.
      add(s, s.seconds + CHANGE + (it.main ? 240 : 0));
    }));
  }
  block('cardio', (add) => cardio.forEach((it) => {
    const ex = chosen(it);
    const minutes = prescription(it, ctx.phase).high;
    add({ kind: 'cardio', id: it.exerciseId, at: at(), seconds: minutes * 60, item: it, exercise: ex, parts: cardioParts(minutes, ex.id) });
  }));
  block('stretch', moves(STRETCH[sessionId]));
  return { sessionId, start, end: start + now / 60, blocks };
}

export type DayMark = 'wake' | 'weigh' | 'lipo' | 'breakfast' | 'lunch' | 'snack' | 'gym' | 'dinner' | 'screens' | 'sleep' | 'suhoor' | 'iftar' | 'main' | 'afterGym';

export interface DayStop {
  id: DayMark;
  at: number;
}

/** The whole day from waking up to sleep. Matches the calendar reminders in src/plan/calendar.ts. */
export function dayStops(ctx: DayContext, gym: GymDay): DayStop[] {
  const stop = (id: DayMark, at: number): DayStop => ({ id, at });
  if (ctx.phase === 'ramadan') {
    return [
      stop('suhoor', parse('04:15')), stop('iftar', parse('17:45')), stop('main', parse('19:00')),
      ...(ctx.sessionId === 'rest' ? [] : [stop('gym', gym.start), stop('afterGym', gym.end + 10)]),
      stop('sleep', parse('23:30')),
    ].sort((a, b) => a.at - b.at);
  }
  const friday = weekday(ctx.date) === 5;
  return [
    stop('wake', parse(ctx.wake)),
    ...(friday ? [stop('weigh', parse('07:30'))] : []),
    stop('breakfast', parse('07:50')),
    ...(ctx.lipoActive ? [stop('lipo', parse('09:00'))] : []),
    stop('lunch', parse('13:00')),
    stop('snack', parse('16:30')),
    stop('gym', gym.start),
    stop('dinner', Math.max(parse('20:15'), gym.end + 15)),
    stop('screens', parse(ctx.bed) - 30),
    stop('sleep', parse(ctx.bed)),
  ].sort((a, b) => a.at - b.at);
}

/** Clock time in Riyadh of a moment, like 7:05 PM. */
export const clockOf = (iso: string): string => clock(riyadhMinutes(new Date(iso)));
