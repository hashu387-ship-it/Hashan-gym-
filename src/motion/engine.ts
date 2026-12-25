/**
 * Hashan Fit motion engine: plays one exercise as a coached 3D rep.
 *
 * Poses, rigs and equipment come from talktofit-3d-exercises (MIT, see src/vendor/exercise-player).
 * This engine adds the coached tempo, motion between the recorded poses, studio light and shadows,
 * muscles that react to effort, the movement path, the correct-form ghost and the camera work.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Library, type Asset, type ClipHeader, type Framing } from '../vendor/exercise-player/asset';
import { paintMuscles, paintSpot } from '../vendor/exercise-player/paint';
import { Skin, type Weights } from '../vendor/exercise-player/skin';
import { bodyMaterial, gear, ghostMaterial, makeLook, place, primitive, shadowed, stretch, studioFloor, trail, type Trail, SKIN } from './materials';
import { findPhases, makeRhythm, type Beat, type Rhythm, type Tempo } from './tempo';

export type Angle = 'best' | 'front' | 'side' | 'back';

/** How to coach a clip: a rep with a tempo, or a movement that simply flows (walking, holding). */
export type Coach = { style: 'rep'; tempo: Tempo; first: 'lift' | 'lower' } | { style: 'flow'; pace?: number };

export interface Mistake {
  id: string;
  region: string;
}

export interface Tick {
  /** Place in the loop of poses, 0 to 1. */
  at: number;
  /** Null for movements that flow. */
  beat: Beat | null;
}

const FOV = 13;
const PATH = 0x6e8bff;
const GOOD = 0x14c46b;
const BAD = 0xff2d1f;
const SWAY = THREE.MathUtils.degToRad(24);
const MARGIN = 1.08;
const JOINTS = ['pelvis', 'chest', 'head', 'thighL', 'shinL', 'footL', 'upperL', 'fore1L', 'gripL', 'thighR', 'shinR', 'footR', 'upperR', 'fore1R', 'gripR'];
const ease = (t: number) => t * t * (3 - 2 * t);
export const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

interface View {
  target: THREE.Vector3;
  /** Turn around the body and height of the camera, in radians. */
  turn: number;
  lift: number;
  distance: number;
}

interface Figure {
  geometry: THREE.BufferGeometry;
  skin: Skin;
}

interface Scene {
  skin: Skin;
  clip: Asset<ClipHeader>;
  group: THREE.Group;
  body: Figure;
  bodyMesh: THREE.Mesh;
  ghost: { figure: Figure; group: THREE.Group; material: THREE.ShaderMaterial } | null;
  props: [joint: number | null, object: THREE.Object3D][];
  parts: THREE.Mesh[];
  rigid: THREE.Mesh[];
  floor: THREE.Group;
  rhythm: Rhythm | null;
  /** Seconds for one loop at normal speed. */
  loop: number;
  trail: Trail | null;
  /** Everything that must stay in the picture. */
  box: THREE.Box3;
}

export class MotionEngine {
  readonly canvas = document.createElement('canvas');
  readonly library: Library;
  onTick: ((tick: Tick) => void) | null = null;
  onLost: (() => void) | null = null;
  /** 1 is the coached tempo. */
  speed = 1;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 60);
  private readonly key = new THREE.DirectionalLight(0xfff4e8, 2.6);
  private readonly rim = new THREE.DirectionalLight(0xbfe0ff, 1.6);
  private readonly fill = new THREE.HemisphereLight(0xffffff, 0xb8c6d6, 0.75);
  private readonly look = makeLook();
  private readonly resizer: ResizeObserver;
  private skinTexture: Promise<THREE.Texture> | null = null;
  private now: Scene | null = null;
  private request: AbortController | null = null;
  private host: HTMLElement | null = null;
  private raf = 0;
  private last = 0;
  private time = 0;
  private swayTime = 0;
  private running = true;
  private dark = false;
  private weights: Weights = { good: 1 };
  private change: { from: Weights; to: string; time: number } | null = null;
  private view: View = { target: new THREE.Vector3(0, 1, 0), turn: 0, lift: 0.15, distance: 10 };
  private move: { from: View; to: View; time: number } | null = null;
  private angle: Angle = 'best';
  private swaying = true;
  private spin = 0;
  private shares: number[] = [];
  private muscle = 0;
  private mistake: Mistake | null = null;
  private wrong = false;
  private effort = 0.5;
  private ratio = Math.min(2.5, devicePixelRatio || 1);
  private slowFrames = 0;
  private quickFrames = 0;

  constructor(data: string) {
    this.library = new Library(data.replace(/\/$/, ''));
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setClearColor(0, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    this.key.position.set(-1.7, 6, 2.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.radius = 7;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.012;
    Object.assign(this.key.shadow.camera, { left: -2.4, right: 2.4, top: 2.6, bottom: -2.4, near: 1, far: 12 });
    this.rim.position.set(2.4, 2.8, -3.4);
    this.scene.add(this.key, this.key.target, this.rim, this.fill);
    this.theme(false);

    this.canvas.className = 'motion-canvas';
    this.resizer = new ResizeObserver(() => this.resize());
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onLost?.();
    });
    this.turnByHand();
  }

  // ---------- where it shows ----------

  attach(host: HTMLElement): void {
    if (this.host !== host) {
      this.host = host;
      host.appendChild(this.canvas);
      this.resizer.disconnect();
      this.resizer.observe(host);
    }
    this.resize();
    this.wake();
  }

  detach(): void {
    this.host = null;
    this.resizer.disconnect();
    this.canvas.remove();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
  }

  theme(dark: boolean): void {
    this.dark = dark;
    this.renderer.toneMappingExposure = dark ? 0.88 : 0.92;
    this.scene.environmentIntensity = dark ? 0.32 : 0.5;
    this.key.intensity = dark ? 2.6 : 2.5;
    this.rim.intensity = dark ? 4.2 : 1.6;
    this.fill.intensity = dark ? 0.22 : 0.45;
    this.look.rim.value.set(dark ? 0x7d66d9 : 0xffffff).multiplyScalar(dark ? 0.7 : 0.08);
    if (this.now) {
      const { clip, group, bodyMesh } = this.now;
      (bodyMesh.material as THREE.MeshStandardMaterial).color.set(dark ? SKIN.dark : SKIN.light);
      group.remove(this.now.floor);
      free(this.now.floor);
      this.now.floor = this.makeFloor(clip.header);
      group.add(this.now.floor);
    }
    this.repaint();
    this.wake();
  }

  // ---------- loading ----------

  /** Downloads a clip and its parts into the cache, so that opening it later is instant. */
  async prefetch(id: string): Promise<void> {
    const clip = await this.library.clip(id, 'male');
    await this.pieces(clip.header);
  }

  private pieces({ rig, prop, stationary, pieces = [], rigid = [] }: ClipHeader) {
    return Promise.all([
      this.library.rig(rig),
      prop ? this.library.equipment(prop) : null,
      stationary ? this.library.equipment(stationary) : null,
      this.texture(),
      ...[...pieces.map(([name]) => name), ...rigid].map((name) => this.library.equipment(name)),
    ] as const);
  }

  /** `shares` is how much each muscle of the clip works, from 0 to 1. */
  async load(id: string, shares: number[], coach: Coach): Promise<boolean> {
    this.request?.abort();
    const request = (this.request = new AbortController());
    const clip = await this.library.clip(id, 'male', request.signal);
    const [rig, moving, fixed, texture, ...machine] = await this.pieces(clip.header);
    if (request.signal.aborted) return false;
    const h = clip.header;
    const skin = new Skin(clip, rig);
    this.clear();

    const group = new THREE.Group();
    const body = figure(skin, rig.array('uv', Uint16Array));
    const mesh = shadowed(new THREE.Mesh(body.geometry, bodyMaterial(texture, this.look, this.dark)));
    mesh.frustumCulled = false;
    group.add(mesh);
    if (fixed) group.add(gear(fixed));

    const props: Scene['props'] = [];
    if (moving) {
      const first = gear(moving);
      const joints = skin.propJoints.length ? skin.propJoints : [null];
      joints.forEach((joint, i) => props.push([joint, i ? first.clone() : first]));
      group.add(...props.map(([, object]) => object));
    }
    const parts: THREE.Mesh[] = [];
    for (const part of h.parts ?? []) {
      const piece = primitive(part);
      group.add(piece);
      if (part.length === 4) parts.push(piece);
      else stretch(piece, part, 4);
    }
    const rigid: THREE.Mesh[] = [];
    machine.forEach((asset, i) => {
      const piece = gear(asset);
      const fixedPiece = h.pieces?.[i];
      if (fixedPiece) place(piece, fixedPiece.slice(1) as number[], 0);
      else rigid.push(piece);
      group.add(piece);
    });
    const floor = this.makeFloor(h);
    group.add(floor);

    const rhythm = coach.style === 'rep' ? makeRhythm(findPhases(travel(skin)), coach.tempo, coach.first) : null;
    const loop = rhythm?.seconds ?? skin.frames / h.fps / (coach.style === 'flow' ? coach.pace ?? 1 : 1);
    const paths = guides(skin, h);
    const box = new THREE.Box3();
    if (h.bounds) box.set(new THREE.Vector3(...h.bounds[0]), new THREE.Vector3(...h.bounds[1]));
    group.updateMatrixWorld(true);
    for (const child of group.children) if (child !== mesh && child !== floor && !props.some(([, o]) => o === child) && !parts.includes(child as THREE.Mesh) && !rigid.includes(child as THREE.Mesh)) box.expandByObject(child, true);
    const line = paths.length ? trail(paths, PATH, true) : null;
    if (line) group.add(line.object);

    this.scene.add(group);
    this.now = { skin, clip, group, body, bodyMesh: mesh, ghost: null, props, parts, rigid, floor, rhythm, loop, trail: line, box };
    this.time = 0;
    this.last = 0;
    this.swayTime = 0;
    this.spin = 0;
    this.speed = 1;
    this.running = true;
    this.weights = { good: 1 };
    this.change = this.move = this.mistake = null;
    this.wrong = false;
    this.muscle = 0;
    this.shares = shares.map((s) => 0.8 * s);
    this.angle = 'best';
    this.swaying = !prefersStill();
    this.view = this.viewOf('best');
    this.pose();
    this.repaint();
    this.paint();
    this.wake();
    return true;
  }

  // ---------- controls ----------

  get playing(): boolean {
    return this.running;
  }

  play(): void {
    this.running = true;
    this.wake();
  }

  pause(): void {
    this.running = false;
    this.wake();
  }

  /** Shows a place in the loop, 0 to 1, for the slider under the figure. */
  seek(at: number): void {
    if (!this.now) return;
    const place = Math.min(0.9999, Math.max(0, at));
    this.time = this.now.rhythm ? this.now.rhythm.when(place) : place * this.now.loop;
    this.pose();
    this.wake();
  }

  lookFrom(angle: Angle): void {
    if (!this.now) return;
    this.angle = angle;
    this.swaying = !prefersStill();
    this.spin = 0;
    this.swayTime = 0;
    this.go(this.viewOf(angle));
  }

  /** Lights up one muscle, or all of them with 0. */
  select(muscle: number): void {
    this.muscle = muscle;
    this.repaint();
    this.wake();
  }

  /** Shows a mistake with the correct form as a see-through figure, or the correct form itself. */
  compare(mistake: Mistake | null, wrong = true): void {
    if (!this.now) return;
    const moved = mistake?.id !== this.mistake?.id;
    this.mistake = mistake;
    this.wrong = Boolean(mistake) && wrong;
    const to = this.wrong ? mistake!.id : 'good';
    if (prefersStill()) {
      this.change = null;
      this.weights = { [to]: 1 };
    } else if (this.weights[to] !== 1) {
      this.change = { from: { ...this.weights }, to, time: 0 };
    } else {
      this.change = null;
    }
    if (mistake && !this.now.ghost) this.makeGhost();
    if (moved) {
      const guide = mistake && this.now.clip.header.guides?.[mistake.id];
      this.swaying = !mistake && !prefersStill();
      this.swayTime = 0;
      this.go(guide ? this.framing(guide, 1.12) : this.viewOf(this.angle));
    }
    this.pose();
    this.repaint();
    this.wake();
  }

  /** A still picture of one moment, for the exercise cards. */
  snapshot(at: number, width: number, height: number): string {
    if (!this.now) return '';
    this.running = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.view = this.viewOf('best');
    this.swaying = false;
    this.now.trail?.setStrength(0);
    this.seek(at);
    this.effort = 0.75;
    this.light();
    this.paint();
    return this.canvas.toDataURL('image/webp', 0.86);
  }

  /** Place of the start pose and of the turning point, 0 to 1. */
  keyMoments(): [number, number] {
    const phases = this.now ? findPhases(travel(this.now.skin)) : [];
    const out = phases.find((p) => p.part === 'out');
    return out ? [0, Math.min(0.999, out.to + 0.02)] : [0, 0.5];
  }

  dispose(): void {
    this.request?.abort();
    this.detach();
    this.clear();
    void this.skinTexture?.then((t) => t.dispose());
    this.renderer.dispose();
  }

  // ---------- inside ----------

  private makeFloor(h: ClipHeader): THREE.Group {
    const [lo, hi] = h.bounds ?? [[-1, 0, -1], [1, 1.8, 1]];
    const radius = Math.max(1.9, 1.5 * Math.max(-lo[0], hi[0], -lo[2], hi[2]));
    return studioFloor(radius, h.shadows ?? [], this.dark);
  }

  private makeGhost(): void {
    if (!this.now) return;
    const { clip, group } = this.now;
    void this.library.rig(clip.header.rig).then((rig) => {
      if (!this.now || this.now.clip !== clip || this.now.ghost) return;
      const ghost = figure(new Skin(clip, rig));
      const material = ghostMaterial(GOOD);
      const holder = new THREE.Group();
      const depth = new THREE.Mesh(ghost.geometry, new THREE.MeshBasicMaterial({ colorWrite: false }));
      const skin = new THREE.Mesh(ghost.geometry, material);
      for (const [mesh, order] of [[depth, 5], [skin, 6]] as const) {
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        holder.add(mesh);
      }
      // Drawn after the solid body, front faces only.
      (depth.material as THREE.MeshBasicMaterial).transparent = true;
      group.add(holder);
      this.now.ghost = { figure: ghost, group: holder, material };
      this.pose();
      this.wake();
    });
  }

  private clear(): void {
    if (!this.now) return;
    this.scene.remove(this.now.group);
    free(this.now.group);
    this.now = null;
  }

  private texture(): Promise<THREE.Texture> {
    this.skinTexture ??= new THREE.TextureLoader().loadAsync(this.library.skin('male')).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      // The rigs count v from the top of the picture.
      t.flipY = false;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    });
    this.skinTexture.catch(() => (this.skinTexture = null));
    return this.skinTexture;
  }

  private repaint(): void {
    if (!this.now) return;
    const { skin, clip, body } = this.now;
    const radius = this.mistake && clip.header.guides?.[this.mistake.id]?.radius;
    const spot = this.mistake && radius ? paintSpot(skin, this.mistake.region, radius) : null;
    const weights = spot ?? paintMuscles(skin, this.shares, this.muscle);
    this.look.heat.value = spot ? 0 : 1;
    this.look.tint.value.set(this.wrong ? BAD : GOOD);
    const paint = body.geometry.getAttribute('paint') as THREE.BufferAttribute;
    const array = paint.array as Float32Array;
    for (let i = 0; i < skin.weld.length; i++) array[i] = weights[skin.weld[i]];
    paint.needsUpdate = true;
    this.light();
  }

  /** Muscle colour, glow and swelling for the effort of this moment. */
  private light(): void {
    const spot = Boolean(this.mistake);
    const e = spot ? 0.8 : this.effort;
    this.look.effort.value = e;
    this.look.most.value = spot ? 0.9 : 0.8 + 0.18 * e;
    this.look.glow.value = (this.dark ? 0.42 : 0.1) * e * e;
    this.look.swell.value = spot ? 0 : 0.0055 * e;
  }

  private beat(): { frame: number; beat: Beat | null; at: number } {
    const { skin, rhythm, loop } = this.now!;
    const beat = rhythm?.at(this.time) ?? null;
    const at = beat ? Math.min(beat.at, 0.99999) : (this.time / loop) % 1;
    return { frame: at * skin.frames, beat, at };
  }

  private pose(): void {
    if (!this.now) return;
    const { skin, body, props, parts, rigid, ghost } = this.now;
    const { frame, beat, at } = this.beat();
    skin.pose(frame, this.weights);
    write(body);
    for (const [joint, object] of props) {
      if (joint === null) object.position.copy(skin.bar);
      else skin.hold(joint, object.position, object.quaternion);
    }
    parts.forEach((part, i) => stretch(part, skin.ends, 6 * i));
    rigid.forEach((part, i) => place(part, skin.places, 7 * i));

    const off = 1 - (this.weights.good ?? 0);
    if (ghost) {
      ghost.group.visible = off > 0.02;
      ghost.material.uniforms.strength.value = 0.85 * off;
      if (ghost.group.visible) {
        ghost.figure.skin.pose(frame);
        write(ghost.figure);
        apart(ghost.figure, body);
      }
    }
    this.now.trail?.follow(at);
    this.now.trail?.setStrength(this.mistake ? 0 : 0.95);

    const target = beat ? beat.effort : 0.6;
    this.effort += (target - this.effort) * 0.12;
    this.light();
    this.onTick?.({ at, beat });
  }

  private wake(): void {
    if (!this.host) return;
    this.raf ||= requestAnimationFrame((time) => this.tick(time));
  }

  private tick(time: number): void {
    this.raf = 0;
    if (!this.host) return;
    // A tab in the background must not jump ahead when it comes back.
    const gap = this.last ? (time - this.last) / 1000 : 0;
    const dt = Math.min(1 / 12, gap);
    this.last = time;
    if (this.now) {
      let stale = false;
      if (this.change) {
        const change = this.change;
        change.time += dt;
        const t = Math.min(1, change.time / 0.6);
        this.weights = Object.fromEntries(Object.entries(change.from).map(([k, w]) => [k, w * (1 - ease(t))]));
        this.weights[change.to] = (this.weights[change.to] ?? 0) + ease(t);
        if (t === 1) {
          this.weights = { [change.to]: 1 };
          this.change = null;
        }
        stale = true;
      }
      if (this.running) {
        this.time = (this.time + dt * this.speed) % this.now.loop;
        stale = true;
      }
      if (stale) this.pose();
      this.fly(dt);
      this.steady(gap);
    }
    this.paint();
    if (this.now && (this.running || this.change || this.move || Math.abs(this.spin) > 0.01)) this.wake();
    else this.last = 0;
  }

  /** Lowers the sharpness on a phone that cannot keep up, and raises it again when it can. */
  private steady(gap: number): void {
    if (!this.running || gap <= 0 || gap > 0.25) return;
    this.slowFrames = gap > 0.024 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 0.5);
    this.quickFrames = gap < 0.018 ? this.quickFrames + 1 : 0;
    const full = Math.min(2.5, devicePixelRatio || 1);
    let ratio = this.ratio;
    if (this.slowFrames > 24) ratio = Math.max(1, this.ratio - 0.5);
    else if (this.quickFrames > 600) ratio = Math.min(full, this.ratio + 0.25);
    if (ratio === this.ratio) return;
    this.ratio = ratio;
    this.slowFrames = this.quickFrames = 0;
    this.renderer.setPixelRatio(ratio);
    this.resize();
  }

  private paint(): void {
    const v = this.view;
    const sway = this.swaying ? SWAY * Math.sin((this.swayTime * 2 * Math.PI) / 16) : 0;
    const turn = v.turn + sway;
    this.camera.position.set(
      v.target.x + v.distance * Math.sin(turn) * Math.cos(v.lift),
      v.target.y + v.distance * Math.sin(v.lift),
      v.target.z + v.distance * Math.cos(turn) * Math.cos(v.lift),
    );
    this.camera.lookAt(v.target);
    this.renderer.render(this.scene, this.camera);
  }

  private fly(dt: number): void {
    if (this.move) {
      const move = this.move;
      move.time += dt;
      const t = ease(Math.min(1, move.time / 0.7));
      const mix = (a: number, b: number) => a + (b - a) * t;
      this.view = {
        target: move.from.target.clone().lerp(move.to.target, t),
        turn: mix(move.from.turn, move.to.turn),
        lift: mix(move.from.lift, move.to.lift),
        distance: mix(move.from.distance, move.to.distance),
      };
      if (t === 1) this.move = null;
    } else if (Math.abs(this.spin) > 0.01) {
      this.view.turn += this.spin * dt;
      this.spin *= Math.exp(-3.2 * dt);
    } else if (this.swaying && this.running) {
      this.swayTime += dt;
    }
  }

  private go(to: View): void {
    // Take the short way round.
    const full = 2 * Math.PI;
    to.turn = this.view.turn + ((((to.turn - this.view.turn + Math.PI) % full) + full) % full) - Math.PI;
    if (prefersStill()) {
      this.view = to;
      this.move = null;
    } else {
      this.move = { from: { ...this.view, target: this.view.target.clone() }, to, time: 0 };
    }
    this.wake();
  }

  private framing({ center, from, height, width }: Framing, margin = MARGIN): View {
    const tall = margin * Math.max(height, width / this.camera.aspect);
    const [x, y, z] = from;
    return {
      target: new THREE.Vector3(...center),
      turn: Math.atan2(x, z),
      lift: Math.max(0.06, Math.atan2(y, Math.hypot(x, z))),
      distance: tall / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))),
    };
  }

  /** A view that keeps the whole figure and its machine in the picture. */
  private viewOf(angle: Angle): View {
    const { clip, box } = this.now!;
    const { camera } = clip.header;
    const from: [number, number, number] = angle === 'best' ? camera.from : angle === 'front' ? [0, 0.16, 1] : angle === 'back' ? [0, 0.16, -1] : [1, 0.16, 0];
    const view = this.framing({ ...camera, from });
    const right = new THREE.Vector3(Math.cos(view.turn), 0, -Math.sin(view.turn));
    const back = new THREE.Vector3(Math.sin(view.turn) * Math.cos(view.lift), Math.sin(view.lift), Math.cos(view.turn) * Math.cos(view.lift));
    const up = new THREE.Vector3().crossVectors(back, right);
    const [x, y] = [new THREE.Vector2(Infinity, -Infinity), new THREE.Vector2(Infinity, -Infinity)];
    const p = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      const [a, b] = [p.dot(right), p.dot(up)];
      x.set(Math.min(x.x, a), Math.max(x.y, a));
      y.set(Math.min(y.x, b), Math.max(y.y, b));
    }
    // The view made for this exercise wins when nothing falls outside it. Corners of the box are mostly empty.
    const half = 1.1 * view.distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const [cx, cy, wide] = [view.target.dot(right), view.target.dot(up), half * this.camera.aspect];
    if (angle === 'best' && x.x >= cx - wide && x.y <= cx + wide && y.x >= cy - half && y.y <= cy + half) return view;
    const all = this.framing({ center: camera.center, from, height: y.y - y.x, width: x.y - x.x }, 1.0);
    const middle = box.getCenter(p);
    view.target.copy(middle).addScaledVector(right, (x.x + x.y) / 2 - middle.dot(right)).addScaledVector(up, (y.x + y.y) / 2 - middle.dot(up));
    view.distance = all.distance * 0.92;
    return view;
  }

  private resize(): void {
    if (!this.host) return;
    const { clientWidth, clientHeight } = this.host;
    if (!clientWidth || !clientHeight) return;
    this.renderer.setSize(clientWidth, clientHeight, false);
    const aspect = clientWidth / clientHeight;
    if (Math.abs(aspect - this.camera.aspect) > 1e-3) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      if (this.now) {
        const guide = this.mistake && this.now.clip.header.guides?.[this.mistake.id];
        this.move = null;
        this.view = guide ? this.framing(guide, 1.12) : this.viewOf(this.angle);
      }
    }
    this.wake();
  }

  /** Drag sideways to turn the figure. Up and down still scrolls the page on a phone. */
  private turnByHand(): void {
    const c = this.canvas;
    c.style.touchAction = 'pan-y';
    let last: { x: number; y: number; t: number } | null = null;
    c.addEventListener('pointerdown', (e) => {
      last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      this.spin = 0;
      if (this.swaying) this.view.turn += SWAY * Math.sin((this.swayTime * 2 * Math.PI) / 16);
      this.swaying = false;
      this.move = null;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!last) return;
      const dx = e.clientX - last.x;
      const dt = Math.max(1, e.timeStamp - last.t) / 1000;
      const turn = (-dx / Math.max(200, c.clientWidth)) * Math.PI * 1.4;
      this.view.turn += turn;
      this.spin = THREE.MathUtils.clamp(0.6 * this.spin + 0.4 * (turn / dt), -7, 7);
      if (e.pointerType === 'mouse') this.view.lift = THREE.MathUtils.clamp(this.view.lift + (e.clientY - last.y) * 0.005, 0.02, 1.2);
      last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      this.wake();
    });
    const end = (e: PointerEvent) => {
      if (last && e.timeStamp - last.t > 80) this.spin = 0;
      last = null;
      this.wake();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }
}

function figure(skin: Skin, uv?: Uint16Array): Figure {
  const geometry = new THREE.BufferGeometry();
  const count = skin.weld.length;
  for (const [name, size] of [['position', 3], ['normal', 3], ['paint', 1]] as const) {
    const attribute = new THREE.BufferAttribute(new Float32Array(count * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
  if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  geometry.setIndex(new THREE.BufferAttribute(skin.indices, 1));
  return { geometry, skin };
}

/** Copies the posed skin into the drawn mesh, which has doubled points along texture seams. */
function write({ geometry, skin }: Figure): void {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const p = position.array as Float32Array;
  const n = normal.array as Float32Array;
  const { weld, points, normals } = skin;
  for (let i = 0, k = 0; i < weld.length; i++, k += 3) {
    const s = 3 * weld[i];
    p[k] = points[s];
    p[k + 1] = points[s + 1];
    p[k + 2] = points[s + 2];
    n[k] = normals[s];
    n[k + 1] = normals[s + 1];
    n[k + 2] = normals[s + 2];
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
}

/** Marks where two figures are apart, in metres, so the ghost can hide where they match. */
function apart(a: Figure, b: Figure): void {
  const far = a.geometry.getAttribute('paint') as THREE.BufferAttribute;
  const p = a.geometry.getAttribute('position').array;
  const q = b.geometry.getAttribute('position').array;
  const out = far.array as Float32Array;
  for (let i = 0, k = 0; i < out.length; i++, k += 3) out[i] = Math.hypot(p[k] - q[k], p[k + 1] - q[k + 1], p[k + 2] - q[k + 2]);
  far.needsUpdate = true;
}

/** How far the whole body is from its start pose at every key of the good form. */
export function travel(skin: Skin): Float32Array {
  const tracks = JOINTS.flatMap((j) => skin.track(j) ?? []);
  const keys = tracks[0].length / 3;
  const out = new Float32Array(keys);
  for (let k = 0; k < keys; k++) {
    let sum = 0;
    for (const t of tracks) sum += (t[3 * k] - t[0]) ** 2 + (t[3 * k + 1] - t[1]) ** 2 + (t[3 * k + 2] - t[2]) ** 2;
    out[k] = Math.sqrt(sum);
  }
  return out;
}

/** The lines worth showing: the bar ends, the hands with weights, or the hands or feet that move. */
function guides(skin: Skin, h: ClipHeader): Float32Array[] {
  const bar = skin.barTrack;
  if (bar) {
    const reach = (h.bounds?.[1][0] ?? 1) + 0.02;
    if (h.prop !== 'bar-heavy') return [bar];
    return [-reach, reach].map((x) => bar.map((v, i) => (i % 3 === 0 ? v + x : v)));
  }
  const pairs = [['gripL', 'gripR'], ['footL', 'footR'], ['pelvis']];
  for (const names of pairs) {
    const moving = names.flatMap((n) => skin.track(n) ?? []).filter((t) => reachOf(t) > 0.14);
    if (moving.length) return moving;
  }
  return [];
}

function reachOf(t: Float32Array): number {
  let far = 0;
  for (let i = 0; i < t.length; i += 3) far = Math.max(far, Math.hypot(t[i] - t[0], t[i + 1] - t[1], t[i + 2] - t[2]));
  return far;
}

function free(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of [object.material].flat() as THREE.Material[]) {
      if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose();
      material.dispose();
    }
  });
}
