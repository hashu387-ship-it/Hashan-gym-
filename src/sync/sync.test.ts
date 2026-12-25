import { beforeEach, describe, expect, it } from 'vitest';
import { civilRange, mapCalories, mapRestingHr, mapSleep, mapSteps, mapStepsByHour } from './map';
import { clearTokenCache, fetchBand, setRetryWait, SyncError } from './client';
import { mapActiveMinutes, mapHeartByHalfHour, mapSessions, mapSum, mapWeight, mapZoneMinutes, seconds } from './map';
import { METRICS, SCOPE_URL } from './metrics';
import { HEALTH_SCOPES } from '../../api/_lib/handlers';

// Shapes recorded from the Google Health API v4 reference (developers.google.com/health).
const stepsFixture = {
  rollupDataPoints: [
    { civilStartTime: { date: { year: 2026, month: 11, day: 6 }, time: {} }, civilEndTime: { date: { year: 2026, month: 11, day: 7 }, time: {} }, steps: { countSum: '3822' } },
    { civilStartTime: { date: { year: 2026, month: 11, day: 5 }, time: {} }, civilEndTime: { date: { year: 2026, month: 11, day: 6 }, time: {} } },
  ],
};
const caloriesFixture = {
  rollupDataPoints: [{ civilStartTime: { date: { year: 2026, month: 11, day: 6 }, time: {} }, totalCalories: { kcalSum: 2187.4 } }],
};
const rhrFixture = {
  dataPoints: [{ dailyRestingHeartRate: { date: { year: 2026, month: 11, day: 6 }, beatsPerMinute: '58', dailyRestingHeartRateMetadata: { calculationMethod: 'WITH_SLEEP' } } }],
  nextPageToken: '',
};
const sleepFixture = {
  dataPoints: [
    { sleep: { interval: { startTime: '2026-11-05T20:10:00Z', endTime: '2026-11-06T03:20:00Z' }, summary: { minutesAsleep: '398' }, metadata: { mainSleep: true } } },
    { sleep: { interval: { startTime: '2026-11-06T11:00:00Z', endTime: '2026-11-06T11:40:00Z' }, summary: { minutesAsleep: '40' }, metadata: { nap: true } } },
    { sleep: { interval: { startTime: '2026-11-06T20:00:00Z', endTime: '2026-11-07T03:00:00Z' }, summary: { minutesAsleep: '380' }, metadata: { main: true } } },
  ],
  nextPageToken: '',
};

describe('mapping', () => {
  it('builds a closed-open civil range with no leading zeros', () => {
    expect(civilRange('2026-11-01', '2026-11-08')).toEqual({
      start: { date: { year: 2026, month: 11, day: 1 }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } },
      end: { date: { year: 2026, month: 11, day: 8 }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } },
    });
  });
  it('maps steps and skips unworn days', () => {
    expect(mapSteps(stepsFixture)).toEqual({ '2026-11-06': 3822 });
  });
  it('maps calories and resting heart rate', () => {
    expect(mapCalories(caloriesFixture)).toEqual({ '2026-11-06': 2187 });
    expect(mapRestingHr(rhrFixture)).toEqual({ '2026-11-06': 58 });
  });
  it('picks the main sleep per wake-up date and ignores naps', () => {
    expect(mapSleep(sleepFixture)).toEqual({
      '2026-11-06': { minutes: 398, start: '2026-11-05T20:10:00Z', end: '2026-11-06T03:20:00Z' },
      '2026-11-07': { minutes: 380, start: '2026-11-06T20:00:00Z', end: '2026-11-07T03:00:00Z' },
    });
  });
});

function jsonRes(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const at = (day: number) => ({ civilStartTime: { date: { year: 2026, month: 11, day }, time: {} } });

describe('mapping the other measurements', () => {
  it('keeps a real zero and skips a day the band was not worn', () => {
    // Google leaves a number out of its answer when it is 0, so an empty value also means worn with nothing recorded.
    const r = { rollupDataPoints: [{ ...at(5), steps: { countSum: '0' } }, { ...at(6), steps: {} }, { ...at(7) }] };
    expect(mapSteps(r)).toEqual({ '2026-11-05': 0, '2026-11-06': 0 });
    expect(mapStepsByHour({ rollupDataPoints: [{ startTime: '2026-11-05T21:00:00Z', steps: {} }, { startTime: '2026-11-05T22:00:00Z' }] }, new Date('2026-11-06T00:00:00+03:00')).slice(0, 2)).toEqual([0, null]);
  });
  it('turns Google units into metres, minutes and kg', () => {
    expect(mapSum({ rollupDataPoints: [{ ...at(6), distance: { millimetersSum: '5230400' } }] }, (p) => p.distance?.millimetersSum, 1 / 1000)).toEqual({ '2026-11-06': 5230 });
    expect(seconds('4520.5s')).toBe(4520.5);
    expect(seconds('soon')).toBeUndefined();
    expect(mapWeight({ dataPoints: [
      { weight: { weightGrams: 95800, sampleTime: { physicalTime: '2026-11-06T05:00:00Z' } } },
      { weight: { weightGrams: 96240, sampleTime: { physicalTime: '2026-11-06T04:00:00Z' } } },
    ] })).toEqual({ '2026-11-06': 95.8 });
  });
  it('splits active and zone minutes by level', () => {
    expect(mapActiveMinutes({ rollupDataPoints: [{ ...at(6), activeMinutes: { activeMinutesRollupByActivityLevel: [{ activityLevel: 'VIGOROUS', activeMinutesSum: '22' }, { activityLevel: 'LIGHT', activeMinutesSum: '180' }] } }] }))
      .toEqual({ '2026-11-06': { light: 180, moderate: 0, vigorous: 22 } });
    expect(mapZoneMinutes({ rollupDataPoints: [{ ...at(6), activeZoneMinutes: { sumInCardioHeartZone: '14' } }, { ...at(7), activeZoneMinutes: {} }, { ...at(8) }] }))
      .toEqual({ '2026-11-06': { fatBurn: 0, cardio: 14, peak: 0 }, '2026-11-07': { fatBurn: 0, cardio: 0, peak: 0 } });
    expect(mapActiveMinutes({ rollupDataPoints: [{ ...at(6), activeMinutes: {} }, { ...at(7) }] })).toEqual({ '2026-11-06': { light: 0, moderate: 0, vigorous: 0 } });
  });
  it('puts the pulse into half hours of the Riyadh day and leaves gaps empty', () => {
    const heartRate = { beatsPerMinuteMin: 60.2, beatsPerMinuteAvg: 71.6, beatsPerMinuteMax: 99 };
    const h = mapHeartByHalfHour({ rollupDataPoints: [{ startTime: '2026-11-05T21:30:00Z', heartRate }, { startTime: '2026-11-06T16:00:00Z', heartRate: {} }] }, new Date('2026-11-06T00:00:00+03:00'));
    expect(h).toHaveLength(48);
    expect(h[1]).toEqual([60, 72, 99]);
    expect(h[38]).toBeNull();
  });
  it('lists the workouts the band noticed', () => {
    expect(mapSessions({ dataPoints: [{ exercise: { exerciseType: 'WALKING', displayName: 'Walk', activeDuration: '1500s', interval: { startTime: '2026-11-06T16:00:00Z', endTime: '2026-11-06T16:30:00Z' }, metricsSummary: { caloriesKcal: 131.6, averageHeartRateBeatsPerMinute: '112' } } }] }))
      .toEqual({ '2026-11-06': [{ type: 'WALKING', name: 'Walk', start: '2026-11-06T16:00:00Z', end: '2026-11-06T16:30:00Z', minutes: 25, kcal: 132, avgHr: 112 }] });
  });
  it('keeps the sleep stages when the band could tell them apart', () => {
    const sleep = { ...sleepFixture.dataPoints[0].sleep, summary: { minutesAsleep: '398', stagesSummary: [{ type: 'DEEP', minutes: '62' }, { type: 'LIGHT', minutes: '240' }, { type: 'REM', minutes: '96' }, { type: 'AWAKE', minutes: '32' }] } };
    expect(mapSleep({ dataPoints: [{ sleep }] })['2026-11-06'].stages).toEqual({ deep: 62, light: 240, rem: 96, awake: 32 });
  });
});

describe('fetchBand', () => {
  beforeEach(() => {
    clearTokenCache();
    setRetryWait(0);
  });
  const now = new Date('2026-11-07T08:00:00Z');
  const token = (extra = {}) => jsonRes(200, { access_token: 'AT', expires_in: 3599, ...extra });
  const google = (url: string): Response => {
    if (url.includes('/steps/') && url.endsWith(':dailyRollUp')) return jsonRes(200, stepsFixture);
    if (url.includes('/total-calories/')) return jsonRes(200, caloriesFixture);
    if (url.includes('daily-resting-heart-rate')) return jsonRes(200, rhrFixture);
    if (url.includes('/sleep/')) return jsonRes(200, sleepFixture);
    return jsonRes(200, {});
  };
  const run = (fn: (url: string, init?: RequestInit) => Response) => fetchBand(14, { now, fetchFn: (async (url: string, init?: RequestInit) => fn(url, init)) as unknown as typeof fetch });

  it('asks only for permissions the sign-in requests', () => {
    expect(Object.values(SCOPE_URL).sort()).toEqual([...HEALTH_SCOPES].sort());
    expect(new Set(METRICS.map((m) => m.id)).size).toBe(METRICS.length);
  });

  it('combines the measurements by date and reports each one', async () => {
    const calls: string[] = [];
    const { days, report } = await run((url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === '/api/token') return token();
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer AT');
      return google(url);
    });
    expect(days['2026-11-06']).toMatchObject({ steps: 3822, kcalBurned: 2187, restingHr: 58, sleep: { minutes: 398 } });
    expect(days['2026-11-07'].sleep?.minutes).toBe(380);
    expect(report).toHaveLength(METRICS.length);
    expect(report.find((r) => r.id === 'steps')).toMatchObject({ state: 'ok', latest: '2026-11-06' });
    expect(report.find((r) => r.id === 'hrv')).toMatchObject({ state: 'empty' });
    expect(calls.filter((c) => c.includes('/api/token'))).toHaveLength(1);
    const sleepCall = calls.find((c) => c.includes('/sleep/'))!;
    expect(decodeURIComponent(sleepCall.replace(/\+/g, ' '))).toContain('sleep.interval.civil_end_time >= "2026-10-25" AND sleep.interval.civil_end_time < "2026-11-08"');
    expect(calls.find((c) => c.includes('/steps/'))).toContain('POST https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp');
  });

  it('keeps the rest when one measurement fails or is not allowed', async () => {
    const { days, report } = await run((url) => {
      if (url === '/api/token') return token({ scope: `openid ${SCOPE_URL.activity} ${SCOPE_URL.sleep}` });
      expect(url).not.toContain('heart-rate');
      if (url.includes('/total-calories/')) return jsonRes(500, {});
      return google(url);
    });
    const state = Object.fromEntries(report.map((r) => [r.id, r.state]));
    expect(days['2026-11-06'].steps).toBe(3822);
    expect(days['2026-11-06'].kcalBurned).toBeUndefined();
    expect(state).toMatchObject({ steps: 'ok', kcal: 'error', restingHr: 'no_permission', hrv: 'no_permission', sleep: 'ok' });
  });

  it('asks once more when Google is busy', async () => {
    let busy = true;
    const { days } = await run((url) => {
      if (url === '/api/token') return token();
      if (url.includes('/total-calories/') && busy) {
        busy = false;
        return jsonRes(429, { error: { status: 'RESOURCE_EXHAUSTED' } });
      }
      return google(url);
    });
    expect(days['2026-11-06'].kcalBurned).toBe(2187);
  });

  it('reports not connected, reconnect, not configured, not linked and no connection', async () => {
    const kind = (tokenRes: Response, apiRes?: Response) => {
      clearTokenCache();
      return run((url) => (url === '/api/token' ? tokenRes.clone() : apiRes!.clone())).catch((e: SyncError) => e.kind);
    };
    expect(await kind(jsonRes(401, { connected: false, reconnect: false }))).toBe('not_connected');
    expect(await kind(jsonRes(401, { connected: false, reconnect: true }))).toBe('reconnect');
    expect(await kind(jsonRes(503, { error: 'not_configured' }))).toBe('not_configured');
    expect(await kind(token(), jsonRes(400, { error: { code: 400, status: 'FAILED_PRECONDITION', details: [{ reason: 'ACCOUNT_NOT_LINKED' }] } }))).toBe('not_linked');
    expect(await kind(token(), jsonRes(500, {}))).toBe('google');
  });

  it('refreshes the access token once when Google returns 401', async () => {
    let tokens = 0;
    const { days } = await run((url) => {
      if (url === '/api/token') return jsonRes(200, { access_token: `AT${++tokens}`, expires_in: 3599 });
      return google(url);
    });
    expect(days['2026-11-06'].steps).toBe(3822);
    expect(tokens).toBe(1);
    clearTokenCache();
    let first = true;
    await run((url) => {
      if (url === '/api/token') return jsonRes(200, { access_token: `AT${++tokens}`, expires_in: 3599 });
      if (first) {
        first = false;
        return jsonRes(401, { error: { code: 401 } });
      }
      return google(url);
    });
    expect(tokens).toBe(3);
  });
});
