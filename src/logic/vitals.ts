/** Everything the Fitbit can share, how to read it from a day, and an honest word on where it came from. */
import type { DayLog, Source, SyncRecord } from '../db/db';
import type { MetricId, ScopeId } from '../sync/metrics';

export type VitalGroup = 'move' | 'heart' | 'night' | 'body';

export interface Vital {
  id: MetricId;
  group: VitalGroup;
  scope: ScopeId;
  name: string;
  unit: string;
  digits?: number;
  pick: (d: DayLog) => number | null;
  /** Extra words beside the number. */
  extra?: (d: DayLog) => string | null;
  source?: (d: DayLog) => Source | undefined;
  /** What the number tells him. */
  why: string;
  /** What has to happen before there is a number. */
  needs?: string;
}

const n = (v: number | undefined): number | null => (v === undefined ? null : v);
const NIGHT = 'Measured while you sleep, so wear the band at night.';

export const VITALS: Vital[] = [
  { id: 'steps', group: 'move', scope: 'activity', name: 'Steps', unit: '', pick: (d) => n(d.steps?.value), source: (d) => d.steps?.source, why: 'Your easiest way to burn more. 1,000 steps is about 40 kcal at your weight.' },
  { id: 'kcal', group: 'move', scope: 'activity', name: 'Calories burned', unit: 'kcal', pick: (d) => n(d.kcalBurned?.value), source: (d) => d.kcalBurned?.source, why: 'All the energy your body used in the day, also while resting.' },
  { id: 'activeKcal', group: 'move', scope: 'activity', name: 'Active calories', unit: 'kcal', pick: (d) => n(d.band?.activeKcal), why: 'The part you burned by moving, on top of resting.' },
  { id: 'distance', group: 'move', scope: 'activity', name: 'Distance', unit: 'km', digits: 2, pick: (d) => (d.band?.distanceM === undefined ? null : d.band.distanceM / 1000), why: 'How far your steps took you.' },
  { id: 'floors', group: 'move', scope: 'activity', name: 'Floors', unit: '', pick: (d) => n(d.band?.floors), why: 'Climbing burns far more than flat walking.', needs: 'Only bands with a height sensor count floors.' },
  {
    id: 'activeMin', group: 'move', scope: 'activity', name: 'Active minutes', unit: 'min',
    pick: (d) => (d.band?.activeMin ? d.band.activeMin.light + d.band.activeMin.moderate + d.band.activeMin.vigorous : null),
    why: 'Light, moderate and hard minutes together.',
  },
  {
    id: 'zoneMin', group: 'heart', scope: 'activity', name: 'Zone minutes', unit: 'min',
    pick: (d) => (d.band?.zoneMin ? d.band.zoneMin.fatBurn + d.band.zoneMin.cardio + d.band.zoneMin.peak : null),
    why: 'Minutes with your pulse high enough to train the heart. Aim for 150 a week.',
  },
  { id: 'sedentary', group: 'move', scope: 'activity', name: 'Sitting time', unit: 'h', digits: 1, pick: (d) => (d.band?.sedentaryMin === undefined ? null : d.band.sedentaryMin / 60), why: 'Less is better. Stand up for two minutes every hour at the office.' },
  {
    id: 'sessions', group: 'move', scope: 'activity', name: 'Recorded workouts', unit: '', pick: (d) => (d.band?.sessions ? d.band.sessions.length : null),
    extra: (d) => d.band?.sessions?.map((s) => s.name).join(', ') || null, why: 'Workouts and walks that the band recorded by itself.',
  },
  { id: 'heart', group: 'heart', scope: 'measurements', name: 'Heart rate', unit: 'bpm', pick: (d) => n(d.band?.heart?.avg), extra: (d) => (d.band?.heart ? `${d.band.heart.min} to ${d.band.heart.max}` : null), why: 'The average of the day, with the lowest and highest beside it.' },
  { id: 'restingHr', group: 'heart', scope: 'measurements', name: 'Resting pulse', unit: 'bpm', pick: (d) => n(d.restingHr?.value), source: (d) => d.restingHr?.source, why: 'Goes down as you get fitter. 5 beats higher than usual can mean poor sleep or illness.' },
  { id: 'hrv', group: 'heart', scope: 'measurements', name: 'Heart rate variability', unit: 'ms', pick: (d) => n(d.band?.hrvMs), why: 'Higher than your own usual means well recovered. Compare only with yourself.', needs: NIGHT },
  { id: 'vo2', group: 'heart', scope: 'activity', name: 'Cardio fitness', unit: 'VO2 max', digits: 1, pick: (d) => n(d.band?.vo2?.value), extra: (d) => (d.band?.vo2?.estimated ? 'estimate' : null), why: 'How much oxygen your body can use. It rises as weight goes down.', needs: 'Google needs some days of data, or a run or brisk walk, before it gives this.' },
  { id: 'sleep', group: 'night', scope: 'sleep', name: 'Sleep', unit: 'h', digits: 1, pick: (d) => (d.sleep ? d.sleep.minutes / 60 : null), source: (d) => d.sleep?.source, why: 'Short sleep makes you hungrier the next day. Aim for 7 to 8 hours.', needs: NIGHT },
  { id: 'breaths', group: 'night', scope: 'measurements', name: 'Breathing rate', unit: 'a minute', digits: 1, pick: (d) => n(d.band?.breaths), why: 'Usually 12 to 20 while you sleep. It should stay nearly the same every night.', needs: NIGHT },
  { id: 'spo2', group: 'night', scope: 'measurements', name: 'Blood oxygen', unit: '%', digits: 1, pick: (d) => n(d.band?.spo2?.avg), extra: (d) => (d.band?.spo2 ? `${d.band.spo2.low} to ${d.band.spo2.high}` : null), why: 'Usually 95 to 100. This is a wellness number, not a medical test.', needs: NIGHT },
  {
    id: 'skinTemp', group: 'night', scope: 'measurements', name: 'Skin temperature', unit: '°C', digits: 1, pick: (d) => n(d.band?.skinTemp?.night),
    extra: (d) => {
      const s = d.band?.skinTemp;
      if (s?.base === undefined) return null;
      const diff = Math.round((s.night - s.base) * 10) / 10;
      return `${diff > 0 ? '+' : ''}${diff} from your usual`;
    },
    why: 'Only the change from your usual matters.', needs: `${NIGHT} The first value takes some nights.`,
  },
  { id: 'scale', group: 'body', scope: 'measurements', name: 'Weight in Google Health', unit: 'kg', digits: 1, pick: (d) => n(d.band?.scaleKg), why: 'Shown only. Your Friday weigh-ins stay the ones that count.', needs: 'Only there when you or a smart scale save a weight in the Google Health app.' },
];

export interface SyncView {
  connected: boolean;
  syncing: boolean;
  lastSyncAt?: string;
  record?: SyncRecord;
}

export type VitalState = 'value' | 'typed' | 'not_connected' | 'waiting' | 'no_permission' | 'error' | 'never' | 'no_day';

/** Why there is, or is not, a number. Zero is a value; a missing value is never shown as zero. */
export function vitalState(v: Vital, day: DayLog, sync: SyncView): VitalState {
  if (v.pick(day) !== null) return v.source?.(day) === 'manual' ? 'typed' : 'value';
  if (!sync.connected) return 'not_connected';
  if (!sync.record) return 'waiting';
  if (sync.record.state === 'no_permission') return 'no_permission';
  if (sync.record.state === 'error') return 'error';
  return sync.record.state === 'empty' && !sync.record.okAt ? 'never' : 'no_day';
}

export const STATE_TEXT: Record<VitalState, string> = {
  value: 'From Fitbit',
  typed: 'Typed in by you',
  not_connected: 'Fitbit is not connected',
  waiting: 'Waiting for the next sync',
  no_permission: 'Permission missing. Reconnect and tick every box.',
  error: 'Could not be read at the last sync. The app tries again.',
  never: 'Google Health sent nothing in the last 14 days',
  no_day: 'No data for this day',
};

/** Plain names for the parts of a split. */
export const STAGE_NAME = { deep: 'Deep', light: 'Light', rem: 'REM', awake: 'Awake' } as const;
export const ACTIVE_NAME = { light: 'Light', moderate: 'Moderate', vigorous: 'Hard' } as const;
export const ZONE_NAME = { fatBurn: 'Fat burn', cardio: 'Cardio', peak: 'Peak' } as const;
