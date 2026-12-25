import { useEffect, useRef, useState } from 'react';
import { useApp } from '../state';
import { connect, hideBody } from './control';

/** The fixed layer with the living body. The page scrolls over it, and it rests while it is covered. */
export function BodyBackdrop() {
  const { tab, live } = useApp();
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    let stage: import('./stage').BodyStage | null = null;
    let id = 0;
    let losses = 0;
    let waiting = false;
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const theme = () => stage?.theme(dark.matches);
    const start = async () => {
      try {
        const { BodyStage } = await import('./stage');
        if (!alive || !host.current) return;
        const mine = new BodyStage('/3d/data');
        const made = Date.now();
        stage = mine;
        stage.onReady = () => alive && setReady(true);
        stage.onLost = () => {
          if (stage !== mine) return;
          mine.dispose();
          stage = null;
          connect(null);
          setReady(false);
          // A locked phone can take the graphics away, so the body comes back when the page is seen again.
          // If it keeps failing there is no 3D on this phone: every number is still there as text.
          losses = Date.now() - made > 60_000 ? 1 : losses + 1;
          if (losses > 3) return;
          if (document.hidden) waiting = true;
          else id = window.setTimeout(() => void start(), 500);
        };
        theme();
        stage.attach(host.current);
        connect(stage);
      } catch {
        connect(null);
      }
    };
    // Let the first numbers paint before the 3D code starts.
    id = window.setTimeout(() => void start(), 60);
    const seen = () => {
      if (document.hidden || !waiting) return;
      waiting = false;
      void start();
    };
    document.addEventListener('visibilitychange', seen);
    dark.addEventListener('change', theme);
    return () => {
      alive = false;
      window.clearTimeout(id);
      document.removeEventListener('visibilitychange', seen);
      dark.removeEventListener('change', theme);
      connect(null);
      stage?.dispose();
    };
  }, []);

  // On a phone the training plan needs the whole screen. On a wide screen the body keeps its own column.
  const page = tab === 'train';
  useEffect(() => {
    const wide = matchMedia('(min-width: 960px)');
    const check = () => {
      const share = Math.min(1, window.scrollY / (window.innerHeight * 0.55));
      const covered = !wide.matches && (page || window.scrollY > window.innerHeight * 0.82);
      hideBody(live || covered || document.hidden);
      document.documentElement.style.setProperty('--away', wide.matches ? '0' : share.toFixed(3));
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    document.addEventListener('visibilitychange', check);
    wide.addEventListener('change', check);
    return () => {
      window.removeEventListener('scroll', check);
      document.removeEventListener('visibilitychange', check);
      wide.removeEventListener('change', check);
    };
  }, [page, live]);

  return <div ref={host} className={`backdrop${ready ? ' ready' : ''}${page ? ' page-behind' : ''}`} aria-hidden="true" />;
}
