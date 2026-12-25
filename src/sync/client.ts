import { addDays, todayRiyadh } from '../logic/dates';
import type { SyncRecord } from '../db/db';
import type { BandDay } from '../db/queries';
import { civilRange, mapHeartByHalfHour, mapStepsByHour, type ListResponse, type RollupResponse } from './map';
import { merge, METRICS, SCOPE_URL, type Metric } from './metrics';

const API = 'https://health.googleapis.com/v4/users/me/dataTypes';

export type SyncErrorKind = 'not_connected' | 'reconnect' | 'not_configured' | 'not_linked' | 'missing_scope' | 'network' | 'google';

export class SyncError extends Error {
  constructor(public kind: SyncErrorKind, message: string) {
    super(message);
  }
}

export const SYNC_MESSAGES: Record<SyncErrorKind, string> = {
  not_connected: 'Fitbit is not connected.',
  reconnect: 'Fitbit connection expired. Tap Reconnect.',
  not_configured: 'Fitbit sync is not set up yet. Follow the Google Health setup guide.',
  not_linked: 'Open the Google Health app on your iPhone and finish its setup, then sync again.',
  missing_scope: 'Some permissions were not given. Reconnect and tick every box.',
  network: 'No connection. The app will try again later.',
  google: 'Google Health had a problem. Try again in a few minutes.',
};

export interface SyncDeps {
  fetchFn?: typeof fetch;
  now?: Date;
}

let cached: { token: string; until: number; scopes: string[] } | null = null;
let inflight: Promise<string> | null = null;

export function clearTokenCache(): void {
  cached = null;
  inflight = null;
}

/** One token request at a time; parallel callers share it. */
function accessToken(fetchFn: typeof fetch, now: number): Promise<string> {
  if (cached && cached.until > now) return Promise.resolve(cached.token);
  if (!inflight) {
    const p = requestToken(fetchFn, now);
    inflight = p;
    p.then(() => undefined, () => undefined).finally(() => {
      if (inflight === p) inflight = null;
    });
  }
  return inflight;
}

async function requestToken(fetchFn: typeof fetch, now: number): Promise<string> {
  let res: Response;
  try {
    res = await fetchFn('/api/token', { method: 'POST', credentials: 'same-origin' });
  } catch {
    throw new SyncError('network', SYNC_MESSAGES.network);
  }
  // 404 happens on local previews that have no /api functions
  if (res.status === 503 || res.status === 404) throw new SyncError('not_configured', SYNC_MESSAGES.not_configured);
  if (res.status === 401) {
    const body = (await res.json().catch(() => ({}))) as { reconnect?: boolean };
    throw body.reconnect ? new SyncError('reconnect', SYNC_MESSAGES.reconnect) : new SyncError('not_connected', SYNC_MESSAGES.not_connected);
  }
  if (!res.ok) throw new SyncError('google', SYNC_MESSAGES.google);
  const body = (await res.json()) as { access_token: string; expires_in: number; scope?: string };
  cached = { token: body.access_token, until: now + (body.expires_in - 60) * 1000, scopes: (body.scope ?? '').split(' ').filter(Boolean) };
  return body.access_token;
}

async function googleError(res: Response): Promise<SyncError> {
  const body = (await res.json().catch(() => ({}))) as { error?: { details?: { reason?: string }[] } };
  const reasons = (body.error?.details ?? []).map((d) => d.reason);
  if (reasons.includes('ACCOUNT_NOT_LINKED')) return new SyncError('not_linked', SYNC_MESSAGES.not_linked);
  if (reasons.includes('MISSING_OAUTH_SCOPE')) return new SyncError('missing_scope', SYNC_MESSAGES.missing_scope);
  return new SyncError('google', SYNC_MESSAGES.google);
}

let wait = 900;
/** For tests only. */
export const setRetryWait = (ms: number) => (wait = ms);

/** Calls the Google Health API, refreshing the access token once on 401. */
async function call<T>(fetchFn: typeof fetch, now: number, url: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tokenValue = await accessToken(fetchFn, now);
    let res: Response;
    try {
      res = await fetchFn(url, {
        ...init,
        headers: { Authorization: `Bearer ${tokenValue}`, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      });
    } catch {
      throw new SyncError('network', SYNC_MESSAGES.network);
    }
    if (res.status === 401 && attempt === 0) {
      clearTokenCache();
      continue;
    }
    // Too many calls or a short hiccup at Google: wait a moment and ask once more.
    if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt === 0) {
      await new Promise((done) => setTimeout(done, wait + Math.random() * wait));
      continue;
    }
    if (!res.ok) throw await googleError(res);
    return (await res.json()) as T;
  }
  throw new SyncError('google', SYNC_MESSAGES.google);
}

async function dailyRollUp(fetchFn: typeof fetch, now: number, type: string, start: string, endExclusive: string): Promise<RollupResponse> {
  const points: NonNullable<RollupResponse['rollupDataPoints']> = [];
  let pageToken: string | undefined;
  do {
    const r = await call<RollupResponse>(fetchFn, now, `${API}/${type}/dataPoints:dailyRollUp`, {
      method: 'POST',
      body: JSON.stringify({ range: civilRange(start, endExclusive), windowSizeDays: 1, ...(pageToken ? { pageToken } : {}) }),
    });
    points.push(...(r.rollupDataPoints ?? []));
    pageToken = r.nextPageToken || undefined;
  } while (pageToken);
  return { rollupDataPoints: points };
}

/** Totals for parts of a day, for the curves of steps and pulse. */
function rollUp(fetchFn: typeof fetch, now: number, type: string, from: Date, to: Date, windowSeconds: number): Promise<RollupResponse> {
  return call<RollupResponse>(fetchFn, now, `${API}/${type}/dataPoints:rollUp`, {
    method: 'POST',
    body: JSON.stringify({ range: { startTime: from.toISOString(), endTime: to.toISOString() }, windowSize: `${windowSeconds}s` }),
  });
}

async function listAll<T>(fetchFn: typeof fetch, now: number, path: string, filter: string, pageSize: number): Promise<ListResponse<T>> {
  const points: T[] = [];
  let pageToken: string | undefined;
  do {
    const q = new URLSearchParams({ filter, pageSize: String(pageSize) });
    if (pageToken) q.set('pageToken', pageToken);
    const r = await call<ListResponse<T>>(fetchFn, now, `${API}/${path}?${q.toString()}`);
    points.push(...(r.dataPoints ?? []));
    pageToken = r.nextPageToken || undefined;
  } while (pageToken);
  return { dataPoints: points };
}

export interface BandReport {
  /** Values by Riyadh date. */
  days: Record<string, BandDay>;
  /** How each measurement did. */
  report: Omit<SyncRecord, 'okAt'>[];
}

/** Problems that stop everything, not just one measurement. */
const FATAL: SyncErrorKind[] = ['not_connected', 'reconnect', 'not_configured', 'not_linked'];

/** Reads every measurement for the last `days` days (including today). One that fails does not stop the others. */
export async function fetchBand(days = 14, deps: SyncDeps = {}): Promise<BandReport> {
  const fetchFn = deps.fetchFn ?? fetch.bind(globalThis);
  const nowDate = deps.now ?? new Date();
  const now = nowDate.getTime();
  const today = todayRiyadh(nowDate);
  const start = addDays(today, -(days - 1));
  const endExclusive = addDays(today, 1);

  await accessToken(fetchFn, now);
  const granted = cached?.scopes ?? [];
  const allowed = (m: Metric) => granted.length === 0 || granted.includes(SCOPE_URL[m.scope]);

  const out: Record<string, BandDay> = {};
  const errors: SyncErrorKind[] = [];
  const report: BandReport['report'] = [];
  const read = async (m: Metric) => {
    const note = (state: SyncRecord['state'], latest?: string) => report.push({ id: m.id, state, checkedAt: nowDate.toISOString(), ...(latest && { latest }) });
    if (!allowed(m)) return void note('no_permission');
    try {
      const raw = m.via === 'daily'
        ? await dailyRollUp(fetchFn, now, m.type, start, endExclusive)
        : await listAll(fetchFn, now, `${m.type}/dataPoints${m.via === 'reconcile' ? ':reconcile' : ''}`, `${m.filter} >= "${start}" AND ${m.filter} < "${endExclusive}"`, m.pageSize ?? 100);
      const found = Object.fromEntries(Object.entries(m.read(raw as never)).filter(([d]) => d >= start && d <= today));
      merge(out, found);
      const latest = Object.keys(found).sort().at(-1);
      note(latest ? 'ok' : 'empty', latest);
    } catch (e) {
      const kind = e instanceof SyncError ? e.kind : 'google';
      if (FATAL.includes(kind)) throw e;
      errors.push(kind);
      note(kind === 'missing_scope' ? 'no_permission' : 'error');
    }
  };

  // Four at a time keeps well under Google's limit of 5 calls a second.
  const queue = [...METRICS];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let m = queue.shift(); m; m = queue.shift()) await read(m);
  }));
  if (errors.length && report.every((r) => r.state === 'error')) throw new SyncError(errors[0], SYNC_MESSAGES[errors[0]]);

  const ok = (id: string) => report.some((r) => r.id === id && r.state === 'ok');
  await Promise.all([addDays(today, -1), today].map(async (date) => {
    const band: BandDay['band'] = {};
    const dayStart = new Date(`${date}T00:00:00+03:00`);
    const dayEnd = new Date(Math.min(dayStart.getTime() + 86_400_000, now));
    if (dayEnd <= dayStart) return;
    // The curve through the day is an extra: if it fails, the daily numbers still stand.
    if (ok('steps')) await rollUp(fetchFn, now, 'steps', dayStart, dayEnd, 3600).then((r) => (band.stepsByHour = mapStepsByHour(r, dayStart)), () => undefined);
    if (ok('heart')) await rollUp(fetchFn, now, 'heart-rate', dayStart, dayEnd, 1800).then((r) => (band.heartByHalfHour = mapHeartByHalfHour(r, dayStart)), () => undefined);
    if (Object.keys(band).length) merge(out, { [date]: { band } });
  }));
  return { days: out, report };
}

export function connectFitbit(): void {
  window.location.href = '/api/auth/start';
}

export async function pairWithCode(code: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const res = await fetchFn('/api/pair', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (res.status === 503) throw new SyncError('not_configured', SYNC_MESSAGES.not_configured);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error === 'expired_code' ? 'That pairing code has expired. Connect again to get a new one.' : 'That pairing code is not valid.');
  }
  clearTokenCache();
}

export async function disconnectFitbit(fetchFn: typeof fetch = fetch): Promise<void> {
  await fetchFn('/api/disconnect', { method: 'POST', credentials: 'same-origin' });
  clearTokenCache();
}
