import { describe, expect, it } from 'vitest';
import type { DayLog } from '../db/db';
import { METRICS } from '../sync/metrics';
import { STATE_TEXT, VITALS, vitalState } from './vitals';

const day = (d: Partial<DayLog> = {}): DayLog => ({ date: '2026-12-28', meals: [], waterMl: 0, ...d });
const steps = VITALS.find((v) => v.id === 'steps')!;
const floors = VITALS.find((v) => v.id === 'floors')!;
const on = { connected: true, syncing: false };
const at = '2026-12-28T10:00:00Z';

describe('vitals', () => {
  it('shows every metric that the sync reads, with the same permission', () => {
    expect(VITALS.map((v) => v.id).sort()).toEqual(METRICS.map((m) => m.id).sort());
    for (const v of VITALS) expect(v.scope, v.id).toBe(METRICS.find((m) => m.id === v.id)!.scope);
  });

  it('keeps a real zero apart from no data', () => {
    expect(steps.pick(day({ steps: { value: 0, source: 'band' } }))).toBe(0);
    expect(steps.pick(day())).toBeNull();
    expect(vitalState(floors, day({ band: { floors: 0 } }), on)).toBe('value');
    expect(vitalState(floors, day({ band: {} }), { ...on, record: { id: 'floors', state: 'ok', checkedAt: at } })).toBe('no_day');
  });

  it('says why a number is missing', () => {
    const why = (state: 'ok' | 'empty' | 'no_permission' | 'error', okAt?: string) => vitalState(steps, day(), { ...on, record: { id: 'steps', state, checkedAt: at, okAt } });
    expect(vitalState(steps, day(), { connected: false, syncing: false })).toBe('not_connected');
    expect(vitalState(steps, day(), on)).toBe('waiting');
    expect(why('no_permission')).toBe('no_permission');
    expect(why('error')).toBe('error');
    expect(why('empty')).toBe('never');
    expect(why('empty', at)).toBe('no_day');
    expect(Object.values(STATE_TEXT).every(Boolean)).toBe(true);
  });

  it('marks typed values as typed', () => {
    expect(vitalState(steps, day({ steps: { value: 900, source: 'manual' } }), on)).toBe('typed');
  });
});
