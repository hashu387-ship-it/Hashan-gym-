import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAgo } from '../components/ui';
import { dayContext } from '../logic/context';
import { addDays } from '../logic/dates';
import { weightAdvice } from '../logic/strength';
import { ACTIVE_NAME, ecgResult, FOOD_NAME, NO_VALUE, NOT_READ, SCOPES, STAGE_NAME, STATE_TEXT, VITAL_GROUPS, VITALS, ZONE_NAME } from '../logic/vitals';
import { DEFAULT_SETTINGS } from '../plan/defaults';
import { EXERCISES } from '../plan/exercises';
import { GROUP_LABEL, SLOT_LABEL } from '../plan/foods';
import { PHASE_EFFORT, SESSIONS } from '../plan/program';
import { SYNC_MESSAGES } from '../sync/client';
import { EN, TA, translate, type Key } from './strings';

/** Every text written inside a t(...) call in the app. */
function written(): string[] {
  const root = resolve('src');
  const out = new Set<string>();
  for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(f) || /\.test\./.test(f)) continue;
    const s = readFileSync(join(root, f), 'utf8');
    for (const m of s.matchAll(/\bt\(/g)) {
      let depth = 1;
      for (let i = m.index + 2; depth && i < s.length; i++) {
        const c = s[i];
        if ('({['.includes(c)) depth++;
        else if (')}]'.includes(c)) depth--;
        else if (c === ',' && depth === 1) break;
        else if (c === "'" || c === '"') {
          let text = '';
          const before = s.slice(m.index, i);
          for (i++; s[i] !== c; i++) text += s[i] === '\\' ? s[++i] : s[i];
          // Skip values that are only compared, dates and code names.
          if (!/[!=]== $/.test(before) && !/^\d{4}-\d\d-\d\d$|_/.test(text)) out.add(text);
        }
      }
    }
  }
  return [...out];
}

/** Same in both languages on purpose. */
const SAME = new Set(['', 'L', 'kcal', 'km', 'min', 'h', 'bpm', 'ms', 'VO2 max', '%', '°C', 'kg', 'REM', 'Lipo 6']);
const ta = (text: string) => translate('ta', text as Key);
const missing = (texts: string[]) => [...new Set(texts)].filter((x) => !SAME.has(x) && ta(x) === translate('en', x as Key));

describe('Tamil', () => {
  it('covers every sentence written in the screens', () => {
    expect(written().length).toBeGreaterThan(300);
    expect(missing(written())).toEqual([]);
  });

  it('covers every keyed text', () => {
    expect(Object.keys(EN).filter((k) => !TA[k as keyof typeof TA])).toEqual([]);
  });

  it('covers the texts that come from the plan and from the Fitbit sync', () => {
    expect(missing([
      ...VITALS.flatMap((v) => [v.name, v.unit, v.why, v.needs ?? '']),
      ...[...SCOPES, ...NOT_READ, ...VITAL_GROUPS].flatMap((x) => x.slice(-2)).filter((x) => x.length > 5),
      ...['NORMAL_SINUS_RHYTHM', 'ATRIAL_FIBRILLATION', 'INCONCLUSIVE', 'UNREADABLE'].map(ecgResult), '120 g protein', 'pulse 74 to 64',
      ...[NO_VALUE, FOOD_NAME, STATE_TEXT, SYNC_MESSAGES, STAGE_NAME, ACTIVE_NAME, ZONE_NAME, GROUP_LABEL, SLOT_LABEL, PHASE_EFFORT].flatMap((o) => Object.values(o)),
      ...Object.values(SESSIONS).flatMap((s) => [s.title, s.focus, ...s.notes]),
    ])).toEqual([]);
  });

  it('puts the numbers back in the right order', () => {
    const it0 = SESSIONS.upperB.items[0];
    const ex = EXERCISES.find((e) => e.id === it0.exerciseId)!;
    const dose = { sets: 3, low: 8, high: 10 };
    const first = weightAdvice(ex, it0, [], dose, 'foundation')!;
    const later = weightAdvice(ex, it0, [0, 1, 2].map((setIndex) => ({ exerciseId: ex.id, setIndex, kg: 42.5, reps: 10, done: true })), dose, 'foundation')!;
    for (const a of [first, later]) {
      const text = ta(a.reason);
      expect(text).not.toBe(a.reason);
      expect(text.match(/\d+(\.\d+)?/g)).toEqual(a.reason.match(/\d+(\.\d+)?/g));
      expect(missing([a.label])).toEqual([]);
    }
  });

  it('says how long ago something was', () => {
    const now = Date.parse('2027-01-12T14:20:00Z');
    expect(missing([0, 5, 200, 1500, 5000].map((min) => timeAgo(new Date(now - min * 60_000).toISOString(), now)))).toEqual([]);
  });

  it('has no English left in fixed labels', () => {
    const left = readdirSync(resolve('src'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).flatMap((f) =>
      [...readFileSync(join(resolve('src'), f), 'utf8').matchAll(/\b(?:aria-label|title|placeholder|alt|label|ariaLabel)="([A-Z][^"]+)"/g)].map((m) => m[1]));
    // Brand names, and titles that the Weeks chart in Fuel translates itself.
    expect(missing(left.filter((x) => !['Fitbit', 'Fitbit Air'].includes(x)))).toEqual([]);
  });

  it('names every day of the plan', () => {
    const start = DEFAULT_SETTINGS.startDate;
    expect(missing(Array.from({ length: 130 }, (_, i) => dayContext(addDays(start, i), DEFAULT_SETTINGS).label))).toEqual([]);
  });
});
