/** First start: the figure slides from the start weight to the goal, and one slide opens the app. */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useBody } from '../body/control';
import { IconCheck, IconChevronRight } from '../components/icons';
import { calm, Figure, fmt } from '../components/ui';
import { planLine } from '../logic/checks';
import { dayMonth } from '../logic/dates';
import { useApp, useT } from '../state';

export function Welcome({ onStart }: { onStart: () => void }) {
  const { settings } = useApp();
  const t = useT();
  const [kg, setKg] = useState(settings.startWeightKg);
  const track = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ from: number; max: number } | null>(null);
  const [x, setX] = useState(0);
  const goal = planLine(settings).at(-1)!;

  useEffect(() => {
    const id = window.setTimeout(() => setKg(settings.goalWeightKg), calm() ? 0 : 1600);
    return () => window.clearTimeout(id);
  }, [settings.goalWeightKg]);
  useBody({ kg, warmth: 0.45, ring: 1 }, { fill: 0.62, middle: 0.4, turn: 28 });

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    const el = track.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    drag.current = { from: e.clientX - x, max: el.clientWidth - 64 };
  };
  const move = (e: PointerEvent) => {
    if (drag.current) setX(Math.max(0, Math.min(drag.current.max, e.clientX - drag.current.from)));
  };
  const up = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (x > d.max * 0.6) {
      setX(d.max);
      window.setTimeout(onStart, 180);
    } else setX(0);
  };

  return (
    <main className="welcome">
      <p className="brand">Hashan Fit</p>
      <div className="welcome-text">
        <h1><Figure value={kg} digits={0} share={(settings.startWeightKg - kg) / (settings.startWeightKg - settings.goalWeightKg)} /> kg</h1>
        <p className="lead">{t('From {a} to {b} kg by {date}. Every meal, every set and every step, with a 3D coach beside you.', { a: settings.startWeightKg, b: settings.goalWeightKg, date: `${dayMonth(goal.date)} ${goal.date.slice(0, 4)}` })}</p>
        <p className="muted">{t('{kcal} kcal and {protein} g protein a day.', { kcal: fmt(settings.kcalTarget), protein: settings.proteinTarget })}</p>
        <button ref={track} className="slide" aria-label={t("Let's start")} style={{ '--x': `${x}px` } as CSSProperties} data-drag={drag.current ? '' : undefined}
          onClick={() => drag.current === null && x === 0 && onStart()} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <span className="knob"><IconChevronRight /></span>{t("Let's start")}<IconCheck />
        </button>
      </div>
    </main>
  );
}
