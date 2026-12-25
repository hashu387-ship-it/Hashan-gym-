// Builds public/3d/data/body.json and body.bin: one standing figure with every muscle marked, and a
// soft outer layer that can be made thicker or thinner. Made from the imported exercises, which each
// mark only their own muscles. Run after import-3d: npx tsx scripts/bake-body.ts
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Asset, readClip, type RigHeader } from '../src/vendor/exercise-player/asset';
import { Skin } from '../src/vendor/exercise-player/skin';

const DATA = 'public/3d/data';
const POSE = 'bodyweight-squat'; // its first frame stands tall with open arms
const buffer = (file: string) => {
  const b = readFileSync(file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const rigOf = (name: string) => new Asset<RigHeader>(JSON.parse(readFileSync(`${DATA}/rigs/${name}.json`, 'utf8')), buffer(`${DATA}/rigs/${name}.bin`));
const catalog = JSON.parse(readFileSync('src/plan/motion3d-catalog.json', 'utf8')) as Record<string, { clip: string; muscles: { name: string }[] }>;

const clip = readClip(buffer(`${DATA}/clips/${POSE}-male.bin`));
const rig = rigOf(clip.header.rig);
const skin = new Skin(clip, rig);
skin.pose(0);
const points = Float32Array.from(skin.points);
const normals = Float32Array.from(skin.normals);
const count = points.length / 3;
const indices = rig.array('indices', Uint16Array);
const weld = rig.array('weld', Uint16Array);
const uv = rig.array('uv', Uint16Array);
const faces = indices.length / 3;

// ---------- which muscle each face belongs to: the exercises vote ----------
const votes = Array.from({ length: faces }, () => new Map<string, number>());
for (const { clip: id, muscles } of Object.values(catalog)) {
  const c = readClip(buffer(`${DATA}/clips/${id}-male.bin`));
  const list = c.array('faces', Uint16Array);
  let at = 0;
  c.header.counts.slice(1).forEach((size, m) => {
    for (let i = 0; i < size / 3; i++) {
      const v = votes[list[at + i]];
      v.set(muscles[m].name, (v.get(muscles[m].name) ?? 0) + 1);
    }
    at += size / 3;
  });
}
const total = new Map<string, number>();
for (const e of Object.values(catalog)) for (const m of e.muscles) total.set(m.name, (total.get(m.name) ?? 0) + 1);
const names = [...total.keys()].sort();
const muscle = new Uint8Array(faces);
votes.forEach((v, f) => {
  let best = 0;
  for (const [name, n] of v) {
    // Share of the exercises for this muscle that include the face, so common muscles do not win by number.
    const share = n / total.get(name)!;
    if (share > best) {
      best = share;
      muscle[f] = names.indexOf(name) + 1;
    }
  }
});

// ---------- the soft outer layer ----------
const next: Set<number>[] = Array.from({ length: count }, () => new Set());
for (let i = 0; i < indices.length; i += 3) {
  const [a, b, c] = [weld[indices[i]], weld[indices[i + 1]], weld[indices[i + 2]]];
  next[a].add(b).add(c);
  next[b].add(a).add(c);
  next[c].add(a).add(b);
}
const spans = rig.array('spans', Uint8Array);
const bones = rig.array('bones', Uint8Array);
const bind = rig.floats('bind');
const joint: string[] = [];
for (let i = 0, c = 0; i < count; i++) {
  let [best, name] = [-1, ''];
  for (let j = 0; j < spans[i]; j++, c++) if (bind[4 * c + 3] > best) [best, name] = [bind[4 * c + 3], rig.header.joints[bones[c]]];
  joint.push(name);
}
let [low, high] = [Infinity, -Infinity];
for (let i = 1; i < points.length; i += 3) [low, high] = [Math.min(low, points[i]), Math.max(high, points[i])];
const height = high - low;
const y01 = (i: number) => (points[3 * i + 1] - low) / height;
const isHand = (n: string) => /grip|hand|finger|thumb|fore2/i.test(n);
const isFoot = (n: string) => /foot|toe/i.test(n);
const isArm = (n: string) => /upper|fore/i.test(n);

let soft = Float32Array.from(points);
for (let pass = 0; pass < 120; pass++) {
  const out = Float32Array.from(soft);
  // One step in and a slightly larger step out keeps the size while removing the muscle lines.
  const step = pass % 2 ? -0.52 : 0.5;
  for (let i = 0; i < count; i++) {
    const k = isHand(joint[i]) || isFoot(joint[i]) ? 0.12 : isArm(joint[i]) ? 0.8 : 1;
    let [x, y, z] = [0, 0, 0];
    for (const n of next[i]) [x, y, z] = [x + soft[3 * n], y + soft[3 * n + 1], z + soft[3 * n + 2]];
    const m = next[i].size || 1;
    out[3 * i] += step * k * (x / m - soft[3 * i]);
    out[3 * i + 1] += step * k * (y / m - soft[3 * i + 1]);
    out[3 * i + 2] += step * k * (z / m - soft[3 * i + 2]);
  }
  soft = out;
}
const normalsOf = (p: Float32Array) => {
  const n = new Float32Array(p.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [3 * weld[indices[i]], 3 * weld[indices[i + 1]], 3 * weld[indices[i + 2]]];
    const [ux, uy, uz, vx, vy, vz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const q of [a, b, c]) [n[q], n[q + 1], n[q + 2]] = [n[q] + nx, n[q + 1] + ny, n[q + 2] + nz];
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    [n[i], n[i + 1], n[i + 2]] = [n[i] / l, n[i + 1] / l, n[i + 2] / l];
  }
  return n;
};
let outwards = normalsOf(soft);
// Small dents such as the navel must not steer the layer, so the direction is averaged widely.
for (let pass = 0; pass < 60; pass++) {
  const out = Float32Array.from(outwards);
  for (let i = 0; i < count; i++) {
    if (isHand(joint[i]) || isFoot(joint[i])) continue;
    let [x, y, z] = [outwards[3 * i], outwards[3 * i + 1], outwards[3 * i + 2]];
    for (const n of next[i]) [x, y, z] = [x + outwards[3 * n], y + outwards[3 * n + 1], z + outwards[3 * n + 2]];
    const l = Math.hypot(x, y, z) || 1;
    [out[3 * i], out[3 * i + 1], out[3 * i + 2]] = [x / l, y / l, z / l];
  }
  outwards = out;
}

// Where men carry fat: belly first, then the sides, chest, hips and thighs, a little on arms and neck.
const bump = (v: number, middle: number, width: number) => Math.exp(-(((v - middle) / width) ** 2));
let mask = new Float32Array(count);
const middleX = soft.filter((_, i) => i % 3 === 0).reduce((a, b) => a + b, 0) / count;
const middleZ = (() => { let [s, n] = [0, 0]; for (let i = 0; i < count; i++) if (Math.abs(y01(i) - 0.6) < 0.05 && !isArm(joint[i]) && !isHand(joint[i])) [s, n] = [s + soft[3 * i + 2], n + 1]; return s / n; })();
for (let i = 0; i < count; i++) {
  const [h, name] = [y01(i), joint[i]];
  const front = (outwards[3 * i + 2] + 1) / 2;
  if (isHand(name) || isFoot(name)) mask[i] = 0.03;
  else if (isArm(name)) mask[i] = /upper/i.test(name) ? 0.24 : 0.12;
  else {
    const belly = bump(h, 0.605, 0.075) * (0.45 + 0.55 * front ** 1.4);
    const sides = 0.62 * bump(h, 0.585, 0.05) * Math.abs(outwards[3 * i]);
    const chest = 0.42 * bump(h, 0.735, 0.045) * front;
    const hips = 0.42 * bump(h, 0.515, 0.05);
    const thighs = 0.32 * bump(h, 0.42, 0.075);
    const back = 0.26 * bump(h, 0.68, 0.09) * (1 - front);
    const neck = 0.16 * bump(h, 0.845, 0.03);
    mask[i] = Math.max(0.05, belly, sides, chest, hips, thighs, back, neck);
    if (h > 0.875) mask[i] = 0.05;
  }
}
for (let pass = 0; pass < 24; pass++) {
  const out = Float32Array.from(mask);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (const n of next[i]) sum += mask[n];
    out[i] = 0.5 * mask[i] + (0.5 * sum) / (next[i].size || 1);
  }
  mask = out;
}
const top = mask.reduce((a, b) => Math.max(a, b), 0);

// ---------- places to point at ----------
const centre = (test: (i: number) => boolean): number[] => {
  const [s, n] = [[0, 0, 0], { v: 0 }];
  for (let i = 0; i < count; i++) if (test(i)) { for (let a = 0; a < 3; a++) s[a] += points[3 * i + a]; n.v++; }
  return s.map((v) => Math.round((v / Math.max(1, n.v)) * 1000) / 1000);
};
const left = (i: number) => points[3 * i] > middleX;
const spots = {
  head: centre((i) => y01(i) > 0.94),
  heart: [middleX + 0.035, low + 0.735 * height, middleZ + 0.1],
  stomach: [middleX, low + 0.62 * height, middleZ + 0.11],
  handL: centre((i) => isHand(joint[i]) && left(i)),
  handR: centre((i) => isHand(joint[i]) && !left(i)),
  footL: centre((i) => isFoot(joint[i]) && left(i)),
  footR: centre((i) => isFoot(joint[i]) && !left(i)),
};
const middles = names.map((name, m) => {
  const own = new Set<number>();
  const facing = [0, 0, 0];
  for (let f = 0; f < faces; f++) if (muscle[f] === m + 1) for (let j = 0; j < 3; j++) { const p = weld[indices[3 * f + j]]; own.add(p); for (let a = 0; a < 3; a++) facing[a] += normals[3 * p + a]; }
  const side = [...own].filter(left);
  const s = [0, 1, 2].map((a) => side.reduce((x, i) => x + points[3 * i + a], 0) / Math.max(1, side.length));
  return { name, at: s.map((v) => Math.round(v * 1000) / 1000), front: facing[2] > 0, faces: own.size };
});

// ---------- write ----------
const small = (v: Float32Array, size: number) => Int16Array.from(v, (x) => Math.round((x / size) * 32767));
const SIZE = 2.2;
const parts: [string, ArrayBufferView][] = [
  ['points', small(points, SIZE)],
  ['soft', small(soft, SIZE)],
  ['out', Int8Array.from(outwards, (x) => Math.round(x * 127))],
  ['mask', Uint8Array.from(mask, (x) => Math.round((x / top) * 255))],
  ['muscle', muscle],
  ['weld', weld.slice()],
  ['uv', uv.slice()],
  ['indices', indices.slice()],
];
const layout: Record<string, [number, number]> = {};
const chunks: Buffer[] = [];
let offset = 0;
for (const [name, view] of parts) {
  const pad = (4 - (offset % 4)) % 4;
  chunks.push(Buffer.alloc(pad));
  offset += pad;
  layout[name] = [offset, view.byteLength];
  chunks.push(Buffer.from(view.buffer, view.byteOffset, view.byteLength));
  offset += view.byteLength;
}
const header = { layout, counts: [], colors: [], size: SIZE, low: Math.round(low * 1000) / 1000, height: Math.round(height * 1000) / 1000, muscles: middles, spots };
writeFileSync(`${DATA}/body.bin`, Buffer.concat(chunks));
writeFileSync(`${DATA}/body.json`, JSON.stringify(header));
console.log({ count, faces, height, middleX, middleZ, bytes: offset, clips: readdirSync(`${DATA}/clips`).length, muscles: middles.map((m) => `${m.name} ${m.faces} ${m.front ? 'front' : 'back'}`), spots });
