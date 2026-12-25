/** The Friday weigh-in: weight, measurements and, while taking Lipo 6, blood pressure. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../db/db';
import { updateDay } from '../db/queries';
import { useDay } from '../day';
import { useApp, useT } from '../state';
import { NumInput, Sheet, showToast } from './ui';

export function WeighInSheet({ date: first, onClose }: { date: string; onClose: () => void }) {
  const t = useT();
  const { today } = useApp();
  const [date, setDate] = useState(first > today ? today : first);
  return (
    <Sheet title={t('Weigh-in')} onClose={onClose}>
      <p className="muted">{t('Friday morning, after the toilet and before food or water.')}</p>
      <label className="field">{t('Date')}<input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      <Form key={date} date={date} onDone={onClose} />
    </Sheet>
  );
}

function Form({ date, onDone }: { date: string; onDone: () => void }) {
  const t = useT();
  const { ctx, day } = useDay(date);
  const old = useLiveQuery(() => db.weighIns.get(date), [date]);
  const [v, setV] = useState<{ kg?: number; waistCm?: number; chestCm?: number; armCm?: number; sys?: number; dia?: number; rhr?: number }>({});
  const now = { ...old, sys: day.bp?.sys, dia: day.bp?.dia, rhr: day.restingHr?.source === 'manual' ? day.restingHr.value : undefined, ...v };
  const field = (k: keyof typeof v, label: string, step: string, min?: number) => (
    <label className="field">{t(label)}<NumInput ariaLabel={t(label)} value={now[k]} onChange={(n) => setV((x) => ({ ...x, [k]: n }))} step={step} min={min} /></label>
  );
  const high = now.sys !== undefined && now.dia !== undefined && (now.sys >= 140 || now.dia >= 90);
  return (
    <>
      <div className="two">
        {field('kg', 'Weight (kg)', '0.1', 30)}
        {field('waistCm', 'Waist (cm)', '0.5', 40)}
        {field('chestCm', 'Chest (cm)', '0.5', 50)}
        {field('armCm', 'Arm (cm)', '0.5', 20)}
      </div>
      {ctx.lipoActive && (
        <>
          <p className="small muted">{t('Blood pressure check while you take Lipo 6:')}</p>
          <div className="three">
            {field('sys', 'Upper number', '1')}
            {field('dia', 'Lower number', '1')}
            {field('rhr', 'Resting pulse', '1')}
          </div>
          {high && <p className="note bad">{t('This reading is high. Stop Lipo 6 and check with a doctor or pharmacist.')}</p>}
        </>
      )}
      <button className="btn wide" disabled={now.kg === undefined} onClick={async () => {
        await db.weighIns.put({ date, kg: Math.round(now.kg! * 10) / 10, waistCm: now.waistCm, chestCm: now.chestCm, armCm: now.armCm });
        const { sys, dia, rhr } = now;
        if ((sys !== undefined && dia !== undefined) || v.rhr !== undefined) {
          await updateDay(date, (d) => ({
            ...d,
            bp: sys !== undefined && dia !== undefined ? { sys, dia } : d.bp,
            restingHr: v.rhr !== undefined && rhr !== undefined ? { value: rhr, source: 'manual' } : d.restingHr,
          }));
        }
        showToast(t('Weigh-in saved'));
        onDone();
      }}>{t('Save weigh-in')}</button>
    </>
  );
}
