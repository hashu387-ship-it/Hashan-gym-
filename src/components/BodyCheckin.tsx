import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { db, type Photo } from '../db/db';
import type { WeighIn } from '../logic/checks';
import { dayMonth, todayRiyadh } from '../logic/dates';
import { compressPhoto } from '../lib/image';
import { useT } from '../state';
import { IconCamera } from './icons';
import { Segmented, showToast } from './ui';

type Pose = 'front' | 'side';

/** Object URLs for stored photos, revoked when the list changes. */
function usePhotoUrls(photos: Photo[]): Map<number, string> {
  const urls = useMemo(() => new Map(photos.map((p) => [p.id!, URL.createObjectURL(new Blob([p.bytes], { type: p.type }))])), [photos]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

export function BodyCheckin({ weighIns }: { weighIns: WeighIn[] }) {
  const t = useT();
  const photos = useLiveQuery(() => db.photos.orderBy('date').toArray(), []) ?? [];
  const urls = usePhotoUrls(photos);
  const [pose, setPose] = useState<Pose>('front');
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<Pose>('front');

  const ofPose = photos.filter((p) => p.pose === pose);
  const first = ofPose[0];
  const last = ofPose.at(-1);

  const add = (p: Pose) => {
    pending.current = p;
    input.current?.click();
  };
  const onFile = async (file?: File) => {
    if (!file) return;
    try {
      const { bytes, type } = await compressPhoto(file);
      await db.photos.add({ date: todayRiyadh(), pose: pending.current, type, bytes });
      setPose(pending.current);
      showToast(t('Photo saved on this phone'));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not save the photo.'));
    }
  };

  const withSize = weighIns.filter((w) => w.waistCm || w.chestCm || w.armCm);

  return (
    <section aria-label={t('body.title')}>
      <div className="spread">
        <h2>{t('body.title')}</h2>
        <Segmented<Pose> label={t('Side of the photo')} value={pose} onChange={setPose} options={[['front', t('Front')], ['side', t('Side')]]} />
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />

      {first && last && first.id !== last.id ? (
        <>
          <BeforeAfter before={urls.get(first.id!)!} after={urls.get(last.id!)!} beforeLabel={dayMonth(first.date)} afterLabel={dayMonth(last.date)} />
          <p className="small muted">{t('body.drag')}</p>
        </>
      ) : last ? (
        <div className="photo-one"><img src={urls.get(last.id!)} alt={`${t(pose === 'front' ? 'Front' : 'Side')}, ${dayMonth(last.date)}`} /></div>
      ) : (
        <p className="muted">{t('body.none')}</p>
      )}

      <div className="row">
        <button className="btn soft" onClick={() => add('front')}><IconCamera />{t('body.addFront')}</button>
        <button className="btn soft" onClick={() => add('side')}><IconCamera />{t('body.addSide')}</button>
      </div>

      {ofPose.length > 0 && (
        <div className="thumbs" aria-label={t('All photos')}>
          {ofPose.map((p) => (
            <button key={p.id} aria-label={`${t('body.delete')} ${dayMonth(p.date)}`} onClick={() => { if (confirm(`${t('body.delete')} (${dayMonth(p.date)})?`)) void db.photos.delete(p.id!); }}>
              <img src={urls.get(p.id!)} alt="" /><span>{dayMonth(p.date)}</span>
            </button>
          ))}
        </div>
      )}

      {withSize.length > 0 && (
        <>
          <h3>{t('body.measure')}</h3>
          <dl className="facts">
            {([['waistCm', 'body.waist'], ['chestCm', 'body.chest'], ['armCm', 'body.arm']] as const).map(([k, label]) => {
              const a = withSize.find((w) => w[k])?.[k];
              const b = [...withSize].reverse().find((w) => w[k])?.[k];
              const d = a !== undefined && b !== undefined ? Math.round((b - a) * 10) / 10 : 0;
              return <div key={k}><dt>{t(label)}</dt><dd>{b ?? t('No data')}{d !== 0 && <small> ({d > 0 ? '+' : ''}{d})</small>}</dd></div>;
            })}
          </dl>
        </>
      )}
    </section>
  );
}

/** Two photos stacked; a slider reveals the newer one over the older. */
function BeforeAfter({ before, after, beforeLabel, afterLabel }: { before: string; after: string; beforeLabel: string; afterLabel: string }) {
  const t = useT();
  const [pos, setPos] = useState(50);
  return (
    <div className="before-after" style={{ '--pos': `${pos}%` } as CSSProperties}>
      <img src={before} alt={`${t('Before')}, ${beforeLabel}`} />
      <img className="after" src={after} alt={`${t('After')}, ${afterLabel}`} />
      <i aria-hidden="true" />
      <span className="left">{beforeLabel}</span><span className="right">{afterLabel}</span>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label={t('body.compare')} />
    </div>
  );
}
