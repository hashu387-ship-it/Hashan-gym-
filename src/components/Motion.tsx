/** One exercise in 3D: the coached rep, the muscles, the common mistakes beside the correct form, and every angle. */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Angle, MotionEngine, Tick } from '../motion/engine';
import { look, sit, type Seat } from '../motion/share';
import type { Move as Phase } from '../motion/tempo';
import { CLIPS, posterOf } from '../plan/clips';
import { DETAILS } from '../plan/details';
import { useMistakeText } from '../i18n/exercises';
import { useT } from '../state';
import { IconPause, IconPlay } from './icons';
import { calm, cx } from './ui';

interface SeatHooks {
  onTick?: (t: Tick) => void;
  onLive?: (e: MotionEngine | null) => void;
}

/** Puts the shared 3D engine into `host` while this picture is the one in view. */
function useSeat(id: string, host: RefObject<HTMLElement>, first: boolean, hooks: SeatHooks) {
  const [engine, setEngine] = useState<MotionEngine | null>(null);
  const [asked, setAsked] = useState(false);
  const live = useRef(hooks);
  live.current = hooks;
  useEffect(() => {
    if (!host.current) return;
    const seat: Seat = {
      host: host.current,
      id,
      first,
      asked,
      onLive: (e) => {
        setEngine(e);
        live.current.onLive?.(e);
      },
      onTick: (t) => live.current.onTick?.(t),
    };
    return sit(seat);
  }, [id, first, asked, host]);
  return { engine, ask: useCallback(() => { setAsked(true); look(0); }, []) };
}

const BREATH: Record<Phase, string> = { lower: 'Breathe in', bottom: 'Hold', lift: 'Breathe out', top: 'Hold' };

/** Words and count of the current part of the rep. Written straight to the page, 60 times a second. */
export function useTempoText(id: string, words: { lower: string; lift: string }) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const last = useRef('');
  const tick = useCallback((x: Tick) => {
    const el = root.current;
    if (!el) return;
    el.style.setProperty('--at', x.at.toFixed(4));
    const slider = el.querySelector<HTMLInputElement>('input[type=range]');
    if (slider && document.activeElement !== slider) slider.value = String(x.at);
    if (!x.beat) return;
    const { move, count, progress } = x.beat;
    el.style.setProperty('--part', progress.toFixed(3));
    const key = `${move}${count}`;
    if (key === last.current) return;
    last.current = key;
    el.dataset.move = move;
    const set = (name: string, text: string) => {
      const node = el.querySelector(`[data-t=${name}]`);
      if (node) node.textContent = text;
    };
    set('do', move === 'lower' ? words.lower : move === 'lift' ? words.lift : t(move === 'bottom' ? 'Pause' : 'Squeeze'));
    set('count', String(count));
    set('breath', t(BREATH[move]));
    // `id` and the words change together, so the text never belongs to another exercise.
  }, [id, words.lower, words.lift, t]);
  return { root, tick };
}

const ANGLES: [Angle, string][] = [['best', 'Best view'], ['front', 'Front'], ['side', 'Side'], ['back', 'Back']];

export function Motion({ id, words, first = false, plain = false, onTick }: {
  id: string;
  words: { lower: string; lift: string };
  /** Always plays, also when it is not in the middle of the screen. */
  first?: boolean;
  /** Only the picture and the tempo, for warm-ups and stretches. */
  plain?: boolean;
  onTick?: (t: Tick) => void;
}) {
  const t = useT();
  const text = useMistakeText(id);
  const info = CLIPS[id];
  const host = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(true);
  const [angle, setAngle] = useState<Angle>('best');
  const [muscle, setMuscle] = useState(0);
  const [mistake, setMistake] = useState<number | null>(null);
  const [wrong, setWrong] = useState(true);
  const [slow, setSlow] = useState(false);
  const tempo = useTempoText(id, words);
  const { engine, ask } = useSeat(id, host, first, {
    onTick: (x) => {
      tempo.tick(x);
      onTick?.(x);
    },
    onLive: (e) => {
      if (!e) return;
      // The engine is shared, so every picture starts from a clean state.
      e.speed = 1;
      e.play();
      setPlaying(true);
      setSlow(false);
      setAngle('best');
      setMuscle(0);
      setMistake(null);
    },
  });
  if (!info) return null;
  const rep = Boolean(DETAILS[id]?.tempo);
  const pick = (i: number | null, isWrong = true) => {
    setMistake(i);
    setWrong(isWrong);
    engine?.compare(i === null ? null : info.mistakes[i], isWrong);
  };
  const toggle = () => {
    if (!engine) {
      ask();
      return;
    }
    if (playing) engine.pause();
    else engine.play();
    setPlaying(!playing);
  };
  return (
    <div className={cx('motion', engine && 'live', plain && 'plain')} ref={tempo.root}>
      <div className="motion-host" ref={host} role="img" aria-label={t('3D figure showing {name}. Drag to turn it.', { name: info.name })}>
        <img src={posterOf(id)} alt="" loading="lazy" decoding="async" width={560} height={500} />
      </div>
      {mistake !== null && <p className={cx('verdict', wrong ? 'bad' : 'good')}>{wrong ? t('Mistake: {label}', { label: text(info.mistakes[mistake].id, info.mistakes[mistake].label) }) : t('Correct form')}</p>}
      {rep && engine && (
        <div className="beat" aria-hidden="true">
          <b data-t="count" /><span><strong data-t="do" /><small data-t="breath" /></span>
        </div>
      )}
      <div className="motion-bar">
        <button className="icon-btn" aria-label={playing && engine ? t('Pause') : t('Play')} onClick={toggle}>{playing && engine ? <IconPause /> : <IconPlay />}</button>
        <input type="range" min={0} max={1} step={0.002} defaultValue={0} disabled={!engine} aria-label={t('Move through the rep')}
          onInput={(e) => {
            engine?.pause();
            setPlaying(false);
            engine?.seek(Number(e.currentTarget.value));
          }}
          onPointerUp={(e) => e.currentTarget.blur()} />
        {!plain && <button className="small-btn" aria-pressed={slow} disabled={!engine} onClick={() => {
          if (engine) engine.speed = slow ? 1 : 0.4;
          setSlow(!slow);
        }}>{t('Slow')}</button>}
      </div>
      {!plain && (
        <div className="motion-tools">
          <div className="chips" role="group" aria-label={t('Look from')}>
            {ANGLES.map(([a, name]) => <button key={a} className="chip" aria-pressed={angle === a} disabled={!engine} onClick={() => { setAngle(a); engine?.lookFrom(a); }}>{t(name)}</button>)}
          </div>
          {info.muscles.length > 0 && (
            <div className="chips" role="group" aria-label={t('Muscles worked')}>
              {info.muscles.map((m, i) => (
                <button key={m.name} className="chip muscle" aria-pressed={muscle === i + 1} disabled={!engine} onClick={() => {
                  const next = muscle === i + 1 ? 0 : i + 1;
                  setMuscle(next);
                  engine?.select(next);
                }}><i style={{ opacity: 0.35 + 0.65 * m.share }} />{text.muscle(m.name)} {Math.round(m.share * 100)}%</button>
              ))}
            </div>
          )}
          {info.mistakes.length > 0 && (
            <div className="mistakes">
              <span className="small muted">{t('See the common mistakes')}</span>
              <div className="chips">
                {info.mistakes.map((m, i) => <button key={m.id} className="chip warn" aria-pressed={mistake === i} disabled={!engine} onClick={() => pick(mistake === i ? null : i)}>{text(m.id, m.label)}</button>)}
              </div>
              {mistake !== null && (
                <div className="chips">
                  <button className="chip" aria-pressed={wrong} onClick={() => pick(mistake, true)}>{t('Wrong form')}</button>
                  <button className="chip" aria-pressed={!wrong} onClick={() => pick(mistake, false)}>{t('Correct form')}</button>
                  <button className="chip" onClick={() => pick(null)}>{t('Close')}</button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {!engine && calm() && <p className="small muted">{t('Press play to start the 3D figure.')}</p>}
    </div>
  );
}
