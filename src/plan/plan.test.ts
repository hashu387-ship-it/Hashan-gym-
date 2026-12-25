import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIPS, posterOf } from './clips';
import { EXERCISES, EXERCISE_BY_ID } from './exercises';
import { FOODS } from './foods';
import motion3d from './motion3d-catalog.json';
import { SESSIONS } from './program';

describe('exercise catalog', () => {
  const used = new Set<string>();
  for (const s of Object.values(SESSIONS)) {
    for (const it of s.items) {
      used.add(it.exerciseId);
      it.alternatives.forEach((a) => used.add(a));
    }
  }

  it('has an entry for every exercise and alternative in the program', () => {
    const missing = [...used].filter((id) => !EXERCISE_BY_ID[id]);
    expect(missing).toEqual([]);
  });

  it('has unique ids, how-to steps and mistakes for every exercise', () => {
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
    for (const e of EXERCISES) {
      expect(e.how.length, e.id).toBeGreaterThanOrEqual(3);
      expect(e.avoid.length, e.id).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('3D exercises', () => {
  it('has a still picture of the 3D figure for every exercise and warm-up move', () => {
    expect(Object.keys(CLIPS).filter((id) => !existsSync(resolve(`public${posterOf(id)}`)))).toEqual([]);
  });
  const entries = motion3d as Record<string, { clip: string; mistakes: unknown[] }>;
  it('has a 3D model for every exercise in the catalog', () => {
    expect(EXERCISES.filter((e) => !entries[e.id]).map((e) => e.id)).toEqual([]);
  });
  it('has the male clip on disk for every 3D model', () => {
    const missing = Object.values(entries).map((e) => `public/3d/data/clips/${e.clip}-male.bin`).filter((p) => !existsSync(resolve(p)));
    expect(missing).toEqual([]);
    expect(existsSync(resolve('public/3d/data/skins/male.jpg'))).toBe(true);
    expect(existsSync(resolve('public/3d/data/equipment/gym3d-LICENSE.txt'))).toBe(true);
  });
});

describe('food list', () => {
  it('has unique ids and sensible values', () => {
    expect(new Set(FOODS.map((f) => f.id)).size).toBe(FOODS.length);
    for (const f of FOODS) {
      expect(f.kcal).toBeGreaterThan(0);
      expect(f.protein).toBeGreaterThanOrEqual(0);
    }
  });
});
