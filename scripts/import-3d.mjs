// Copies the 3D exercises this plan uses from a checkout of
// https://github.com/cihataykas/talktofit-3d-exercises (MIT) into public/3d/.
// Only the male body, and only the rigs and equipment those clips name.
// Usage: node scripts/import-3d.mjs /path/to/talktofit-3d-exercises
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const repo = process.argv[2];
if (!repo || !existsSync(join(repo, 'data/catalog.json'))) {
  console.error('Usage: node scripts/import-3d.mjs /path/to/talktofit-3d-exercises');
  process.exit(1);
}
const SEX = 'male';
const src = join(repo, 'data');
const out = 'public/3d/data';
const map = JSON.parse(readFileSync('src/plan/motion3d-map.json', 'utf8'));
const catalog = JSON.parse(readFileSync(join(src, 'catalog.json'), 'utf8'));
const byId = new Map(catalog.map((e) => [e.id, e]));

rmSync('public/3d', { recursive: true, force: true });
const copy = (rel) => {
  const to = join(out, rel);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(join(src, rel), to);
};

/** Reads the JSON header of a TTF1 clip (docs/FORMAT.md): magic, uint32 payload start, header. */
function clipHeader(file) {
  const b = readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'TTF1') throw new Error(`Not a TTF1 clip: ${file}`);
  const start = b.readUInt32LE(4);
  return JSON.parse(b.toString('utf8', 8, start));
}

const rigs = new Set();
const equipment = new Set();
const entries = {};
for (const [ours, theirs] of Object.entries(map)) {
  const e = byId.get(theirs);
  if (!e) throw new Error(`No 3D exercise "${theirs}" for "${ours}"`);
  const rel = `clips/${theirs}-${SEX}.bin`;
  const h = clipHeader(join(src, rel));
  copy(rel);
  rigs.add(h.rig);
  for (const name of [h.prop, h.stationary, ...(h.pieces ?? []).map((p) => p[0]), ...(h.rigid ?? [])]) {
    if (name) equipment.add(name);
  }
  entries[ours] = { clip: theirs, name: e.name, muscles: e.muscles, mistakes: e.mistakes };
}
for (const r of rigs) for (const ext of ['json', 'bin']) copy(`rigs/${r}.${ext}`);
for (const q of equipment) for (const ext of ['json', 'bin']) copy(`equipment/${q}.${ext}`);
copy(`skins/${SEX}.jpg`);
const usesGym3d = [...equipment].some((q) => q.startsWith('gym-'));
if (usesGym3d) copy('equipment/gym3d-LICENSE.txt');
copyFileSync(join(repo, 'LICENSE'), 'public/3d/LICENSE.txt');
writeFileSync('src/plan/motion3d-catalog.json', JSON.stringify(entries, null, 1) + '\n');
console.log(`${Object.keys(entries).length} clips, ${rigs.size} rigs, ${equipment.size} equipment pieces${usesGym3d ? ' (with gym3d licence)' : ''}`);
