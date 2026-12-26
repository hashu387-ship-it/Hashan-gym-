/**
 * Charts. One series each, one scale each, and three clearly different marks:
 * a bar for a value, a short line on the ground for a real zero, and an empty slot for no data.
 * Touch or arrow keys move the reading line; "Show as a table" gives every number as text.
 */
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { dayMonth, diffDays } from '../logic/dates';
import { clock } from '../logic/schedule';
import { useT } from '../state';
import { cx, fmt } from './ui';

type Tone = 'heat' | 'cool' | 'calm';

function useReader(count: number) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const read = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (r && count) setAt(Math.min(count - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * count))));
  };
  const keys = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setAt((now) => Math.min(count - 1, Math.max(0, (now ?? (step > 0 ? -1 : count)) + step)));
  };
  return {
    at,
    bind: {
      ref: box,
      tabIndex: 0,
      onPointerDown: read,
      onPointerMove: read,
      onPointerLeave: (e: PointerEvent) => e.pointerType === 'mouse' && setAt(null),
      onKeyDown: keys,
      onBlur: () => setAt(null),
    },
  };
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="quiet as-table" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('Hide the table') : t('Show as a table')}</button>
      {open && (
        <div className="table-wrap">
          <table>
            <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Columns over days or hours. */
export function Bars({ label, names, values, unit, digits = 0, target, targetName, tone = 'heat', height = 132, every = 1, hint, future, table = true, full }: {
  label: string;
  names: string[];
  /** Longer names for the reading line, when the ones under the bars are short. */
  full?: string[];
  values: (number | null)[];
  unit: string;
  digits?: number;
  target?: number;
  targetName?: string;
  tone?: Tone;
  height?: number;
  /** Writes every nth name under the bars. */
  every?: number;
  /** Text shown while nothing is being read. */
  hint?: ReactNode;
  future?: (i: number) => boolean;
  table?: boolean;
}) {
  const t = useT();
  const { at, bind } = useReader(values.length);
  const known = values.filter((v): v is number => v !== null);
  const top = Math.max(1, ...known, target ? target * 1.08 : 0);
  const say = (v: number | null) => (v === null ? t('no data') : `${fmt(v, digits)} ${unit}`);
  const long = full ?? names;
  return (
    <figure className={cx('viz', tone)}>
      <figcaption className="read" aria-live="polite">
        {at === null ? hint ?? <span>{known.length ? t('Touch the chart to read a value') : t('No data yet')}</span> : <><b>{say(values[at])}</b> <span>{long[at]}</span></>}
      </figcaption>
      <div className="bars" role="img" aria-label={`${label}. ${long.map((n, i) => `${n}: ${say(values[i])}`).join(', ')}`} style={{ height }} {...bind}>
        {target !== undefined && <i className="goal-line" style={{ bottom: `${(target / top) * 100}%` }}><span>{targetName ?? t('Goal')} {fmt(target)}</span></i>}
        {values.map((v, i) => (
          <span key={i} className={cx('slot', at === i && 'on', future?.(i) && 'later')}>
            {v === null ? <i className="gap" /> : v === 0 ? <i className="zero" /> : <i className={cx('bar', target !== undefined && v >= target && 'full')} style={{ height: `${(v / top) * 100}%`, animationDelay: `${Math.min(i, 24) * 18}ms` }} />}
          </span>
        ))}
      </div>
      <div className="names" aria-hidden="true">{names.map((n, i) => <span key={i}>{i % every === 0 ? n.replace(':00', '') : ''}</span>)}</div>
      {table && <Table head={[t('When'), label]} rows={long.map((n, i) => [n, say(values[i])])} />}
    </figure>
  );
}

/** Lowest to highest pulse in each half hour, with the average as a line. */
export function PulseBand({ label, values, rest }: { label: string; values: ([number, number, number] | null)[]; rest?: number }) {
  const t = useT();
  const { at, bind } = useReader(values.length);
  const known = values.filter((v): v is [number, number, number] => !!v);
  if (!known.length) return null;
  const lo = Math.floor((Math.min(...known.map((v) => v[0]), rest ?? 999) - 6) / 10) * 10;
  const hi = Math.ceil((Math.max(...known.map((v) => v[2])) + 6) / 10) * 10;
  const W = 480;
  const H = 170;
  const x = (i: number) => ((i + 0.5) / values.length) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  // A new line starts after every hole in the data, so nothing is made up between readings.
  const runs: number[][] = [];
  values.forEach((v, i) => {
    if (!v) return;
    const last = runs.at(-1);
    if (last && last.at(-1) === i - 1) last.push(i);
    else runs.push([i]);
  });
  const peak = values.reduce((p, v, i) => (v && (p < 0 || v[2] > values[p]![2]) ? i : p), -1);
  const v = at === null ? null : values[at];
  return (
    <figure className="viz heat">
      <figcaption className="read" aria-live="polite">
        {at === null
          ? <><b>{known.at(-1)![1]} bpm</b> <span>{t('newest average')}, {t('highest {n} at {time}', { n: values[peak]![2], time: clock(peak * 30) })}</span></>
          : v ? <><b>{v[1]} bpm</b> <span>{clock(at * 30)}, {t('from {a} to {b}', { a: v[0], b: v[2] })}</span></> : <><b>{t('no data')}</b> <span>{clock(at * 30)}</span></>}
      </figcaption>
      <div className="plot" role="img" aria-label={`${label}, ${known.length} ${t('half hours with data')}`} {...bind}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {[lo, (lo + hi) / 2, hi].map((g) => <line key={g} className="grid" x1={0} x2={W} y1={y(g)} y2={y(g)} vectorEffect="non-scaling-stroke" />)}
          {runs.map((r) => (
            <g key={r[0]}>
              <path className="wash" d={`M${r.map((i) => `${x(i)},${y(values[i]![2])}`).join('L')}L${[...r].reverse().map((i) => `${x(i)},${y(values[i]![0])}`).join('L')}Z`} />
              <path className="line draw" pathLength={1} vectorEffect="non-scaling-stroke" d={`M${r.map((i) => `${x(i)},${y(values[i]![1])}`).join('L')}${r.length === 1 ? 'h1' : ''}`} />
            </g>
          ))}
          {rest !== undefined && <line className="ref" x1={0} x2={W} y1={y(rest)} y2={y(rest)} vectorEffect="non-scaling-stroke" />}
          {at !== null && <line className="cross" x1={x(at)} x2={x(at)} y1={0} y2={H} vectorEffect="non-scaling-stroke" />}
        </svg>
        <span className="tick" style={{ top: 0 }}>{hi}</span>
        <span className="tick" style={{ bottom: 0 }}>{lo}</span>
        {rest !== undefined && <span className="tick ref-name" style={{ top: `${(y(rest) / H) * 100}%` }}>{t('Resting')} {rest}</span>}
      </div>
      <div className="names four" aria-hidden="true">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{clock((h % 24) * 60).replace(':00', '')}</span>)}</div>
      <Table head={[t('When'), t('Lowest'), t('Average'), t('Highest')]} rows={values.flatMap((b, i) => (b ? [[clock(i * 30), b[0], b[1], b[2]]] : []))} />
    </figure>
  );
}

export interface Part { key: string; name: string; value: number; text: string }

/** One whole split into named parts. */
export function Split({ label, parts }: { label: string; parts: Part[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return null;
  return (
    <figure className="viz split">
      <div className="segments" role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${p.text}`).join(', ')}`}>
        {parts.filter((p) => p.value > 0).map((p) => <i key={p.key} className={`part ${p.key}`} style={{ flexGrow: p.value }} />)}
      </div>
      <ul className="legend">
        {parts.map((p) => <li key={p.key}><i className={`part ${p.key}`} /><span>{p.name}</span><b>{p.text}</b></li>)}
      </ul>
    </figure>
  );
}

const ROUTE_SIZE = 260;

/** The shape of a walk or run, lying on the ground like a ribbon. North is up. There is no map, because the place is not known. */
export function RouteShape({ points, label }: { points: [number, number][]; label: string }) {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => -p[1])];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - left, Math.max(...ys) - top];
  const scale = ROUTE_SIZE / Math.max(w, h, 1);
  const at = xs.map((x, i) => [(x - left - w / 2) * scale, (ys[i] - top - h / 2) * scale]);
  const d = `M${at.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}`;
  const pad = 22;
  const [bw, bh] = [w * scale + pad * 2, h * scale + pad * 2];
  return (
    <div className="route" role="img" aria-label={label}>
      <svg viewBox={`${-bw / 2} ${-bh / 2} ${bw} ${bh}`} aria-hidden="true">
        <path className="route-shade" d={d} />
        <path className="route-line" d={d} pathLength={1} />
        <circle className="route-start" cx={at[0][0]} cy={at[0][1]} r="6" />
        <circle className="route-end" cx={at.at(-1)![0]} cy={at.at(-1)![1]} r="7" />
      </svg>
    </div>
  );
}

export interface Point { date: string; value: number }

/** Weigh-ins or strength over time, with the plan as a dashed line. */
export function Trend({ label, points, plan, planName, from, to, unit, height = 210, digits = 1 }: {
  label: string; points: Point[]; plan?: Point[]; planName?: string; from: string; to: string; unit: string; height?: number; digits?: number;
}) {
  const t = useT();
  const id = useId();
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const span = Math.max(1, diffDays(to, from));
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const all = [...sorted, ...(plan ?? [])].map((p) => p.value);
  if (!all.length) return null;
  let lo = Math.floor(Math.min(...all) - 1);
  let hi = Math.ceil(Math.max(...all) + 1);
  if (hi - lo < 4) [lo, hi] = [lo - 1, hi + 1];
  const x = (d: string) => (diffDays(d, from) / span) * 100;
  const y = (v: number) => ((hi - v) / (hi - lo)) * 100;
  const path = (ps: Point[]) => `M${ps.map((p) => `${x(p.date)},${y(p.value)}`).join('L')}`;
  const read = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * 100;
    let best = 0;
    sorted.forEach((p, i) => {
      if (Math.abs(x(p.date) - px) < Math.abs(x(sorted[best].date) - px)) best = i;
    });
    if (sorted.length) setAt(best);
  };
  const last = sorted.at(-1);
  const shown = at === null ? last : sorted[at];
  return (
    <figure className="viz heat">
      <figcaption className="read" aria-live="polite">{shown ? <><b>{fmt(shown.value, digits)} {unit}</b> <span>{dayMonth(shown.date)}</span></> : <span>{t('No data yet')}</span>}</figcaption>
      <div className="plot" ref={box} role="img" aria-label={`${label}: ${sorted.map((p) => `${dayMonth(p.date)} ${p.value} ${unit}`).join(', ')}`} style={{ height }} tabIndex={0}
        onPointerDown={read} onPointerMove={read} onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (step && sorted.length) {
            e.preventDefault();
            setAt((now) => Math.min(sorted.length - 1, Math.max(0, (now ?? sorted.length - 1) + step)));
          }
        }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--hot)" stopOpacity=".16" /><stop offset="1" stopColor="var(--hot)" stopOpacity="0" /></linearGradient></defs>
          {[lo, (lo + hi) / 2, hi].map((g) => <line key={g} className="grid" x1={0} x2={100} y1={y(g)} y2={y(g)} vectorEffect="non-scaling-stroke" />)}
          {plan && plan.length > 1 && <path className="ref" d={path(plan)} vectorEffect="non-scaling-stroke" />}
          {sorted.length > 1 && <path d={`${path(sorted)}L${x(last!.date)},100L${x(sorted[0].date)},100Z`} fill={`url(#${id})`} />}
          {sorted.length > 1 && <path className="line draw" pathLength={1} d={path(sorted)} vectorEffect="non-scaling-stroke" />}
        </svg>
        {sorted.map((p, i) => <i key={p.date} className={cx('dot', shown === p && 'on')} style={{ left: `${x(p.date)}%`, top: `${y(p.value)}%`, animationDelay: `${300 + i * 40}ms` }} />)}
        <span className="tick" style={{ top: 0 }}>{hi}</span>
        <span className="tick" style={{ bottom: 0 }}>{lo}</span>
        {plan && planName && <span className="tick ref-name" style={{ top: `${y(plan.at(-1)!.value)}%`, right: 0, left: 'auto' }}>{planName}</span>}
      </div>
      <div className="names ends" aria-hidden="true"><span>{dayMonth(from)}</span><span>{dayMonth(to)}</span></div>
    </figure>
  );
}

/** A small line for the last days, with holes where there is no data. */
export function Spark({ values, tone = 'heat' }: { values: (number | null)[]; tone?: Tone }) {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return <span className="spark" aria-hidden="true" />;
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const x = (i: number) => (i / (values.length - 1)) * 96 + 2;
  const y = (v: number) => 27 - ((v - lo) / (hi - lo || 1)) * 22;
  let pen = false;
  const d = values.map((v, i) => {
    if (v === null) {
      pen = false;
      return '';
    }
    const cmd = `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}${pen ? '' : 'h.01'}`;
    pen = true;
    return cmd;
  }).join('');
  const end = values.reduce((p: number, v, i) => (v === null ? p : i), 0);
  return (
    <svg className={cx('spark', tone)} viewBox="0 0 100 32" aria-hidden="true">
      <path className="line draw" pathLength={1} d={d} />
      <circle cx={x(end)} cy={y(values[end]!)} r={3} />
    </svg>
  );
}
