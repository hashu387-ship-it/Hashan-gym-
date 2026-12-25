import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import catalog from '../plan/motion3d-catalog.json';
import { Asset, readClip, type RigHeader } from '../vendor/exercise-player/asset';
import { Skin } from '../vendor/exercise-player/skin';
import { findPhases, makeRhythm, type Tempo } from './tempo';

const wave = (n: number, f: (t: number) => number) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const oneRep = wave(60, (t) => (1 - Math.cos(2 * Math.PI * t)) / 2);
const twoSides = wave(80, (t) => (1 - Math.cos(4 * Math.PI * t)) / 2);

describe('finding the parts of a rep', () => {
  it('splits a simple rep into out, hold and back', () => {
    const parts = findPhases(oneRep).map((p) => p.part);
    expect(parts).toEqual(['rest', 'out', 'hold', 'back', 'rest']);
  });
  it('covers the whole loop without gaps', () => {
    for (const wave of [oneRep, twoSides]) {
      const phases = findPhases(wave);
      expect(phases[0].from).toBe(0);
      expect(phases[phases.length - 1].to).toBe(1);
      phases.slice(1).forEach((p, i) => expect(p.from).toBeCloseTo(phases[i].to, 6));
    }
  });
  it('finds both sides of a movement that alternates', () => {
    expect(findPhases(twoSides).filter((p) => p.part === 'out')).toHaveLength(2);
  });
  it('gives nothing for a body that does not move', () => {
    expect(findPhases(new Array(30).fill(0))).toEqual([]);
  });
});

describe('playing a rep at gym speed', () => {
  const tempo: Tempo = [3, 1, 2, 1];
  it('takes the asked seconds for one rep', () => {
    expect(makeRhythm(findPhases(oneRep), tempo, 'lower')!.seconds).toBeCloseTo(7, 1);
    const both = makeRhythm(findPhases(twoSides), tempo, 'lower')!;
    expect(both.reps).toBe(2);
    expect(both.seconds).toBeCloseTo(14, 1);
  });
  it('lowers first in a squat and lifts first in a row', () => {
    const moves = (first: 'lift' | 'lower') => {
      const r = makeRhythm(findPhases(oneRep), tempo, first)!;
      const seen: string[] = [];
      for (let t = 0; t < r.seconds; t += 0.05) if (seen[seen.length - 1] !== r.at(t).move) seen.push(r.at(t).move);
      return seen;
    };
    expect(moves('lower')).toEqual(['top', 'lower', 'bottom', 'lift', 'top']);
    expect(moves('lift')).toEqual(['bottom', 'lift', 'top', 'lower', 'bottom']);
  });
  it('never jumps between poses, and counts down inside each part', () => {
    const r = makeRhythm(findPhases(oneRep), tempo, 'lower')!;
    let before = r.at(0);
    for (let t = 1 / 60; t < r.seconds; t += 1 / 60) {
      const now = r.at(t);
      expect(now.at - before.at).toBeGreaterThanOrEqual(-1e-9);
      expect(now.at - before.at).toBeLessThan(0.02);
      if (now.move === before.move) expect(now.count).toBeLessThanOrEqual(before.count);
      before = now;
    }
  });
  it('works hardest on the way up', () => {
    const r = makeRhythm(findPhases(oneRep), tempo, 'lower')!;
    const peak = { lift: 0, lower: 0, top: 0, bottom: 0 };
    for (let t = 0; t < r.seconds; t += 0.02) {
      const b = r.at(t);
      peak[b.move] = Math.max(peak[b.move], b.effort);
    }
    expect(peak.lift).toBeGreaterThan(peak.lower);
    expect(peak.lift).toBeLessThanOrEqual(1);
  });
  it('finds the moment that shows a place of the loop', () => {
    const r = makeRhythm(findPhases(oneRep), tempo, 'lower')!;
    for (const place of [0.1, 0.3, 0.5, 0.7, 0.95]) expect(r.at(r.when(place)).at).toBeCloseTo(place, 2);
  });
});

const DATA = 'public/3d/data';
const bytes = (path: string) => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const load = (clipId: string) => {
  const clip = readClip(bytes(`${DATA}/clips/${clipId}-male.bin`));
  const rig = clip.header.rig;
  return new Skin(clip, new Asset(JSON.parse(readFileSync(`${DATA}/rigs/${rig}.json`, 'utf8')) as RigHeader, bytes(`${DATA}/rigs/${rig}.bin`)));
};

describe('smooth motion between the recorded poses', () => {
  const skin = load(catalog['back-squat'].clip);
  const height = (frame: number) => {
    skin.pose(frame);
    let top = -Infinity;
    for (let i = 1; i < skin.points.length; i += 3) top = Math.max(top, skin.points[i]);
    return top;
  };
  it('moves on every tick, not only on whole frames', () => {
    const [a, b, c] = [20, 20.25, 20.5].map(height);
    expect(a - b).toBeGreaterThan(1e-5);
    expect(b - c).toBeGreaterThan(1e-5);
  });
  it('changes speed smoothly: no sudden jumps in the movement of the head', () => {
    const step = 0.5;
    const y = Array.from({ length: 200 }, (_, i) => height(5 + i * step));
    const speed = y.slice(1).map((v, i) => v - y[i]);
    const change = Math.max(...speed.slice(1).map((v, i) => Math.abs(v - speed[i])));
    const fastest = Math.max(...speed.map(Math.abs));
    expect(change / fastest).toBeLessThan(0.12);
  });
  it('closes the loop without a jump', () => {
    expect(Math.abs(height(skin.frames - 0.01) - height(0))).toBeLessThan(1e-3);
  });
  it('knows where the bar goes', () => {
    const bar = skin.barTrack!;
    const ys = Array.from({ length: bar.length / 3 }, (_, i) => bar[3 * i + 1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.3);
  });
});
