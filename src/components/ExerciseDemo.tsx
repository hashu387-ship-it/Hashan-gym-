import { useEffect, useState } from 'react';
import { useExerciseText } from '../i18n/exercises';
import { useT } from '../state';
import { demoFrames } from '../plan/exercises';
import { Exercise3D, has3D } from './Exercise3D';
import type { ExerciseInfo } from '../plan/types';

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** Loops the start and end photos so the movement is visible. Tap to pause. */
export function DemoPlayer({ exercise }: { exercise: ExerciseInfo }) {
  const [start, end] = demoFrames(exercise);
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (reduced || paused) return;
    const id = window.setInterval(() => setFrame((f) => 1 - f), 1200);
    return () => window.clearInterval(id);
  }, [reduced, paused]);

  if (reduced) {
    return (
      <div className="demo-pair">
        <figure style={{ margin: 0 }}><img src={start} alt={`${exercise.name}: start position`} loading="lazy" /><figcaption className="tiny muted">Start</figcaption></figure>
        <figure style={{ margin: 0 }}><img src={end} alt={`${exercise.name}: end position`} loading="lazy" /><figcaption className="tiny muted">End</figcaption></figure>
      </div>
    );
  }
  return (
    <div
      className="demo"
      role="img"
      aria-label={`${exercise.name} demo, moving between start and end position. Tap to ${paused ? 'play' : 'pause'}.`}
      onClick={() => setPaused((p) => !p)}
    >
      <img src={start} alt="" style={{ opacity: frame === 0 ? 1 : 0 }} />
      <img src={end} alt="" style={{ opacity: frame === 1 ? 1 : 0 }} />
      <span className="badge">{paused ? 'Paused - tap to play' : frame === 0 ? 'Start' : 'End'}</span>
    </div>
  );
}

export function HowTo({ exercise }: { exercise: ExerciseInfo }) {
  const t = useT();
  const text = useExerciseText(exercise);
  const [view, setView] = useState<'3d' | 'photos'>(has3D(exercise.id) ? '3d' : 'photos');
  return (
    <div className="stack">
      {has3D(exercise.id) && (
        <div className="chips" role="tablist" aria-label="Demo type">
          <button role="tab" aria-selected={view === '3d'} className={`chip${view === '3d' ? ' on' : ''}`} onClick={() => setView('3d')}>{t('howto.3d')}</button>
          <button role="tab" aria-selected={view === 'photos'} className={`chip${view === 'photos' ? ' on' : ''}`} onClick={() => setView('photos')}>{t('howto.photos')}</button>
        </div>
      )}
      {view === '3d'
        ? <Exercise3D exerciseId={exercise.id} text={text} fallback={<DemoPlayer exercise={exercise} />} />
        : <DemoPlayer exercise={exercise} />}
      <p className="small muted">{t('howto.works')}: {text.muscles}</p>
      <div>
        <h3>{t('howto.steps')}</h3>
        <ol className="how">
          {text.how.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      </div>
      <div>
        <h3>{t('howto.avoid')}</h3>
        <ul className="avoid">
          {text.avoid.map((s, i) => <li key={i}>{s}</li>)}
        </ul>
      </div>
      <p className="tiny muted">3D: talktofit-3d-exercises by Mustafa Cihat Aykaş (MIT). Photos: Free Exercise DB (public domain).</p>
    </div>
  );
}
