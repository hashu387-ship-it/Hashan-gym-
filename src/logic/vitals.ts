/** Everything the Fitbit can share, how to read it from a day, and an honest word on where it came from. */
import type { DayLog, Source, SyncRecord } from '../db/db';
import type { MetricId, ScopeId } from '../sync/metrics';

export type VitalGroup = 'move' | 'heart' | 'night' | 'body' | 'log';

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
  /** Only there on some days, so it is left out of the count at the top. */
  sometimes?: boolean;
}

const n = (v: number | undefined): number | null => (v === undefined ? null : v);
/** Google's words for an ECG result, in plain ones. */
export function ecgResult(result: string): string {
  if (result.endsWith('SINUS_RHYTHM')) return 'Normal rhythm';
  if (result === 'ATRIAL_FIBRILLATION') return 'Signs of atrial fibrillation';
  if (result.startsWith('INCONCLUSIVE')) return 'Inconclusive';
  return 'No clear result';
}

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
  {
    id: 'route', group: 'move', scope: 'location', name: 'Routes', unit: '', sometimes: true, pick: (d) => d.band?.sessions?.filter((s) => s.route).length || null,
    why: 'The shape of your walks and runs outside. The app keeps only the shape and never the place.', needs: 'Only a walk, run or ride recorded with GPS has a route. A gym workout has none.',
  },
  { id: 'heart', group: 'heart', scope: 'measurements', name: 'Heart rate', unit: 'bpm', pick: (d) => n(d.band?.heart?.avg), extra: (d) => (d.band?.heart ? `${d.band.heart.min} to ${d.band.heart.max}` : null), why: 'The average of the day, with the lowest and highest beside it.' },
  { id: 'restingHr', group: 'heart', scope: 'measurements', name: 'Resting pulse', unit: 'bpm', pick: (d) => n(d.restingHr?.value), source: (d) => d.restingHr?.source, why: 'Goes down as you get fitter. 5 beats higher than usual can mean poor sleep or illness.' },
  { id: 'hrv', group: 'heart', scope: 'measurements', name: 'Heart rate variability', unit: 'ms', pick: (d) => n(d.band?.hrvMs), why: 'Higher than your own usual means well recovered. Compare only with yourself.', needs: NIGHT },
  { id: 'vo2', group: 'heart', scope: 'activity', name: 'Cardio fitness', unit: 'VO2 max', digits: 1, pick: (d) => n(d.band?.vo2?.value), extra: (d) => (d.band?.vo2?.estimated ? 'estimate' : null), why: 'How much oxygen your body can use. It rises as weight goes down.', needs: 'Google needs some days of data, or a run or brisk walk, before it gives this.' },
  {
    id: 'rhythm', group: 'heart', scope: 'rhythm', name: 'Irregular rhythm alerts', unit: '', sometimes: true, pick: (d) => (d.band?.rhythm ? d.band.rhythm.length : null),
    why: 'Google checks your pulse while you are still and warns about signs of atrial fibrillation. No alert does not prove a healthy heart. Show any alert to a doctor.',
    needs: 'Turn on irregular rhythm notifications in the Google Health app, if it offers them to you.',
  },
  {
    id: 'ecg', group: 'heart', scope: 'ecg', name: 'ECG readings', unit: '', sometimes: true, pick: (d) => (d.band?.ecg ? d.band.ecg.length : null),
    extra: (d) => (d.band?.ecg?.length ? ecgResult(d.band.ecg.at(-1)!.result) : null),
    why: 'The result comes from Google. Show it to a doctor if it is not normal.', needs: 'The Fitbit Air is not on the list of bands that can take an ECG. A reading appears only from a watch that can.',
  },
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
  { id: 'water', group: 'log', scope: 'nutrition', name: 'Water in Google Health', unit: 'L', digits: 2, sometimes: true, pick: (d) => (d.band?.waterMl === undefined ? null : d.band.waterMl / 1000), why: 'Shown only. The water you tap in Fuel stays the one that counts, so nothing is counted twice.', needs: 'Only there when you log water in the Google Health app.' },
  {
    id: 'food', group: 'log', scope: 'nutrition', name: 'Food in Google Health', unit: 'kcal', sometimes: true, pick: (d) => n(d.band?.food?.kcal),
    extra: (d) => (d.band?.food?.protein === undefined ? null : `${d.band.food.protein} g protein`),
    why: 'Shown only. The food you add in Fuel stays the one that counts, so nothing is counted twice.', needs: 'Only there when you log food in the Google Health app.',
  },
  {
    id: 'mind', group: 'log', scope: 'mindfulness', name: 'Breathing and meditation', unit: 'min', sometimes: true, pick: (d) => n(d.band?.mind?.minutes),
    extra: (d) => (d.band?.mind?.pulse ? `pulse ${d.band.mind.pulse[0]} to ${d.band.mind.pulse[1]}` : null),
    why: 'A few calm minutes can lower your pulse and help you sleep.', needs: 'Only there when you do a mindfulness session that Google Health records.',
  },
];

export interface SyncView {
  connected: boolean;
  syncing: boolean;
  lastSyncAt?: string;
  record?: SyncRecord;
}

export type VitalState = 'value' | 'typed' | 'not_connected' | 'waiting' | 'no_permission' | 'error' | 'never' | 'no_day' | 'quiet' | 'off';

/** Why there is, or is not, a number. Zero is a value; a missing value is never shown as zero. */
export function vitalState(v: Vital, day: DayLog, sync: SyncView): VitalState {
  if (v.pick(day) !== null) return v.source?.(day) === 'manual' ? 'typed' : 'value';
  if (!sync.connected) return 'not_connected';
  if (!sync.record) return 'waiting';
  if (sync.record.state === 'no_permission') return 'no_permission';
  if (sync.record.state === 'error') return 'error';
  if (v.id === 'rhythm' && sync.record.info?.on !== undefined) return sync.record.info.on ? 'quiet' : 'off';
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
  quiet: 'The check is on. No alert on this day.',
  off: 'The check is turned off in the Google Health app',
};

/** Food, water and calm are typed or started in the Google Health app, so the band is not their source. */
export const stateText = (v: Vital, state: VitalState): string => (state === 'value' && v.group === 'log' ? 'From Google Health' : STATE_TEXT[state]);

/** The short word in place of a number. */
export const NO_VALUE: Partial<Record<VitalState, string>> = { quiet: 'No alert', off: 'Off' };

/** Plain names for the parts of a split. */
export const STAGE_NAME = { deep: 'Deep', light: 'Light', rem: 'REM', awake: 'Awake' } as const;
export const ACTIVE_NAME = { light: 'Light', moderate: 'Moderate', vigorous: 'Hard' } as const;
export const ZONE_NAME = { fatBurn: 'Fat burn', cardio: 'Cardio', peak: 'Peak' } as const;
export const FOOD_NAME = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' } as const;

export const VITAL_GROUPS: [VitalGroup, string][] = [['move', 'Movement'], ['heart', 'Heart'], ['night', 'Night'], ['body', 'Body'], ['log', 'Food, water and calm']];

/** Every permission the app asks for, and what he gets for it. */
export const SCOPES: [ScopeId, string, string][] = [
  ['activity', 'Activity and fitness', 'Steps, calories, distance, floors, active and zone minutes, sitting time, workouts and cardio fitness.'],
  ['measurements', 'Health metrics and measurements', 'Pulse, resting pulse, heart rate variability, blood oxygen, breathing, skin temperature and weight.'],
  ['sleep', 'Sleep', 'Time asleep and the sleep stages.'],
  ['nutrition', 'Food and water', 'What you log in the Google Health app, beside your log in Fuel.'],
  ['location', 'Location', 'The shape of your walks and runs outside. The place is not saved.'],
  ['mindfulness', 'Mindfulness', 'Breathing and meditation sessions.'],
  ['rhythm', 'Irregular rhythm', 'Alerts about an irregular heartbeat, and whether the check is on.'],
  ['ecg', 'ECG', 'ECG results. Your Fitbit Air cannot take an ECG, so this stays empty unless you use a watch that can.'],
  ['settings', 'Settings', 'The battery of the band and when the phone last heard from it.'],
  ['profile', 'Profile', 'Your age and step length in Google Health.'],
];

/** What stays out, and why. */
export const NOT_READ: [string, string][] = [
  ['Live pulse during a workout', 'The band sends its data to the phone first, so the app sees it some minutes later.'],
  ['Changing your data', 'Google has extra permissions to add and delete data. This app only reads, so it does not ask for them.'],
  ['Cycle, pregnancy and sexual health', 'Google has permissions for these too. They have nothing to do with this plan.'],
];
