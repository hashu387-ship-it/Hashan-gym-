/** Exercise guides in the chosen language. The Tamil files load only when Tamil is chosen. */
import { useEffect, useState } from 'react';
import { DETAILS, type Detail, type Move } from '../plan/details';
import type { ExerciseInfo } from '../plan/types';
import { useApp } from '../state';

interface TamilExercise {
  muscles: string;
  how: string[];
  avoid: string[];
  mistakes: Record<string, string>;
}
interface Tamil {
  exercises: Record<string, TamilExercise>;
  muscleNames: Record<string, string>;
  details: Record<string, Partial<Detail>>;
  moves: Record<string, Partial<Move>>;
}

let cache: Tamil | null = null;
let loading: Promise<Tamil> | null = null;

function load(): Promise<Tamil> {
  loading ??= Promise.all([import('../plan/exercises.ta.json'), import('../plan/details.ta.json')]).then(([a, b]) => {
    const text = a.default as Pick<Tamil, 'exercises' | 'muscleNames'>;
    const more = b.default as unknown as { exercises: Tamil['details']; moves: Tamil['moves'] };
    return (cache = { ...text, details: more.exercises, moves: more.moves });
  });
  return loading;
}

function useTamil(): Tamil | null {
  const { settings } = useApp();
  const ta = settings.lang === 'ta';
  const [data, setData] = useState<Tamil | null>(cache);
  useEffect(() => {
    if (!ta || data) return;
    let alive = true;
    void load().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [ta, data]);
  return ta ? data : null;
}

/** Takes the Tamil list only when it has a line for every English line. */
const list = (ta: string[] | undefined, en: string[]) => (ta && ta.length === en.length ? ta : en);

export interface ExerciseText {
  muscles: string;
  how: string[];
  avoid: string[];
  detail: Detail | undefined;
}

/** The whole guide of an exercise. English until the Tamil file has loaded. */
export function useExerciseText(ex: ExerciseInfo): ExerciseText {
  const data = useTamil();
  const ta = data?.exercises[ex.id];
  const en = DETAILS[ex.id];
  const more = data?.details[ex.id];
  return {
    muscles: ta?.muscles ?? ex.muscles,
    how: list(ta?.how, ex.how),
    avoid: list(ta?.avoid, ex.avoid),
    detail: en && more ? { ...en, ...more, tempo: en.tempo, setup: list(more.setup, en.setup) } : en,
  };
}

/** Names of mistakes and muscles for the 3D view. */
export function useMistakeText(id: string): ((mistake: string, english: string) => string) & { muscle: (english: string) => string } {
  const data = useTamil();
  const say = (mistake: string, english: string) => data?.exercises[id]?.mistakes[mistake] ?? english;
  return Object.assign(say, { muscle: (english: string) => data?.muscleNames[english] ?? english });
}

export function useMuscleName(): (english: string) => string {
  const data = useTamil();
  return (english) => data?.muscleNames[english] ?? english;
}

export function useMoveText(move: Move): Move {
  const data = useTamil();
  const ta = data?.moves[move.id];
  return ta ? { ...move, ...ta, id: move.id, kind: move.kind, seconds: move.seconds, how: list(ta.how, move.how) } : move;
}
