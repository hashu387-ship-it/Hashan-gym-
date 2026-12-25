/**
 * One 3D engine for all exercise pictures on the page. The picture closest to the middle of the
 * screen comes alive; the others show a still. A phone can only run a few 3D canvases at once.
 */
import type { MotionEngine, Tick } from './engine';
import { CLIPS, coachFor } from '../plan/clips';

export interface Seat {
  host: HTMLElement;
  id: string;
  /** Wins over all others, for the live workout. */
  first: boolean;
  /** Plays only after a tap when the phone asks for less motion. */
  asked: boolean;
  onLive: (engine: MotionEngine | null) => void;
  onTick: (t: Tick) => void;
}

const DATA = '/3d/data';
const seats = new Set<Seat>();
let engine: MotionEngine | null = null;
let making: Promise<MotionEngine | null> | null = null;
let broken = false;
/** How often the phone took the graphics away shortly after a start. */
let losses = 0;
let live: Seat | null = null;
let liveId = '';
let timer = 0;

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const darkMode = matchMedia('(prefers-color-scheme: dark)');

function make(): Promise<MotionEngine | null> {
  if (broken) return Promise.resolve(null);
  making ??= import('./engine').then(
    ({ MotionEngine }) => {
      const e = new MotionEngine(DATA);
      const made = Date.now();
      e.theme(darkMode.matches);
      // A locked phone can take the graphics away. A new engine starts when the page is seen again.
      e.onLost = () => {
        if (engine !== e) return;
        losses = Date.now() - made > 60_000 ? 1 : losses + 1;
        broken = losses > 3;
        live?.onLive(null);
        live = null;
        liveId = '';
        engine = null;
        making = null;
        e.dispose();
        look(500);
      };
      engine = e;
      return e;
    },
  ).catch(() => {
    broken = true;
    return null;
  });
  return making;
}
darkMode.addEventListener('change', () => engine?.theme(darkMode.matches));
document.addEventListener('visibilitychange', () => look());

function best(): Seat | null {
  let pick: Seat | null = null;
  let near = Infinity;
  const middle = window.innerHeight * 0.45;
  for (const s of seats) {
    if (s.first) return s;
    if (still() && !s.asked) continue;
    const r = s.host.getBoundingClientRect();
    if (r.bottom < 40 || r.top > window.innerHeight - 40 || r.width === 0) continue;
    const d = Math.abs((r.top + r.bottom) / 2 - middle);
    if (d < near) [near, pick] = [d, s];
  }
  return pick;
}

async function settle(): Promise<void> {
  if (document.hidden) return;
  const seat = best();
  if (seat === live && (!seat || seat.id === liveId)) return;
  live?.onLive(null);
  live = seat;
  liveId = seat?.id ?? '';
  if (!seat) {
    engine?.detach();
    return;
  }
  const e = await make();
  if (!e || live !== seat) return;
  const info = CLIPS[seat.id];
  if (!info) return;
  e.onTick = null;
  e.attach(seat.host);
  try {
    const ok = await e.load(info.clip, info.muscles.map((m) => m.share), coachFor(seat.id));
    if (!ok || live !== seat || liveId !== seat.id) return;
    e.onTick = (t) => live === seat && seat.onTick(t);
    seat.onLive(e);
    // Get the next picture ready while this one plays.
    const after = [...seats].find((s) => s !== seat && s.host.getBoundingClientRect().top > seat.host.getBoundingClientRect().top);
    if (after && CLIPS[after.id]) void e.prefetch(CLIPS[after.id].clip).catch(() => undefined);
  } catch {
    // The files could not load (no connection): the still picture stays.
    if (live === seat) e.detach();
  }
}

/** Looks again which picture should play, once scrolling has calmed down. */
export function look(wait = 90): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void settle(), wait);
}

export function sit(seat: Seat): () => void {
  seats.add(seat);
  if (seats.size === 1) {
    window.addEventListener('scroll', onMove, { passive: true });
    window.addEventListener('resize', onMove);
  }
  look();
  return () => {
    seats.delete(seat);
    if (live === seat) {
      live = null;
      liveId = '';
      engine?.detach();
    }
    if (seats.size === 0) {
      window.removeEventListener('scroll', onMove);
      window.removeEventListener('resize', onMove);
    }
    look();
  };
}
const onMove = () => look();

/** Loads a clip early, so the next exercise of a live workout starts at once. */
export function prepare(id: string): void {
  const clip = CLIPS[id]?.clip;
  if (clip) void make().then((e) => e?.prefetch(clip)).catch(() => undefined);
}
