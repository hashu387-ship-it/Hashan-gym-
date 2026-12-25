import * as THREE from 'three';
import type { Asset, Header } from '../vendor/exercise-player/asset';

/** Values the body shader reads every frame. */
export interface BodyLook {
  tint: { value: THREE.Color };
  /** 0 paints with the tint (mistakes), 1 with the heat scale (working muscles). */
  heat: { value: number };
  /** Effort of this moment, 0 to 1: warm red to nearly white. */
  effort: { value: number };
  /** Strength of the muscle colour, 0 to 1. */
  most: { value: number };
  /** Light the working muscles give off. */
  glow: { value: number };
  /** How far working muscles swell, in metres. */
  swell: { value: number };
  rim: { value: THREE.Color };
}

export const makeLook = (): BodyLook => ({
  tint: { value: new THREE.Color() },
  heat: { value: 1 },
  effort: { value: 0 },
  most: { value: 0 },
  glow: { value: 0 },
  swell: { value: 0 },
  rim: { value: new THREE.Color() },
});

/** Cool skin, so that the warm working muscles stand out. */
export const SKIN = { dark: 0x7d6ccc, light: 0xa99ce4 };

/** Sculpted skin with muscle colour, a soft edge light and muscles that swell as they contract. */
export function bodyMaterial(map: THREE.Texture, look: BodyLook, dark: boolean): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map, color: dark ? SKIN.dark : SKIN.light, roughness: 0.52, metalness: 0, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    for (const [name, uniform] of Object.entries(look)) shader.uniforms[`look_${name}`] = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float paint;\nvarying float vPaint;\nuniform float look_swell;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;\ntransformed += objectNormal * paint * look_swell;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPaint;\nuniform vec3 look_tint;\nuniform vec3 look_rim;\nuniform float look_most;\nuniform float look_glow;\nuniform float look_heat;\nuniform float look_effort;\nvec3 hotTint;\nvec3 heatOf(float t) {\n  vec3 c = mix(vec3(0.36, 0.012, 0.12), vec3(0.80, 0.045, 0.022), smoothstep(0.0, 0.4, t));\n  c = mix(c, vec3(1.0, 0.18, 0.008), smoothstep(0.35, 0.75, t));\n  return mix(c, vec3(1.0, 0.42, 0.045), smoothstep(0.75, 1.1, t));\n}')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float mark = smoothstep(0.0, 1.0, clamp(vPaint, 0.0, 1.0));
        float grain = dot(diffuseColor.rgb, vec3(0.3333));
        hotTint = mix(look_tint, heatOf(vPaint * (0.35 + 0.75 * look_effort)), look_heat);
        diffuseColor.rgb = mix(diffuseColor.rgb, hotTint * (0.45 + 0.75 * grain), look_most * mark);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += look_rim * edge + hotTint * mark * look_glow * (0.35 + 0.65 * grain);`);
  };
  return material;
}

/** The see-through figure that shows correct form next to a mistake, only where the two are apart. */
export function ghostMaterial(color: THREE.ColorRepresentation): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: 0 } },
    vertexShader: `attribute float paint; varying vec3 vN; varying vec3 vV; varying float vFar;
      void main() { vFar = paint; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 color; uniform float strength; varying vec3 vN; varying vec3 vV; varying float vFar;
      void main() { float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
        gl_FragColor = vec4(color, strength * smoothstep(0.015, 0.075, vFar) * (0.28 + 0.72 * edge)); }`,
  });
}

/** Chrome, painted steel, rubber and padding, told apart by the colour the file gives them. */
export function gearMaterial(color: number): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  const grey = hsl.s < 0.14;
  if (grey && hsl.l > 0.6) return new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: 0.28, side: THREE.DoubleSide });
  if (grey && hsl.l > 0.32) return new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide });
  return new THREE.MeshStandardMaterial({ color, metalness: 0.05, roughness: hsl.l < 0.32 ? 0.58 : 0.66, side: THREE.DoubleSide });
}

export function gear(asset: Asset<Header>): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(asset.floats('positions'), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(asset.floats('normals'), 3));
  geometry.setIndex(new THREE.BufferAttribute(asset.array('indices', Uint16Array), 1));
  let start = 0;
  const materials = asset.header.colors.map((color, i) => {
    geometry.addGroup(start, asset.header.counts[i], i);
    start += asset.header.counts[i];
    return gearMaterial(color);
  });
  return shadowed(new THREE.Mesh(geometry, materials));
}

/** Benches, bands, cables and small machine parts are cylinders, boxes and balls. */
export function primitive([shape, width, depth, color]: number[]): THREE.Mesh {
  const geometry = shape === 0 ? new THREE.CylinderGeometry(0.5, 0.5, 1, 28) : shape === 1 ? new THREE.BoxGeometry() : new THREE.SphereGeometry(0.5, 28, 18);
  const mesh = shadowed(new THREE.Mesh(geometry, gearMaterial(color)));
  mesh.scale.set(width, 1, depth);
  return mesh;
}

export function shadowed(mesh: THREE.Mesh): THREE.Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const up = new THREE.Vector3(0, 1, 0);
const head = new THREE.Vector3();
const tail = new THREE.Vector3();

/** Stretches a part between its two ends. */
export function stretch(mesh: THREE.Mesh, ends: ArrayLike<number>, at: number): void {
  tail.set(ends[at], ends[at + 1], ends[at + 2]);
  head.set(ends[at + 3], ends[at + 4], ends[at + 5]);
  const length = tail.distanceTo(head);
  mesh.visible = length > 0.0001;
  if (!mesh.visible) return;
  mesh.position.lerpVectors(tail, head, 0.5);
  mesh.scale.y = length;
  mesh.quaternion.setFromUnitVectors(up, head.sub(tail).divideScalar(length));
}

export function place(mesh: THREE.Object3D, at: ArrayLike<number>, i: number): void {
  mesh.position.set(at[i], at[i + 1], at[i + 2]);
  mesh.quaternion.set(at[i + 3], at[i + 4], at[i + 5], at[i + 6]).normalize();
}

/** A round studio floor: a soft pool of light that fades out, with contact shadows where the body rests. */
export function studioFloor(radius: number, spots: [number, number, number, number][], dark: boolean): THREE.Group {
  const group = new THREE.Group();
  const pool = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), new THREE.MeshBasicMaterial({ map: poolTexture(dark), transparent: true, depthWrite: false, toneMapped: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = -0.004;
  pool.renderOrder = -3;
  const shade = new THREE.ShadowMaterial({ color: 0x0d0722, opacity: dark ? 0.6 : 0.3, depthWrite: false });
  // The shadow fades out before the edge of the floor, so it is never cut off.
  shade.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFloor;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;')
      .replace('#include <tonemapping_fragment>', `gl_FragColor.a *= 1.0 - smoothstep(${(0.35 * radius).toFixed(3)}, ${(0.92 * radius).toFixed(3)}, length(vFloor));\n#include <tonemapping_fragment>`);
  };
  const catcher = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), shade);
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.y = -0.003;
  catcher.receiveShadow = true;
  catcher.renderOrder = -2;
  group.add(pool, catcher);
  if (spots.length) {
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), new THREE.MeshBasicMaterial({ map: contactTexture(spots, dark), transparent: true, depthWrite: false, toneMapped: false }));
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = -0.002;
    contact.renderOrder = -1;
    group.add(contact);
  }
  return group;
}

function poolTexture(dark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  const c = dark ? '150, 128, 226' : '255, 255, 255';
  fade.addColorStop(0, `rgba(${c}, ${dark ? 0.3 : 0.85})`);
  fade.addColorStop(0.55, `rgba(${c}, ${dark ? 0.14 : 0.45})`);
  fade.addColorStop(1, `rgba(${c}, 0)`);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function contactTexture(spots: [number, number, number, number][], dark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  for (const [x, z, radius, opacity] of spots) {
    const [cx, cy, r] = [(x + 1.25) * 204.8, (z + 1.25) * 204.8, radius * 204.8];
    const fade = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    fade.addColorStop(0, `rgba(10, 5, 28, ${Math.min(1, opacity * (dark ? 2.4 : 1.5))})`);
    fade.addColorStop(1, 'rgba(10, 5, 28, 0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 512, 512);
  }
  return new THREE.CanvasTexture(canvas);
}

export interface Trail {
  object: THREE.Group;
  /** Moves the bright part of the line to a place in the loop. */
  follow: (at: number) => void;
  setStrength: (v: number) => void;
}

/** The line the weight or the hands should follow, brightest behind the moving point. */
export function trail(paths: Float32Array[], color: THREE.ColorRepresentation, looped: boolean): Trail {
  const object = new THREE.Group();
  const uniforms = { color: { value: new THREE.Color(color) }, now: { value: 0 }, strength: { value: 1 } };
  const dots: { mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3 }[] = [];
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: 'varying float vT; void main() { vT = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 color; uniform float now; uniform float strength; varying float vT;
      void main() { float behind = fract(now - vT + 1.0); float tail = pow(1.0 - clamp(behind / 0.32, 0.0, 1.0), 1.5);
        gl_FragColor = vec4(color, strength * (0.28 + 0.72 * tail)); }`,
  });
  for (const path of paths) {
    const points: THREE.Vector3[] = [];
    const count = path.length / 3 - (looped ? 1 : 0);
    for (let i = 0; i < count; i++) points.push(new THREE.Vector3().fromArray(path, 3 * i));
    // Uniform spacing keeps the line in step with the poses, which are evenly spaced in time.
    const curve = new THREE.CatmullRomCurve3(points, looped, 'catmullrom');
    const tube = new THREE.Mesh(timedTube(curve, 140, 0.007), material);
    tube.renderOrder = 3;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.02, 20, 14), new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, toneMapped: false }));
    dot.renderOrder = 4;
    object.add(tube, dot);
    dots.push({ mesh: dot, curve });
  }
  return {
    object,
    follow(at) {
      uniforms.now.value = at;
      for (const d of dots) d.curve.getPoint(at, d.mesh.position);
    },
    setStrength(v) {
      uniforms.strength.value = v;
      object.visible = v > 0.01;
      for (const d of dots) (d.mesh.material as THREE.MeshBasicMaterial).opacity = v;
    },
  };
}

/** A tube whose rings sit at equal steps of time, not of length. */
function timedTube(curve: THREE.CatmullRomCurve3, rings: number, radius: number): THREE.BufferGeometry {
  const sides = 6;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  const side = new THREE.Vector3(1, 0, 0);
  const cross = new THREE.Vector3(0, 0, 1);
  const tangent = new THREE.Vector3(0, 1, 0);
  const next = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    curve.getPoint(t, p);
    curve.getPoint(Math.min(1, t + 0.5 / rings), next);
    if (next.distanceTo(p) > 1e-6) tangent.copy(next).sub(p).normalize();
    side.set(1, 0, 0).addScaledVector(tangent, -tangent.x);
    if (side.lengthSq() < 0.01) side.set(0, 0, 1).addScaledVector(tangent, -tangent.z);
    side.normalize();
    cross.crossVectors(tangent, side);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(a) * radius, Math.sin(a) * radius];
      position.push(p.x + side.x * c + cross.x * s, p.y + side.y * c + cross.y * s, p.z + side.z * c + cross.z * s);
      uv.push(t, j / sides);
      if (i < rings && j < sides) {
        const k = i * (sides + 1) + j;
        index.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}
