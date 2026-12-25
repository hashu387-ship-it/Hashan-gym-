/** The workout itself, full screen: the 3D coach, the pace, the count, the rest and what comes next. */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { IconBack, IconCheck, IconClose, IconPause, IconPlay, IconSkip, IconSpeaker } from '../components/icons';
import { Motion } from '../components/Motion';
import { cx, Figure, fmt, fmtClock, fmtMinutes, showToast, Stepper } from '../components/ui';
import { useDay, useWorkout } from '../day';
import { useHub } from '../hub';
import { useExerciseText, useMoveText } from '../i18n/exercises';
import { both, exerciseLine, type Line } from '../lib/lines';
import { beep, stayAwake, wakeSound } from '../lib/sound';
import { canSpeak, speak } from '../lib/voice';
import { personalBests } from '../logic/badges';
import { muscleSets } from '../logic/recovery';
import { resumeAt, sceneDone, scenes, type Scene } from '../logic/scenes';
import { easyPulse, platesPerSide } from '../logic/schedule';
import { bestE1rm, weightAdvice, weightStep, type SetLog } from '../logic/strength';
import type { Tick } from '../motion/engine';
import { prepare } from '../motion/share';
import { CLIPS, coachFor, posterOf } from '../plan/clips';
import { DETAILS, MOVE_BY_ID } from '../plan/details';
import { EXERCISE_BY_ID } from '../plan/exercises';
import { SESSIONS } from '../plan/program';
import { useApp, useT } from '../state';
import { useVoice } from '../voice';
import { cardioName, Hill, setting, tempoText } from './Train';

type Phase = 'ready' | 'count' | 'go' | 'rest' | 'end';

export function LiveWorkout() {
  const { settings, date: shown, setLive } = useApp();
  // A workout that goes past midnight still belongs to the day it started.
  const [date] = useState(shown);
  const t = useT();
  const { ctx } = useDay(date);
  const work = useWorkout(date);
  const voice = useVoice(work.sessionId);
  const hub = useHub();
  const { log, gym, last } = work;
  const session = SESSIONS[work.sessionId];
  const box = useRef<HTMLDialogElement>(null);

  // The list is fixed when the workout opens, so new weights never move the scenes around.
  const ready = work.loaded && (Object.keys(last).length > 0 || !gym.blocks.some((b) => b.steps.some((s) => s.kind === 'exercise')));
  const [list, setList] = useState<Scene[] | null>(null);
  const [at, setAt] = useState(0);
  const [phase, setPhase] = useState<Phase>('ready');
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reps, setReps] = useState(0);
  // What he changed for the set on the screen. Until then the values already saved for it count, then the plan.
  const [weight, setWeight] = useState<number | null>(null);
  const [real, setReal] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const begun = useRef(Date.now());

  const adviceOf = useCallback((id: string) => {
    for (const b of gym.blocks) for (const s of b.steps) if (s.kind === 'exercise' && s.exercise.id === id) return weightAdvice(s.exercise, s.item, last[id] ?? [], s.dose, ctx.phase);
    return null;
  }, [gym, last, ctx.phase]);

  useEffect(() => {
    if (list || !ready) return;
    const all = scenes(gym, (s) => adviceOf(s.exercise.id)?.kg ?? null);
    setList(all);
    setAt(resumeAt(all, log?.sets ?? [], log?.steps ?? []));
  }, [list, ready, gym, log, adviceOf]);

  useEffect(() => {
    const el = box.current;
    if (el && !el.open) el.showModal();
    void work.start();
    const release = stayAwake();
    return () => {
      release();
      el?.close();
      if (canSpeak()) window.speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const say = useCallback((line: Line) => {
    if (settings.voiceCoach && canSpeak()) speak(line, settings.lang);
  }, [settings.voiceCoach, settings.lang]);

  const scene = list?.[at];
  const next = list?.[at + 1];
  const detail = scene && DETAILS[scene.id];
  const text = useExerciseText(EXERCISE_BY_ID[scene?.id ?? ''] ?? EXERCISE_BY_ID['bench-press']);
  const move = useMoveText(MOVE_BY_ID[scene?.id ?? ''] ?? MOVE_BY_ID['cat-camel']);
  const isMove = Boolean(scene && MOVE_BY_ID[scene.id]);
  const isSet = scene?.type === 'set' || scene?.type === 'warm';
  const unit = scene?.type === 'set' ? scene.step.item.unit : 'reps';
  const target = scene?.type === 'warm' ? scene.reps : scene?.type === 'set' ? scene.step.dose.high : 0;
  const timed = scene && (!isSet || unit === 'seconds');
  const paced = isSet && Boolean(detail?.tempo) && unit !== 'seconds';
  const advised = scene ? adviceOf(scene.id) : null;
  const heavy = scene?.type === 'set' && advised?.kg != null && unit !== 'seconds';
  const entry = scene?.type === 'set' ? log?.sets.find((s) => s.exerciseId === scene.id && s.setIndex === scene.set) : undefined;
  const kg = scene?.type === 'warm' ? scene.kg : scene ? weight ?? entry?.kg ?? doneKg(log?.sets, scene.id) ?? advised?.kg ?? null : null;
  const amount = real ?? entry?.reps ?? target;

  // Say what comes next, and get its 3D clip ready.
  const spoken = useRef('');
  useEffect(() => {
    if (!scene || phase === 'end' || spoken.current === scene.key) return;
    if (phase !== 'ready') return;
    spoken.current = scene.key;
    if (scene.type === 'set' && scene.set === 0) say(exerciseLine(scene.name, scene.step.dose, unit, kg));
    else if (scene.type !== 'set' && scene.type !== 'warm') say(both('{name}. {time}.', { name: scene.name, time: fmtMinutes(Math.max(1, scene.seconds / 60)) }));
    const after = list?.slice(at + 1).find((x) => x.id !== scene.id);
    if (after && CLIPS[after.id]) prepare(after.id);
  }, [scene, phase, say, unit, kg, list, at]);

  // One clock for every countdown.
  const go = useRef<() => void>(() => undefined);
  const warned = useRef(-1);
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
      if (!until || paused) return;
      const s = Math.max(0, (until - Date.now()) / 1000);
      setLeft(s);
      const whole = Math.ceil(s);
      if (whole !== warned.current) {
        warned.current = whole;
        if (whole > 0 && whole <= 3) beep('tick');
        if (whole === 10 && phase === 'rest') say(both('voice.ten'));
      }
      if (s <= 0) {
        setUntil(0);
        go.current();
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [until, paused, phase, say]);
  const countdown = (seconds: number, then: () => void) => {
    go.current = then;
    warned.current = -1;
    setPaused(false);
    setLeft(seconds);
    setUntil(Date.now() + seconds * 1000);
  };
  const stop = () => {
    go.current = () => undefined;
    setUntil(0);
    setPaused(false);
  };

  // Counts the reps of the coach. He follows the pace and can always change the number.
  const beat = useRef({ move: '', n: 0 });
  const onTick = useCallback((x: Tick) => {
    if (phase !== 'go' || !x.beat || !paced || !scene) return;
    const coach = coachFor(scene.id);
    const first = coach.style === 'rep' && coach.first === 'lower' ? 'lower' : 'lift';
    const was = beat.current.move;
    if (was === x.beat.move) return;
    beat.current.move = x.beat.move;
    // A rep is over when the figure starts the next one.
    if (x.beat.move === first && was !== '') {
      const n = ++beat.current.n;
      if (n > target) return;
      setReps(n);
      if (settings.voiceCoach) say({ en: String(n), ta: String(n) });
      if (n === target) beep('done');
      else beep('tick');
    }
  }, [phase, paced, scene, target, say, settings.voiceCoach]);

  const jump = (to: number) => {
    if (!list) return;
    stop();
    setReps(0);
    setReal(null);
    setWeight(null);
    beat.current = { move: '', n: 0 };
    if (to >= list.length) {
      void finish();
      return;
    }
    setAt(Math.max(0, to));
    setPhase('ready');
  };

  const finish = async () => {
    await work.save((w) => ({ ...w, finishedAt: new Date().toISOString() }));
    setPhase('end');
    beep('done');
    say(both('voice.done'));
  };

  const complete = async () => {
    if (!scene || !list) return;
    stop();
    if (scene.type === 'set') {
      await work.logSet({ exerciseId: scene.exercise.id, setIndex: scene.set, kg: kg ?? undefined, reps: amount, done: true });
    } else if (scene.type === 'cardio') {
      await work.logSet({ exerciseId: scene.exercise.id, setIndex: 0, reps: Math.max(1, Math.round((scene.seconds - left) / 60)) || Math.round(scene.seconds / 60), done: true });
    } else {
      await work.toggleStep(scene.stepId, true);
    }
    beep('done');
    const rest = scene.type === 'set' || scene.type === 'warm' ? scene.rest : 0;
    if (!rest || at + 1 >= list.length || list[at + 1].type !== 'set' && list[at + 1].type !== 'warm') {
      jump(at + 1);
      return;
    }
    setPhase('rest');
    say(both('voice.rest', { s: rest }));
    countdown(rest, () => {
      beep('go');
      say(both('voice.next'));
      jump(at + 1);
    });
  };

  const begin = () => {
    wakeSound();
    setPhase('count');
    countdown(3, () => {
      beep('go');
      beat.current = { move: '', n: 0 };
      setReps(0);
      setPhase('go');
      if (timed) countdown(scene!.type === 'set' ? target : (scene as { seconds: number }).seconds, () => void doneRef.current());
    });
  };
  const doneRef = useRef(complete);
  doneRef.current = complete;

  const pause = () => {
    if (paused) {
      setUntil(Date.now() + left * 1000);
      setPaused(false);
    } else setPaused(true);
  };

  const close = () => {
    showToast(t('Saved. You can continue any time.'));
    setLive(false);
  };

  const share = list ? list.filter((s) => sceneDone(s, log?.sets ?? [], log?.steps ?? [])).length / list.length : 0;
  const plates = isSet && scene.exercise.start?.kind === 'bar' && kg !== null ? platesPerSide(kg) : null;
  const total = scene && timed && phase === 'go' ? (scene.type === 'set' ? target : (scene as { seconds: number }).seconds) : phase === 'rest' && scene && 'rest' in scene ? scene.rest : 3;
  const minute = scene?.type === 'cardio' ? (phase === 'go' ? (scene.seconds - left) / 60 : 0) : 0;
  const part = scene?.type === 'cardio' ? scene.parts.find((p) => minute < p.to) ?? scene.parts.at(-1)! : null;
  const words = { lower: text.detail?.lower ?? '', lift: text.detail?.lift ?? '' };
  const title = isMove ? move.name : t(scene?.name ?? session.title);

  return (
    <dialog ref={box} className={cx('live', phase, paused && 'paused')} aria-label={t('Live workout')} onCancel={(e) => { e.preventDefault(); close(); }}>
      <header className="live-top">
        <button className="icon-btn" aria-label={t('Close and save')} onClick={close}><IconClose /></button>
        <div className="live-track" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t('Session done')}><i style={{ '--v': share } as CSSProperties} /></div>
        <time>{fmtClock((now - begun.current) / 1000)}</time>
        <button className="icon-btn" aria-label={t('voice.toggle')} aria-pressed={voice.on} onClick={voice.toggle}><IconSpeaker /></button>
      </header>

      {!scene && phase !== 'end' && <p className="live-wait">{t('Getting your session ready...')}</p>}
      {scene && phase !== 'end' && (
        <>
          <div className="live-stage">
            {CLIPS[scene.id] && <Motion key={scene.id} id={scene.id} words={words} first plain onTick={onTick} />}
            {(phase === 'count' || phase === 'rest') && <Cooling left={left} total={total} count={phase === 'count'} />}
          </div>

          <div className="live-panel">
            {phase === 'rest' && next ? (
              <>
                <h2 tabIndex={-1}>{t('Rest')}</h2>
                <p className="muted">{t('Next')}: <b>{t(next.name)}</b>{next.type === 'set' ? `, ${t('set {n}', { n: next.set + 1 })}` : ''}</p>
                <div className="live-next"><img src={posterOf(next.id)} alt="" width={560} height={500} /><p>{next.id === scene.id ? text.detail?.cue : DETAILS[next.id]?.setup[0]}</p></div>
                <div className="live-acts">
                  <button className="btn soft" onClick={() => setUntil((u) => u + 15_000)}>+15 s</button>
                  <button className="btn go" onClick={() => jump(at + 1)}>{t('Skip the rest')}</button>
                </div>
              </>
            ) : (
              <>
                <p className="muted live-where">{scene.type === 'set' ? (scene.round ? t('Round {n} of {all}', { n: scene.set + 1, all: scene.step.dose.sets }) : t('Set {n} of {all}', { n: scene.set + 1, all: scene.step.dose.sets })) : scene.type === 'warm' ? t('Warm-up set, light') : t(BLOCK_NAME[scene.block])}</p>
                <h2 tabIndex={-1}>{title}</h2>

                {isSet && unit !== 'seconds' && (
                  <div className="rep-count" aria-live="off">
                    <Figure value={phase === 'go' && paced ? reps : target} share={phase === 'go' ? reps / target : 0.8} className="huge" />
                    <span>{phase === 'go' && paced ? t('of {n} {unit}', { n: target, unit: t(`unit.${unit}`) }) : t(`unit.${unit}`)}</span>
                    {kg !== null && <span className="at-kg">{t('at')} <b>{kg} kg</b>{plates && plates.length > 0 ? ` (${plates.join(' + ')} ${t('each side')})` : ''}</span>}
                  </div>
                )}
                {timed && <div className="rep-count"><b className="figure huge" style={{ '--p': 0.7 } as CSSProperties}>{fmtClock(phase === 'go' ? left : scene.type === 'set' ? target : (scene as { seconds: number }).seconds)}</b></div>}

                {part && scene.type === 'cardio' && (
                  <div className="live-cardio">
                    <Hill parts={scene.parts} at={minute} />
                    <p><b>{t(cardioName(part.name))}</b> {setting(part, scene.id === 'incline-walk', t)}, {t('until minute {n}', { n: part.to })}. {t('Pulse {a} to {b}', { a: easyPulse(settings.age)[0], b: easyPulse(settings.age)[1] })}.</p>
                  </div>
                )}
                {isMove && <p>{move.dose}. {move.how[0]}</p>}
                {isSet && phase === 'ready' && detail && <p>{text.detail?.cue}{text.detail?.tempo ? <><br /><span className="muted">{tempoText(scene.id, text.detail, t)}</span></> : null}</p>}

                {scene.type === 'set' && phase !== 'count' && (
                  <div className="live-steppers">
                    {heavy && kg !== null && <Stepper label={t('Weight')} unit="kg" value={kg} step={weightStep(scene.exercise)} onChange={setWeight} />}
                    <Stepper label={t('Done')} unit={t(`unit.${unit}`)} value={amount} step={unit === 'seconds' ? 5 : 1} onChange={setReal} />
                  </div>
                )}

                <div className="live-acts">
                  <button className="icon-btn" aria-label={t('Step back')} disabled={at === 0} onClick={() => jump(at - 1)}><IconBack /></button>
                  {phase === 'ready' && <button className="btn go" onClick={begin}><IconPlay />{t('Start')}</button>}
                  {phase === 'count' && <button className="btn go" disabled>{t('Get ready')}</button>}
                  {phase === 'go' && timed && <button className="btn soft" onClick={pause}>{paused ? <IconPlay /> : <IconPause />}{paused ? t('Go on') : t('Pause')}</button>}
                  {(phase === 'go' || (phase === 'ready' && isSet)) && <button className={cx('btn', phase === 'go' ? 'go' : 'soft')} onClick={() => void complete()}><IconCheck />{t('Done')}</button>}
                  <button className="icon-btn" aria-label={t('Skip this step')} onClick={() => jump(at + 1)}><IconSkip /></button>
                </div>
              </>
            )}
          </div>
        </>
      )}
      {phase === 'end' && <Summary sets={log?.sets ?? []} seconds={(Date.now() - begun.current) / 1000} bests={personalBests(hub.workouts).filter((b) => b.date === date)} onClose={() => setLive(false)} />}
    </dialog>
  );
}

const BLOCK_NAME: Record<Scene['block'], string> = { warmup: 'Warm up', weights: 'Weights', circuit: 'Circuit', core: 'Core', cardio: 'Cardio', stretch: 'Cool down', walk: 'Walk', mobility: 'Loosen up' };
const doneKg = (sets: SetLog[] | undefined, id: string): number | undefined => [...(sets ?? [])].reverse().find((s) => s.exerciseId === id && s.done && s.kg !== undefined)?.kg;

/** The rest clock: a ring that cools from hot to blue while the muscles recover. */
function Cooling({ left, total, count }: { left: number; total: number; count: boolean }) {
  return (
    <div className={cx('cooling', count && 'count')} style={{ '--v': total ? left / total : 0 } as CSSProperties} role="timer">
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" pathLength={1} /><circle className="run" cx="60" cy="60" r="52" pathLength={1} /></svg>
      <b key={count ? Math.ceil(left) : 'rest'}>{count ? Math.max(1, Math.ceil(left)) : fmtClock(left)}</b>
    </div>
  );
}

/** The set behind a personal best, in the kilos and reps he really did. */
function bestSetText(sets: SetLog[]): string {
  const best = sets.filter((s) => s.done && s.kg && s.reps).sort((a, b) => bestE1rm([b])! - bestE1rm([a])!)[0];
  return best ? `${fmt(best.kg!, 1)} kg x ${best.reps}` : '';
}

function Summary({ sets, seconds, bests, onClose }: { sets: SetLog[]; seconds: number; bests: { exerciseId: string }[]; onClose: () => void }) {
  const t = useT();
  const done = sets.filter((s) => s.done);
  const volume = done.reduce((a, s) => a + (s.kg ?? 0) * (s.reps ?? 0), 0);
  const worked = useMemo(() => Object.entries(muscleSets(sets)).sort((a, b) => b[1] - a[1]).slice(0, 5), [sets]);
  return (
    <div className="live-end">
      <div className="sparks" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>
      <h2 tabIndex={-1}>{t('Workout done')}</h2>
      <p className="lead">{t('Great work, Hashan.')}</p>
      <dl className="facts">
        <div><dt>{t('Sets')}</dt><dd><Figure value={done.length} share={0.8} className="big" /></dd></div>
        <div><dt>{t('Lifted in total')}</dt><dd><Figure value={volume} share={0.9} className="big" /> kg</dd></div>
        <div><dt>{t('Time')}</dt><dd>{fmtMinutes(Math.max(1, seconds / 60))}</dd></div>
      </dl>
      {bests.length > 0 && <p className="cue">{t('New personal best')}: {bests.map((b) => `${EXERCISE_BY_ID[b.exerciseId].name}, ${bestSetText(sets.filter((s) => s.exerciseId === b.exerciseId))}`).join('. ')}</p>}
      {worked.length > 0 && <p>{t('Hottest muscles')}: {worked.map(([name]) => name).join(', ')}. {t('See them cool down in Body.')}</p>}
      <p className="muted">{t('Now drink 500 ml of water and eat your dinner within an hour.')}</p>
      <button className="btn go wide" onClick={onClose}>{t('Finish')}</button>
    </div>
  );
}
