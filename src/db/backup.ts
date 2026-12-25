import { db as defaultDb, type FitDB, type Photo } from './db';
import { getSettings } from './queries';

export const BACKUP_APP = 'hashan-fit';
/** Version 2 adds body photos (base64). Version 1 files still restore. */
export const BACKUP_VERSION = 2;
const TABLES = ['settings', 'days', 'weighIns', 'workouts', 'adjustments'] as const;
type TableName = (typeof TABLES)[number];
type AllTables = TableName | 'photos';

interface PhotoRecord extends Omit<Photo, 'bytes'> {
  base64: string;
}

export interface BackupFile {
  app: typeof BACKUP_APP;
  version: 1 | 2;
  exportedAt: string;
  tables: Record<TableName, unknown[]> & { photos?: PhotoRecord[] };
}

export class BackupError extends Error {}

function toBase64(bytes: ArrayBuffer): string {
  const u8 = new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}

export async function exportBackup(db: FitDB = defaultDb, now = new Date()): Promise<BackupFile> {
  const tables = {} as BackupFile['tables'];
  for (const t of TABLES) tables[t] = await db.table(t).toArray();
  tables.photos = (await db.photos.toArray()).map(({ bytes, ...rest }) => ({ ...rest, base64: toBase64(bytes) }));
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), tables };
}

/** Checks a parsed file and returns it typed, or throws BackupError with a plain message. */
export function validateBackup(data: unknown): BackupFile {
  if (typeof data !== 'object' || data === null) throw new BackupError('This file is not a Hashan Fit backup.');
  const f = data as Partial<BackupFile>;
  if (f.app !== BACKUP_APP) throw new BackupError('This file is not a Hashan Fit backup.');
  if (f.version !== 1 && f.version !== 2) throw new BackupError(`This backup is version ${String(f.version)}, but this app reads versions 1 and 2.`);
  if (typeof f.tables !== 'object' || f.tables === null) throw new BackupError('The backup file is damaged (no data found).');
  for (const t of TABLES) {
    if (!Array.isArray((f.tables as Record<string, unknown>)[t])) throw new BackupError(`The backup file is damaged (missing ${t}).`);
  }
  if (f.version === 2 && !Array.isArray(f.tables.photos)) throw new BackupError('The backup file is damaged (missing photos).');
  return f as BackupFile;
}

export function backupCounts(f: BackupFile): Record<AllTables, number> {
  return { ...(Object.fromEntries(TABLES.map((t) => [t, f.tables[t].length])) as Record<TableName, number>), photos: f.tables.photos?.length ?? 0 };
}

/** Replaces all data with the backup. Nothing changes if validation fails. A file without photos leaves the photos on the phone alone. */
export async function importBackup(data: unknown, db: FitDB = defaultDb): Promise<Record<AllTables, number>> {
  const f = validateBackup(data);
  const photos: Photo[] = (f.tables.photos ?? []).map(({ base64, ...rest }) => ({ ...rest, bytes: fromBase64(base64) }));
  await db.transaction('rw', [...TABLES.map((t) => db.table(t)), db.photos], async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      await db.table(t).bulkPut(f.tables[t]);
    }
    if (f.tables.photos) {
      await db.photos.clear();
      await db.photos.bulkPut(photos);
    }
    // Settings from an older plan, or none at all, are completed here, so the open app can go on at once.
    await getSettings(db);
  });
  return backupCounts(f);
}

export function backupFileName(now = new Date()): string {
  return `hashan-fit-backup-${now.toISOString().slice(0, 10)}.json`;
}
