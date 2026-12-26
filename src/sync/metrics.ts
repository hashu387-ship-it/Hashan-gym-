/**
 * What the app reads from the Google Health API v4, and how.
 * Names follow https://developers.google.com/health/data-types and the public API description
 * (https://health.googleapis.com/$discovery/rest?version=v4).
 */
import type { BandDay } from '../db/queries';
import type { BandVitals } from '../db/db';
import {
  mapActiveMinutes, mapCalories, mapDailyList, mapEcg, mapFood, mapHeart, mapMind, mapRestingHr, mapRhythm, mapSessions, mapSleep, mapSteps, mapSum, mapWeight, mapZoneMinutes, seconds,
  total, type ListResponse, type RollupResponse,
} from './map';

export type ScopeId = 'activity' | 'measurements' | 'sleep' | 'nutrition' | 'location' | 'mindfulness' | 'rhythm' | 'ecg' | 'settings' | 'profile';

const SCOPE = 'https://www.googleapis.com/auth/googlehealth.';
/** The read-only permissions the app asks for (see api/_lib/handlers.ts). */
export const SCOPE_URL: Record<ScopeId, string> = {
  activity: `${SCOPE}activity_and_fitness.readonly`,
  measurements: `${SCOPE}health_metrics_and_measurements.readonly`,
  sleep: `${SCOPE}sleep.readonly`,
  nutrition: `${SCOPE}nutrition.readonly`,
  location: `${SCOPE}location.readonly`,
  mindfulness: `${SCOPE}mindfulness.readonly`,
  rhythm: `${SCOPE}irn.readonly`,
  ecg: `${SCOPE}ecg.readonly`,
  settings: `${SCOPE}settings.readonly`,
  profile: `${SCOPE}profile.readonly`,
};

export type MetricId =
  | 'steps' | 'kcal' | 'activeKcal' | 'distance' | 'floors' | 'activeMin' | 'zoneMin' | 'sedentary' | 'sessions' | 'vo2'
  | 'heart' | 'restingHr' | 'hrv' | 'spo2' | 'breaths' | 'skinTemp' | 'scale' | 'sleep'
  | 'water' | 'food' | 'mind' | 'rhythm' | 'ecg' | 'route';

type Days = Record<string, BandDay>;

export interface Metric {
  id: MetricId;
  /** Name in the API address, in kebab case. */
  type: string;
  scope: ScopeId;
  /** daily: one total a day. list and reconcile: single records found with a date filter. */
  via: 'daily' | 'list' | 'reconcile';
  /** The field the date filter looks at. */
  filter?: string;
  /** Google filters ECG by its start only, and by the exact time. */
  since?: boolean;
  /** Not in the stable version of the API yet. */
  beta?: boolean;
  pageSize?: number;
  read: (r: never) => Days;
}

const toDays = <T>(values: Record<string, T>, put: (v: T) => BandDay): Days =>
  Object.fromEntries(Object.entries(values).map(([d, v]) => [d, put(v)]));
const band = <K extends keyof BandVitals>(key: K) => (v: NonNullable<BandVitals[K]>): BandDay => ({ band: { [key]: v } });

const daily = (id: MetricId, type: string, scope: ScopeId, read: (r: RollupResponse) => Days): Metric => ({ id, type, scope, via: 'daily', read });
const summary = (id: MetricId, type: string, scope: ScopeId, read: (r: ListResponse<never>) => Days): Metric => ({
  id, type, scope, via: 'list', filter: `${type.replaceAll('-', '_')}.date`, pageSize: 100, read,
});

export const METRICS: Metric[] = [
  daily('steps', 'steps', 'activity', (r) => toDays(mapSteps(r), (steps) => ({ steps }))),
  daily('kcal', 'total-calories', 'activity', (r) => toDays(mapCalories(r), (kcalBurned) => ({ kcalBurned }))),
  daily('activeKcal', 'active-energy-burned', 'activity', (r) => toDays(mapSum(r, (p) => total(p.activeEnergyBurned, 'kcalSum')), band('activeKcal'))),
  daily('distance', 'distance', 'activity', (r) => toDays(mapSum(r, (p) => total(p.distance, 'millimetersSum'), 1 / 1000), band('distanceM'))),
  daily('floors', 'floors', 'activity', (r) => toDays(mapSum(r, (p) => total(p.floors, 'countSum')), band('floors'))),
  daily('activeMin', 'active-minutes', 'activity', (r) => toDays(mapActiveMinutes(r), band('activeMin'))),
  daily('zoneMin', 'active-zone-minutes', 'activity', (r) => toDays(mapZoneMinutes(r), band('zoneMin'))),
  daily('sedentary', 'sedentary-period', 'activity', (r) => toDays(mapSum(r, (p) => seconds(p.sedentaryPeriod?.durationSum), 1 / 60), band('sedentaryMin'))),
  daily('heart', 'heart-rate', 'measurements', (r) => toDays(mapHeart(r), band('heart'))),
  summary('restingHr', 'daily-resting-heart-rate', 'measurements', (r) => toDays(mapRestingHr(r), (restingHr) => ({ restingHr }))),
  summary('hrv', 'daily-heart-rate-variability', 'measurements', (r) =>
    toDays(mapDailyList(r, 'dailyHeartRateVariability', (v) => round(v.averageHeartRateVariabilityMilliseconds)), band('hrvMs'))),
  summary('spo2', 'daily-oxygen-saturation', 'measurements', (r) =>
    toDays(mapDailyList(r, 'dailyOxygenSaturation', (v) => {
      const [avg, low, high] = [v.averagePercentage, v.lowerBoundPercentage, v.upperBoundPercentage].map((x) => round(x, 1));
      return avg === undefined ? undefined : { avg, low: low ?? avg, high: high ?? avg };
    }), band('spo2'))),
  summary('breaths', 'daily-respiratory-rate', 'measurements', (r) =>
    toDays(mapDailyList(r, 'dailyRespiratoryRate', (v) => round(v.breathsPerMinute, 1)), band('breaths'))),
  summary('skinTemp', 'daily-sleep-temperature-derivations', 'measurements', (r) =>
    toDays(mapDailyList(r, 'dailySleepTemperatureDerivations', (v) => {
      const night = round(v.nightlyTemperatureCelsius, 1);
      return night === undefined ? undefined : { night, base: round(v.baselineTemperatureCelsius, 1) };
    }), band('skinTemp'))),
  summary('vo2', 'daily-vo2-max', 'activity', (r) =>
    toDays(mapDailyList(r, 'dailyVo2Max', (v) => {
      const value = round(v.vo2Max, 1);
      return value === undefined ? undefined : { value, level: v.cardioFitnessLevel as string | undefined, estimated: v.estimated === true };
    }), band('vo2'))),
  { id: 'scale', type: 'weight', scope: 'measurements', via: 'list', filter: 'weight.sample_time.civil_time', pageSize: 100, read: ((r: ListResponse<never>) => toDays(mapWeight(r), band('scaleKg'))) as Metric['read'] },
  { id: 'sessions', type: 'exercise', scope: 'activity', via: 'list', filter: 'exercise.interval.civil_start_time', pageSize: 25, read: ((r: ListResponse<never>) => toDays(mapSessions(r), band('sessions'))) as Metric['read'] },
  { id: 'sleep', type: 'sleep', scope: 'sleep', via: 'reconcile', filter: 'sleep.interval.civil_end_time', pageSize: 25, read: ((r: ListResponse<never>) => toDays(mapSleep(r), (sleep) => ({ sleep }))) as Metric['read'] },
  daily('water', 'hydration-log', 'nutrition', (r) => toDays(mapSum(r, (p) => p.hydrationLog?.amountConsumed?.millilitersSum), band('waterMl'))),
  daily('food', 'nutrition-log', 'nutrition', (r) => toDays(mapFood(r), band('food'))),
  { id: 'mind', type: 'mindfulness-session', scope: 'mindfulness', via: 'reconcile', beta: true, filter: 'mindfulness_session.interval.civil_start_time', read: ((r: ListResponse<never>) => toDays(mapMind(r), band('mind'))) as Metric['read'] },
  { id: 'rhythm', type: 'irregular-rhythm-notification', scope: 'rhythm', via: 'list', filter: 'irregular_rhythm_notification.interval.civil_start_time', read: ((r: ListResponse<never>) => toDays(mapRhythm(r), band('rhythm'))) as Metric['read'] },
  { id: 'ecg', type: 'electrocardiogram', scope: 'ecg', via: 'list', since: true, filter: 'electrocardiogram.interval.start_time', pageSize: 10, read: ((r: ListResponse<never>) => toDays(mapEcg(r), band('ecg'))) as Metric['read'] },
];

/** Read after the measurements: the routes of the walks that were found, the band itself and the profile. */
export const EXTRAS = [
  { id: 'route', scope: 'location' },
  { id: 'device', scope: 'settings' },
  { id: 'profile', scope: 'profile' },
] as const;

function round(v: unknown, digits = 0): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10 ** digits) / 10 ** digits : undefined;
}

/** Puts the parts of a day from different measurements together. */
export function merge(into: Days, from: Days): void {
  for (const [d, u] of Object.entries(from)) {
    const have = into[d] ?? {};
    into[d] = { ...have, ...u, ...(have.band || u.band ? { band: { ...have.band, ...u.band } } : {}) };
  }
}
