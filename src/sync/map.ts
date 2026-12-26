/** Pure mapping from Google Health API v4 responses to per-day values. */
import type { BandSession, BandVitals, EcgReading } from '../db/db';
import { riyadhDateOf } from '../logic/dates';

export interface CivilDate { year: number; month: number; day: number }

export function civilDate(d: CivilDate): string {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

export function toCivil(date: string): CivilDate {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

/** Closed-open civil range for dailyRollUp: from `start` 00:00 to `endExclusive` 00:00. */
export function civilRange(start: string, endExclusive: string) {
  const midnight = { hours: 0, minutes: 0, seconds: 0, nanos: 0 };
  return { start: { date: toCivil(start), time: midnight }, end: { date: toCivil(endExclusive), time: midnight } };
}

type Num = string | number | undefined;

interface Grams { gramsSum?: Num }

interface RollupPoint {
  civilStartTime?: { date?: CivilDate };
  startTime?: string;
  steps?: { countSum?: Num };
  totalCalories?: { kcalSum?: Num };
  activeEnergyBurned?: { kcalSum?: Num };
  distance?: { millimetersSum?: Num };
  floors?: { countSum?: Num };
  sedentaryPeriod?: { durationSum?: string };
  heartRate?: { beatsPerMinuteMin?: Num; beatsPerMinuteAvg?: Num; beatsPerMinuteMax?: Num };
  activeMinutes?: { activeMinutesRollupByActivityLevel?: { activityLevel?: string; activeMinutesSum?: Num }[] };
  hydrationLog?: { amountConsumed?: { millilitersSum?: Num } };
  nutritionLog?: { energy?: { kcalSum?: Num }; totalCarbohydrate?: Grams; totalFat?: Grams; nutrients?: { nutrient?: string; quantity?: Grams }[] };
  activeZoneMinutes?: { sumInFatBurnHeartZone?: Num; sumInCardioHeartZone?: Num; sumInPeakHeartZone?: Num };
}

export interface RollupResponse {
  rollupDataPoints?: RollupPoint[];
  nextPageToken?: string;
}

/**
 * One value per day. Google leaves the whole value (like `steps`) out when the band was not worn, so such a
 * day is skipped. When the value is there, the band was worn, and a number missing inside it is a real 0.
 */
function perDay<T>(r: RollupResponse, pick: (p: RollupPoint) => T | undefined): Record<string, T> {
  const out: Record<string, T> = {};
  for (const p of r.rollupDataPoints ?? []) {
    const d = p.civilStartTime?.date;
    const v = pick(p);
    if (d && v !== undefined) out[civilDate(d)] = v;
  }
  return out;
}

const num = (v: Num): number | undefined => (v === undefined || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** The number inside a value: 0 when Google sent the value without it, nothing when there is no value at all. */
export const total = <K extends string>(value: { [k in K]?: Num } | undefined, key: K): Num => (value ? value[key] ?? 0 : undefined);

export const mapSum = (r: RollupResponse, pick: (p: RollupPoint) => Num, factor = 1): Record<string, number> =>
  perDay(r, (p) => {
    const v = num(pick(p));
    return v === undefined ? undefined : Math.round(v * factor);
  });

export const mapSteps = (r: RollupResponse) => mapSum(r, (p) => total(p.steps, 'countSum'));
/** The body always burns something, so calories without a number are missing and never 0. */
export const mapCalories = (r: RollupResponse) => mapSum(r, (p) => p.totalCalories?.kcalSum);

/** Google writes a length of time as seconds with an s, like "4520s". */
export function seconds(d: string | undefined): number | undefined {
  return d && /^-?[\d.]+s$/.test(d) ? Number(d.slice(0, -1)) : undefined;
}

export const mapActiveMinutes = (r: RollupResponse) =>
  perDay(r, (p) => {
    if (!p.activeMinutes) return undefined;
    const levels = p.activeMinutes.activeMinutesRollupByActivityLevel ?? [];
    const of = (name: string) => num(levels.find((l) => l.activityLevel === name)?.activeMinutesSum) ?? 0;
    return { light: of('LIGHT'), moderate: of('MODERATE'), vigorous: of('VIGOROUS') };
  });

export const mapZoneMinutes = (r: RollupResponse) =>
  perDay(r, (p) => {
    const z = p.activeZoneMinutes;
    if (!z) return undefined;
    return { fatBurn: num(z.sumInFatBurnHeartZone) ?? 0, cardio: num(z.sumInCardioHeartZone) ?? 0, peak: num(z.sumInPeakHeartZone) ?? 0 };
  });

/** Food typed in the Google Health app. Without calories there is nothing to show. */
export const mapFood = (r: RollupResponse) =>
  perDay(r, ({ nutritionLog: f }) => {
    const kcal = num(f?.energy?.kcalSum);
    if (!f || kcal === undefined) return undefined;
    const grams = { protein: f.nutrients?.find((x) => x.nutrient === 'PROTEIN')?.quantity, carbs: f.totalCarbohydrate, fat: f.totalFat };
    const known = Object.entries(grams).flatMap(([k, g]) => (num(g?.gramsSum) === undefined ? [] : [[k, Math.round(num(g?.gramsSum)!)]]));
    return { kcal: Math.round(kcal), ...(Object.fromEntries(known) as Omit<NonNullable<BandVitals['food']>, 'kcal'>) };
  });

const pulse = (h: RollupPoint['heartRate']): [number, number, number] | undefined => {
  const v = [h?.beatsPerMinuteMin, h?.beatsPerMinuteAvg, h?.beatsPerMinuteMax].map(num);
  return v.some((x) => x === undefined) ? undefined : (v.map((x) => Math.round(x!)) as [number, number, number]);
};

export const mapHeart = (r: RollupResponse) =>
  perDay(r, (p) => {
    const v = pulse(p.heartRate);
    return v && { min: v[0], avg: v[1], max: v[2] };
  });

/** Sorts timed rollups into equal parts of one Riyadh day. Parts without data stay null. */
function perPart<T>(r: RollupResponse, dayStart: Date, minutes: number, pick: (p: RollupPoint) => T | undefined): (T | null)[] {
  const out: (T | null)[] = Array.from({ length: 1440 / minutes }, () => null);
  for (const p of r.rollupDataPoints ?? []) {
    const i = p.startTime ? Math.floor((Date.parse(p.startTime) - dayStart.getTime()) / (minutes * 60_000)) : -1;
    const v = pick(p);
    if (i >= 0 && i < out.length && v !== undefined) out[i] = v;
  }
  return out;
}

export const mapStepsByHour = (r: RollupResponse, dayStart: Date) => perPart(r, dayStart, 60, (p) => num(total(p.steps, 'countSum')));
export const mapHeartByHalfHour = (r: RollupResponse, dayStart: Date) => perPart(r, dayStart, 30, (p) => pulse(p.heartRate));

export interface ListResponse<T> {
  dataPoints?: T[];
  nextPageToken?: string;
}

export interface RestingHrPoint {
  dailyRestingHeartRate?: { date?: CivilDate; beatsPerMinute?: string | number };
}

export function mapRestingHr(r: ListResponse<RestingHrPoint>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of r.dataPoints ?? []) {
    const d = p.dailyRestingHeartRate?.date;
    const v = p.dailyRestingHeartRate?.beatsPerMinute;
    if (d && v !== undefined) out[civilDate(d)] = Number(v);
  }
  return out;
}

/** Daily summaries: one record with a date for each night or day. */
export function mapDailyList<T>(r: ListResponse<never>, field: string, pick: (v: Record<string, unknown>) => T | undefined): Record<string, T> {
  const out: Record<string, T> = {};
  for (const p of (r.dataPoints ?? []) as Record<string, (Record<string, unknown> & { date?: CivilDate }) | undefined>[]) {
    const v = p[field];
    const value = v && pick(v);
    if (v?.date && value !== undefined && out[civilDate(v.date)] === undefined) out[civilDate(v.date)] = value;
  }
  return out;
}

interface WeightPoint {
  weight?: { weightGrams?: Num; sampleTime?: { physicalTime?: string; civilTime?: { date?: CivilDate } } };
}

/** The newest weight of each day, in kg. */
export function mapWeight(r: ListResponse<WeightPoint>): Record<string, number> {
  const out: Record<string, { at: string; kg: number }> = {};
  for (const { weight } of r.dataPoints ?? []) {
    const grams = num(weight?.weightGrams);
    const at = weight?.sampleTime?.physicalTime ?? '';
    const day = weight?.sampleTime?.civilTime?.date ? civilDate(weight.sampleTime.civilTime.date) : at && riyadhDateOf(at);
    if (!grams || !day) continue;
    if (!out[day] || at > out[day].at) out[day] = { at, kg: Math.round(grams / 100) / 10 };
  }
  return Object.fromEntries(Object.entries(out).map(([d, v]) => [d, v.kg]));
}

interface ExercisePoint {
  name?: string;
  exercise?: {
    exerciseMetadata?: { hasGps?: boolean };
    exerciseType?: string;
    displayName?: string;
    activeDuration?: string;
    interval?: { startTime?: string; endTime?: string; civilStartTime?: { date?: CivilDate } };
    metricsSummary?: { caloriesKcal?: Num; averageHeartRateBeatsPerMinute?: Num; distanceMillimeters?: Num };
  };
}

/** Workouts and walks the band noticed, oldest first in each day. */
export function mapSessions(r: ListResponse<ExercisePoint>): Record<string, BandSession[]> {
  const out: Record<string, BandSession[]> = {};
  for (const { name, exercise: e } of r.dataPoints ?? []) {
    const { startTime, endTime, civilStartTime } = e?.interval ?? {};
    if (!e || !startTime || !endTime) continue;
    const day = civilStartTime?.date ? civilDate(civilStartTime.date) : riyadhDateOf(startTime);
    const active = seconds(e.activeDuration) ?? (Date.parse(endTime) - Date.parse(startTime)) / 1000;
    const m = e.metricsSummary ?? {};
    const [kcal, avgHr, mm] = [num(m.caloriesKcal), num(m.averageHeartRateBeatsPerMinute), num(m.distanceMillimeters)];
    (out[day] ??= []).push({
      type: e.exerciseType ?? 'ACTIVITY',
      name: e.displayName || 'Activity',
      start: startTime,
      end: endTime,
      minutes: Math.round(active / 60),
      ...(kcal !== undefined && { kcal: Math.round(kcal) }),
      ...(avgHr !== undefined && { avgHr: Math.round(avgHr) }),
      ...(mm !== undefined && { distanceM: Math.round(mm / 1000) }),
      ...(e.exerciseMetadata?.hasGps && name && { gpsId: name.split('/').at(-1) }),
    });
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.start.localeCompare(b.start));
  return out;
}

interface Span { startTime?: string; endTime?: string }

/** Puts events on the Riyadh day they started, oldest first. */
function byDay<P, T extends { at: string }>(r: ListResponse<P>, pick: (p: P) => T | undefined): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const p of r.dataPoints ?? []) {
    const v = pick(p);
    if (v) (out[riyadhDateOf(v.at)] ??= []).push(v);
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.at.localeCompare(b.at));
  return out;
}

const mapValues = <A, B>(o: Record<string, A>, f: (a: A) => B): Record<string, B> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));

interface EcgPoint { electrocardiogram?: { interval?: Span; resultClassification?: string; beatsPerMinuteAvg?: Num } }

export const mapEcg = (r: ListResponse<EcgPoint>): Record<string, EcgReading[]> =>
  byDay(r, ({ electrocardiogram: e }) => {
    if (!e?.interval?.startTime) return undefined;
    const bpm = num(e.beatsPerMinuteAvg);
    return { at: e.interval.startTime, result: e.resultClassification ?? '', ...(bpm !== undefined && { bpm }) };
  });

interface RhythmPoint { irregularRhythmNotification?: { interval?: Span } }

export const mapRhythm = (r: ListResponse<RhythmPoint>): Record<string, string[]> =>
  mapValues(byDay(r, ({ irregularRhythmNotification: n }) => (n?.interval?.startTime ? { at: n.interval.startTime } : undefined)), (list) => list.map((x) => x.at));

interface MindPoint {
  mindfulnessSession?: { interval?: Span; pauseIntervals?: Span[]; heartRateSummary?: { startBeatsPerMinute?: Num; endBeatsPerMinute?: Num } };
}

/** Minutes without the pauses. A pause without an end lasted until the end of the session. */
export const mapMind = (r: ListResponse<MindPoint>): Record<string, NonNullable<BandVitals['mind']>> =>
  mapValues(byDay(r, ({ mindfulnessSession: m }) => {
    const { startTime, endTime } = m?.interval ?? {};
    if (!m || !startTime || !endTime) return undefined;
    const ms = (a: string, b: string) => Date.parse(b) - Date.parse(a);
    const paused = (m.pauseIntervals ?? []).reduce((sum, p) => sum + (p.startTime ? ms(p.startTime, p.endTime ?? endTime) : 0), 0);
    const [from, to] = [num(m.heartRateSummary?.startBeatsPerMinute), num(m.heartRateSummary?.endBeatsPerMinute)];
    return { at: startTime, ms: ms(startTime, endTime) - paused, pulse: from !== undefined && to !== undefined ? ([from, to] as [number, number]) : undefined };
  }), (list) => {
    const pulse = list.flatMap((x) => (x.pulse ? [x.pulse] : [])).at(-1);
    return { sessions: list.length, minutes: Math.round(list.reduce((sum, x) => sum + x.ms, 0) / 60_000), ...(pulse && { pulse }) };
  });

const ROUTE_POINTS = 160;

/**
 * The shape of a route from a TCX file, as metres east and north of its start.
 * Only the shape leaves this function, so the phone never stores where he was.
 */
export function routeShape(tcx: string): [number, number][] | undefined {
  const places = [...tcx.matchAll(/<LatitudeDegrees>\s*(-?[\d.]+)\s*<\/LatitudeDegrees>\s*<LongitudeDegrees>\s*(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  if (places.length < 2) return undefined;
  const [lat0, lon0] = places[0];
  const metres = 111_195;
  const east = metres * Math.cos((lat0 * Math.PI) / 180);
  const all = places.map(([lat, lon]): [number, number] => [Math.round((lon - lon0) * east), Math.round((lat - lat0) * metres)]);
  if (all.every(([x, y]) => Math.hypot(x, y) < 20)) return undefined;
  const step = Math.max(1, (all.length - 1) / (ROUTE_POINTS - 1));
  return Array.from({ length: Math.min(all.length, ROUTE_POINTS) }, (_, i) => all[Math.round(i * step)]);
}

export interface SleepPoint {
  sleep?: {
    interval?: { startTime?: string; endTime?: string; civilEndTime?: { date?: CivilDate } };
    summary?: { minutesAsleep?: string | number; minutesAwake?: string | number; stagesSummary?: { type?: string; minutes?: string | number }[] };
    metadata?: { mainSleep?: boolean; main?: boolean; nap?: boolean };
  };
}

export interface SleepDay { minutes: number; start?: string; end?: string; stages?: { deep: number; light: number; rem: number; awake: number } }

/** One sleep per wake-up date: the main sleep, or else the longest non-nap session. */
export function mapSleep(r: ListResponse<SleepPoint>): Record<string, SleepDay> {
  const best: Record<string, { day: SleepDay; main: boolean }> = {};
  for (const p of r.dataPoints ?? []) {
    const s = p.sleep;
    if (!s?.interval?.endTime || s.summary?.minutesAsleep === undefined) continue;
    if (s.metadata?.nap) continue;
    const date = s.interval.civilEndTime?.date ? civilDate(s.interval.civilEndTime.date) : riyadhDateOf(s.interval.endTime);
    const day: SleepDay = { minutes: Number(s.summary.minutesAsleep), start: s.interval.startTime, end: s.interval.endTime };
    const stage = (type: string) => num(s.summary?.stagesSummary?.find((x) => x.type === type)?.minutes) ?? 0;
    if (stage('DEEP') + stage('LIGHT') + stage('REM') > 0) day.stages = { deep: stage('DEEP'), light: stage('LIGHT'), rem: stage('REM'), awake: stage('AWAKE') };
    const main = s.metadata?.mainSleep === true || s.metadata?.main === true;
    const cur = best[date];
    if (!cur || (main && !cur.main) || (main === cur.main && day.minutes > cur.day.minutes)) best[date] = { day, main };
  }
  return Object.fromEntries(Object.entries(best).map(([d, v]) => [d, v.day]));
}
