import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { FitDB } from './db';
import { BackupError, exportBackup, importBackup } from './backup';
import { applyBandData, getDay, getSettings, lastSetsFor, saveSettings, updateDay } from './queries';
import { PLAN_VERSION } from '../plan/defaults';

let db: FitDB;
let n = 0;
beforeEach(async () => {
  db = new FitDB(`test-${n++}`);
  await db.open();
});

describe('queries', () => {
  it('creates default settings on first run', async () => {
    const s = await getSettings(db);
    expect(s.startDate).toBe('2026-12-27');
    expect(s.kcalTarget).toBe(1650);
    expect((await saveSettings({ kcalTarget: 1700 }, db)).kcalTarget).toBe(1700);
    expect((await getSettings(db)).kcalTarget).toBe(1700);
  });

  it('moves settings from the first plan to the 96 to 80 kg plan, keeping personal choices', async () => {
    await db.settings.put({ ...(await getSettings(db)), startDate: '2026-11-08', kcalTarget: 1800, planVersion: undefined, swaps: { 'bench-press': 'db-bench' } });
    const s = await getSettings(db);
    expect(s).toMatchObject({ startDate: '2026-12-27', kcalTarget: 1650, goalWeightKg: 80, planVersion: 2, swaps: { 'bench-press': 'db-bench' } });
  });

  it('keeps every change when a sync and a tap save settings at the same moment', async () => {
    await Promise.all([getSettings(db), saveSettings({ welcomed: true }, db), saveSettings({ lastSyncAt: '2027-01-12T14:20:00Z' }, db), saveSettings({ largeText: true }, db)]);
    expect(await getSettings(db)).toMatchObject({ welcomed: true, lastSyncAt: '2027-01-12T14:20:00Z', largeText: true });
  });

  it('updates a day', async () => {
    await updateDay('2026-11-08', (d) => ({ ...d, waterMl: d.waterMl + 250 }), db);
    await updateDay('2026-11-08', (d) => ({ ...d, waterMl: d.waterMl + 250 }), db);
    expect((await getDay('2026-11-08', db)).waterMl).toBe(500);
  });

  it('finds the last sets for an exercise', async () => {
    await db.workouts.bulkPut([
      { id: '2026-11-08:upperA', date: '2026-11-08', sessionId: 'upperA', sets: [{ exerciseId: 'bench-press', setIndex: 0, kg: 50, reps: 10, done: true }] },
      { id: '2026-11-15:upperA', date: '2026-11-15', sessionId: 'upperA', sets: [{ exerciseId: 'bench-press', setIndex: 0, kg: 55, reps: 9, done: true }] },
    ]);
    expect((await lastSetsFor('bench-press', '2026-11-22', db))[0].kg).toBe(55);
    expect((await lastSetsFor('bench-press', '2026-11-15', db))[0].kg).toBe(50);
    expect(await lastSetsFor('bench-press', '2026-11-08', db)).toEqual([]);
  });

  it('never overwrites manual values with band data', async () => {
    await updateDay('2026-11-08', (d) => ({ ...d, steps: { value: 9000, source: 'manual' } }), db);
    await applyBandData({
      '2026-11-08': { steps: 7500, restingHr: 62, sleep: { minutes: 410 } },
      '2026-11-09': { steps: 10200 },
    }, db);
    const d8 = await getDay('2026-11-08', db);
    expect(d8.steps).toEqual({ value: 9000, source: 'manual' });
    expect(d8.restingHr).toEqual({ value: 62, source: 'band' });
    expect(d8.sleep).toEqual({ minutes: 410, source: 'band' });
    expect((await getDay('2026-11-09', db)).steps).toEqual({ value: 10200, source: 'band' });
  });

  it('keeps a route that could not be read again', async () => {
    const walk = { type: 'WALKING', name: 'Walk', start: '2026-11-08T05:00:00Z', end: '2026-11-08T05:30:00Z', minutes: 30, gpsId: '7' };
    await applyBandData({ '2026-11-08': { band: { sessions: [{ ...walk, route: [[0, 0], [0, 90]] }] } } }, db);
    await applyBandData({ '2026-11-08': { band: { sessions: [{ ...walk, kcal: 120 }] } } }, db);
    expect((await getDay('2026-11-08', db)).band?.sessions).toEqual([{ ...walk, kcal: 120, route: [[0, 0], [0, 90]] }]);
  });
});

describe('backup', () => {
  it('round-trips all data', async () => {
    await getSettings(db);
    await updateDay('2026-11-08', (d) => ({ ...d, waterMl: 750 }), db);
    await db.weighIns.put({ date: '2026-11-13', kg: 94.8 });
    await db.photos.add({ date: '2027-01-01', pose: 'front', type: 'image/jpeg', bytes: new Uint8Array([255, 216, 255, 0, 1, 2]).buffer });
    const file = await exportBackup(db);
    const copy = JSON.parse(JSON.stringify(file));

    const other = new FitDB(`test-${n++}`);
    const counts = await importBackup(copy, other);
    expect(counts).toEqual({ settings: 1, days: 1, weighIns: 1, workouts: 0, adjustments: 0, photos: 1 });
    const photo = (await other.photos.toArray())[0];
    expect(Array.from(new Uint8Array(photo.bytes))).toEqual([255, 216, 255, 0, 1, 2]);
    expect(await exportBackup(other, new Date(file.exportedAt))).toEqual(file);
  });

  it('keeps every band number, ticked step and workout time, and leaves the sync notes out', async () => {
    const band = { activeKcal: 420, hrvMs: 38, stepsByHour: [0, null, 210], sessions: [{ type: 'WALKING', name: 'Walk', start: '2027-01-12T09:20:00Z', end: '2027-01-12T09:48:00Z', minutes: 28 }] };
    await updateDay('2027-01-12', (d) => ({ ...d, band }), db);
    const workout = { id: '2027-01-12:upperB', date: '2027-01-12', sessionId: 'upperB' as const, sets: [], steps: ['warm:lat-pulldown:0'], startedAt: '2027-01-12T16:00:00Z', finishedAt: '2027-01-12T17:05:00Z' };
    await db.workouts.put(workout);
    await db.syncs.put({ id: 'steps', checkedAt: '2027-01-12T14:08:00Z', state: 'ok' });
    const file = JSON.parse(JSON.stringify(await exportBackup(db)));
    expect(Object.keys(file.tables)).not.toContain('syncs');
    const other = new FitDB(`test-${n++}`);
    await importBackup(file, other);
    expect((await other.days.get('2027-01-12'))?.band).toEqual(band);
    expect(await other.workouts.get(workout.id)).toEqual(workout);
  });

  it('still restores a version 1 backup without photos', async () => {
    const counts = await importBackup({ app: 'hashan-fit', version: 1, exportedAt: '', tables: { settings: [], days: [], weighIns: [{ date: '2026-11-13', kg: 95 }], workouts: [], adjustments: [] } }, db);
    expect(counts.weighIns).toBe(1);
    expect(counts.photos).toBe(0);
  });

  it('keeps the body photos on the phone when an old backup has none', async () => {
    await db.photos.add({ date: '2027-01-01', pose: 'front', type: 'image/jpeg', bytes: new Uint8Array([1, 2]).buffer });
    await importBackup({ app: 'hashan-fit', version: 1, exportedAt: '', tables: { settings: [], days: [], weighIns: [], workouts: [], adjustments: [] } }, db);
    expect(await db.photos.count()).toBe(1);
  });

  it('moves the settings of an old backup to the current plan, so the app can show them', async () => {
    await importBackup({ app: 'hashan-fit', version: 1, exportedAt: '', tables: { settings: [{ id: 'main', kcalTarget: 1800, lang: 'ta' }], days: [], weighIns: [], workouts: [], adjustments: [] } }, db);
    expect(await db.settings.get('main')).toMatchObject({ planVersion: PLAN_VERSION, lang: 'ta' });
    await importBackup({ app: 'hashan-fit', version: 1, exportedAt: '', tables: { settings: [], days: [], weighIns: [], workouts: [], adjustments: [] } }, db);
    expect(await db.settings.get('main')).toMatchObject({ planVersion: PLAN_VERSION });
  });

  it('rejects a file from another app and leaves data unchanged', async () => {
    await db.weighIns.put({ date: '2026-11-13', kg: 94.8 });
    await expect(importBackup({ app: 'other', version: 1, tables: {} }, db)).rejects.toThrow(BackupError);
    await expect(importBackup('not json', db)).rejects.toThrow(BackupError);
    await expect(importBackup({ app: 'hashan-fit', version: 1, tables: { settings: [] } }, db)).rejects.toThrow(/damaged/);
    await expect(importBackup({ app: 'hashan-fit', version: 3, tables: {} }, db)).rejects.toThrow(/version 3/);
    await expect(importBackup({ app: 'hashan-fit', version: 2, tables: { settings: [], days: [], weighIns: [], workouts: [], adjustments: [] } }, db)).rejects.toThrow(/photos/);
    expect(await db.weighIns.count()).toBe(1);
  });
});
