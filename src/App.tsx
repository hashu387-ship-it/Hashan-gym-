import { useEffect, useRef, type CSSProperties, type ReactElement } from 'react';
import { BodyBackdrop } from './body/Backdrop';
import { IconBody, IconDay, IconDumbbell, IconFood, IconPulse } from './components/icons';
import { Celebration } from './components/Motivation';
import { ToastHost } from './components/ui';
import { saveSettings } from './db/queries';
import { useHub } from './hub';
import { BodyScreen } from './screens/Body';
import { FuelScreen } from './screens/Fuel';
import { LiveWorkout } from './screens/Live';
import { SettingsPanel } from './screens/Settings';
import { TodayScreen } from './screens/Today';
import { TrainScreen } from './screens/Train';
import { VitalsScreen } from './screens/Vitals';
import { Welcome } from './screens/Welcome';
import { AppProvider, moveTo, TABS, useApp, useT, type Tab } from './state';

const NAV: Record<Tab, { label: string; icon: ReactElement; screen: () => ReactElement }> = {
  today: { label: 'Today', icon: <IconDay />, screen: TodayScreen },
  train: { label: 'Train', icon: <IconDumbbell />, screen: TrainScreen },
  body: { label: 'Body', icon: <IconBody />, screen: BodyScreen },
  fuel: { label: 'Fuel', icon: <IconFood />, screen: FuelScreen },
  vitals: { label: 'Vitals', icon: <IconPulse />, screen: VitalsScreen },
};

function Celebrations() {
  return <Celebration hub={useHub()} />;
}

function Shell() {
  const { tab, setTab, settings, live } = useApp();
  const t = useT();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  // After a change of screen, the keyboard and screen readers start at its heading.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    main.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }, [tab]);

  if (!settings.welcomed) {
    return (
      <>
        <BodyBackdrop />
        <Welcome onStart={() => moveTo(() => void saveSettings({ welcomed: true }))} />
      </>
    );
  }
  const Screen = NAV[tab].screen;
  return (
    <>
      <BodyBackdrop />
      <main ref={main} className="page" data-tab={tab}><Screen /></main>
      <nav className="nav" aria-label={t('Main')} style={{ '--i': TABS.indexOf(tab) } as CSSProperties}>
        <i className="nav-glow" aria-hidden="true" />
        {TABS.map((id) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{NAV[id].icon}<span>{t(NAV[id].label)}</span></button>
        ))}
      </nav>
      {live && <LiveWorkout />}
      <SettingsPanel />
      <ToastHost />
      <Celebrations />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
