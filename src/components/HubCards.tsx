import { useEffect, useMemo, useState } from 'react';
import type { DayLog } from '../db/db';
import { saveSettings } from '../db/queries';
import type { Hub } from '../hub';
import type { Badge, BadgeIcon } from '../logic/badges';
import { dayTotals } from '../logic/checks';
import { eveningTip, morningCard, weekParts } from '../logic/coach';
import { dayContext } from '../logic/context';
import { addDays, dayMonth, diffDays, riyadhHour, shortDate, weekday } from '../logic/dates';
import { burnGoal, burned, kgPerWeek } from '../logic/energy';
import { dayScore, SCORE_MAX, type ScorePart } from '../logic/score';
import type { StreakKind } from '../logic/streaks';
import { SESSIONS } from '../plan/program';
import type { DayContext, Settings } from '../plan/types';
import { useApp, useT, type T } from '../state';
import { Ring } from './charts';
import { IconDumbbell, IconFlame, IconFood, IconScale, IconStar, IconSteps, IconTarget, IconTrophy } from './icons';
import { Sheet } from './ui';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export function EnergyCard({ ctx, day, workoutDone, latestKg }: { ctx: DayContext; day: DayLog; workoutDone: boolean; latestKg: number }) {
  const { settings } = useApp();
  const t = useT();
  const eaten = dayTotals(day.meals).kcal;
  const burn = burned({ fitbitKcal: day.kcalBurned?.value, steps: day.steps?.value, workoutDone, kg: latestKg, s: settings });
  const goal = burnGoal(ctx);
  const gap = burn.kcal - eaten;
  const logged = day.meals.length > 0;
  // Only project a weekly loss once the day's eating looks complete, so a breakfast-only day does not over-promise.
  const complete = new Set(day.meals.map((m) => m.slot)).size >= 3 || eaten >= 0.8 * ctx.kcalTarget;
  return (
    <section className="card" aria-label={t('energy.title')}>
      <div className="spread">
        <div className="card-title"><span className="icon-circle peach"><IconFlame /></span><div><h2>{t('energy.title')}</h2><div className="sub">{t('energy.burnGoal', { kcal: fmt(goal) })}</div></div></div>
        <span className={`chip ${burn.measured ? 'lime' : 'soft'}`}>{burn.measured ? t('energy.fitbit') : t('energy.estimated')}</span>
      </div>
      <div className="activity" style={{ marginTop: 12 }}>
        <div>
          <div className="stat-line"><IconFood />{t('energy.eaten')}<span className="v">{fmt(eaten)} / {fmt(ctx.kcalTarget)}</span></div>
          <div className="stat-line"><IconFlame />{t('energy.burned')}<span className="v">{fmt(burn.kcal)}</span></div>
          <div className="gap-box">
            <div className="tiny muted">{t('energy.gap')}</div>
            <div className={`mid num ${gap >= 0 ? 'good-text' : 'bad-text'}`}>{logged ? `${gap >= 0 ? '-' : '+'}${fmt(Math.abs(gap))} kcal` : '--'}</div>
          </div>
          <div className="tiny muted" style={{ marginTop: 6 }}>{!logged ? t('energy.noFood') : complete ? t('energy.perWeek', { kg: Math.max(0, kgPerWeek(gap)) }) : t('energy.partial')}</div>
        </div>
        <Ring value={burn.kcal} max={goal} size={118} stroke={13} color="var(--coral)" label={`Burned ${burn.kcal} of ${goal}`}>
          <span className="v" style={{ fontSize: 18 }}>{fmt(burn.kcal)}</span>
          <span className="k">/ {fmt(goal)}</span>
        </Ring>
      </div>
    </section>
  );
}

export function GoalCard({ hub, compact = false }: { hub: Hub; compact?: boolean }) {
  const { settings } = useApp();
  const t = useT();
  const f = hub.forecast;
  const total = settings.startWeightKg - settings.goalWeightKg;
  const lost = Math.max(0, settings.startWeightKg - f.latestKg);
  const left = Math.max(0, Math.round((f.latestKg - settings.goalWeightKg) * 10) / 10);
  let line: string;
  if (left <= 0) line = t('goal.reached');
  else if (f.basis === 'plan') line = t('goal.plan', { date: dayMonth(f.planDate) });
  else if (!f.date) line = t('goal.flat');
  else line = t('goal.onTrack', { date: dayMonth(f.date) });
  const ahead = f.aheadDays;
  return (
    <section className="card goal-card" aria-label={t('goal.title', { kg: settings.goalWeightKg })}>
      <div className="spread">
        <div className="card-title"><span className="icon-circle green"><IconTarget /></span><div><h2>{t('goal.title', { kg: settings.goalWeightKg })}</h2><div className="sub">{t('goal.toGo', { kg: left })}</div></div></div>
        <span className="mid num">{f.latestKg} kg</span>
      </div>
      <div className="goal-track" role="progressbar" aria-valuenow={Math.round((lost / total) * 100)} aria-valuemax={100} aria-label="Progress to goal">
        <div className="goal-fill" style={{ width: `${Math.min(100, (lost / total) * 100)}%` }} />
      </div>
      <div className="spread tiny muted" style={{ marginTop: 4 }}><span>{settings.startWeightKg} kg</span><span>{settings.goalWeightKg} kg</span></div>
      <p className="small" style={{ marginTop: 8, marginBottom: 0 }}><strong>{line}</strong></p>
      {!compact && f.basis === 'weighins' && f.date && ahead !== null && ahead !== 0 && (
        <p className={`tiny ${ahead > 0 ? 'good-text' : 'bad-text'}`} style={{ margin: '4px 0 0' }}>{ahead > 0 ? t('goal.ahead', { days: ahead }) : t('goal.behind', { days: -ahead })}</p>
      )}
      {!compact && f.rate !== null && f.rate > 0 && <p className="tiny muted" style={{ margin: '2px 0 0' }}>{t('goal.rate', { kg: f.rate })}</p>}
    </section>
  );
}

const PART_ORDER: ScorePart[] = ['calories', 'protein', 'steps', 'workout', 'water'];

export function CoachCard({ ctx, day, hub, isToday }: { ctx: DayContext; day: DayLog; hub: Hub; isToday: boolean }) {
  const { settings, today } = useApp();
  const t = useT();
  const score = dayScore(day, ctx, hub.trained.has(ctx.date));
  const parts = useMemo(() => weekParts(hub.days, hub.trained, today, settings), [hub.days, hub.trained, today, settings]);
  if (ctx.phase === 'before') {
    return (
      <section className="card coach morning" aria-label={t('coach.morning')}>
        <div className="card-title"><span className="icon-circle blue"><IconStar /></span><h2>{t('coach.morning')}</h2></div>
        <p className="small" style={{ marginTop: 10, marginBottom: 0 }}>{t('coach.before', { date: shortDate(settings.startDate) })}</p>
      </section>
    );
  }
  const evening = !isToday || riyadhHour() >= 18;
  if (evening) {
    const tip = eveningTip(score);
    return (
      <section className="card coach evening" aria-label={t('coach.evening')}>
        <div className="activity">
          <div>
            <h2 style={{ marginBottom: 6 }}>{t('coach.evening')}</h2>
            {PART_ORDER.map((p) => (
              <div key={p} className="score-row">
                <span className="tiny">{t(`score.${p}`)}</span>
                <div className="score-track"><div className="score-fill" style={{ width: `${(score.parts[p] / SCORE_MAX[p]) * 100}%` }} /></div>
                <span className="tiny num muted">{score.parts[p]}/{SCORE_MAX[p]}</span>
              </div>
            ))}
          </div>
          <Ring value={score.total} max={100} size={104} stroke={12} color={score.total >= 80 ? 'var(--green)' : score.total >= 50 ? 'var(--lime)' : 'var(--coral)'} label={`Score ${score.total} of 100`}>
            <span className="v" style={{ fontSize: 26 }}>{score.total}</span>
            <span className="k">/ 100</span>
          </Ring>
        </div>
        <p className="small coach-tip">{t(tip.key, tip.vars)}</p>
      </section>
    );
  }
  const card = morningCard(ctx, parts);
  return (
    <section className="card coach morning" aria-label={t('coach.morning')}>
      <div className="card-title"><span className="icon-circle blue"><IconStar /></span><h2>{t('coach.morning')}</h2></div>
      <p style={{ marginTop: 10, marginBottom: 6 }}><strong>{t(card.plan.key, card.plan.vars)}</strong></p>
      <p className="small" style={{ margin: 0 }}>{t(card.focus.key, card.focus.vars)}</p>
      <p className="tiny muted" style={{ margin: '8px 0 0' }}>{t('coach.evening')}: {score.total}/100</p>
    </section>
  );
}

const STREAK_ICONS: Record<StreakKind, JSX.Element> = {
  protein: <IconFood />,
  steps: <IconSteps />,
  workouts: <IconDumbbell />,
  logging: <IconScale />,
};

export function StreakRow({ hub }: { hub: Hub }) {
  const t = useT();
  return (
    <section className="streaks" aria-label={t('streak.title')}>
      {(Object.keys(STREAK_ICONS) as StreakKind[]).map((k) => (
        <div key={k} className={`streak${hub.streaks[k].current >= 3 ? ' hot' : ''}`}>
          <span className="streak-icon">{STREAK_ICONS[k]}</span>
          <span className="streak-n num">{hub.streaks[k].current}</span>
          <span className="streak-k">{t(`streak.${k}`)}</span>
          <span className="streak-b">{t('streak.best', { n: hub.streaks[k].best })}</span>
        </div>
      ))}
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
  return (
    <section className="card" aria-label={t('week.title')}>
      <h2>{t('week.title')}</h2>
      <div className="grid3">
        <div className="stat"><div className="v">{change === null ? '--' : `${change > 0 ? '+' : ''}${change}`}</div><div className="k">{t('week.weight')} (kg)</div></div>
        <div className="stat"><div className="v">{avgKcal === null ? '--' : fmt(avgKcal)}</div><div className="k">{t('week.kcal')}</div></div>
        <div className="stat"><div className="v">{avgScore === null ? '--' : Math.round(avgScore)}</div><div className="k">{t('week.score')}</div></div>
        <div className="stat"><div className="v">{proteinDays}/{dates.length}</div><div className="k">{t('week.protein')}</div></div>
        <div className="stat"><div className="v">{done}/{planned}</div><div className="k">{t('week.workouts')}</div></div>
      </div>
    </section>
  );
}

export function HungrySheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Sheet title={t('hungry.title')} onClose={onClose}>
      <ol className="how">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <li key={i}>{t(`hungry.${i}`)}</li>)}
      </ol>
    </Sheet>
  );
}

const BADGE_ICONS: Record<BadgeIcon, JSX.Element> = {
  scale: <IconScale />,
  dumbbell: <IconDumbbell />,
  flame: <IconFlame />,
  steps: <IconSteps />,
  food: <IconFood />,
  trophy: <IconTrophy />,
  star: <IconStar />,
};

export function badgeTitle(b: Badge, t: T): string {
  return t(b.title, b.vars);
}

export function BadgeGrid({ hub }: { hub: Hub }) {
  const t = useT();
  const earned = hub.badges.filter((b) => b.earned).length;
  return (
    <section className="card" aria-label={t('badges.title')}>
      <div className="spread"><h2 style={{ margin: 0 }}>{t('badges.title')}</h2><span className="chip">{t('badges.count', { n: earned, total: hub.badges.length })}</span></div>
      <div className="badge-grid">
        {hub.badges.map((b) => (
          <div key={b.id} className={`badge-tile${b.earned ? ' earned' : ''}`} title={badgeTitle(b, t)}>
            <span className="badge-icon">{BADGE_ICONS[b.icon]}</span>
            <span className="badge-name">{badgeTitle(b, t)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Celebrates badges earned since they were last shown. */
export function BadgeCelebration({ hub, settings }: { hub: Hub; settings: Settings }) {
  const t = useT();
  const [shown, setShown] = useState<Badge[]>([]);
  const fresh = hub.badges.filter((b) => b.earned && !settings.seenBadges.includes(b.id));
  const key = fresh.map((b) => b.id).join(',');
  useEffect(() => {
    if (hub.loaded && fresh.length) setShown(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.loaded, key]);
  if (!shown.length) return null;
  const close = () => {
    void saveSettings({ seenBadges: [...new Set([...settings.seenBadges, ...shown.map((b) => b.id)])] });
    setShown([]);
  };
  return (
    <div className="celebrate" role="dialog" aria-modal="true" aria-label={t('badges.new')} onClick={close}>
      <div className="confetti" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }} />)}</div>
      <div className="celebrate-card" onClick={(e) => e.stopPropagation()}>
        <div className="celebrate-icon">{BADGE_ICONS[shown[0].icon]}</div>
        <h2>{t('badges.new')}</h2>
        {shown.map((b) => <p key={b.id} className="mid" style={{ margin: '4px 0' }}>{badgeTitle(b, t)}</p>)}
        <button className="btn block" style={{ marginTop: 14 }} onClick={close}>OK</button>
      </div>
    </div>
  );
}
