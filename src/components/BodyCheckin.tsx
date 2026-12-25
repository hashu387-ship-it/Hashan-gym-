import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { db, type Photo } from '../db/db';
import type { WeighIn } from '../logic/checks';
import { dayMonth, todayRiyadh } from '../logic/dates';
import { compressPhoto } from '../lib/image';
import { useT } from '../state';
import { IconCamera } from './icons';
import { showToast } from './ui';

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
  const [pose, setPose] = useState<'front' | 'side'>('front');
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<'front' | 'side'>('front');

  const ofPose = photos.filter((p) => p.pose === pose);
  const first = ofPose[0];
  const last = ofPose.at(-1);

  const add = (p: 'front' | 'side') => {
    setPending(p);
    input.current?.click();
  };
  const onFile = async (file?: File) => {
    if (!file) return;
    try {
      const { bytes, type } = await compressPhoto(file);
      await db.photos.add({ date: todayRiyadh(), pose: pending, type, bytes });
      setPose(pending);
      showToast('Photo saved on this phone');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not save the photo.');
    }
  };

  const withSize = weighIns.filter((w) => w.waistCm || w.chestCm || w.armCm);
  const firstM = withSize[0];
  const lastM = withSize.at(-1);

  return (
    <section className="card" aria-label={t('body.title')}>
      <div className="spread">
        <div className="card-title"><span className="icon-circle lilac"><IconCamera /></span><h2>{t('body.title')}</h2></div>
        <div className="seg" role="group" aria-label="Pose">
          <button aria-pressed={pose === 'front'} onClick={() => setPose('front')}>Front</button>
          <button aria-pressed={pose === 'side'} onClick={() => setPose('side')}>Side</button>
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />

      {first && last && first.id !== last.id ? (
        <>
          <BeforeAfter before={urls.get(first.id!)!} after={urls.get(last.id!)!} beforeLabel={dayMonth(first.date)} afterLabel={dayMonth(last.date)} />
          <p className="tiny muted" style={{ marginTop: 6 }}>{t('body.drag')}</p>
        </>
      ) : last ? (
        <div className="photo-one"><img src={urls.get(last.id!)} alt={`${pose} photo ${dayMonth(last.date)}`} /></div>
      ) : (
        <p className="small muted">{t('body.none')}</p>
      )}

      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn secondary small" onClick={() => add('front')}><IconCamera width={18} height={18} /> {t('body.addFront')}</button>
        <button className="btn secondary small" onClick={() => add('side')}><IconCamera width={18} height={18} /> {t('body.addSide')}</button>
      </div>

      {ofPose.length > 0 && (
        <div className="thumbs" aria-label="All photos">
          {ofPose.map((p) => (
            <button key={p.id} className="thumb-btn" aria-label={`${t('body.delete')} ${dayMonth(p.date)}`} onClick={() => { if (confirm(`${t('body.delete')} (${dayMonth(p.date)})?`)) void db.photos.delete(p.id!); }}>
              <img src={urls.get(p.id!)} alt="" />
              <span>{dayMonth(p.date)}</span>
            </button>
          ))}
        </div>
      )}

      {firstM && lastM && (
        <>
          <h3 style={{ marginTop: 14 }}>{t('body.measure')}</h3>
          <div className="grid3">
            {([['waistCm', 'body.waist'], ['chestCm', 'body.chest'], ['armCm', 'body.arm']] as const).map(([k, label]) => {
              const a = withSize.find((w) => w[k])?.[k];
              const b = [...withSize].reverse().find((w) => w[k])?.[k];
              const d = a !== undefined && b !== undefined ? Math.round((b - a) * 10) / 10 : null;
              return (
                <div key={k} className="stat">
                  <div className="v">{b ?? '--'}</div>
                  <div className="k">{t(label)}{d !== null && d !== 0 ? ` (${d > 0 ? '+' : ''}${d})` : ''}</div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

/** Two photos stacked; a slider reveals the newer one over the older. */
function BeforeAfter({ before, after, beforeLabel, afterLabel }: { before: string; after: string; beforeLabel: string; afterLabel: string }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="ba">
      <img src={before} alt={`Before, ${beforeLabel}`} />
      <div className="ba-after" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}><img src={after} alt={`After, ${afterLabel}`} /></div>
      <div className="ba-line" style={{ left: `${pos}%` }} aria-hidden="true" />
      <span className="ba-tag left">{beforeLabel}</span>
      <span className="ba-tag right">{afterLabel}</span>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Compare before and after" />
    </div>
  );
}
