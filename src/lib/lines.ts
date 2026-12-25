/** What the voice coach says, in both languages at once. */
import { translate, type Key } from '../i18n/strings';
import type { Dose, SetUnit } from '../plan/types';

export interface Line {
  en: string;
  ta: string;
}

export const both = (key: Key | string, vars?: Record<string, string | number>): Line => ({ en: translate('en', key as Key, vars), ta: translate('ta', key as Key, vars) });

export function exerciseLine(name: string, dose: Dose, unit: SetUnit, kg: number | null | undefined): Line {
  const make = (lang: 'en' | 'ta') => {
    const range = dose.low === dose.high ? String(dose.low) : translate(lang, 'unit.to', { a: dose.low, b: dose.high });
    const reps = `${range} ${translate(lang, `unit.${unit}` as Key)}`;
    const head = unit === 'minutes' || dose.sets === 1 ? translate(lang, 'voice.cardio', { name, reps }) : translate(lang, 'voice.exercise', { name, sets: dose.sets, reps });
    return kg ? `${head} ${translate(lang, 'voice.weight', { kg })}` : head;
  };
  return { en: make('en'), ta: make('ta') };
}
