import type { Settings } from '../plan/types';
import { planLine, type WeighIn } from './checks';
import { addDays, diffDays } from './dates';

export interface Forecast {
  /** Predicted date to reach the goal, or null when the trend is not going down. */
  date: string | null;
  /** kg lost per week (positive = losing) */
  rate: number | null;
  basis: 'weighins' | 'plan';
  /** Planned goal date, for comparison */
  planDate: string;
  /** Days ahead (+) or behind (-) the plan */
  aheadDays: number | null;
  latestKg: number;
}

/**
 * Predicts the goal date from the weigh-in trend (least-squares line over the last 28 days,
 * needs 2+ weigh-ins at least 10 days apart). Falls back to the plan line.
 */
export function forecastGoal(weighIns: WeighIn[], today: string, s: Settings): Forecast {
  const planDate = planLine(s)[3].date;
  const sorted = [...weighIns].filter((w) => w.date >= s.startDate && w.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const latestKg = sorted.at(-1)?.kg ?? s.startWeightKg;
  if (latestKg <= s.goalWeightKg) {
    return { date: sorted.at(-1)?.date ?? today, rate: null, basis: 'weighins', planDate, aheadDays: null, latestKg };
  }
  const recent = sorted.filter((w) => diffDays(today, w.date) <= 28);
  if (recent.length >= 2 && diffDays(recent.at(-1)!.date, recent[0].date) >= 10) {
    const xs = recent.map((w) => diffDays(w.date, recent[0].date));
    const ys = recent.map((w) => w.kg);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0;
    let den = 0;
    xs.forEach((x, i) => {
      num += (x - mx) * (ys[i] - my);
      den += (x - mx) ** 2;
    });
    const slope = den ? num / den : 0; // kg per day
    const rate = Math.round(-slope * 7 * 100) / 100;
    if (slope < -0.01) {
      const date = addDays(recent.at(-1)!.date, Math.ceil((latestKg - s.goalWeightKg) / -slope));
      return { date, rate, basis: 'weighins', planDate, aheadDays: diffDays(planDate, date), latestKg };
    }
    return { date: null, rate, basis: 'weighins', planDate, aheadDays: null, latestKg };
  }
  return { date: planDate, rate: null, basis: 'plan', planDate, aheadDays: 0, latestKg };
}
