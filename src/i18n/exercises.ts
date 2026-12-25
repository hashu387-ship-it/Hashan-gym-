/** Tamil text for exercise guides, loaded only when Tamil is chosen. */
import { useEffect, useState } from 'react';
import type { ExerciseInfo } from '../plan/types';
import { useApp } from '../state';

interface TamilExercise {
  muscles: string;
  how: string[];
  avoid: string[];
  mistakes: Record<string, string>;
}
interface TamilData {
  exercises: Record<string, TamilExercise>;
  muscleNames: Record<string, string>;
}

let cache: TamilData | null = null;
let loading: Promise<TamilData> | null = null;

function load(): Promise<TamilData> {
  loading ??= import('../plan/exercises.ta.json').then((m) => (cache = m.default as TamilData));
  return loading;
}

export interface ExerciseText {
  muscles: string;
  how: string[];
  avoid: string[];
  mistake: (id: string, english: string) => string;
  muscle: (english: string) => string;
}

/** The guide text for an exercise in the chosen language. English until the Tamil file has loaded. */
export function useExerciseText(ex: ExerciseInfo): ExerciseText {
  const { settings } = useApp();
  const [data, setData] = useState<TamilData | null>(settings.lang === 'ta' ? cache : null);
  useEffect(() => {
    if (settings.lang !== 'ta') return setData(null);
    let alive = true;
    void load().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [settings.lang]);
  const ta = settings.lang === 'ta' ? data?.exercises[ex.id] : undefined;
  return {
    muscles: ta?.muscles ?? ex.muscles,
    how: ta && ta.how.length === ex.how.length ? ta.how : ex.how,
    avoid: ta && ta.avoid.length === ex.avoid.length ? ta.avoid : ex.avoid,
    mistake: (id, english) => ta?.mistakes[id] ?? english,
    muscle: (english) => (settings.lang === 'ta' && data?.muscleNames[english]) || english,
  };
}
