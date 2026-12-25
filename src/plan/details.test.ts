import { weightStep } from '../logic/strength';
import { describe, expect, it } from 'vitest';
import { DETAILS, MOVES, MOVE_BY_ID } from './details';
import tamil from './details.ta.json';
import { EXERCISES } from './exercises';
import { SESSIONS, prescription } from './program';

interface TamilDetail {
  lower: string;
  lift: string;
  setup: string[];
  range: string;
  feel: string;
  cue: string;
  adjust: string;
}
interface TamilMove {
  name: string;
  dose: string;
  how: string[];
  feel: string;
}
const ta = tamil as { exercises: Record<string, TamilDetail>; moves: Record<string, TamilMove> };

const FLOW = ['plank', 'side-plank', 'farmer-carry', 'walking-lunge', 'incline-walk', 'stationary-bike', 'elliptical'];
const WARM = [
  'arm-circles-front-back', 'cat-camel', 'quadruped-thoracic-rotation', 'leg-swings-front-to-back', 'hip-circles',
  'bodyweight-squat', 'hip-hinge-drill', 'walking-knee-hugs', 'frog-rock-backs',
];
const STRETCH = [
  'standing-wall-shoulder-opening-stretch', 'seated-thoracic-extension-chest-opener', 'half-kneeling-hip-flexor-rock',
  'adductor-groin-stretch', 'knee-to-wall-ankle-dorsiflexion-test', 'prone-press-up-spinal-extension', 'open-book-rotation',
];
const ids = EXERCISES.map((e) => e.id).sort();

/** Every string inside a value, however deep. */
const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];

describe('exercise details', () => {
  it('has one entry for every exercise and no others', () => {
    expect(Object.keys(DETAILS).sort()).toEqual(ids);
  });

  it('has no tempo only for movements that are held or flow', () => {
    expect(Object.keys(DETAILS).filter((id) => DETAILS[id].tempo === null).sort()).toEqual([...FLOW].sort());
  });

  it('has 3 to 5 set-up steps and short words for lowering and lifting', () => {
    for (const [id, d] of Object.entries(DETAILS)) {
      expect(d.setup.length, id).toBeGreaterThanOrEqual(3);
      expect(d.setup.length, id).toBeLessThanOrEqual(5);
      for (const words of [d.lower, d.lift]) {
        const n = words.split(' ').length;
        expect(n >= 2 && n <= 5, `${id}: ${words}`).toBe(true);
      }
    }
  });

  it('does not repeat the how-to steps in the set-up', () => {
    const repeated = EXERCISES.flatMap((e) => DETAILS[e.id].setup.filter((s) => e.how.includes(s)));
    expect(repeated).toEqual([]);
  });

  it('keeps every coached set between 20 and 80 seconds', () => {
    for (const s of Object.values(SESSIONS)) {
      for (const it of s.items) {
        const tempo = DETAILS[it.exerciseId].tempo;
        if (!tempo) continue;
        const rep = tempo.reduce((a, b) => a + b, 0);
        for (const phase of ['foundation', 'build'] as const) {
          const dose = prescription(it, phase);
          expect(dose.low * rep, it.exerciseId).toBeGreaterThanOrEqual(20);
          expect(dose.high * rep, it.exerciseId).toBeLessThanOrEqual(80);
        }
      }
    }
  });
});

describe('warm-up and stretch moves', () => {
  it('has exactly the planned moves', () => {
    expect(MOVES.filter((m) => m.kind === 'warm').map((m) => m.id)).toEqual(WARM);
    expect(MOVES.filter((m) => m.kind === 'stretch').map((m) => m.id)).toEqual(STRETCH);
    expect(Object.keys(MOVE_BY_ID)).toHaveLength(MOVES.length);
  });

  it('has 2 to 3 steps and a sensible time for every move', () => {
    for (const m of MOVES) {
      expect(m.how.length, m.id).toBeGreaterThanOrEqual(2);
      expect(m.how.length, m.id).toBeLessThanOrEqual(3);
      expect(m.seconds, m.id).toBeGreaterThanOrEqual(20);
      expect(m.seconds, m.id).toBeLessThanOrEqual(120);
    }
  });
});

describe('Tamil details', () => {
  it('has the same exercises and moves as the English', () => {
    expect(Object.keys(ta.exercises).sort()).toEqual(ids);
    expect(Object.keys(ta.moves).sort()).toEqual(MOVES.map((m) => m.id).sort());
  });

  it('has the same number of set-up and how-to steps', () => {
    for (const id of ids) expect(ta.exercises[id].setup.length, id).toBe(DETAILS[id].setup.length);
    for (const m of MOVES) expect(ta.moves[m.id].how.length, m.id).toBe(m.how.length);
  });

  it('is filled in, in Tamil, with the same numbers as the English', () => {
    const numbers = (s: string) => (s.match(/\d+(\.\d+)?/g) ?? []).sort();
    const same = (where: string, en: string, t: string | undefined) => {
      expect(t, where).toMatch(/[\u0B80-\u0BFF]/);
      expect(numbers(t!), where).toEqual(numbers(en));
    };
    for (const id of ids) {
      const [en, t] = [DETAILS[id], ta.exercises[id]];
      for (const k of ['lower', 'lift', 'range', 'feel', 'cue', 'adjust'] as const) same(`${id}.${k}`, en[k], t[k]);
      en.setup.forEach((s, i) => same(`${id}.setup.${i}`, s, t.setup[i]));
    }
    for (const m of MOVES) {
      const t = ta.moves[m.id];
      for (const k of ['name', 'dose', 'feel'] as const) same(`${m.id}.${k}`, m[k], t[k]);
      m.how.forEach((s, i) => same(`${m.id}.how.${i}`, s, t.how[i]));
    }
  });
});

describe('style', () => {
  it('has no em dashes, no emojis and no empty text in either language', () => {
    const all = [...strings(DETAILS), ...strings(MOVES), ...strings(ta)];
    expect(all.filter((s) => !s.trim() || s !== s.trim())).toEqual([]);
    expect(all.filter((s) => /[\u2013\u2014]| - /.test(s))).toEqual([]);
    expect(all.filter((s) => /\p{Extended_Pictographic}/u.test(s))).toEqual([]);
  });
});

describe('weight steps', () => {
  it('say the same in the coaching text as in the weight advice', () => {
    const wrong = EXERCISES.filter((ex) => {
      const step = weightStep(ex);
      const numbers = (DETAILS[ex.id].adjust.split(';').at(-1)!.match(/[\d.]+(?= kg| to)/g) ?? []).map(Number);
      const upTo = /up to [\d.]+ kg/.test(DETAILS[ex.id].adjust);
      return ex.start && numbers.length > 0 && (step > Math.max(...numbers) || (!upTo && step < Math.min(...numbers)));
    });
    expect(wrong.map((ex) => ex.id)).toEqual([]);
  });
});
