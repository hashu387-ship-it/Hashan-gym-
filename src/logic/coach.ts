import type { DayLog } from '../db/db';
import { SESSIONS } from '../plan/program';
import type { DayContext, Settings } from '../plan/types';
import { dayContext } from './context';
import { addDays } from './dates';
import { dayScore, SCORE_MAX, type DayScore, type ScorePart } from './score';

export interface CoachLine {
  key: string;
  vars?: Record<string, string | number>;
}

export interface MorningCard {
  /** "Upper A at 7 PM" or "Rest day" */
  plan: CoachLine;
  /** The one thing to focus on today */
  focus: CoachLine;
  /** Weakest area over the last 7 days, if there was data */
  weakest: ScorePart | null;
}

/** Average share of each score part over the last 7 days that have a food log. */
export function weekParts(days: DayLog[], trained: Set<string>, today: string, s: Settings): Record<ScorePart, number> | null {
  const from = addDays(today, -7);
  const recent = days.filter((d) => d.date >= from && d.date < today && d.date >= s.startDate && d.meals.length > 0);
  if (!recent.length) return null;
  const sum: Record<ScorePart, number> = { calories: 0, protein: 0, steps: 0, workout: 0, water: 0 };
  for (const d of recent) {
    const sc = dayScore(d, dayContext(d.date, s), trained.has(d.date));
    for (const k of Object.keys(sum) as ScorePart[]) sum[k] += sc.parts[k] / SCORE_MAX[k];
  }
  for (const k of Object.keys(sum) as ScorePart[]) sum[k] /= recent.length;
  return sum;
}

export function morningCard(ctx: DayContext, parts: Record<ScorePart, number> | null): MorningCard {
  const session = SESSIONS[ctx.sessionId];
  const plan: CoachLine = session.kind === 'rest'
    ? { key: 'coach.planRest', vars: { steps: ctx.stepsTarget.toLocaleString('en-US') } }
    : { key: 'coach.planGym', vars: { session: session.title, time: ctx.phase === 'ramadan' ? '9:45 PM' : '7 PM' } };
  if (!parts) return { plan, focus: { key: 'coach.focusStart', vars: { kcal: ctx.kcalTarget, protein: ctx.proteinTarget } }, weakest: null };
  const weakest = (Object.keys(parts) as ScorePart[]).reduce((w, k) => (parts[k] < parts[w] ? k : w), 'calories' as ScorePart);
  if (parts[weakest] >= 0.9) return { plan, focus: { key: 'coach.focusGreat' }, weakest: null };
  return { plan, focus: { key: `coach.focus.${weakest}`, vars: { kcal: ctx.kcalTarget, protein: ctx.proteinTarget, steps: ctx.stepsTarget.toLocaleString('en-US'), water: ctx.waterTargetMl / 1000 } }, weakest };
}

/** The evening tip: praise for a strong day, otherwise one fix for the weakest part. */
export function eveningTip(score: DayScore): CoachLine {
  if (score.total >= 90) return { key: 'coach.tipGreat' };
  return { key: `coach.tip.${score.weakest}` };
}
