import Dexie, { type Table } from 'dexie';
import type { WeighIn } from '../logic/checks';
import type { SetLog } from '../logic/strength';
import type { MealItem, SessionId, Settings } from '../plan/types';

export type Source = 'band' | 'manual';

export interface Sourced<T> {
  value: T;
  source: Source;
}

export interface SleepLog {
  minutes: number;
  start?: string;
  end?: string;
  source: Source;
  /** Minutes in each sleep stage, when the band could tell them apart. */
  stages?: { deep: number; light: number; rem: number; awake: number };
}

/** A workout or walk the band recorded by itself. */
export interface BandSession {
  type: string;
  name: string;
  start: string;
  end: string;
  minutes: number;
  kcal?: number;
  avgHr?: number;
  distanceM?: number;
  /** Google's number for a workout recorded with GPS, to ask for its route. */
  gpsId?: string;
  /** Shape of the route: metres east and north of the start. The place itself is never saved. */
  route?: [number, number][];
}

/** One ECG reading, with Google's own word for the result. */
export interface EcgReading { at: string; result: string; bpm?: number }

/** Everything else the band measures in a day. A missing field means no data, never zero. */
export interface BandVitals {
  activeKcal?: number;
  distanceM?: number;
  floors?: number;
  activeMin?: { light: number; moderate: number; vigorous: number };
  zoneMin?: { fatBurn: number; cardio: number; peak: number };
  sedentaryMin?: number;
  heart?: { min: number; avg: number; max: number };
  hrvMs?: number;
  spo2?: { avg: number; low: number; high: number };
  breaths?: number;
  skinTemp?: { night: number; base?: number };
  vo2?: { value: number; level?: string; estimated?: boolean };
  /** Weight found in Google Health. Shown only; Friday weigh-ins stay yours. */
  scaleKg?: number;
  sessions?: BandSession[];
  /** Water and food typed in the Google Health app. Shown only, never added to the log of this app. */
  waterMl?: number;
  food?: { kcal: number; protein?: number; carbs?: number; fat?: number };
  /** Breathing and meditation. The pulse is the one at the start and the end of the last session. */
  mind?: { sessions: number; minutes: number; pulse?: [number, number] };
  ecg?: EcgReading[];
  /** Start times of irregular rhythm alerts. */
  rhythm?: string[];
  /** Steps in each hour of the day. Null means no data for that hour. */
  stepsByHour?: (number | null)[];
  /** Lowest, average and highest pulse in each half hour. */
  heartByHalfHour?: ([number, number, number] | null)[];
}

export interface DayLog {
  date: string;
  meals: MealItem[];
  waterMl: number;
  lipoTakenAt?: string;
  steps?: Sourced<number>;
  sleep?: SleepLog;
  restingHr?: Sourced<number>;
  kcalBurned?: Sourced<number>;
  bp?: { sys: number; dia: number };
  band?: BandVitals;
}

export interface WorkoutLog {
  /** `${date}:${sessionId}` */
  id: string;
  date: string;
  sessionId: SessionId;
  sets: SetLog[];
  cardioMinutes?: number;
  finishedAt?: string;
  /** When "Start" was pressed, so the plan can show real clock times. */
  startedAt?: string;
  /** Warm-up, stretch and cardio steps ticked off, by step id. */
  steps?: string[];
}

/** How the last sync of one measurement went. */
export interface SyncRecord {
  id: string;
  /** ok: values came. empty: allowed and working, but no data in the last 14 days. */
  state: 'ok' | 'empty' | 'no_permission' | 'error';
  checkedAt: string;
  /** Last time values came. */
  okAt?: string;
  /** Newest day with a value. */
  latest?: string;
  info?: SyncInfo;
}

/** Facts that belong to the account and not to a day. */
export interface SyncInfo {
  /** Irregular rhythm check: turned on in the Google Health app. */
  on?: boolean;
  /** The band: name, battery in percent, and when the phone last heard from it. */
  name?: string;
  battery?: number;
  seen?: string;
  /** The profile. */
  age?: number;
  walkCm?: number;
  runCm?: number;
}

export interface Adjustment {
  date: string;
  fromKcal: number;
  toKcal: number;
  stepsDelta: number;
  rate: number;
  accepted: boolean;
}

/** A body check-in photo, kept only on this phone. Stored as bytes (safer than Blob in iOS IndexedDB). */
export interface Photo {
  id?: number;
  date: string;
  pose: 'front' | 'side';
  type: string;
  bytes: ArrayBuffer;
}

export class FitDB extends Dexie {
  settings!: Table<Settings, string>;
  days!: Table<DayLog, string>;
  weighIns!: Table<WeighIn, string>;
  workouts!: Table<WorkoutLog, string>;
  adjustments!: Table<Adjustment, string>;
  photos!: Table<Photo, number>;
  syncs!: Table<SyncRecord, string>;

  constructor(name = 'hashan-fit') {
    super(name);
    this.version(1).stores({
      settings: 'id',
      days: 'date',
      weighIns: 'date',
      workouts: 'id, date, sessionId',
      adjustments: 'date',
    });
    this.version(2).stores({ photos: '++id, date' });
    this.version(3).stores({ syncs: 'id' });
  }
}

export const db = new FitDB();
