/** Food and water. The figure fills with what he drinks, and every meal can be logged and undone here. */
import { useState } from 'react';
import { Callouts } from '../body/Callouts';
import { useBody } from '../body/control';
import { FoodPicker } from '../components/FoodPicker';
import { IconDrop, IconFlame, IconFood, IconMinus, IconPill, IconPlus } from '../components/icons';
import { energyOf, EnergyBlock, HungrySheet } from '../components/Motivation';
import { DayPick, Top } from '../components/Top';
import { cx, Figure, fmt, Meter, showToast } from '../components/ui';
import { Bars } from '../components/viz';
import type { DayLog } from '../db/db';
import { newId, useDay, useDays } from '../day';
import { useHub } from '../hub';
import { dayTotals } from '../logic/checks';
import { LIPO_CUTOFF_HOUR } from '../logic/context';
import { dayMonth, riyadhHour } from '../logic/dates';
import { clockOf } from '../logic/schedule';
import { SLOT_LABEL } from '../plan/foods';
import type { MealSlot } from '../plan/types';
import { useApp, useT } from '../state';

const GLASS = 250;

export function FuelScreen() {
  const { settings, date, today } = useApp();
  const t = useT();
  const { ctx, day, change } = useDay(date);
  const hub = useHub();
  const { dates, logs } = useDays(date, 14);
  const [picker, setPicker] = useState<MealSlot | null>(null);
  const [hungry, setHungry] = useState(false);
  const total = dayTotals(day.meals);
  const water = day.waterMl / ctx.waterTargetMl;
  const left = ctx.kcalTarget - total.kcal;
  const e = energyOf(ctx, day, hub.trained.has(date), hub.forecast.latestKg, settings);
  useBody({ water: Math.min(1, water), ring: water, cool: true, warmth: 0.12 }, { fill: 0.52, middle: 0.457, turn: 8 });

  const drink = (ml: number) => change((d) => ({ ...d, waterMl: Math.max(0, d.waterMl + ml) }));
  const names = dates.map((d) => String(Number(d.slice(8))));
  const full = dates.map(dayMonth);
  const eaten = (pick: (x: { kcal: number; protein: number }) => number) => logs.map((d) => (d?.meals.length ? pick(dayTotals(d.meals)) : null));
  const usual = dayTotals(settings.defaultBreakfast.map((b) => ({ ...b, id: '', slot: 'breakfast' as const })));
  const late = date === today && riyadhHour() >= LIPO_CUTOFF_HOUR;

  return (
    <>
      <header className="hero">
        <Top><DayPick /></Top>
        <h1 tabIndex={-1}>{t('Fuel')}</h1>
        <p className="hero-line">{!day.meals.length ? t('Nothing logged yet. Your target is {n} kcal.', { n: fmt(ctx.kcalTarget) }) : left >= 0 ? t('{n} kcal left today.', { n: fmt(left) }) : t('{n} kcal over your target.', { n: fmt(-left) })}</p>
      </header>
      <Callouts
        items={[
          { id: 'eaten', spot: 'stomach', side: 'left', row: 'a', icon: <IconFood />, body: <><Figure value={total.kcal} share={total.kcal / ctx.kcalTarget} /><small>{t('of {n} kcal eaten', { n: fmt(ctx.kcalTarget) })}</small></>, onClick: () => document.getElementById('meals')?.scrollIntoView({ behavior: 'smooth' }) },
          { id: 'protein', spot: 'handL', side: 'right', row: 'a', icon: <IconFlame />, body: <><Figure value={total.protein} share={total.protein / ctx.proteinTarget} /><small>{t('of {n} g protein', { n: ctx.proteinTarget })}</small></>, onClick: () => document.getElementById('meals')?.scrollIntoView({ behavior: 'smooth' }) },
        ]}
        base={
          <div className="callout base pour">
            <button className="icon-btn" aria-label={t('Undo a glass')} disabled={day.waterMl <= 0} onClick={() => void drink(-GLASS)}><IconMinus /></button>
            <span><Figure value={day.waterMl / 1000} digits={2} share={water} /> <small>{t('of {n} L water', { n: ctx.waterTargetMl / 1000 })}</small></span>
            <button className="icon-btn go cool" aria-label={t('+250 ml glass')} onClick={() => void drink(GLASS)}><IconPlus /></button>
          </div>
        }
      />

      <div className="flow">
        <section aria-label={t('Water')}>
          <div className="spread"><h2>{t('Water')}</h2><span className="muted">{t('{a} of {b} glasses', { a: day.waterMl / GLASS, b: ctx.waterTargetMl / GLASS })}</span></div>
          <div className="glasses" aria-hidden="true">{Array.from({ length: Math.max(ctx.waterTargetMl, day.waterMl) / GLASS }, (_, i) => <i key={i} className={cx(i < day.waterMl / GLASS && 'on')} />)}</div>
          <div className="row">
            <button className="btn cool" onClick={() => void drink(GLASS)}><IconDrop />{t('+250 ml glass')}</button>
            <button className="btn soft" onClick={() => void drink(500)}>{t('+500 ml bottle')}</button>
            <button className="btn soft" disabled={day.waterMl <= 0} onClick={() => void drink(-GLASS)}>{t('Undo a glass')}</button>
          </div>
          <p className="small muted">{day.band?.waterMl !== undefined ? t('Google Health has {n} L for this day. It is not added here, so nothing is counted twice.', { n: fmt(day.band.waterMl / 1000, 2) }) : t('Only the water you tap here counts.')}</p>
        </section>

        <section id="meals" aria-label={t('Meals')}>
          <div className="spread"><h2>{t('Meals')}</h2><button className="btn soft" onClick={() => setHungry(true)}>{t('hungry.button')}</button></div>
          <div className="tube"><div className="spread"><span>{t('Calories')}</span><span>{fmt(total.kcal)} / {fmt(ctx.kcalTarget)} kcal</span></div><Meter value={total.kcal} max={ctx.kcalTarget} label={t('Calories')} over /></div>
          <div className="tube"><div className="spread"><span>{t('Protein')}</span><span>{fmt(total.protein)} / {ctx.proteinTarget} g</span></div><Meter value={total.protein} max={ctx.proteinTarget} label={t('Protein')} /></div>
          {day.band?.food && <p className="small muted">{t('Google Health has {n} kcal of food for this day. It is not added here, so nothing is counted twice.', { n: fmt(day.band.food.kcal) })}</p>}
          {ctx.mealSlots.map((slot) => {
            const items = day.meals.filter((m) => m.slot === slot);
            const sum = dayTotals(items);
            return (
              <article className="meal" key={slot}>
                <div className="spread"><h3>{t(SLOT_LABEL[slot])}</h3><span className="muted">{items.length ? `${fmt(sum.kcal)} kcal, ${fmt(sum.protein)} g ${t('protein')}` : t('Nothing yet')}</span></div>
                {items.length > 0 && (
                  <ul className="rows">
                    {items.map((m) => (
                      <li key={m.id}><div><b>{m.name}</b><small>{m.qty !== 1 ? `x${m.qty}, ` : ''}{fmt(m.kcal * m.qty)} kcal, {fmt(m.protein * m.qty)} g</small></div>
                        <button className="btn soft" aria-label={`${t('Remove')} ${m.name}`} onClick={() => void change((d) => ({ ...d, meals: d.meals.filter((x) => x.id !== m.id) }))}>{t('Remove')}</button></li>
                    ))}
                  </ul>
                )}
                <div className="row">
                  {slot === 'breakfast' && !items.length && (
                    <button className="btn" onClick={() => void change((d) => ({ ...d, meals: [...d.meals, ...settings.defaultBreakfast.map((b) => ({ ...b, id: newId(), slot }))] }))}>{t('Add usual breakfast, {kcal} kcal', { kcal: usual.kcal })}</button>
                  )}
                  <button className="btn soft" aria-label={`${t('Add food')}: ${t(SLOT_LABEL[slot])}`} onClick={() => setPicker(slot)}>{t('Add food')}</button>
                </div>
              </article>
            );
          })}
        </section>

        {ctx.lipoActive && (
          <section aria-label="Lipo 6">
            <h2><IconPill /> Lipo 6</h2>
            <p>{day.lipoTakenAt ? t('Taken at {time}.', { time: clockOf(day.lipoTakenAt) }) : late ? t('Skip today. It is after 10 AM, so it would hurt your sleep.') : t('Before 10 AM, between meals. No tea or coffee after 12.')}</p>
            {day.lipoTakenAt
              ? <button className="btn soft" onClick={() => void change((d) => ({ ...d, lipoTakenAt: undefined }))}>{t('Undo')}</button>
              : !late && <button className="btn soft" onClick={() => void change((d) => ({ ...d, lipoTakenAt: new Date().toISOString() }))}>{t('Taken')}</button>}
          </section>
        )}

        <EnergyBlock ctx={ctx} e={e} />
        <Weeks title="Calories eaten" unit="kcal" values={eaten((x) => x.kcal)} target={ctx.kcalTarget} names={names} full={full} />
        <Weeks title="Protein" unit="g" values={eaten((x) => x.protein)} target={ctx.proteinTarget} names={names} full={full} />
        <Weeks title="Water" unit="L" digits={2} cool values={logs.map((d: DayLog | undefined) => (d?.waterMl ? d.waterMl / 1000 : null))} target={ctx.waterTargetMl / 1000} names={names} full={full} />
      </div>

      {hungry && <HungrySheet onClose={() => setHungry(false)} />}
      {picker && (
        <FoodPicker slot={picker} settings={settings} onClose={() => setPicker(null)} onAdd={async (item) => {
          await change((d) => ({ ...d, meals: [...d.meals, { ...item, id: newId(), slot: picker }] }));
          showToast(t('Added {name}', { name: item.name }));
        }} />
      )}
    </>
  );
}

function Weeks({ title, unit, values, target, names, full, digits, cool }: { title: string; unit: string; values: (number | null)[]; target: number; names: string[]; full: string[]; digits?: number; cool?: boolean }) {
  const t = useT();
  const known = values.filter((v): v is number => v !== null);
  const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
  return (
    <section aria-label={t(title)}>
      <h2>{t(title)}</h2>
      <Bars label={t(title)} values={values} names={names} full={full} every={2} unit={unit} digits={digits} target={target} tone={cool ? 'cool' : 'heat'}
        hint={mean === null ? <span>{t('No data yet')}</span> : <><b>{fmt(mean, digits ?? 0)} {unit}</b> <span>{t('average of {n} logged days', { n: known.length })}</span></>} />
    </section>
  );
}
