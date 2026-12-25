/** Coach, energy, goal, streaks, week review and badges. */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { DayLog } from '../db/db';
import { saveSettings } from '../db/queries';
import type { Hub } from '../hub';
import type { Badge, BadgeIcon } from '../logic/badges';
import { dayTotals } from '../logic/checks';
import { eveningTip, morningCard, weekParts } from '../logic/coach';
import { dayContext } from '../logic/context';
import { addDays, dayMonth, diffDays, riyadhHour, shortDate, weekday } from '../logic/dates';
import { burned, burnGoal, kgPerWeek, type Burn } from '../logic/energy';
import { dayScore, SCORE_MAX, type ScorePart } from '../logic/score';
import type { StreakKind } from '../logic/streaks';
import { SESSIONS } from '../plan/program';
import type { DayContext, Settings } from '../plan/types';
import { useApp, useT, type T } from '../state';
import { IconDumbbell, IconFlame, IconFood, IconScale, IconStar, IconSteps, IconTrophy } from './icons';
import { cx, Figure, fmt, Meter, Sheet } from './ui';

export interface Energy {
  eaten: number;
  burn: Burn;
  goal: number;
  gap: number;
  logged: boolean;
  /** Enough meals are logged to say something about the whole day. */
  complete: boolean;
}

export function energyOf(ctx: DayContext, day: DayLog, workoutDone: boolean, kg: number, settings: Settings): Energy {
  const eaten = dayTotals(day.meals).kcal;
  const burn = burned({ fitbitKcal: day.kcalBurned?.value, steps: day.steps?.value, workoutDone, kg, s: settings });
  return {
    eaten, burn, goal: burnGoal(ctx), gap: burn.kcal - eaten, logged: day.meals.length > 0,
    complete: new Set(day.meals.map((m) => m.slot)).size >= 3 || eaten >= 0.8 * ctx.kcalTarget,
  };
}

export function EnergyBlock({ ctx, e }: { ctx: DayContext; e: Energy }) {
  const t = useT();
  return (
    <section className="energy" aria-label={t('energy.title')}>
      <h2>{t('energy.title')}</h2>
      <div className="tube">
        <div className="spread"><span>{t('energy.burned')}</span><span><Figure value={e.burn.kcal} share={e.burn.kcal / e.goal} /> <small>/ {fmt(e.goal)} kcal</small></span></div>
        <Meter value={e.burn.kcal} max={e.goal} label={t('energy.burned')} />
        <small className="muted">{e.burn.measured ? t('Measured by Fitbit') : t('Estimate from your weight, steps and workout. Fitbit has sent nothing for this day yet.')}</small>
      </div>
      <div className="tube">
        <div className="spread"><span>{t('energy.eaten')}</span><span><Figure value={e.eaten} share={e.eaten / ctx.kcalTarget} /> <small>/ {fmt(ctx.kcalTarget)} kcal</small></span></div>
        <Meter value={e.eaten} max={ctx.kcalTarget} label={t('energy.eaten')} over />
      </div>
      <div className="gap">
        <span>{t('energy.gap')}</span>
        <b>{e.logged ? `${e.gap >= 0 ? '-' : '+'}${fmt(Math.abs(e.gap))} kcal` : t('No meals logged')}</b>
        <small className="muted">{!e.logged ? t('energy.noFood') : e.complete ? t('energy.perWeek', { kg: Math.max(0, kgPerWeek(e.gap)) }) : t('energy.partial')}</small>
      </div>
    </section>
  );
}

export function GoalBlock({ hub, full = false }: { hub: Hub; full?: boolean }) {
  const { settings } = useApp();
  const t = useT();
  const f = hub.forecast;
  const total = settings.startWeightKg - settings.goalWeightKg;
  const share = Math.min(1, Math.max(0, (settings.startWeightKg - f.latestKg) / total));
  const left = Math.max(0, Math.round((f.latestKg - settings.goalWeightKg) * 10) / 10);
  const line = left <= 0 ? t('goal.reached') : f.basis === 'plan' ? t('goal.plan', { date: dayMonth(f.planDate) }) : !f.date ? t('goal.flat') : t('goal.onTrack', { date: dayMonth(f.date) });
  const steps = Array.from({ length: Math.round(total) + 1 }, (_, i) => i / Math.round(total));
  return (
    <section className="goal" aria-label={t('goal.title', { kg: settings.goalWeightKg })}>
      <h2>{t('goal.title', { kg: settings.goalWeightKg })}</h2>
      <div className="scale" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t('Progress to the goal')} style={{ '--v': share } as CSSProperties}>
        {steps.map((s, i) => <i key={i} className={cx(s <= share + 1e-6 && 'done', i % 4 === 0 && 'long')} />)}
        <b className="needle"><span>{f.latestKg} kg</span></b>
      </div>
      <div className="spread small muted"><span>{settings.startWeightKg} kg</span><span>{settings.goalWeightKg} kg</span></div>
      <p><b>{t('goal.toGo', { kg: left })}.</b> {line}</p>
      {full && f.basis === 'weighins' && f.date && f.aheadDays !== null && f.aheadDays !== 0 && <p className="small">{f.aheadDays > 0 ? t('goal.ahead', { days: f.aheadDays }) : t('goal.behind', { days: -f.aheadDays })}</p>}
      {full && f.rate !== null && f.rate > 0 && <p className="small muted">{t('goal.rate', { kg: f.rate })}</p>}
    </section>
  );
}

const PARTS: ScorePart[] = ['calories', 'protein', 'steps', 'workout', 'water'];

/** One sentence for the top of the day. */
export function useCoachLine(ctx: DayContext, hub: Hub): string {
  const { settings, today } = useApp();
  const t = useT();
  const parts = useMemo(() => weekParts(hub.days, hub.trained, today, settings), [hub.days, hub.trained, today, settings]);
  if (ctx.phase === 'before') return t('Your plan starts {date}. Today, get ready.', { date: shortDate(settings.startDate) });
  const card = morningCard(ctx, parts);
  return t(card.plan.key, card.plan.vars);
}

export function CoachBlock({ ctx, day, hub, isToday }: { ctx: DayContext; day: DayLog; hub: Hub; isToday: boolean }) {
  const { settings, today } = useApp();
  const t = useT();
  const score = dayScore(day, ctx, hub.trained.has(ctx.date));
  const parts = useMemo(() => weekParts(hub.days, hub.trained, today, settings), [hub.days, hub.trained, today, settings]);
  const evening = !isToday || riyadhHour() >= 18;
  if (ctx.phase === 'before') {
    return (
      <section className="coach" aria-label={t('coach.morning')}>
        <h2>{t('coach.morning')}</h2>
        <p>{t('Get ready: buy Greek yogurt or whey, weigh yourself, and take your first front and side photos in Body.')}</p>
      </section>
    );
  }
  const tip = evening ? eveningTip(score) : morningCard(ctx, parts).focus;
  return (
    <section className="coach" aria-label={evening ? t('coach.evening') : t('coach.morning')}>
      <div className="spread">
        <h2>{evening ? t('coach.evening') : t('coach.morning')}</h2>
        <span className="score"><Figure value={score.total} share={score.total / 100} className="big" /><small>/ 100</small></span>
      </div>
      <p>{t(tip.key, tip.vars)}</p>
      <ul className="parts">
        {PARTS.map((p) => (
          <li key={p}><span>{t(`score.${p}`)}</span><Meter value={score.parts[p]} max={SCORE_MAX[p]} label={t(`score.${p}`)} cool={p === 'water'} /><small>{score.parts[p]}/{SCORE_MAX[p]}</small></li>
        ))}
      </ul>
    </section>
  );
}

const STREAKS: Record<StreakKind, JSX.Element> = { protein: <IconFood />, steps: <IconSteps />, workouts: <IconDumbbell />, logging: <IconScale /> };

export function StreakBlock({ hub }: { hub: Hub }) {
  const t = useT();
  return (
    <section aria-label={t('streak.title')}>
      <h2>{t('streak.title')}</h2>
      <ul className="streaks">
        {(Object.keys(STREAKS) as StreakKind[]).map((k) => {
          const { current, best } = hub.streaks[k];
          const share = best ? current / best : 0;
          return (
            <li key={k} className={cx(current > 0 && 'lit')} style={{ '--p': share } as CSSProperties}>
              {STREAKS[k]}
              <Figure value={current} share={share} className="big" />
              <span>{t(`streak.${k}`)}</span>
              <small>{t('streak.best', { n: best })}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The plan week so far (Sunday to today), shown on Fridays and Saturdays. */
export function WeekReview({ hub, date }: { hub: Hub; date: string }) {
  const { settings } = useApp();
  const t = useT();
  if (weekday(date) < 5 || date < settings.startDate) return null;
  const start = addDays(date, -weekday(date));
  const dates = Array.from({ length: weekday(date) + 1 }, (_, i) => addDays(start, i));
  const logs = dates.map((d) => hub.days.find((x) => x.date === d)).filter((d): d is DayLog => !!d && d.meals.length > 0);
  const avgKcal = logs.length ? logs.reduce((a, d) => a + dayTotals(d.meals).kcal, 0) / logs.length : null;
  const proteinDays = logs.filter((d) => dayTotals(d.meals).protein >= 0.9 * dayContext(d.date, settings).proteinTarget).length;
  const planned = dates.filter((d) => SESSIONS[dayContext(d, settings).sessionId].kind !== 'rest').length;
  const done = dates.filter((d) => hub.trained.has(d)).length;
  const scores = logs.map((d) => dayScore(d, dayContext(d.date, settings), hub.trained.has(d.date)).total);
  const avgScore = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const weekW = hub.weighIns.filter((w) => w.date >= start && w.date <= date).at(-1);
  const prevW = hub.weighIns.filter((w) => w.date < start && diffDays(start, w.date) <= 10).at(-1);
  const change = weekW && prevW ? Math.round((weekW.kg - prevW.kg) * 10) / 10 : null;
  const none = t('No data');
  return (
    <section aria-label={t('week.title')}>
      <h2>{t('week.title')}</h2>
      <dl className="facts">
        <div><dt>{t('week.weight')}</dt><dd>{change === null ? none : `${change > 0 ? '+' : ''}${change} kg`}</dd></div>
        <div><dt>{t('week.kcal')}</dt><dd>{avgKcal === null ? none : fmt(avgKcal)}</dd></div>
        <div><dt>{t('week.protein')}</dt><dd>{proteinDays} / {dates.length}</dd></div>
        <div><dt>{t('week.workouts')}</dt><dd>{done} / {planned}</dd></div>
        <div><dt>{t('week.score')}</dt><dd>{avgScore === null ? none : Math.round(avgScore)}</dd></div>
      </dl>
    </section>
  );
}

export function HungrySheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Sheet title={t('hungry.title')} onClose={onClose}>
      <ol className="how">{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <li key={i}>{t(`hungry.${i}`)}</li>)}</ol>
    </Sheet>
  );
}

const BADGE_ICONS: Record<BadgeIcon, JSX.Element> = { scale: <IconScale />, dumbbell: <IconDumbbell />, flame: <IconFlame />, steps: <IconSteps />, food: <IconFood />, trophy: <IconTrophy />, star: <IconStar /> };
const badgeTitle = (b: Badge, t: T) => t(b.title, b.vars);

export function BadgeBlock({ hub }: { hub: Hub }) {
  const t = useT();
  return (
    <section aria-label={t('badges.title')}>
      <div className="spread"><h2>{t('badges.title')}</h2><span className="small muted">{t('badges.count', { n: hub.badges.filter((b) => b.earned).length, total: hub.badges.length })}</span></div>
      <ul className="badges">
        {hub.badges.map((b) => (
          <li key={b.id} className={cx(b.earned && 'earned')}><span className="medal">{BADGE_ICONS[b.icon]}</span><span>{badgeTitle(b, t)}</span><span className="sr">{b.earned ? t('earned') : t('not yet')}</span></li>
        ))}
      </ul>
    </section>
  );
}

/** Celebrates badges earned since they were last shown. */
export function Celebration({ hub }: { hub: Hub }) {
  const { settings, live } = useApp();
  const t = useT();
  const [shown, setShown] = useState<Badge[]>([]);
  const fresh = hub.badges.filter((b) => b.earned && !settings.seenBadges.includes(b.id));
  const key = fresh.map((b) => b.id).join(',');
  useEffect(() => {
    // Never in the way of a running workout: it waits until that is closed.
    if (hub.loaded && fresh.length && !live) setShown(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.loaded, key, live]);
  if (!shown.length) return null;
  const close = () => {
    void saveSettings({ seenBadges: [...new Set([...settings.seenBadges, ...shown.map((b) => b.id)])] });
    setShown([]);
  };
  return (
    <Sheet title={t('badges.new')} onClose={close}>
      <div className="party">
        <div className="sparks" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>
        <span className="medal huge">{BADGE_ICONS[shown[0].icon]}</span>
        {shown.map((b) => <p key={b.id} className="lead">{badgeTitle(b, t)}</p>)}
        <button className="btn wide" onClick={close}>OK</button>
      </div>
    </Sheet>
  );
}
