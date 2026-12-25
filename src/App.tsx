import type { ReactElement } from 'react';
import { IconBook, IconChart, IconDumbbell, IconHome } from './components/icons';
import { ToastHost } from './components/ui';
import { saveSettings } from './db/queries';
import { PlanScreen } from './screens/Plan';
import { ProgressScreen } from './screens/Progress';
import { TodayScreen } from './screens/Today';
import { Welcome } from './screens/Welcome';
import { WorkoutScreen } from './screens/Workout';
import { AppProvider, useApp, useT, type Tab } from './state';
import { BadgeCelebration } from './components/HubCards';
import { useHub } from './hub';

const TABS: { id: Tab; label: string; key: string; icon: ReactElement }[] = [
  { id: 'today', label: 'Home', key: 'tab.home', icon: <IconHome /> },
  { id: 'workout', label: 'Workout', key: 'tab.workout', icon: <IconDumbbell /> },
  { id: 'progress', label: 'Stats', key: 'tab.stats', icon: <IconChart /> },
  { id: 'plan', label: 'Plan', key: 'tab.plan', icon: <IconBook /> },
];

function Celebrations() {
  const { settings } = useApp();
  const hub = useHub();
  return <BadgeCelebration hub={hub} settings={settings} />;
}

function Shell() {
  const { tab, setTab, settings } = useApp();
  const tr = useT();
  if (!settings.welcomed) return <Welcome onStart={() => void saveSettings({ welcomed: true })} />;
  return (
    <>
      <main className="app">
        {tab === 'today' && <TodayScreen />}
        {tab === 'workout' && <WorkoutScreen />}
        {tab === 'progress' && <ProgressScreen />}
        {tab === 'plan' && <PlanScreen />}
      </main>
      <nav className="tabbar" aria-label="Main">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab${tab === t.id ? ' on' : ''}`}
              aria-label={t.label}
              title={tr(t.key)}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => {
                setTab(t.id);
                window.scrollTo({ top: 0 });
              }}
            >
              <span className="bubble">{t.icon}</span>
            </button>
          ))}
        </div>
      </nav>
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
