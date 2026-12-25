/**
 * The living body behind every screen: one standing figure whose heat, water, pulse and outer layer
 * show the numbers of the day. It breathes, turns when dragged, and names the muscle you tap.
 */
import * as THREE from 'three';
import { Asset, type Header } from '../vendor/exercise-player/asset';
import {
  AIR_FRAGMENT, AIR_VERTEX, BODY_FRAGMENT, BODY_VERTEX, HEAT, LAYER_FRAGMENT, LAYER_VERTEX, RING_FRAGMENT, RING_VERTEX, SPARK_FRAGMENT, SPARK_VERTEX,
} from './shaders';

type Vec3 = [number, number, number];

interface BodyHeader extends Header {
  size: number;
  low: number;
  height: number;
  muscles: { name: string; at: Vec3; front: boolean }[];
  spots: Record<Spot, Vec3>;
}

export type Spot = 'head' | 'heart' | 'stomach' | 'handL' | 'handR' | 'footL' | 'footR';

export interface BodyState {
  /** Heat of each muscle, 0 to 1, by its English name. */
  muscles: Record<string, number>;
  /** Warmth of the whole body, 0 to 1. */
  warmth: number;
  /** The ring at the feet, 0 to 1 and over. */
  ring: number;
  /** Blue ring instead of heat (water). */
  cool: boolean;
  /** Fills the body with water to this share, or null. */
  water: number | null;
  /** Beats a minute to show, or null for a quiet heart. */
  bpm: number | null;
  /** Shows the outer layer for this weight, or null to hide it. */
  kg: number | null;
}

/** Where the body stands in the picture. */
export interface Place {
  /** Share of the height that the body fills. */
  fill: number;
  /** Middle of the body, 0 at the top and 1 at the bottom. */
  middle: number;
  /** Turn in degrees, 0 is from the front. */
  turn: number;
  /** Fly close to one muscle. */
  muscle?: string | null;
}

/** The layer disappears at this weight, and grows by about 1 cm of waist for each kg above it. An illustration, not a scan. */
const LEAN_KG = 72;
const METRES_PER_KG = 0.0042;
const FOV = 16;
const SWAY = THREE.MathUtils.degToRad(9);
const SPARKS = 150;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const REST: BodyState = { muscles: {}, warmth: 0.2, ring: 0, cool: false, water: null, bpm: null, kg: null };

export class BodyStage {
  readonly canvas = document.createElement('canvas');
  /** Places of the named spots on the canvas in CSS pixels, after every picture. */
  onSpots: ((at: Record<Spot, { x: number; y: number }>) => void) | null = null;
  onPick: ((muscle: string | null) => void) | null = null;
  onLost: (() => void) | null = null;
  onReady: (() => void) | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 40);
  private readonly shared = {
    ramp: { value: HEAT.dark.map((c) => new THREE.Color(c)) },
    time: { value: 0 },
    breath: { value: 0 },
    dark: { value: 1 },
    warmth: { value: 0.2 },
    pool: { value: new THREE.Color('#2f7dff') },
  };
  private body: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private layer: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private ring: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private sparks: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private readonly air: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private header: BodyHeader | null = null;
  private weld = new Uint16Array();
  private seam = new Uint16Array();
  private faceMuscle = new Uint8Array();
  private heatNow = new Float32Array();
  private host: HTMLElement | null = null;
  private readonly resizer = new ResizeObserver(() => this.resize());
  private state: BodyState = REST;
  private place: Place = { fill: 0.8, middle: 0.5, turn: 0 };
  private from = { x: 0, y: 0.95, z: -0.19, distance: 9, turn: 0 };
  private to = { ...this.from };
  private flight = 1;
  private start = { ...this.from };
  private spin = 0;
  private held = false;
  private idle = 0;
  private wide = 1;
  private raf = 0;
  private last = 0;
  private clock = 0;
  private beatClock = 0;
  private awake = true;
  private ratio = Math.min(2, devicePixelRatio || 1);
  private slow = 0;

  constructor(private readonly base: string) {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.ratio);
    this.canvas.className = 'body-canvas';
    this.air = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: { ...this.shared, aspect: { value: 1 }, middle: { value: 0 }, cool: { value: 0 }, ground: { value: new THREE.Color('#17112c') } },
        vertexShader: AIR_VERTEX,
        fragmentShader: AIR_FRAGMENT,
      }),
    );
    this.air.frustumCulled = false;
    this.air.renderOrder = -10;
    this.scene.add(this.air);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onLost?.();
    });
    this.byHand();
    void this.load().catch(() => this.onLost?.());
  }

  private async load(): Promise<void> {
    const [head, bytes] = await Promise.all([
      fetch(`${this.base}/body.json`).then((r) => r.json() as Promise<BodyHeader>),
      fetch(`${this.base}/body.bin`).then((r) => r.arrayBuffer()),
    ]);
    const asset = new Asset<BodyHeader>(head, bytes);
    this.header = head;
    const k = head.size / 32767;
    const points = Float32Array.from(asset.array('points', Int16Array as never) as ArrayLike<number>, (v) => v * k);
    const soft = Float32Array.from(asset.array('soft', Int16Array as never) as ArrayLike<number>, (v) => v * k);
    const out = Float32Array.from(asset.array('out', Int8Array as never) as ArrayLike<number>, (v) => v / 127);
    const mask = Float32Array.from(asset.array('mask', Uint8Array), (v) => v / 255);
    const indices = asset.array('indices', Uint16Array);
    this.weld = asset.array('weld', Uint16Array) as typeof this.weld;
    this.faceMuscle = asset.array('muscle', Uint8Array) as typeof this.faceMuscle;
    this.seam = Uint16Array.from(indices, (i) => this.weld[i]);

    const skin = new THREE.BufferGeometry();
    skin.setAttribute('position', new THREE.BufferAttribute(points, 3));
    skin.setIndex(new THREE.BufferAttribute(this.seam, 1));
    skin.computeVertexNormals();
    const spread = (source: ArrayLike<number>, size: number) => {
      const full = new Float32Array(this.weld.length * size);
      for (let i = 0; i < this.weld.length; i++) for (let j = 0; j < size; j++) full[size * i + j] = source[size * this.weld[i] + j];
      return new THREE.BufferAttribute(full, size);
    };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', spread(points, 3));
    geometry.setAttribute('normal', spread(skin.getAttribute('normal').array, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(asset.array('uv', Uint16Array), 2, true));
    for (const name of ['heatA', 'heatB']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(this.weld.length), 1));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.heatNow = new Float32Array(this.weld.length);

    const white = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1);
    white.needsUpdate = true;
    this.body = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared, map: { value: white }, hasMap: { value: 0 }, blend: { value: 1 }, water: { value: head.low }, gain: { value: 1 },
        wWater: { value: 0 }, wPulse: { value: 0 }, wGlass: { value: 0 }, beat: { value: 0 }, wave: { value: 9 },
        heart: { value: new THREE.Vector3(...head.spots.heart) }, foam: { value: new THREE.Color('#bfe3ff') },
      },
      vertexShader: BODY_VERTEX,
      fragmentShader: BODY_FRAGMENT,
    }));
    this.body.frustumCulled = false;
    void new THREE.TextureLoader().loadAsync(`${this.base}/skins/male.jpg`).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.flipY = false;
      t.anisotropy = 8;
      this.body!.material.uniforms.map.value = t;
      this.body!.material.uniforms.hasMap.value = 1;
      this.wake();
    }, () => undefined);

    const outer = new THREE.BufferGeometry();
    outer.setAttribute('position', new THREE.BufferAttribute(soft, 3));
    outer.setAttribute('out1', new THREE.BufferAttribute(out, 3));
    outer.setAttribute('mask', new THREE.BufferAttribute(mask, 1));
    outer.setIndex(new THREE.BufferAttribute(this.seam, 1));
    this.layer = new THREE.Mesh(outer, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...this.shared, amount: { value: 0 }, strength: { value: 0 }, scan: { value: 9 }, tint: { value: new THREE.Color('#c9d6ff') } },
      vertexShader: LAYER_VERTEX,
      fragmentShader: LAYER_FRAGMENT,
    }));
    this.layer.frustumCulled = false;
    this.layer.renderOrder = 5;
    // Only the front of the layer is seen, so folds behind it do not add up to bright patches.
    const front = this.layer.material.clone();
    front.colorWrite = false;
    front.depthWrite = true;
    front.uniforms = this.layer.material.uniforms;
    const first = new THREE.Mesh(outer, front);
    first.frustumCulled = false;
    first.renderOrder = 4;
    this.layer.add(first);

    this.ring = new THREE.Mesh(new THREE.CircleGeometry(0.98, 96), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...this.shared, value: { value: 0 }, cool: { value: 0 }, track: { value: new THREE.Color('#8d80c9') } },
      vertexShader: RING_VERTEX,
      fragmentShader: RING_FRAGMENT,
    }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(0, head.low + 0.001, -0.17);
    this.ring.renderOrder = -1;

    const spark = new THREE.BufferGeometry();
    spark.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    spark.setAttribute('seed', new THREE.BufferAttribute(Float32Array.from({ length: SPARKS }, () => Math.random()), 1));
    spark.setAttribute('power', new THREE.BufferAttribute(new Float32Array(SPARKS), 1));
    this.sparks = new THREE.Points(spark, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...this.shared, size: { value: 60 }, amount: { value: 0 } },
      vertexShader: SPARK_VERTEX,
      fragmentShader: SPARK_FRAGMENT,
    }));
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 3;

    this.scene.add(this.ring, this.body, this.sparks, this.layer);
    this.theme(this.shared.dark.value === 1);
    this.heatTo(this.state.muscles);
    this.settle();
    this.resize();
    this.onReady?.();
    this.wake();
  }

  // ---------- what the app tells it ----------

  attach(host: HTMLElement): void {
    this.host = host;
    host.appendChild(this.canvas);
    this.resizer.observe(host);
    this.resize();
    this.wake();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.resizer.disconnect();
    this.host = null;
    this.canvas.remove();
    this.renderer.dispose();
  }

  theme(dark: boolean): void {
    this.shared.dark.value = dark ? 1 : 0;
    const colors = dark ? HEAT.dark : HEAT.light;
    this.shared.ramp.value.forEach((c, i) => c.set(colors[i]));
    (this.air.material.uniforms.ground.value as THREE.Color).set(getComputedStyle(document.documentElement).getPropertyValue('--ground').trim() || (dark ? '#17112c' : '#f2f0f9'));
    this.shared.pool.value.set(dark ? '#2f7dff' : '#3d8bff');
    if (this.layer) {
      (this.layer.material.uniforms.tint.value as THREE.Color).set(dark ? '#c6d2ff' : '#5a5fb8');
      this.layer.material.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    }
    if (this.ring) (this.ring.material.uniforms.track.value as THREE.Color).set(dark ? '#8d80c9' : '#9a90c4');
    if (this.sparks) this.sparks.material.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.wake();
  }

  set(patch: Partial<BodyState>): void {
    this.state = { ...this.state, ...patch };
    if (patch.muscles) this.heatTo(patch.muscles);
    this.wake();
  }

  /** Moves the camera so the body stands where the screen has room for it. */
  look(place: Place): void {
    this.place = place;
    this.spin = 0;
    this.idle = 0;
    this.aim(!this.header || still());
  }

  /** Stops drawing while the body is covered by other content. */
  sleep(asleep: boolean): void {
    this.awake = !asleep;
    if (this.awake) this.wake();
  }

  // ---------- heat ----------

  /** Spreads the heat of whole muscles softly over the skin, and fades to it. */
  private heatTo(muscles: Record<string, number>): void {
    if (!this.header || !this.body) return;
    const level = [0, ...this.header.muscles.map((m) => Math.min(1, Math.max(0, muscles[m.name] ?? 0)))];
    const count = this.layer!.geometry.getAttribute('position').count;
    const heat = new Float32Array(count);
    const share = new Float32Array(count);
    const { seam, faceMuscle } = this;
    for (let i = 0; i < seam.length; i++) {
      heat[seam[i]] += level[faceMuscle[(i / 3) | 0]];
      share[seam[i]]++;
    }
    for (let i = 0; i < count; i++) heat[i] /= share[i] || 1;
    const next = new Float32Array(count);
    for (let pass = 0; pass < 5; pass++) {
      for (let i = 0; i < seam.length; i += 3) {
        const sum = (heat[seam[i]] + heat[seam[i + 1]] + heat[seam[i + 2]]) / 3;
        next[seam[i]] += sum;
        next[seam[i + 1]] += sum;
        next[seam[i + 2]] += sum;
      }
      for (let i = 0; i < count; i++) heat[i] = next[i] / (share[i] || 1);
      next.fill(0);
    }
    const g = this.body.geometry;
    const [a, b] = [g.getAttribute('heatA') as THREE.BufferAttribute, g.getAttribute('heatB') as THREE.BufferAttribute];
    const t = this.body.material.uniforms.blend.value as number;
    for (let i = 0; i < this.weld.length; i++) {
      this.heatNow[i] = (a.array as Float32Array)[i] * (1 - t) + (b.array as Float32Array)[i] * t;
      (a.array as Float32Array)[i] = this.heatNow[i];
      (b.array as Float32Array)[i] = heat[this.weld[i]];
    }
    a.needsUpdate = b.needsUpdate = true;
    this.body.material.uniforms.blend.value = still() ? 1 : 0;
    this.sow(b.array as Float32Array);
  }

  /** Starts the sparks on the hottest skin. */
  private sow(heat: Float32Array): void {
    const spark = this.sparks!.geometry;
    const [p, power] = [spark.getAttribute('position') as THREE.BufferAttribute, spark.getAttribute('power') as THREE.BufferAttribute];
    const place = this.body!.geometry.getAttribute('position').array;
    const normal = this.body!.geometry.getAttribute('normal').array;
    const hot: number[] = [];
    for (let i = 0; i < heat.length; i += 3) if (heat[i] > 0.45) hot.push(i);
    for (let s = 0; s < SPARKS; s++) {
      if (!hot.length) {
        (power.array as Float32Array)[s] = 0;
        continue;
      }
      const i = hot[(Math.random() * hot.length) | 0];
      for (let j = 0; j < 3; j++) (p.array as Float32Array)[3 * s + j] = place[3 * i + j] + 0.012 * normal[3 * i + j];
      (power.array as Float32Array)[s] = heat[i];
    }
    p.needsUpdate = power.needsUpdate = true;
  }

  // ---------- camera ----------

  private goal(): typeof this.from {
    const head = this.header;
    const [low, tall] = head ? [head.low, head.height] : [0.02, 1.81];
    const { fill, middle, turn, muscle } = this.place;
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const m = muscle ? head?.muscles.find((x) => x.name === muscle) : null;
    if (m) {
      const distance = 0.92 / (2 * half) / Math.min(1, 1.25 * this.camera.aspect);
      return { x: 0, y: m.at[1] + (middle - 0.5) * 0.92, z: -0.19, distance, turn: THREE.MathUtils.degToRad(m.front ? 18 : 162) };
    }
    // The ring at the feet must fit too, so narrow screens step back a little.
    const span = Math.max(tall / fill, 1.34 / this.camera.aspect);
    return { x: 0, y: low + tall / 2 + (middle - 0.5) * span, z: -0.19, distance: span / (2 * half), turn: THREE.MathUtils.degToRad(turn) };
  }

  private aim(now: boolean): void {
    const to = this.goal();
    const full = 2 * Math.PI;
    to.turn = this.from.turn + ((((to.turn - this.from.turn + Math.PI) % full) + full) % full) - Math.PI;
    this.to = to;
    this.start = { ...this.from };
    this.flight = now ? 1 : 0;
    if (now) this.from = { ...to };
    this.wake();
  }

  private resize(): void {
    if (!this.host) return;
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.air.material.uniforms.aspect.value = w / h;
    this.wide = w;
    if (this.sparks) this.sparks.material.uniforms.size.value = h * this.ratio * 0.1;
    this.aim(true);
  }

  // ---------- time ----------

  private wake(): void {
    if (this.host && this.awake) this.raf ||= requestAnimationFrame((t) => this.tick(t));
  }

  /** Values that glide to where the state wants them. */
  private settle(dt = 99): void {
    if (!this.body || !this.layer || !this.ring || !this.sparks || !this.header) return;
    const s = this.state;
    const glide = (u: { value: number }, to: number, speed = 3) => (u.value += (to - u.value) * (1 - Math.exp(-speed * dt)));
    const u = this.body.material.uniforms as Record<string, { value: number }>;
    const { low, height } = this.header;
    glide(this.shared.warmth, s.warmth);
    glide(u.wWater, s.water === null ? 0 : 1);
    if (s.water !== null) glide(u.water, low + height * Math.min(1.02, s.water) * 0.985, 1.6);
    glide(u.wPulse, s.bpm === null ? 0 : 1);
    glide(u.wGlass, s.kg === null ? 0 : 0.8);
    const layer = this.layer.material.uniforms as Record<string, { value: number }>;
    glide(layer.strength, s.kg === null ? 0 : 0.8);
    if (s.kg !== null) glide(layer.amount, Math.max(-0.01, (s.kg - LEAN_KG) * METRES_PER_KG), 6);
    this.layer.visible = layer.strength.value > 0.01;
    const ring = this.ring.material.uniforms as Record<string, { value: number }>;
    glide(ring.value, s.ring, 2.2);
    glide(ring.cool, s.cool ? 1 : 0);
    glide(this.air.material.uniforms.cool as { value: number }, s.cool ? 1 : 0);
    const hottest = Math.max(0, ...Object.values(s.muscles));
    glide(this.sparks.material.uniforms.amount as { value: number }, still() || s.water !== null ? 0 : hottest > 0.45 ? Math.min(0.9, 0.25 + hottest * 0.6) : 0);
  }

  private tick(now: number): void {
    this.raf = 0;
    if (!this.host || !this.awake) return;
    const gap = this.last ? (now - this.last) / 1000 : 0.016;
    const dt = Math.min(0.08, gap);
    this.last = now;
    const calm = still();
    if (!calm) {
      this.clock += dt;
      this.shared.time.value = this.clock;
      this.shared.breath.value = 0.5 + 0.5 * Math.sin((this.clock * 2 * Math.PI) / 4.6);
    }
    this.settle(calm ? 99 : dt);
    if (this.body) {
      const u = this.body.material.uniforms;
      if (u.blend.value < 1) u.blend.value = Math.min(1, u.blend.value + dt / 0.9);
      const bpm = this.state.bpm;
      if (bpm && !calm) {
        this.beatClock = (this.beatClock + (dt * bpm) / 60) % 1;
        const b = this.beatClock;
        u.beat.value = Math.exp(-(((b - 0.06) / 0.05) ** 2)) + 0.6 * Math.exp(-(((b - 0.3) / 0.06) ** 2));
        u.wave.value = b * 1.75;
      } else {
        u.beat.value = bpm ? 0.7 : 0;
        u.wave.value = 9;
      }
      const layer = this.layer!.material.uniforms;
      layer.scan.value = calm ? 9 : -0.1 + ((this.clock * 0.32) % 1.6) * 1.3;
    }
    if (this.flight < 1) {
      this.flight = Math.min(1, this.flight + dt / 1.05);
      const t = 1 - (1 - this.flight) ** 3.2;
      for (const k of ['x', 'y', 'z', 'distance', 'turn'] as const) this.from[k] = this.start[k] + (this.to[k] - this.start[k]) * t;
    } else if (Math.abs(this.spin) > 0.01 && !this.held) {
      this.from.turn += this.spin * dt;
      this.spin *= Math.exp(-2.4 * dt);
      this.idle = 0;
    } else if (!this.held) {
      this.idle += dt;
    }
    this.draw(calm);
    this.pace(gap);
    if (!calm) this.wake();
    else if (this.flight < 1 || Math.abs(this.spin) > 0.01) this.wake();
    else this.last = 0;
  }

  private pace(gap: number): void {
    if (gap <= 0 || gap > 0.3) return;
    this.slow = gap > 0.026 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow > 40 && this.ratio > 1) {
      this.ratio = Math.max(1, this.ratio - 0.5);
      this.slow = 0;
      this.renderer.setPixelRatio(this.ratio);
      const { clientWidth, clientHeight } = this.host!;
      this.renderer.setSize(clientWidth, clientHeight, false);
    }
  }

  private draw(calm: boolean): void {
    const f = this.from;
    const sway = calm || this.held ? 0 : SWAY * Math.sin(this.clock * 0.42) * Math.min(1, this.idle / 1.5);
    const turn = f.turn + sway;
    const lift = 0.055;
    this.camera.position.set(f.x + f.distance * Math.sin(turn) * Math.cos(lift), f.y + f.distance * Math.sin(lift), f.z + f.distance * Math.cos(turn) * Math.cos(lift));
    this.camera.lookAt(f.x, f.y, f.z);
    this.air.material.uniforms.middle.value = (0.5 - this.place.middle) * 2;
    this.renderer.render(this.scene, this.camera);
    if (this.onSpots && this.header) {
      const p = new THREE.Vector3();
      const h = this.canvas.clientHeight;
      const spots = {} as Record<Spot, { x: number; y: number }>;
      for (const [name, at] of Object.entries(this.header.spots) as [Spot, Vec3][]) {
        p.set(...at).project(this.camera);
        spots[name] = { x: ((p.x + 1) / 2) * this.wide, y: ((1 - p.y) / 2) * h };
      }
      this.onSpots(spots);
    }
  }

  // ---------- hands ----------

  /** Drag sideways to turn, tap to name a muscle. Up and down still scrolls the page. */
  private byHand(): void {
    const c = this.canvas;
    c.style.touchAction = 'pan-y';
    let last: { x: number; t: number } | null = null;
    let down = { x: 0, y: 0, t: 0 };
    c.addEventListener('pointerdown', (e) => {
      last = { x: e.clientX, t: e.timeStamp };
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      this.spin = 0;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!last) return;
      const dx = e.clientX - last.x;
      if (!this.held) {
        if (Math.abs(e.clientX - down.x) < 6) return;
        this.held = true;
        this.flight = 1;
        this.from.turn += still() ? 0 : SWAY * Math.sin(this.clock * 0.42) * Math.min(1, this.idle / 1.5);
      }
      const turn = (-dx / Math.max(260, c.clientWidth)) * Math.PI * 1.5;
      this.from.turn += turn;
      this.spin = THREE.MathUtils.clamp(0.6 * this.spin + 0.4 * (turn / (Math.max(1, e.timeStamp - last.t) / 1000)), -8, 8);
      last = { x: e.clientX, t: e.timeStamp };
      this.wake();
    });
    const end = (e: PointerEvent) => {
      if (!last) return;
      if (e.timeStamp - last.t > 80) this.spin = 0;
      const tap = !this.held && e.type === 'pointerup' && e.timeStamp - down.t < 500 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8;
      this.held = false;
      last = null;
      this.idle = 0;
      if (tap) this.onPick?.(this.muscleAt(e.clientX, e.clientY));
      this.wake();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  private muscleAt(x: number, y: number): string | null {
    if (!this.body || !this.header) return null;
    const box = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), this.camera);
    const hit = ray.intersectObject(this.body, false)[0];
    const m = hit?.faceIndex != null ? this.faceMuscle[hit.faceIndex] : 0;
    return m ? this.header.muscles[m - 1].name : null;
  }
}
