import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { calm } from './components/ui';
import { db } from './db/db';
import { applyBandData, getSettings, saveSettings, saveSyncReport } from './db/queries';
import { todayRiyadh } from './logic/dates';
import { DEFAULT_SETTINGS, PLAN_VERSION } from './plan/defaults';
import { SESSIONS } from './plan/program';
import type { SessionId, Settings } from './plan/types';
import { fetchBand, SyncError, type SyncErrorKind } from './sync/client';
import { translate, type Key, type Lang } from './i18n/strings';

export const TABS = ['today', 'train', 'body', 'fuel', 'vitals'] as const;
export type Tab = (typeof TABS)[number];
export type Panel = 'settings' | 'fitbit' | 'backup' | 'plan';

/** Runs a change of screen as an animated move, in browsers that can. */
export function moveTo(change: () => void, way: 'left' | 'right' | 'fade' = 'fade'): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void>; ready: Promise<void> } };
  if (!doc.startViewTransition || calm() || document.hidden) {
    change();
    return;
  }
  document.documentElement.dataset.way = way;
  const t = doc.startViewTransition(() => flushSync(change));
  // A second tap skips the first move. That is fine, so its rejections are ignored.
  t.ready.catch(() => undefined);
  t.finished.catch(() => undefined).finally(() => delete document.documentElement.dataset.way);
}

export interface SyncState {
  status: 'idle' | 'syncing' | 'ok' | 'error';
  error?: SyncErrorKind;
}

interface AppState {
  settings: Settings;
  date: string;
  setDate: (d: string) => void;
  today: string;
  tab: Tab;
  setTab: (t: Tab) => void;
  /** The full-screen live workout is open. */
  live: boolean;
  setLive: (v: boolean) => void;
  /** Sessions chosen instead of the planned ones, by date. */
  picked: Record<string, SessionId>;
  setPicked: (date: string, s: SessionId | null) => void;
  panel: Panel | null;
  openPanel: (p: Panel | null) => void;
  sync: SyncState;
  syncNow: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

export type T = (key: Key | string, vars?: Record<string, string | number>) => string;

/** Translator for the chosen language. Unknown keys are returned as they are. */
export function useT(): T {
  const { settings } = useApp();
  return (key, vars) => translate(settings.lang as Lang, key as Key, vars);
}

const PICKED = 'hashan-fit-picked';
/** The chosen sessions are kept, so a workout goes on after the phone has closed the app. */
function readPicked(): Record<string, SessionId> {
  try {
    const all = Object.entries(JSON.parse(localStorage.getItem(PICKED) ?? '{}') as Record<string, SessionId>);
    return Object.fromEntries(all.filter(([, id]) => id in SESSIONS).sort().slice(-30));
  } catch {
    return {};
  }
}

const SYNC_EVERY_MS = 15 * 60 * 1000;
const QUIET: SyncErrorKind[] = ['not_connected', 'not_configured'];

export function AppProvider({ children }: { children: ReactNode }) {
  const stored = useLiveQuery(() => db.settings.get('main'), []);
  // Memoised so the same settings object is reused until the stored record changes.
  const settings = useMemo(() => (stored && (stored.planVersion ?? 1) >= PLAN_VERSION ? { ...DEFAULT_SETTINGS, ...stored } : undefined), [stored]);
  const [today, setToday] = useState(() => todayRiyadh());
  const [date, setDateNow] = useState(today);
  const [tab, setTabNow] = useState<Tab>('today');
  const [live, setLive] = useState(false);
  const [picked, setPickedNow] = useState(readPicked);
  const [panel, openPanel] = useState<Panel | null>(null);
  const [sync, setSync] = useState<SyncState>({ status: 'idle' });
  const running = useRef(false);

  useEffect(() => {
    void getSettings();
  }, []);

  // Roll over to the new day when the app stays open past midnight.
  useEffect(() => {
    const check = () => {
      const t = todayRiyadh();
      setToday((prev) => {
        if (prev !== t) setDateNow((d) => (d === prev ? t : d));
        return t;
      });
    };
    const id = window.setInterval(check, 60_000);
    // A locked phone stops the timer, so the date is also checked when he comes back.
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  const setPicked = useCallback((day: string, session: SessionId | null) => {
    setPickedNow((all) => {
      const { [day]: _, ...rest } = all;
      const next = session ? { ...rest, [day]: session } : rest;
      try {
        localStorage.setItem(PICKED, JSON.stringify(next));
      } catch { /* private mode: it is kept until the app closes */ }
      return next;
    });
  }, []);

  const setTab = useCallback((next: Tab) => {
    if (next === tab) {
      window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
      return;
    }
    moveTo(() => {
      setTabNow(next);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }, TABS.indexOf(next) > TABS.indexOf(tab) ? 'left' : 'right');
  }, [tab]);

  const setDate = useCallback((next: string) => {
    if (next === date) return;
    moveTo(() => setDateNow(next), next > date ? 'left' : 'right');
  }, [date]);

  const syncNow = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setSync({ status: 'syncing' });
    try {
      const { days, report } = await fetchBand(14);
      await applyBandData(days);
      await saveSyncReport(report);
      await saveSettings({ lastSyncAt: new Date().toISOString() });
      setSync({ status: 'ok' });
    } catch (e) {
      const kind = e instanceof SyncError ? e.kind : 'google';
      setSync({ status: QUIET.includes(kind) ? 'idle' : 'error', error: kind });
    } finally {
      running.current = false;
    }
  }, []);

  // Sync on open (and when coming back to the app) if the last sync is old.
  const lastSyncAt = settings?.lastSyncAt;
  useEffect(() => {
    if (!settings) return;
    const params = new URLSearchParams(window.location.search);
    const justConnected = params.has('connected');
    if (justConnected) window.history.replaceState(null, '', window.location.pathname);
    const maybeSync = () => {
      const stale = !lastSyncAt || Date.now() - new Date(lastSyncAt).getTime() > SYNC_EVERY_MS;
      if (justConnected || stale) void syncNow();
    };
    maybeSync();
    const onVisible = () => document.visibilityState === 'visible' && maybeSync();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(settings), lastSyncAt, syncNow]);

  // Display options: bigger text, and the page language for screen readers and fonts.
  const large = settings?.largeText ?? false;
  const lang = settings?.lang ?? 'en';
  useEffect(() => {
    document.documentElement.classList.toggle('large', large);
    document.documentElement.lang = lang;
  }, [large, lang]);

  if (!settings) return null;

  return (
    <Ctx.Provider value={{ settings, date, setDate, today, tab, setTab, live, setLive, picked, setPicked, panel, openPanel, sync, syncNow }}>
      {children}
    </Ctx.Provider>
  );
}
