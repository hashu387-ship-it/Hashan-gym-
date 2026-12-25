/** The day's training, minute by minute, with the 3D how-to inside every step. */
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useBody } from '../body/control';
import { IconCheck, IconPlay, IconSpeaker, IconSwap } from '../components/icons';
import { Motion } from '../components/Motion';
import { Top } from '../components/Top';
import { cx, Figure, fmt, fmtMinutes, NumInput, Segmented, Sheet, showToast } from '../components/ui';
import { saveSettings } from '../db/queries';
import { useDay, useNow, useWorkout, type WorkoutView } from '../day';
import { useHub } from '../hub';
import { useExerciseText, useMoveText } from '../i18n/exercises';
import { addDays, diffDays, dayName, shortDate, weekday } from '../logic/dates';
import { dayContext } from '../logic/context';
import { plannedHeat } from '../logic/recovery';
import { clock, easyPulse, platesPerSide, ROUND_REST, usualStart, warmSets, type Block, type CardioPart, type Step } from '../logic/schedule';
import { weightAdvice, type SetLog } from '../logic/strength';
import { coachFor, posterOf } from '../plan/clips';
import type { Detail } from '../plan/details';
import { EXERCISE_BY_ID } from '../plan/exercises';
import { PHASE_EFFORT, SESSIONS } from '../plan/program';
import type { Dose, SessionId, SessionItem, SetUnit } from '../plan/types';
import { useApp, useT } from '../state';
import { useVoice } from '../voice';
import { wakeSound } from '../lib/sound';

const PICKABLE: SessionId[] = ['upperA', 'lowerA', 'upperB', 'lowerB', 'circuit', 'fullBody', 'cardio', 'ramadanWalk', 'rest'];
const SHORT: Record<SessionId, string> = { upperA: 'Upper', lowerA: 'Legs', upperB: 'Upper', lowerB: 'Legs', circuit: 'Circuit', fullBody: 'Full', cardio: 'Cardio', ramadanWalk: 'Walk', rest: 'Rest' };
const BLOCKS: Record<Block['id'], [string, string]> = {
  warmup: ['Warm up', 'Get warm first. Cold muscles are weaker and easier to hurt.'],
  weights: ['Weights', 'Do every set of one exercise before you move to the next.'],
  circuit: ['Circuit', 'One set of each move in a row with almost no rest. That is one round.'],
  core: ['Core', 'Slow and controlled. Quality before speed.'],
  cardio: ['Cardio', 'You should still be able to talk in full sentences.'],
  stretch: ['Cool down', 'Breathe slowly and never bounce in a stretch.'],
  walk: ['Walk', 'Easy pace. This counts toward your steps.'],
  mobility: ['Loosen up', 'Easy moves for the rest day. Nothing should hurt.'],
};

export function TrainScreen() {
  const { settings, date, setDate, today, setPicked, setLive } = useApp();
  const t = useT();
  const { ctx } = useDay(date);
  const work = useWorkout(date);
  const voice = useVoice(work.sessionId);
  const hub = useHub();
  const now = useNow();
  const [swap, setSwap] = useState<SessionItem | null>(null);
  const session = SESSIONS[work.sessionId];
  const { gym, log } = work;
  const steps = gym.blocks.flatMap((b) => b.steps);
  const key = steps.flatMap((s) => (s.kind === 'exercise' ? [s.exercise.id] : [])).join(',');
  const heat = useMemo(() => plannedHeat(key.split(',')), [key]);
  useBody({ muscles: heat, warmth: 0.25, ring: 0 }, { fill: 0.8, middle: 0.5, turn: -14 });
  const rest = session.kind === 'rest';
  const done = countDone(steps, log?.sets ?? [], log?.steps ?? []);
  const sunday = addDays(date, -weekday(date));
  const isToday = date === today;
  const usual = usualStart({ phase: ctx.phase, sessionId: work.sessionId });

  return (
    <div className="flow train">
      <Top />
      <header className="page-head">
        <h1 tabIndex={-1}>{t(session.title)}</h1>
        <p className="muted">{t(session.focus)}. {shortDate(date)}.</p>
      </header>

      <nav className="week" aria-label={t('Days of the week')}>
        {Array.from({ length: 7 }, (_, i) => {
          const d = addDays(sunday, i);
          const s = SESSIONS[dayContext(d, settings).sessionId];
          return (
            <button key={d} className={cx(d === today && 'today', hub.trained.has(d) && 'done')} aria-current={d === date ? 'date' : undefined} onClick={() => setDate(d)} aria-label={`${dayName(d)} ${Number(d.slice(8))}, ${t(s.title)}${hub.trained.has(d) ? `, ${t('done')}` : ''}`}>
              <span>{dayName(d).slice(0, 3)}</span><b>{Number(d.slice(8))}</b><small>{t(SHORT[s.id])}</small>
            </button>
          );
        })}
      </nav>
      <div className="row between">
        <button className="btn soft" onClick={() => setDate(addDays(date, -7))}>{t('Last week')}</button>
        {!isToday && <button className="btn soft" onClick={() => setDate(today)}>{t('Back to today')}</button>}
        <button className="btn soft" onClick={() => setDate(addDays(date, 7))}>{t('Next week')}</button>
      </div>

      <section className="plan-head" aria-label={t('This session')}>
        <div className="plan-times">
          <div><small>{log?.startedAt ? t('Started') : t('Start')}</small><b>{clock(gym.start)}</b></div>
          <i style={{ '--v': done.share } as CSSProperties} role="progressbar" aria-valuenow={Math.round(done.share * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t('Session done')} />
          <div><small>{t('Finish')}</small><b>{clock(gym.end)}</b></div>
        </div>
        <p>{t('{min} minutes. {done} of {all} steps done.', { min: Math.round(gym.end - gym.start), done: done.done, all: done.all })}{!log?.startedAt && gym.start === usual ? ` ${t('The times move when you press start.')}` : ''}</p>
        {/* In Ramadan the weight sessions are shorter and without the incline walk, so the phase text below says it all. */}
        {(ctx.phase !== 'ramadan' || rest || session.kind === 'cardio') && session.notes.map((n) => <p key={n} className="small">{t(n)}</p>)}
        {!rest && session.kind !== 'cardio' && <p className="small muted">{t(PHASE_EFFORT[ctx.phase])}</p>}
        <div className="row">
          <button className="btn go" onClick={() => { wakeSound(); voice.intro(); setLive(true); }}><IconPlay />{done.done ? t('Continue live') : t('Start live workout')}</button>
          <button className="btn soft" aria-pressed={voice.on} onClick={voice.toggle}><IconSpeaker />{t('voice.toggle')}: {voice.on ? t('on') : t('off')}</button>
        </div>
        <label className="field">{t('Do a different session')}
          <select value={work.sessionId} onChange={(e) => setPicked(date, e.target.value === ctx.sessionId ? null : (e.target.value as SessionId))}>
            {PICKABLE.map((id) => <option key={id} value={id}>{t(SESSIONS[id].title)}{id === ctx.sessionId ? ` (${t('planned')})` : ''}</option>)}
          </select>
        </label>
      </section>

      {!rest && session.kind !== 'cardio' && ctx.phase !== 'ramadan' && (
        <aside className="note plain"><p><b>{clock(16 * 60 + 30)}</b> {t('Eat your snack: whey shake or Greek yogurt with a banana. Drink 500 ml of water before you leave for the gym.')}</p></aside>
      )}

      {gym.blocks.map((b) => (
        <section key={b.id} className={cx('block', b.id)} aria-label={t(BLOCKS[b.id][0])}>
          <header>
            <h2>{t(BLOCKS[b.id][0])}</h2>
            <p className="muted">{clock(b.at)}, {t('{min} minutes', { min: Math.max(1, Math.round(b.seconds / 60)) })}. {t(BLOCKS[b.id][1])}</p>
          </header>
          <ol className="steps">
            {b.steps.map((s) => (
              <li key={`${work.sessionId}${s.id}`} className={cx('step', isToday && now >= s.at && now < s.at + s.seconds / 60 && log?.startedAt && 'now')}>
                {s.kind === 'walk' && <WalkStep step={s} work={work} />}
                {s.kind === 'move' && <MoveStep step={s} work={work} />}
                {s.kind === 'exercise' && <ExerciseStep step={s} work={work} onSwap={() => setSwap(s.item)} />}
                {s.kind === 'cardio' && <CardioStep step={s} work={work} onSwap={() => setSwap(s.item)} />}
              </li>
            ))}
          </ol>
        </section>
      ))}

      <section className="block after" aria-label={t('After training')}>
        <h2>{t('After training')}</h2>
        <ul className="plain-list">
          <li>{t('Drink 500 ml of water.')}</li>
          <li>{ctx.phase === 'ramadan' ? t('Whey shake or laban within an hour.') : t('Dinner within an hour: 200 g grilled chicken or fish, vegetables and 1 chapati.')}</li>
          <li>{t('In bed by {time}. Muscles grow while you sleep.', { time: clock(60 * Number(ctx.bed.slice(0, 2)) + Number(ctx.bed.slice(3))) })}</li>
        </ul>
      </section>
      {date < settings.startDate && <p className="muted small">{t('The plan starts in {n} days. You can already try everything here.', { n: diffDays(settings.startDate, date) })}</p>}

      {swap && <SwapSheet item={swap} onClose={() => setSwap(null)} />}
    </div>
  );
}

export function countDone(steps: Step[], sets: SetLog[], ticked: string[]): { done: number; all: number; share: number } {
  let all = 0;
  let done = 0;
  for (const s of steps) {
    if (s.kind === 'exercise') {
      all += s.dose.sets;
      done += Math.min(s.dose.sets, sets.filter((x) => x.exerciseId === s.exercise.id && x.done).length);
    } else {
      all += 1;
      done += ticked.includes(s.id) || (s.kind === 'cardio' && sets.some((x) => x.exerciseId === s.exercise.id && x.done)) ? 1 : 0;
    }
  }
  return { done, all, share: all ? done / all : 0 };
}

const range = (d: Dose) => (d.low === d.high ? `${d.low}` : `${d.low} to ${d.high}`);
const DISPLAY: Record<SetUnit, string> = { reps: 'reps', seconds: 'seconds', perSide: 'reps each side', metres: 'metres', minutes: 'minutes' };

function Tick({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return <button className="tick" aria-pressed={on} aria-label={label} onClick={onClick}><IconCheck /></button>;
}

function StepHead({ at, title, children, done }: { at: number; title: string; children?: ReactNode; done: ReactNode }) {
  return <div className="step-head"><div><time>{clock(at)}</time><h3>{title}</h3>{children}</div>{done}</div>;
}

function WalkStep({ step, work }: { step: Extract<Step, { kind: 'walk' }>; work: WorkoutView }) {
  const t = useT();
  const on = work.log?.steps?.includes(step.id) ?? false;
  const outside = step.slope === 0;
  return (
    <article>
      <StepHead at={step.at} title={outside ? t('Easy walk') : t('Walk on the treadmill')} done={<Tick on={on} label={t('Walk done')} onClick={() => void work.toggleStep(step.id)} />}>
        <p className="dose">{fmtMinutes(step.seconds / 60)}{outside ? '' : `, ${step.speed} km/h, ${t('slope')} ${step.slope}%`}</p>
      </StepHead>
      <p>{outside ? t('Walk outside or in a mall at a pace where you can talk. Swing your arms and keep your back tall.') : t('Start slowly and let your arms swing. You should feel warm after 5 minutes, not tired.')}</p>
    </article>
  );
}

function MoveStep({ step, work }: { step: Extract<Step, { kind: 'move' }>; work: WorkoutView }) {
  const t = useT();
  const m = useMoveText(step.move);
  const on = work.log?.steps?.includes(step.id) ?? false;
  return (
    <article>
      <StepHead at={step.at} title={m.name} done={<Tick on={on} label={t('{name} done', { name: m.name })} onClick={() => void work.toggleStep(step.id)} />}>
        <p className="dose">{m.dose}. {step.seconds} s</p>
      </StepHead>
      <div className="step-grid">
        <Motion id={step.id} words={{ lower: '', lift: '' }} plain />
        <div><ol className="how">{m.how.map((h) => <li key={h}>{h}</li>)}</ol><p className="small muted">{m.feel}</p></div>
      </div>
    </article>
  );
}

type Tab = 'how' | 'setup' | 'feel' | 'avoid';

function ExerciseStep({ step, work, onSwap }: { step: Extract<Step, { kind: 'exercise' }>; work: WorkoutView; onSwap: () => void }) {
  const t = useT();
  const { date, settings } = useApp();
  const { ctx } = useDay(date);
  const { exercise: ex, item, dose, rest, round } = step;
  const text = useExerciseText(ex);
  const d = text.detail;
  const [tab, setTab] = useState<Tab>('how');
  const advice = weightAdvice(ex, item, work.last[ex.id] ?? [], dose, ctx.phase);
  const kg = advice?.kg ?? null;
  const warm = item.main && kg !== null ? warmSets(ex, kg) : [];
  const plates = ex.start?.kind === 'bar' && kg !== null ? platesPerSide(kg) : null;
  const mine = (work.log?.sets ?? []).filter((s) => s.exerciseId === ex.id);
  const doneCount = mine.filter((s) => s.done).length;
  const full = doneCount >= dose.sets;
  return (
    <article className={cx('exercise', full && 'full')}>
      <StepHead at={step.at} title={ex.name} done={full ? <span className="tick" aria-label={t('done')} role="img" aria-pressed="true"><IconCheck /></span> : <span className="set-count">{doneCount}/{dose.sets}</span>}>
        <p className="dose">{round ? t('{n} rounds of {reps}', { n: dose.sets, reps: `${range(dose)} ${t(DISPLAY[item.unit])}` }) : t('{n} sets of {reps}', { n: dose.sets, reps: `${range(dose)} ${t(DISPLAY[item.unit])}` })}{item.main ? `. ${t('Main lift')}` : ''}</p>
      </StepHead>
      <div className="step-grid">
        <Motion id={ex.id} words={{ lower: d?.lower ?? '', lift: d?.lift ?? '' }} />
        <div className="stack">
          <dl className="facts key">
            {kg !== null && advice && <div className="load"><dt>{t('Weight')}</dt><dd><Figure value={kg} digits={kg % 1 ? 1 : 0} share={0.7} className="big" /> kg <small>{t(advice.label)}</small></dd></div>}
            {kg === null && advice && <div className="load"><dt>{t('Weight')}</dt><dd>{t('Body weight')}</dd></div>}
            {plates && <div><dt>{t('Plates on each side')}</dt><dd>{plates.length ? <span className="plates">{plates.map((p, i) => <i key={i} style={{ '--kg': p } as CSSProperties}>{p}</i>)}</span> : t('Only the 20 kg bar')}</dd></div>}
            <div><dt>{t('Rest')}</dt><dd>{round ? t('{s} s, then the next move. {r} s after each round.', { s: rest, r: ROUND_REST }) : t('{s} s after each set', { s: rest })}</dd></div>
            {d?.tempo && <div><dt>{t('Tempo')}</dt><dd>{tempoText(ex.id, d, t)}</dd></div>}
            {d?.tempo && <div><dt>{t('Breathing')}</dt><dd>{t('Out on the effort, in on the way back')}</dd></div>}
            <div><dt>{t('Muscles')}</dt><dd>{text.muscles}</dd></div>
          </dl>
          {advice && <p className="small muted">{t(advice.reason)}</p>}
          {warm.length > 0 && (
            <div className="warm">
              <h4>{t('Warm-up sets first')}</h4>
              <ul className="plain-list">
                {warm.map((w, i) => {
                  const id = `warm:${ex.id}:${i}`;
                  const on = work.log?.steps?.includes(id) ?? false;
                  return <li key={id} className="row"><Tick on={on} label={t('Warm-up set {n} done', { n: i + 1 })} onClick={() => void work.toggleStep(id)} /><span><b>{w.kg} kg</b> x {w.reps}{ex.start?.kind === 'bar' && w.kg === 20 ? `, ${t('empty bar')}` : ''}. {t('Rest 45 s.')}</span></li>;
                })}
              </ul>
            </div>
          )}
        </div>
      </div>

      <Segmented<Tab> label={t('Instructions')} value={tab} onChange={setTab} options={[['how', t('How')], ['setup', t('Set up')], ['feel', t('Feel')], ['avoid', t('Avoid')]]} />
      <div className="notes">
        {tab === 'how' && <><ol className="how">{text.how.map((h) => <li key={h}>{h}</li>)}</ol>{d && <p className="cue">{d.cue}</p>}</>}
        {tab === 'setup' && d && <ol className="how">{d.setup.map((h) => <li key={h}>{h}</li>)}</ol>}
        {tab === 'feel' && d && <><p><b>{t('Full range.')}</b> {d.range}</p><p><b>{t('Feel.')}</b> {d.feel}</p><p><b>{t('Adjust.')}</b> {d.adjust}</p></>}
        {tab === 'avoid' && <><ul className="avoid">{text.avoid.map((h) => <li key={h}>{h}</li>)}</ul><p className="small muted">{t('Tap a mistake under the 3D figure to see it next to the correct form.')}</p></>}
      </div>

      <SetRows item={item} dose={dose} name={ex.name} exerciseId={ex.id} kg={kg} mine={mine} last={work.last[ex.id] ?? []} onSet={work.logSet} />
      {item.alternatives.length > 0 && <button className="btn soft" onClick={onSwap}><IconSwap />{t('Machine busy? Swap it')}{settings.swaps[item.exerciseId] ? ` (${t('swapped')})` : ''}</button>}
    </article>
  );
}

/** One rep in words and seconds, starting with the part that comes first in this exercise. */
export function tempoText(id: string, d: Detail, t: ReturnType<typeof useT>): string {
  if (!d.tempo) return '';
  const [lower, bottom, lift, top] = d.tempo;
  if (lower % 1) return t('One smooth, quick rep about every {n} seconds.', { n: Math.round(lower + bottom + lift + top) });
  const coach = coachFor(id);
  const down = [`${d.lower}, ${lower} s.`, bottom ? t('Hold, {n} s.', { n: bottom }) : ''];
  const up = [`${d.lift}, ${lift} s.`, top ? t('Squeeze, {n} s.', { n: top }) : ''];
  return (coach.style === 'rep' && coach.first === 'lower' ? [...down, ...up] : [...up, ...down]).filter(Boolean).join(' ');
}

function SetRows({ item, dose, name, exerciseId, kg, mine, last, onSet }: { item: SessionItem; dose: Dose; name: string; exerciseId: string; kg: number | null; mine: SetLog[]; last: SetLog[]; onSet: (s: SetLog) => Promise<void> }) {
  const t = useT();
  const heavy = item.unit === 'reps' || item.unit === 'perSide' || item.unit === 'metres';
  return (
    <div className="sets" role="group" aria-label={t('Log your sets')}>
      {Array.from({ length: dose.sets }, (_, i) => {
        const s = mine.find((x) => x.setIndex === i) ?? { exerciseId, setIndex: i, done: false };
        const prev = last.find((x) => x.setIndex === i);
        return (
          <div key={i} className={cx('set', s.done && 'done')}>
            <span>{t('Set {n}', { n: i + 1 })}</span>
            {heavy && <label><NumInput ariaLabel={`${name} set ${i + 1} kg`} value={s.kg} placeholder={kg !== null ? String(kg) : prev?.kg !== undefined ? String(prev.kg) : '0'} step="0.5" min={0} onChange={(v) => void onSet({ ...s, kg: v })} /><small>kg</small></label>}
            <label><NumInput ariaLabel={`${name} set ${i + 1} ${item.unit}`} value={s.reps} placeholder={String(prev?.reps ?? dose.high)} step="1" min={0} onChange={(v) => void onSet({ ...s, reps: v })} /><small>{t(`unit.${item.unit}`)}</small></label>
            <Tick on={s.done} label={`${name}: ${t('Set {n} done', { n: i + 1 })}`} onClick={() => void onSet({ ...s, kg: s.kg ?? (heavy ? kg ?? prev?.kg : undefined), reps: s.reps ?? prev?.reps ?? dose.high, done: !s.done })} />
          </div>
        );
      })}
    </div>
  );
}

const CARDIO: Record<CardioPart['name'], string> = { easy: 'Easy start', climb: 'Build up', steady: 'Steady', push: 'Push', cool: 'Slow down' };

/** The slope of the treadmill, or the level of the bike, drawn as the hill it is. */
export function Hill({ parts, at }: { parts: CardioPart[]; at?: number }) {
  const total = parts.at(-1)!.to;
  const y = (s: number) => 58 - s * 5;
  const x = (m: number) => (m / total) * 300;
  const line = parts.map((p) => `L${x(p.from) + 3},${y(p.slope)}L${x(p.to) - 3},${y(p.slope)}`).join('').slice(1);
  return (
    <svg className="hill" viewBox="0 0 300 62" preserveAspectRatio="none" aria-hidden="true">
      <path className="ground" d={`M0,62L0,${y(parts[0].slope)}L${line}L300,62Z`} />
      <path className="ridge" d={`M0,${y(parts[0].slope)}L${line}`} vectorEffect="non-scaling-stroke" />
      {at !== undefined && <line x1={x(at)} x2={x(at)} y1={0} y2={62} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

export const cardioName = (name: CardioPart['name']) => CARDIO[name];
export function setting(p: CardioPart, treadmill: boolean, t: ReturnType<typeof useT>): string {
  return treadmill ? `${p.speed} km/h, ${t('slope')} ${p.slope}%` : t('level {l}, {rpm} turns a minute', { l: p.slope, rpm: p.speed });
}

function CardioStep({ step, work, onSwap }: { step: Extract<Step, { kind: 'cardio' }>; work: WorkoutView; onSwap: () => void }) {
  const t = useT();
  const { settings } = useApp();
  const { exercise: ex, parts } = step;
  const text = useExerciseText(ex);
  const log = work.log?.sets.find((s) => s.exerciseId === ex.id);
  const [lo, hi] = easyPulse(settings.age);
  const minutes = parts.at(-1)!.to;
  return (
    <article className="exercise">
      <StepHead at={step.at} title={ex.name} done={<Tick on={log?.done ?? false} label={t('{name} done', { name: ex.name })} onClick={() => void work.logSet({ exerciseId: ex.id, setIndex: 0, reps: log?.reps ?? minutes, done: !log?.done })} />}>
        <p className="dose">{fmtMinutes(minutes)}. {t('Pulse {a} to {b}', { a: lo, b: hi })}</p>
      </StepHead>
      <div className="step-grid">
        <Motion id={ex.id} words={{ lower: '', lift: '' }} />
        <div className="stack">
          <Hill parts={parts} />
          <ol className="minutes">
            {parts.map((p) => <li key={p.from}><time>{p.from} to {p.to}</time><b>{t(CARDIO[p.name])}</b><span>{setting(p, ex.id === 'incline-walk', t)}</span></li>)}
          </ol>
          <p className="small muted">{t('Do not hold the rails. If you cannot talk, lower the slope by 2. If it feels too easy, raise it by 1.')}</p>
        </div>
      </div>
      <ol className="how">{text.how.map((h) => <li key={h}>{h}</li>)}</ol>
      <button className="btn soft" onClick={onSwap}><IconSwap />{t('Machine busy? Swap it')}</button>
    </article>
  );
}

function SwapSheet({ item, onClose }: { item: SessionItem; onClose: () => void }) {
  const { settings } = useApp();
  const t = useT();
  const busy = useRef(false);
  const now = settings.swaps[item.exerciseId] ?? item.exerciseId;
  return (
    <Sheet title={t('Swap exercise')} onClose={onClose}>
      <p className="muted">{t('These work the same muscles. Your choice is remembered for next time.')}</p>
      <ul className="swaps">
        {[item.exerciseId, ...item.alternatives].map((id) => {
          const ex = EXERCISE_BY_ID[id];
          return (
            <li key={id}>
              <button aria-pressed={now === id} onClick={async () => {
                if (busy.current) return;
                busy.current = true;
                const swaps = { ...settings.swaps };
                if (id === item.exerciseId) delete swaps[item.exerciseId];
                else swaps[item.exerciseId] = id;
                await saveSettings({ swaps });
                showToast(t('Now using {name}', { name: ex.name }));
                onClose();
              }}>
                <img src={posterOf(id)} alt="" loading="lazy" width={560} height={500} />
                <span><b>{ex.name}</b><small>{ex.muscles}{id === item.exerciseId ? `. ${t('From the plan')}` : ''}</small></span>
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

export const volumeOf = (sets: SetLog[]) => fmt(sets.reduce((a, s) => a + (s.done ? (s.kg ?? 0) * (s.reps ?? 0) : 0), 0));
