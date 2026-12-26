import { describe, expect, it } from 'vitest';
import type { DayLog } from '../db/db';
import { EXTRAS, METRICS } from '../sync/metrics';
import { STATE_TEXT, stateText, VITALS, vitalState } from './vitals';

const day = (d: Partial<DayLog> = {}): DayLog => ({ date: '2026-12-28', meals: [], waterMl: 0, ...d });
const steps = VITALS.find((v) => v.id === 'steps')!;
const floors = VITALS.find((v) => v.id === 'floors')!;
const on = { connected: true, syncing: false };
const at = '2026-12-28T10:00:00Z';

describe('vitals', () => {
  it('shows every metric that the sync reads, with the same permission', () => {
    const all = [...METRICS, ...EXTRAS.filter((x) => x.id === 'route')];
    expect(VITALS.map((v) => v.id).sort()).toEqual(all.map((m) => m.id).sort());
    for (const v of VITALS) expect(v.scope, v.id).toBe(all.find((m) => m.id === v.id)!.scope);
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

  it('tells a quiet rhythm check from one that is turned off', () => {
    const rhythm = VITALS.find((v) => v.id === 'rhythm')!;
    const why = (info?: { on: boolean }) => vitalState(rhythm, day(), { ...on, record: { id: 'rhythm', state: 'empty', checkedAt: at, info } });
    expect(why({ on: true })).toBe('quiet');
    expect(why({ on: false })).toBe('off');
    expect(why()).toBe('never');
    expect(vitalState(rhythm, day({ band: { rhythm: [at] } }), on)).toBe('value');
  });

  it('does not call food and water from Google Health a Fitbit value', () => {
    expect(stateText(VITALS.find((v) => v.id === 'water')!, 'value')).toBe('From Google Health');
    expect(stateText(steps, 'value')).toBe('From Fitbit');
  });

  it('marks typed values as typed', () => {
    expect(vitalState(steps, day({ steps: { value: 900, source: 'manual' } }), on)).toBe('typed');
  });
});
