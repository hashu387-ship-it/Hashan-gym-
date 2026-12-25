import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useT } from '../state';
import { IconClose, IconMinus, IconPlus } from './icons';

export const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** A panel that slides up over the app. Uses the browser's own dialog, which keeps focus inside and closes with Escape. */
export function Sheet({ title, onClose, children, full = false, bare = false }: { title: string; onClose: () => void; children: ReactNode; full?: boolean; bare?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const head = useId();
  const leaving = useRef(false);
  const close = useCallback(() => {
    const el = ref.current;
    if (!el || leaving.current) return;
    leaving.current = true;
    el.dataset.leaving = '';
    window.setTimeout(onClose, calm() ? 0 : 240);
  }, [onClose]);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) {
      el.showModal();
      // Start at the title, so nothing looks pressed and screen readers say where he is.
      el.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    }
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={cx('sheet', full && 'full', bare && 'bare')}
      aria-labelledby={head}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === ref.current && close()}
    >
      <div className="sheet-in">
        <header className="sheet-head">
          <h2 id={head} tabIndex={-1}>{title}</h2>
          <button className="icon-btn" aria-label={t('Close')} onClick={close}><IconClose /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

let setToastGlobal: ((s: string | null) => void) | null = null;
let toastTimer: number | undefined;

export function showToast(msg: string): void {
  setToastGlobal?.(msg);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => setToastGlobal?.(null), 3200);
}

/** Short messages. Shown as a popover, so they stay visible above open panels. */
export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setToastGlobal = setMsg;
    return () => {
      setToastGlobal = null;
    };
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('showPopover' in el)) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (msg) el.showPopover();
  }, [msg]);
  return <div ref={ref} className={cx('toast', msg && 'on')} role="status" popover="manual">{msg}</div>;
}

/**
 * A big numeral that counts to its value. Its letters get wider and heavier as the goal comes closer,
 * so progress can be read from the shape of the number too.
 */
export function Figure({ value, share = 0.5, digits = 0, className, empty = 'No data' }: { value: number | null | undefined; share?: number; digits?: number; className?: string; empty?: string }) {
  const [shown, setShown] = useState(value ?? 0);
  const from = useRef(calm() ? value ?? 0 : 0);
  useEffect(() => {
    if (value === null || value === undefined) return;
    if (calm() || document.hidden) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      const v = a + (value - a) * (1 - (1 - t) ** 4);
      from.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // If the tab is hidden the animation never runs, so the true value is set anyway.
    const safe = window.setTimeout(() => setShown(value), 1100);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(safe);
    };
  }, [value]);
  const style = { '--p': Math.min(1, Math.max(0, share)) } as CSSProperties;
  if (value === null || value === undefined) return <span className={cx('figure none', className)} style={style}>{empty}</span>;
  return <span className={cx('figure', className)} style={style}><span aria-hidden="true">{fmt(shown, digits)}</span><span className="sr">{fmt(value, digits)}</span></span>;
}

/** A thin line that fills with heat. */
export function Meter({ value, max, label, cool = false, over = false }: { value: number; max: number; label: string; cool?: boolean; over?: boolean }) {
  const share = max > 0 ? value / max : 0;
  return (
    <div className={cx('meter', cool && 'cool', over && share > 1 && 'over')} role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={Math.round(max)}>
      <i style={{ '--v': Math.min(1, Math.max(0, share)) } as CSSProperties} />
    </div>
  );
}

export function Segmented<K extends string>({ label, value, options, onChange }: { label: string; value: K; options: [K, string][]; onChange: (k: K) => void }) {
  const at = Math.max(0, options.findIndex(([k]) => k === value));
  return (
    <div className="seg" role="group" aria-label={label} style={{ '--n': options.length, '--i': at } as CSSProperties}>
      {options.map(([k, text]) => <button key={k} aria-pressed={k === value} onClick={() => onChange(k)}>{text}</button>)}
    </div>
  );
}

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return <button className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

/** Number input that keeps empty text while typing and reports numbers (or undefined). */
export function NumInput({ value, onChange, placeholder, step = 'any', ariaLabel, min }: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  placeholder?: string;
  step?: string;
  ariaLabel: string;
  min?: number;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => {
    setText((t) => (Number(t) === value || (t === '' && value === undefined) ? t : value === undefined ? '' : String(value)));
  }, [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = e.target.value === '' ? undefined : Number(e.target.value);
        onChange(n !== undefined && Number.isFinite(n) ? n : undefined);
      }}
    />
  );
}

/** Big plus and minus around a number, for sweaty hands. */
export function Stepper({ value, step, min = 0, unit, label, onChange }: { value: number; step: number; min?: number; unit: string; label: string; onChange: (v: number) => void }) {
  const round = (v: number) => Math.max(min, Math.round(v * 100) / 100);
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button aria-label={`${label} -${step}`} onClick={() => onChange(round(value - step))}><IconMinus /></button>
      <output><b>{value}</b><small>{unit}</small></output>
      <button aria-label={`${label} +${step}`} onClick={() => onChange(round(value + step))}><IconPlus /></button>
    </div>
  );
}

export function fmtMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
