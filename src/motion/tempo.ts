/**
 * Turns a recorded movement into a coached rep.
 *
 * A clip is one loop of poses. `findPhases` looks at how far the body is from its start pose and
 * splits the loop into moving out, holding, moving back and resting. `makeRhythm` then stretches
 * each part to the seconds the plan asks for, so the figure lifts and lowers at the right gym speed.
 */

export type Part = 'out' | 'hold' | 'back' | 'rest';

export interface Phase {
  part: Part;
  /** Place in the loop, 0 to 1. */
  from: number;
  to: number;
}

/** Seconds for lowering, pausing at the bottom, lifting and pausing at the top. */
export type Tempo = [lower: number, bottom: number, lift: number, top: number];

export type Move = 'lower' | 'bottom' | 'lift' | 'top';

export interface Beat {
  move: Move;
  /** Place in the loop of poses, 0 to 1. */
  at: number;
  /** Seconds left in this part of the rep, rounded up. */
  count: number;
  /** How far through this part, 0 to 1. */
  progress: number;
  /** How hard the muscles work right now, 0 to 1. */
  effort: number;
}

export interface Rhythm {
  /** Seconds for one whole loop. */
  seconds: number;
  /** Reps (or sides) in one loop. */
  reps: number;
  at: (seconds: number) => Beat;
  /** The moment of the rhythm that shows this place of the loop. */
  when: (at: number) => number;
}

const NEAR = 0.04;

/**
 * Splits one loop into phases. `distance` is how far the pose is from the start pose at evenly
 * spaced moments, including both ends. Movements that go out more than once (left and right side)
 * give one group of phases per side.
 */
export function findPhases(distance: ArrayLike<number>): Phase[] {
  const n = distance.length - 1;
  let top = 0;
  for (let i = 0; i <= n; i++) top = Math.max(top, distance[i]);
  if (n < 4 || top <= 0) return [];
  const d = Array.from(distance, (v) => v / top);

  // Turning points: high places above 0.6 with a return below 0.4 between them.
  const peaks: number[] = [];
  let best = -1;
  for (let i = 0; i <= n; i++) {
    if (d[i] > 0.6 && (best < 0 || d[i] > d[best])) best = i;
    if (best >= 0 && (d[i] < 0.4 || i === n)) {
      peaks.push(best);
      best = -1;
    }
  }
  if (!peaks.length) return [];

  const phases: Phase[] = [];
  let start = 0;
  peaks.forEach((peak, p) => {
    // The low place after this peak is where the next side begins.
    const limit = p + 1 < peaks.length ? peaks[p + 1] : n;
    let low = peak;
    for (let i = peak; i <= limit; i++) if (d[i] < d[low]) low = i;
    if (p + 1 === peaks.length) low = n;
    const high = d[peak];
    const base = Math.max(d[start], d[low]);
    const edge = NEAR * (high - base);
    let a = start;
    while (a < peak && d[a + 1] <= d[start] + edge) a++;
    let b = peak;
    while (b > a + 1 && d[b - 1] >= high - edge) b--;
    let c = peak;
    while (c < low - 1 && d[c + 1] >= high - edge) c++;
    let e = low;
    while (e > c + 1 && d[e - 1] <= d[low] + edge) e--;
    if (a > start) phases.push({ part: 'rest', from: start / n, to: a / n });
    phases.push({ part: 'out', from: a / n, to: b / n });
    if (c > b) phases.push({ part: 'hold', from: b / n, to: c / n });
    phases.push({ part: 'back', from: c / n, to: e / n });
    if (low > e) phases.push({ part: 'rest', from: e / n, to: low / n });
    start = low;
  });
  // The end of one side and the start of the next are one pause.
  return phases.reduce<Phase[]>((all, p) => {
    const before = all[all.length - 1];
    if (before?.part === p.part) before.to = p.to;
    else all.push({ ...p });
    return all;
  }, []);
}

/**
 * Plays the phases at the asked tempo. `first` says whether the movement away from the start pose
 * is the lift (a row, a curl) or the way down (a squat, a bench press).
 */
export function makeRhythm(phases: Phase[], tempo: Tempo, first: 'lift' | 'lower'): Rhythm | null {
  if (!phases.length) return null;
  const [lower, bottom, lift, top] = tempo;
  const time: Record<Part, [Move, number]> = first === 'lift'
    ? { out: ['lift', lift], hold: ['top', top], back: ['lower', lower], rest: ['bottom', bottom] }
    : { out: ['lower', lower], hold: ['bottom', bottom], back: ['lift', lift], rest: ['top', top] };

  const spans: { move: Move; from: number; to: number; seconds: number }[] = [];
  const reps = phases.filter((p) => p.part === 'out').length;
  phases.forEach((p, i) => {
    const [move, seconds] = time[p.part];
    spans.push({ move, from: p.from, to: p.to, seconds });
    const next = phases[i + 1]?.part;
    // A pause the clip does not have is held still at the turning point.
    if (p.part === 'out' && next !== 'hold') spans.push({ move: time.hold[0], from: p.to, to: p.to, seconds: time.hold[1] });
    if (p.part === 'back' && next !== 'rest') spans.push({ move: time.rest[0], from: p.to, to: p.to, seconds: time.rest[1] });
  });
  // The rest before the first move and the one after the last are the same pause.
  const last = spans[spans.length - 1];
  if (spans[0].move === last.move && spans.length > 1) {
    const share = (spans[0].to - spans[0].from) / Math.max(1e-6, spans[0].to - spans[0].from + last.to - last.from);
    const whole = last.seconds;
    spans[0].seconds = whole * share;
    last.seconds = whole * (1 - share);
  }
  const play = spans.filter((s) => s.seconds > 0 || s.to > s.from).map((s) => ({ ...s, seconds: Math.max(s.seconds, 0.12) }));
  const seconds = play.reduce((sum, s) => sum + s.seconds, 0);

  const at = (now: number): Beat => {
    let t = ((now % seconds) + seconds) % seconds;
    let i = 0;
    while (i < play.length - 1 && t >= play[i].seconds) t -= play[i++].seconds;
    const s = play[i];
    const progress = Math.min(1, t / s.seconds);
    return {
      move: s.move,
      at: s.from + (s.to - s.from) * progress,
      count: Math.max(1, Math.ceil(s.seconds - t - 1e-6)),
      progress,
      effort: effortOf(s.move, progress),
    };
  };
  const when = (place: number) => {
    let t = 0;
    for (const s of play) {
      if (place <= s.to && s.to > s.from) return t + Math.max(0, ((place - s.from) / (s.to - s.from)) * s.seconds);
      t += s.seconds;
    }
    return seconds - 1e-3;
  };
  return { seconds, reps, at, when };
}

/** Lifting is the hard part, lowering is controlled work, and a pause keeps some tension. */
function effortOf(move: Move, p: number): number {
  const bell = Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
  switch (move) {
    case 'lift': return 0.6 + 0.4 * bell;
    case 'lower': return 0.35 + 0.25 * p;
    case 'bottom': return 0.6;
    default: return 0.6 - 0.25 * p;
  }
}
