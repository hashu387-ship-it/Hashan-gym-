/** Settings, the Fitbit connection, backup, calendar, targets and the full plan document, in one panel. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import planDoc from '../../docs/health-plan.md?raw';
import planDocTa from '../../docs/health-plan.ta.md?raw';
import setupDoc from '../../docs/google-health-setup.md?raw';
import { Markdown, splitSections } from '../components/Markdown';
import { fmt, NumInput, Segmented, Sheet, showToast, Switch, timeAgo } from '../components/ui';
import { backupCounts, backupFileName, exportBackup, importBackup, validateBackup } from '../db/backup';
import { saveSettings } from '../db/queries';
import { useSyncViews } from '../day';
import { dayContext } from '../logic/context';
import { isValidDate } from '../logic/dates';
import type { Settings } from '../plan/types';
import { useApp, useT, type Panel } from '../state';
import { useVoice } from '../voice';
import { connectFitbit, disconnectFitbit, pairWithCode, SYNC_MESSAGES } from '../sync/client';

const TITLES: Record<Panel, string> = { settings: 'Settings', fitbit: 'Fitbit', backup: 'Backup', plan: 'The full plan' };

export function SettingsPanel() {
  const { panel, openPanel } = useApp();
  const t = useT();
  if (!panel) return null;
  return (
    <Sheet key={panel} title={t(TITLES[panel])} onClose={() => openPanel(null)} full>
      {panel === 'settings' && <Everything onOpen={openPanel} />}
      {panel === 'fitbit' && <Fitbit guide />}
      {panel === 'backup' && <Backup />}
      {panel === 'plan' && <PlanDocument />}
    </Sheet>
  );
}

function Everything({ onOpen }: { onOpen: (p: Panel) => void }) {
  const { settings, today } = useApp();
  const t = useT();
  const ctx = dayContext(today, settings);
  return (
    <>
      <p className="muted">{t(ctx.label)}. {t('{kcal} kcal and {protein} g protein a day.', { kcal: fmt(ctx.kcalTarget), protein: ctx.proteinTarget })}</p>
      <button className="btn soft wide" onClick={() => onOpen('plan')}>{t('Read the full plan')}</button>
      <Display settings={settings} />
      <Fitbit />
      <Backup />
      <Calendar />
      <Targets settings={settings} />
      <p className="small muted">
        {t('3D exercises')}: talktofit-3d-exercises, Mustafa Cihat Aykaş (<a href="/3d/LICENSE.txt">MIT License</a>). {t('Gym machines')}: gym3d, devteamdrew (<a href="/3d/data/equipment/gym3d-LICENSE.txt">MIT License</a>). {t('Typeface')}: Archivo (SIL Open Font License). {t('This plan is general fitness guidance, not medical advice.')}
      </p>
    </>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel-block" aria-label={title}><h3>{title}</h3>{children}</section>;
}

function Display({ settings }: { settings: Settings }) {
  const t = useT();
  const voice = useVoice();
  return (
    <Block title={t('settings.display')}>
      <div className="setting"><span>{t('settings.language')}</span>
        <Segmented<Settings['lang']> label={t('settings.language')} value={settings.lang} onChange={(lang) => void saveSettings({ lang })} options={[['en', 'English'], ['ta', 'தமிழ்']]} /></div>
      <div className="setting"><span>{t('settings.bigText')}</span><Switch on={settings.largeText} label={t('settings.bigText')} onChange={(v) => void saveSettings({ largeText: v })} /></div>
      <div className="setting"><span>{t('settings.voice')}</span><Switch on={settings.voiceCoach} label={t('settings.voice')} onChange={voice.toggle} /></div>
      <p className="small muted">{t('Light or dark follows your phone. Animations calm down when Reduce Motion is on in the iPhone settings.')}</p>
    </Block>
  );
}

function Fitbit({ guide = false }: { guide?: boolean }) {
  const { settings, sync, syncNow } = useApp();
  const t = useT();
  const [pairing, setPairing] = useState(false);
  const [code, setCode] = useState('');
  const { connected } = useSyncViews()('steps');
  const status = sync.status === 'syncing' ? t('Reading your band data...') : sync.error ? t(SYNC_MESSAGES[sync.error]) : connected && settings.lastSyncAt ? t('Connected. Last update {time}.', { time: t(timeAgo(settings.lastSyncAt)) }) : t(SYNC_MESSAGES.not_connected);
  return (
    <Block title="Fitbit Air">
      <p>{status}</p>
      <div className="row">
        <button className={connected ? 'btn soft' : 'btn'} onClick={connectFitbit}>{connected ? t('Reconnect') : t('Connect Fitbit')}</button>
        <button className={connected ? 'btn' : 'btn soft'} disabled={sync.status === 'syncing'} onClick={() => void syncNow()}>{t('Sync now')}</button>
        <button className="btn soft" aria-expanded={pairing} onClick={() => setPairing(!pairing)}>{t('Paste pairing code')}</button>
        {connected && (
          <button className="btn danger" onClick={async () => {
            await disconnectFitbit();
            await saveSettings({ lastSyncAt: undefined });
            showToast(t('Fitbit disconnected'));
          }}>{t('Disconnect')}</button>
        )}
      </div>
      {pairing && (
        <div className="form">
          <p className="small muted">{t('Use this if Google sign-in finished in Safari. Copy the code from that page and paste it here. It works for 15 minutes.')}</p>
          <textarea aria-label={t('Pairing code')} value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('Paste the code')} />
          <button className="btn wide" disabled={!code.trim()} onClick={async () => {
            try {
              await pairWithCode(code.trim());
              setPairing(false);
              setCode('');
              showToast(t('Fitbit connected'));
              void syncNow();
            } catch (e) {
              showToast((e as Error).message);
            }
          }}>{t('Connect')}</button>
        </div>
      )}
      <details open={guide && !connected}>
        <summary>{t('Setup guide, about 20 minutes, once')}</summary>
        <Markdown source={setupDoc} />
      </details>
    </Block>
  );
}

function Backup() {
  const { settings } = useApp();
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: unknown; days: number; weighIns: number; workouts: number } | null>(null);

  const save = async () => {
    const data = await exportBackup();
    const out = new File([JSON.stringify(data)], backupFileName(), { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [out] })) {
        await navigator.share({ files: [out], title: 'Hashan Fit backup' });
      } else {
        const url = URL.createObjectURL(out);
        const a = document.createElement('a');
        a.href = url;
        a.download = out.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      await saveSettings({ lastBackupAt: new Date().toISOString() });
      showToast(t('Backup saved'));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') showToast(t('Backup failed. Try again.'));
    }
  };

  return (
    <Block title={t('Backup')}>
      <p className="muted">{t('Your data lives only on this phone. Save a backup to iCloud Drive every week.')} {settings.lastBackupAt ? t('Last backup {time}.', { time: t(timeAgo(settings.lastBackupAt)) }) : t('No backup yet.')}</p>
      <div className="row">
        <button className="btn" onClick={() => void save()}>{t('Save backup')}</button>
        <button className="btn soft" onClick={() => file.current?.click()}>{t('Restore backup')}</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const data = JSON.parse(await f.text());
            setPending({ data, ...backupCounts(validateBackup(data)) });
          } catch (err) {
            showToast(err instanceof SyntaxError ? t('This file is not a Hashan Fit backup.') : (err as Error).message);
          }
        }} />
      </div>
      {pending && (
        <div className="note" role="alertdialog" aria-label={t('Restore this backup?')}>
          <p><b>{t('Restore this backup?')}</b> {t('It has {d} days, {w} weigh-ins and {k} workouts. Restoring replaces everything in the app now.', { d: pending.days, w: pending.weighIns, k: pending.workouts })}</p>
          <div className="row">
            <button className="btn" onClick={async () => {
              await importBackup(pending.data);
              setPending(null);
              showToast(t('Backup restored'));
            }}>{t('Restore')}</button>
            <button className="btn soft" onClick={() => setPending(null)}>{t('Cancel')}</button>
          </div>
        </div>
      )}
    </Block>
  );
}

function Calendar() {
  const t = useT();
  return (
    <Block title={t('Calendar reminders')}>
      <p className="muted">{t('Adds repeating events with alerts to your iPhone Calendar: wake, meals, Lipo 6, gym, wind down, sleep and the Friday weigh-in. Tap a link and choose Add All.')}</p>
      <div className="row">
        <a className="btn soft" href="/work-days.ics">{t('Work-day schedule')}</a>
        <a className="btn soft" href="/ramadan.ics">{t('Ramadan schedule')}</a>
      </div>
    </Block>
  );
}

function Targets({ settings }: { settings: Settings }) {
  const t = useT();
  const [draft, setDraft] = useState(settings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const datesOk = [draft.lipoEndDate, draft.ramadanStart, draft.ramadanEnd].every(isValidDate) && draft.ramadanStart <= draft.ramadanEnd;
  const breakfast = (i: number, k: 'qty' | 'kcal' | 'protein', v: number | undefined) => set('defaultBreakfast', draft.defaultBreakfast.map((x, j) => (j === i ? { ...x, [k]: v ?? 0 } : x)));
  const num = (k: 'kcalTarget' | 'proteinTarget' | 'stepsBonus' | 'startWeightKg' | 'goalWeightKg', label: string, step: string, min?: number) => (
    <label className="field">{t(label)}<NumInput ariaLabel={t(label)} value={draft[k]} step={step} min={min} onChange={(v) => (v !== undefined || k === 'stepsBonus') && set(k, v ?? 0)} /></label>
  );
  return (
    <Block title={t('Targets and dates')}>
      <div className="two">
        {num('kcalTarget', 'Calories (kcal)', '10', 1600)}
        {num('proteinTarget', 'Protein (g)', '5')}
        {num('stepsBonus', 'Extra steps', '500')}
        {num('startWeightKg', 'Start weight (kg)', '0.1')}
        {num('goalWeightKg', 'Goal weight (kg)', '0.5', 50)}
      </div>
      <h4>Lipo 6</h4>
      <div className="setting"><span>{t('Show the reminder')}</span><Switch on={draft.lipoEnabled} label={t('Show the reminder')} onChange={(v) => set('lipoEnabled', v)} /></div>
      <label className="field">{t('Last day')}<input type="date" value={draft.lipoEndDate} onChange={(e) => set('lipoEndDate', e.target.value)} /></label>
      <h4>{t('Ramadan, move it if the moon sighting changes')}</h4>
      <div className="two">
        <label className="field">{t('First day')}<input type="date" value={draft.ramadanStart} onChange={(e) => set('ramadanStart', e.target.value)} /></label>
        <label className="field">{t('Last day')}<input type="date" value={draft.ramadanEnd} onChange={(e) => set('ramadanEnd', e.target.value)} /></label>
      </div>
      <h4>{t('Usual breakfast')}</h4>
      {draft.defaultBreakfast.map((b, i) => (
        <fieldset key={i} className="three"><legend>{b.name}</legend>
          <label className="field">{t('Amount')}<NumInput ariaLabel={`${b.name}, ${t('Amount')}`} value={b.qty} step="0.5" min={0} onChange={(v) => breakfast(i, 'qty', v)} /></label>
          <label className="field">{t('kcal each')}<NumInput ariaLabel={`${b.name}, ${t('kcal each')}`} value={b.kcal} step="5" min={0} onChange={(v) => breakfast(i, 'kcal', v)} /></label>
          <label className="field">{t('Protein (g)')}<NumInput ariaLabel={`${b.name}, ${t('Protein (g)')}`} value={b.protein} step="0.5" min={0} onChange={(v) => breakfast(i, 'protein', v)} /></label>
        </fieldset>
      ))}
      {!datesOk && <p className="note bad">{t('Check the dates. The first day of Ramadan must be before the last day.')}</p>}
      <button className="btn wide" disabled={!datesOk} onClick={async () => {
        // Save only this block's fields, so choices made elsewhere are never overwritten.
        await saveSettings({
          kcalTarget: Math.max(1600, draft.kcalTarget),
          proteinTarget: draft.proteinTarget,
          stepsBonus: draft.stepsBonus,
          startWeightKg: draft.startWeightKg,
          goalWeightKg: Math.min(draft.goalWeightKg, draft.startWeightKg - 1),
          lipoEnabled: draft.lipoEnabled,
          lipoEndDate: draft.lipoEndDate,
          ramadanStart: draft.ramadanStart,
          ramadanEnd: draft.ramadanEnd,
          defaultBreakfast: draft.defaultBreakfast,
        });
        showToast(t('Settings saved'));
      }}>{t('Save settings')}</button>
    </Block>
  );
}

function PlanDocument() {
  const { settings } = useApp();
  const first = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (first.current) first.current.open = true;
  }, []);
  return (
    <div className="document">
      {splitSections(settings.lang === 'ta' ? planDocTa : planDoc).filter(([title]) => title).map(([title, body], i) => (
        <details key={title} ref={i === 0 ? first : undefined}><summary>{title.replace(/^\d+\.\s*/, '')}</summary><Markdown source={body} /></details>
      ))}
    </div>
  );
}
