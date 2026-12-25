import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { DEFAULT_SETTINGS as s } from '../plan/defaults';
import { CLIPS, coachFor, posterOf } from '../plan/clips';
import { EXERCISES, EXERCISE_BY_ID } from '../plan/exercises';
import { MOVES } from '../plan/details';
import type { WorkoutLog } from '../db/db';
import { dayContext } from './context';
import { addDays } from './dates';
import { plannedHeat, recovery, weekVolume } from './recovery';
import { resumeAt, scenes } from './scenes';
import { cardioParts, clock, dayStops, easyPulse, gymDay, platesPerSide, warmSets } from './schedule';

describe('day plan', () => {
  it('fills every day of the plan with steps in order and a clip for each move', () => {
    for (let i = 0; i < 100; i++) {
      const date = addDays(s.startDate, i);
      const ctx = dayContext(date, s);
      const gym = gymDay(ctx, ctx.sessionId, s);
      expect(gym.blocks.length, date).toBeGreaterThan(0);
      let last = gym.start;
      for (const b of gym.blocks) {
        expect(b.at, date).toBeGreaterThanOrEqual(last - 0.01);
        last = b.at + b.seconds / 60;
        for (const st of b.steps) {
          expect(st.at, `${date} ${st.id}`).toBeGreaterThanOrEqual(b.at - 0.01);
          if (st.kind === 'move') expect(CLIPS[st.id], st.id).toBeDefined();
          if (st.kind === 'exercise' || st.kind === 'cardio') expect(CLIPS[st.exercise.id], st.exercise.id).toBeDefined();
        }
      }
      expect(gym.end).toBeCloseTo(last, 1);
    }
  });

  it('starts at 7 PM and leaves time to eat and sleep', () => {
    for (let i = 0; i < 7; i++) {
      const ctx = dayContext(addDays(s.startDate, i), s);
      const gym = gymDay(ctx, ctx.sessionId, s);
      if (ctx.sessionId === 'rest') continue;
      expect(clock(gym.start)).toBe('7:00 PM');
      const minutes = gym.end - gym.start;
      expect(minutes, ctx.sessionId).toBeGreaterThan(60);
      expect(minutes, ctx.sessionId).toBeLessThan(110);
      const stops = dayStops(ctx, gym);
      const at = (id: string) => stops.find((x) => x.id === id)!.at;
      expect(at('dinner')).toBeGreaterThan(gym.end);
      expect(at('sleep')).toBeGreaterThan(at('dinner'));
    }
  });

  it('has warm-up, main work, cardio and stretching on a gym day', () => {
    const ctx = dayContext(s.startDate, s);
    expect(gymDay(ctx, ctx.sessionId, s).blocks.map((b) => b.id)).toEqual(['warmup', 'weights', 'cardio', 'stretch']);
    const thursday = dayContext(addDays(s.startDate, 4), s);
    expect(gymDay(thursday, thursday.sessionId, s).blocks.map((b) => b.id)).toEqual(['warmup', 'circuit', 'core', 'cardio', 'stretch']);
    const friday = dayContext(addDays(s.startDate, 5), s);
    expect(gymDay(friday, friday.sessionId, s).blocks.map((b) => b.id)).toEqual(['walk', 'mobility']);
  });

  it('uses the swapped exercise', () => {
    const ctx = dayContext(s.startDate, s);
    const st = gymDay(ctx, ctx.sessionId, { swaps: { 'bench-press': 'db-bench' } }).blocks[1].steps[0];
    expect(st.kind === 'exercise' && st.exercise.id).toBe('db-bench');
    expect(st.id).toBe('bench-press');
  });

  it('starts at the time it is given', () => {
    const ctx = dayContext(s.startDate, s);
    const gym = gymDay(ctx, ctx.sessionId, s, 18 * 60 + 20);
    expect(clock(gym.blocks[0].at)).toBe('6:20 PM');
    expect(clock(gym.blocks[0].steps[1].at)).toBe('6:25 PM');
  });
});

describe('cardio, warm-up sets and plates', () => {
  it('covers every minute once', () => {
    for (const minutes of [15, 20, 30, 45, 60]) {
      const parts = cardioParts(minutes, 'incline-walk');
      expect(parts[0].from).toBe(0);
      expect(parts.at(-1)!.to).toBe(minutes);
      parts.slice(1).forEach((p, i) => expect(p.from).toBe(parts[i].to));
      parts.forEach((p) => expect(p.to).toBeGreaterThan(p.from));
      expect(parts.at(-1)!.name).toBe('cool');
    }
  });
  it('gives the easy pulse zone', () => {
    expect(easyPulse(32)).toEqual([113, 132]);
  });
  it('builds up to the working weight without passing it', () => {
    expect(warmSets(EXERCISE_BY_ID['bench-press'], 40)).toEqual([{ kg: 20, reps: 10 }, { kg: 25, reps: 6 }, { kg: 32.5, reps: 3 }]);
    expect(warmSets(EXERCISE_BY_ID['lat-pulldown'], 40)).toEqual([{ kg: 20, reps: 10 }, { kg: 30, reps: 5 }]);
    expect(warmSets(EXERCISE_BY_ID['bench-press'], 20)).toEqual([]);
    expect(warmSets(EXERCISE_BY_ID['push-up'], 0)).toEqual([]);
  });
  it('loads the bar', () => {
    expect(platesPerSide(40)).toEqual([10]);
    expect(platesPerSide(62.5)).toEqual([20, 1.25]);
    expect(platesPerSide(20)).toEqual([]);
    expect(platesPerSide(15)).toBeNull();
    expect(platesPerSide(41)).toBeNull();
  });
  it('writes clock times', () => {
    expect([clock(0), clock(12 * 60), clock(19 * 60 + 5), clock(1441)]).toEqual(['12:00 AM', '12:00 PM', '7:05 PM', '12:01 AM']);
  });
});

describe('3D clips', () => {
  it('has a picture for every exercise and move', () => {
    const missing = [...EXERCISES.map((e) => e.id), ...MOVES.map((m) => m.id)].filter((id) => !existsSync(`public${posterOf(id)}`));
    expect(missing).toEqual([]);
  });
  it('knows where a rep starts', () => {
    expect(coachFor('back-squat')).toMatchObject({ style: 'rep', first: 'lower' });
    expect(coachFor('lat-pulldown')).toMatchObject({ style: 'rep', first: 'lift' });
    expect(coachFor('plank')).toEqual({ style: 'flow' });
  });
});

describe('recovery', () => {
  const sets = (exerciseId: string, n: number) => Array.from({ length: n }, (_, setIndex) => ({ exerciseId, setIndex, kg: 40, reps: 10, done: true }));
  const log = (date: string, list: WorkoutLog['sets']): WorkoutLog => ({ id: `${date}:upperA`, date, sessionId: 'upperA', sets: list, finishedAt: `${date}T17:30:00.000Z` });
  const now = Date.parse('2026-12-28T17:30:00Z');

  it('is hot after training and cools down with the hours', () => {
    const w = [log('2026-12-28', sets('bench-press', 6))];
    const chest = (at: number) => recovery(w, at).find((m) => m.name === 'Chest');
    expect(chest(now)).toMatchObject({ heat: 1, hoursLeft: 60 });
    expect(chest(now + 30 * 3_600_000)!.heat).toBeCloseTo(0.5, 1);
    expect(chest(now + 61 * 3_600_000)).toBeUndefined();
  });
  it('ignores sets that were not done', () => {
    expect(recovery([log('2026-12-28', [{ exerciseId: 'bench-press', setIndex: 0, done: false }])], now)).toEqual([]);
  });
  it('counts helping muscles for their share', () => {
    expect(weekVolume([log('2026-12-28', sets('bench-press', 5))], '2026-12-28').slice(0, 2)).toEqual([{ name: 'Chest', sets: 5 }, { name: 'Front Delts', sets: 3 }]);
    expect(plannedHeat(['bench-press']).Chest).toBe(1);
  });
});

describe('live workout scenes', () => {
  const list = (offset: number) => {
    const ctx = dayContext(addDays(s.startDate, offset), s);
    return scenes(gymDay(ctx, ctx.sessionId, s), (x) => x.exercise.start?.kg ?? null);
  };
  it('goes from the walk through every set to the stretches', () => {
    const all = list(0);
    expect(all[0]).toMatchObject({ type: 'timer', stepId: 'warm-walk', seconds: 300 });
    expect(all.filter((x) => x.type === 'warm').map((x) => x.type === 'warm' && x.kg)).toEqual([20, 25, 32.5]);
    expect(all.filter((x) => x.type === 'set')).toHaveLength(18);
    expect(all.at(-1)!.block).toBe('stretch');
    expect(new Set(all.map((x) => x.key)).size).toBe(all.length);
  });
  it('does circuits round by round', () => {
    const ids = list(4).filter((x) => x.block === 'circuit').map((x) => `${x.id}${x.type === 'set' ? x.set : ''}`);
    expect(ids.slice(0, 6)).toEqual(['goblet-squat0', 'push-up0', 'one-arm-db-row0', 'kb-swing0', 'farmer-carry0', 'goblet-squat1']);
    expect(ids).toHaveLength(20);
  });
  it('goes on after the last thing that was done', () => {
    const all = list(0);
    const sets = [{ exerciseId: 'bench-press', setIndex: 1, done: true }];
    expect(all[resumeAt(all, sets, [])].key).toBe('bench-press:2');
    expect(resumeAt(all, [], [])).toBe(0);
  });
});
