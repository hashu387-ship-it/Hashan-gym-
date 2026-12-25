/** Numbers around the figure, each joined by a line to the place on the body it belongs to. */
import { useEffect, useRef, type ReactNode } from 'react';
import { cx } from '../components/ui';
import { onSpots } from './control';
import type { Spot } from './stage';

export interface Callout {
  id: string;
  spot: Spot;
  side: 'left' | 'right';
  row: 'a' | 'b';
  icon: ReactNode;
  /** The number and its words. */
  body: ReactNode;
  cool?: boolean;
  onClick?: () => void;
}

export function Callouts({ items, base }: { items: Callout[]; base?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const links = useRef(items);
  links.current = items;
  useEffect(() => {
    onSpots((at) => {
      const el = box.current;
      if (!el || !svg.current) return;
      const frame = el.getBoundingClientRect();
      for (const { id, spot, side } of links.current) {
        const from = el.querySelector<HTMLElement>(`[data-c=${id}]`);
        const path = svg.current.querySelector<SVGPathElement>(`[data-l=${id}]`);
        const dot = svg.current.querySelector<SVGCircleElement>(`[data-d=${id}]`);
        if (!from || !path || !dot) continue;
        const r = from.getBoundingClientRect();
        const x = (side === 'left' ? r.right + 4 : r.left - 4) - frame.left;
        const y = r.top - frame.top + 18;
        const p = at[spot];
        path.setAttribute('d', `M${x.toFixed(1)},${y.toFixed(1)}H${(x + (p.x - x) * 0.4).toFixed(1)}L${p.x.toFixed(1)},${p.y.toFixed(1)}`);
        dot.setAttribute('cx', p.x.toFixed(1));
        dot.setAttribute('cy', p.y.toFixed(1));
      }
      svg.current.classList.add('on');
    });
    return () => onSpots(null);
  }, []);
  return (
    <div className="callouts" ref={box}>
      <svg ref={svg} aria-hidden="true">
        {items.map((c) => <g key={c.id} className={cx(c.cool && 'cool')}><path data-l={c.id} /><circle data-d={c.id} r={3.5} /></g>)}
      </svg>
      {items.map((c) => <button key={c.id} data-c={c.id} className={cx('callout', c.side, c.row, c.cool && 'cool')} onClick={c.onClick}>{c.icon}{c.body}</button>)}
      {base}
    </div>
  );
}
