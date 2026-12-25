import { useMemo, useState } from 'react';
import { FOODS, GROUP_LABEL, SLOT_LABEL, foodValues } from '../plan/foods';
import type { Food, MealItem, MealSlot, Settings } from '../plan/types';
import { useT } from '../state';
import { NumInput, Segmented, Sheet } from './ui';

type Filter = 'all' | Food['group'];
const FILTERS: Filter[] = ['all', 'go', 'home', 'careful', 'avoid'];

export function FoodPicker({ slot, settings, onAdd, onClose }: {
  slot: MealSlot;
  settings: Settings;
  onAdd: (item: Omit<MealItem, 'id' | 'slot'>) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [amount, setAmount] = useState<'0.5' | '1' | '1.5' | '2'>('1');
  const [custom, setCustom] = useState<{ name: string; kcal?: number; protein?: number }>({ name: '' });
  const qty = Number(amount);

  const foods = useMemo(() => {
    const term = q.trim().toLowerCase();
    return FOODS.filter((f) => (filter === 'all' || f.group === filter) && (!term || f.name.toLowerCase().includes(term)));
  }, [q, filter]);

  return (
    <Sheet title={t('Add to {meal}', { meal: t(SLOT_LABEL[slot]) })} onClose={onClose} full>
      <input type="search" placeholder={t('Search food')} aria-label={t('Search food')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips" role="group" aria-label={t('Kind of food')}>
        {FILTERS.map((f) => <button key={f} className={`chip ${f}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? t('All') : t(GROUP_LABEL[f])}</button>)}
      </div>
      <div className="row between"><span className="muted">{t('Portions')}</span>
        <Segmented label={t('Portions')} value={amount} onChange={setAmount} options={[['0.5', 'x0.5'], ['1', 'x1'], ['1.5', 'x1.5'], ['2', 'x2']]} />
      </div>
      <ul className="foods">
        {foods.map((f) => {
          const v = foodValues(f, settings);
          return (
            <li key={f.id} className={f.group}>
              <div><b>{f.name}</b><small>{f.portion}. {Math.round(v.kcal * qty)} kcal, {Math.round(v.protein * qty * 10) / 10} g {t('protein')}</small><small className={`kind ${f.group}`}>{t(GROUP_LABEL[f.group])}</small></div>
              <button className="btn soft" aria-label={`${t('Add')} ${f.name}`} onClick={() => onAdd({ foodId: f.id, name: f.name, kcal: v.kcal, protein: v.protein, qty })}>{t('Add')}</button>
            </li>
          );
        })}
        {foods.length === 0 && <li className="muted">{t('No match. Add it as your own item below.')}</li>}
      </ul>
      <section className="form">
        <h3>{t('Your own item')}</h3>
        <label className="field">{t('Name')}<input type="text" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder={t('For example, grilled hammour')} /></label>
        <div className="two">
          <label className="field">kcal<NumInput ariaLabel={t('Calories (kcal)')} value={custom.kcal} onChange={(kcal) => setCustom({ ...custom, kcal })} min={0} /></label>
          <label className="field">{t('Protein (g)')}<NumInput ariaLabel={t('Protein (g)')} value={custom.protein} onChange={(protein) => setCustom({ ...custom, protein })} min={0} /></label>
        </div>
        <button className="btn wide" disabled={!custom.name.trim() || custom.kcal === undefined} onClick={() => onAdd({ name: custom.name.trim(), kcal: custom.kcal ?? 0, protein: custom.protein ?? 0, qty })}>{t('Add your own item')}</button>
      </section>
    </Sheet>
  );
}
