import { useEffect, useRef, useState, type ReactNode } from 'react';
import catalog from '../plan/motion3d-catalog.json';
import type { ExercisePlayer } from '../vendor/exercise-player';
import type { ExerciseText } from '../i18n/exercises';
import { useT } from '../state';

interface Entry {
  clip: string;
  name: string;
  muscles: { name: string; share: number }[];
  mistakes: { id: string; region: string; label: string }[];
}

const ENTRIES = catalog as Record<string, Entry>;
const DATA = '/3d/data';
const ACCENT = 0xf2673a;

export function has3D(exerciseId: string): boolean {
  return exerciseId in ENTRIES;
}

type Status = 'loading' | 'ready' | 'failed';

/**
 * Plays the 3D model of an exercise (talktofit-3d-exercises player, three.js), loaded only when opened.
 * Drag to turn the body. Shows the working muscles and each common mistake next to the correct form.
 * Falls back to `fallback` when 3D cannot run (no WebGL) or the files cannot load.
 */
export function Exercise3D({ exerciseId, fallback, text }: { exerciseId: string; fallback: ReactNode; text?: ExerciseText }) {
  const t = useT();
  const mLabel = (id: string, en: string) => text?.mistake(id, en) ?? en;
  const entry = ENTRIES[exerciseId];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<ExercisePlayer | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [playing, setPlaying] = useState(true);
  const [slow, setSlow] = useState(false);
  const [muscle, setMuscle] = useState(0);
  const [mistake, setMistake] = useState<number | null>(null);
  const [wrong, setWrong] = useState(true);

  useEffect(() => {
    if (!entry || !canvasRef.current) return;
    let alive = true;
    let player: ExercisePlayer | null = null;
    setStatus('loading');
    (async () => {
      try {
        const { ExercisePlayer } = await import('../vendor/exercise-player');
        if (!alive || !canvasRef.current) return;
        player = new ExercisePlayer(canvasRef.current, { data: DATA, accent: ACCENT, background: null });
        playerRef.current = player;
        const ok = await player.load(entry.clip, 'male', entry.muscles.map((m) => m.share));
        if (alive && ok) setStatus('ready');
      } catch {
        if (alive) setStatus('failed');
      }
    })();
    return () => {
      alive = false;
      player?.dispose();
      playerRef.current = null;
    };
  }, [entry]);

  if (!entry || status === 'failed') return <>{fallback}</>;

  const p = playerRef.current;
  const showMistake = (i: number | null, isWrong = true) => {
    setMistake(i);
    setWrong(isWrong);
    if (i === null) p?.compare(null);
    else p?.compare({ id: entry.mistakes[i].id, region: entry.mistakes[i].region }, isWrong);
  };

  return (
    <div className="three-d">
      <div className="three-stage">
        <canvas ref={canvasRef} className="three-canvas" aria-label={`3D model of ${entry.name}. Drag to turn it.`} />
        {status === 'loading' && <div className="three-loading">{t('3d.loading')}</div>}
        {mistake !== null && (
          <span className={`three-badge ${wrong ? 'bad' : 'good'}`}>
            {wrong ? t('3d.mistake', { label: mLabel(entry.mistakes[mistake].id, entry.mistakes[mistake].label) }) : t('3d.correct')}
          </span>
        )}
      </div>

      <div className="row wrap" style={{ marginTop: 10 }}>
        <button className="chip soft" disabled={status !== 'ready'} onClick={() => {
          if (playing) p?.pause(); else p?.play();
          setPlaying(!playing);
        }}>{playing ? t('3d.pause') : t('3d.play')}</button>
        <button className={`chip ${slow ? '' : 'soft'}`} disabled={status !== 'ready'} onClick={() => {
          if (p) p.speed = slow ? 1 : 0.5;
          setSlow(!slow);
        }}>{t('3d.slow')}</button>
        <span className="tiny muted">{t('3d.drag')}</span>
      </div>

      {entry.muscles.length > 1 && (
        <div style={{ marginTop: 10 }}>
          <div className="tiny muted">{t('3d.muscles')}</div>
          <div className="chips" style={{ marginTop: 4 }}>
            <button className={`chip${muscle === 0 ? ' on' : ''}`} onClick={() => { setMuscle(0); p?.select(0); }}>{t('3d.all')}</button>
            {entry.muscles.map((m, i) => (
              <button key={m.name} className={`chip${muscle === i + 1 ? ' on' : ''}`} onClick={() => { setMuscle(i + 1); p?.select(i + 1); }}>
                {text?.muscle(m.name) ?? m.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {entry.mistakes.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div className="tiny muted">{t('3d.mistakes')}</div>
          <div className="chips" style={{ marginTop: 4, flexWrap: 'wrap' }}>
            {entry.mistakes.map((m, i) => (
              <button key={m.id} className={`chip${mistake === i ? ' coral' : ' soft'}`} disabled={status !== 'ready'}
                onClick={() => showMistake(i, true)}>{mLabel(m.id, m.label)}</button>
            ))}
          </div>
          {mistake !== null && (
            <div className="row wrap" style={{ marginTop: 8 }}>
              <button className={`chip ${wrong ? 'coral' : 'soft'}`} onClick={() => showMistake(mistake, true)}>{t('3d.wrong')}</button>
              <button className={`chip ${wrong ? 'soft' : 'lime'}`} onClick={() => showMistake(mistake, false)}>{t('3d.correct')}</button>
              <button className="chip soft" onClick={() => showMistake(null)}>{t('3d.whole')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
