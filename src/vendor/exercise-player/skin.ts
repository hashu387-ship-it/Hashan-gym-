import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Asset, ClipHeader, RigHeader } from './asset'

/** Share of each form ("good" or a mistake) in the pose. They add up to 1. */
export type Weights = Record<string, number>

interface Joint {
  name: string
  /** Turning point for blends. Null for joints that blend as plain matrices. */
  pivot: Vector3 | null
  rest: Quaternion
  origin: Vector3
}

interface Path {
  samples: Float32Array
  keys: number
  bar: Float32Array | null
  parts: Float32Array | null
  rigid: Float32Array | null
  /** The last key is the same pose as the first. */
  loops: boolean
}

const matrix = new Matrix4()
const qa = new Quaternion()
const qb = new Quaternion()
const va = new Vector3()
const vb = new Vector3()

function rotation(m: ArrayLike<number>, k: number, out: Quaternion) {
  matrix.set(m[k], m[k + 1], m[k + 2], 0, m[k + 4], m[k + 5], m[k + 6], 0, m[k + 8], m[k + 9], m[k + 10], 0, 0, 0, 0, 1)
  return out.setFromRotationMatrix(matrix).normalize()
}

function apply(m: ArrayLike<number>, k: number, p: Vector3, out: Vector3) {
  return out.set(
    m[k] * p.x + m[k + 1] * p.y + m[k + 2] * p.z + m[k + 3],
    m[k + 4] * p.x + m[k + 5] * p.y + m[k + 6] * p.z + m[k + 7],
    m[k + 8] * p.x + m[k + 9] * p.y + m[k + 10] * p.z + m[k + 11],
  )
}

/** Catmull-Rom weights of the four keys around a point, so speed does not jump at a key. */
function cubic(t: number, out: Float64Array) {
  const t2 = t * t
  const t3 = t2 * t
  out[0] = -0.5 * t3 + t2 - 0.5 * t
  out[1] = 1.5 * t3 - 2.5 * t2 + 1
  out[2] = -1.5 * t3 + 2 * t2 + 0.5 * t
  out[3] = 0.5 * t3 - 0.5 * t2
}

/** One joint between keys. Joints with a pivot turn around it, the others blend as plain matrices. */
function sample(samples: Float32Array, size: number, at: Int32Array, w: Float64Array, i: number, pivot: Vector3 | null, out: Float64Array, k: number) {
  if (!pivot) {
    for (let c = 0; c < 12; c++) {
      let sum = 0
      for (let j = 0; j < 4; j++) sum += w[j] * samples[at[j] * size + 12 * i + c]
      out[k + c] = sum
    }
    return
  }
  let x = 0, y = 0, z = 0, r = 0
  va.set(0, 0, 0)
  rotation(samples, at[1] * size + 12 * i, qb)
  for (let j = 0; j < 4; j++) {
    const a = at[j] * size + 12 * i
    rotation(samples, a, qa)
    const v = qa.dot(qb) < 0 ? -w[j] : w[j]
    x += v * qa.x
    y += v * qa.y
    z += v * qa.z
    r += v * qa.w
    va.addScaledVector(apply(samples, a, pivot, vb), w[j])
  }
  write(qa.set(x, y, z, r).normalize(), va, pivot, out, k)
}

/** The matrix that turns by `turn` and carries `pivot` to `to`. */
function write(turn: Quaternion, to: Vector3, pivot: Vector3, out: Float64Array, k: number) {
  to.sub(vb.copy(pivot).applyQuaternion(turn))
  const e = matrix.makeRotationFromQuaternion(turn).elements
  for (let r = 0; r < 3; r++) {
    out[k + 4 * r] = e[r]
    out[k + 4 * r + 1] = e[4 + r]
    out[k + 4 * r + 2] = e[8 + r]
    out[k + 4 * r + 3] = to.getComponent(r)
  }
}

/** Blend around the joint centre. A plain lerp of two rotations would shrink the limb. */
function blend(a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number, t: number, pivot: Vector3, out: Float64Array, k: number) {
  if (t <= 0 || t >= 1) {
    const [from, at] = t <= 0 ? [a, i] : [b, j]
    for (let c = 0; c < 12; c++) out[k + c] = from[at + c]
    return
  }
  rotation(a, i, qa)
  rotation(b, j, qb)
  apply(a, i, pivot, va)
  apply(b, j, pivot, vb)
  qa.slerp(qb, t)
  write(qa, va.lerp(vb, t), pivot, out, k)
}

function makeJoint(name: string, rig: string, torso: boolean): Joint {
  const female = rig.endsWith('-female')
  const open = rig.includes('-palm-')
  const height = female ? 1.71 : 1.82
  const s = name.endsWith('L') ? -1 : 1
  const at = (x: number, y: number, z: number) => new Vector3(s * x, y, z).multiplyScalar(height)
  const joint: Joint = { name, pivot: null, rest: new Quaternion(), origin: new Vector3() }
  if (name.startsWith('upper')) joint.pivot = female ? at(0.081, 0.795, -0.039) : at(0.106, 0.782, -0.029)
  if (name.startsWith('fore')) joint.pivot = female ? at(0.132, 0.646, -0.035) : at(0.162, 0.641, -0.032)
  if (name.startsWith('grip')) {
    // Hands are sculpted in their own axes, so they turn about their own origin.
    const along = new Vector3(s * (open ? 0.38 : female ? 0.43 : 0.35), -1, open ? 0.12 : 0.1).normalize()
    const side = new Vector3().crossVectors(along, new Vector3(0, 0, open ? -1 : 1)).normalize()
    joint.rest.setFromRotationMatrix(new Matrix4().makeBasis(side, along, new Vector3().crossVectors(side, along)))
    joint.origin
      .copy(female ? at(0.184, 0.541, 0) : at(0.212, 0.52, -0.004))
      .add(new Vector3(0, 0.09, open ? 0 : 0.015).applyQuaternion(joint.rest))
    joint.pivot = new Vector3()
  }
  if (torso && (name === 'spine' || name === 'pelvis')) joint.origin.y = 0.6 * height
  return joint
}

/**
 * The body of one clip. `pose` moves the skin and the equipment to a frame.
 * It knows nothing about the scene, so it also runs in tests and workers.
 */
export class Skin {
  readonly frames: number
  /** Vertices of the seamless skin, three numbers each. */
  readonly points: Float32Array
  readonly normals: Float32Array
  /** For every drawn vertex, the vertex of the seamless skin below it. */
  readonly weld: Uint16Array
  /** Drawn triangles, with those of each muscle group together. */
  readonly indices: Uint16Array
  /** The same triangles on the seamless skin. */
  readonly triangles: Uint16Array
  /** Position of the bar, for clips with one bar. */
  readonly bar = new Vector3()
  /** Both ends of every moving part, six numbers each. */
  readonly ends: Float32Array
  /** Position and turn of every moving machine part, seven numbers each. */
  readonly places: Float32Array
  readonly propJoints: number[]

  private readonly depth: Float32Array
  private readonly timings = new Map<string, Float32Array>()
  private readonly paths = new Map<string, Path>()
  private readonly ramps = new Map<string, Float32Array>()
  private readonly joints: Joint[]
  private readonly now: Float64Array
  private readonly spans: Uint8Array
  private readonly bones: Uint8Array
  private readonly bind: Float32Array
  private readonly arm: Uint8Array
  private readonly rest: Float32Array
  private readonly real: Float64Array
  private readonly dual: Float64Array
  /** The middle of the skin on each joint, in the axes of that joint. */
  private readonly middles: Vector3[]

  constructor(
    readonly clip: Asset<ClipHeader>,
    rig: Asset<RigHeader>,
  ) {
    const h = clip.header
    const names = rig.header.joints
    const n = names.length
    this.joints = names.map((name) => makeJoint(name, h.rig, names.includes('spine')))
    this.propJoints = (h.propJoints ?? []).map((name) => {
      const index = names.indexOf(name)
      if (index < 0) throw new Error(`Unknown joint "${name}"`)
      this.joints[index].pivot ??= new Vector3()
      return index
    })
    this.now = new Float64Array(n * 12)
    this.real = new Float64Array(n * 4)
    this.dual = new Float64Array(n * 4)

    this.depth = clip.floats('depth')
    this.frames = this.depth.length
    for (const [mode, key] of Object.entries(h.timings ?? {})) this.timings.set(mode, clip.floats(key))
    const moving = (h.parts ?? []).filter((p) => p.length === 4).length
    this.ends = new Float32Array(moving * 6)
    this.places = new Float32Array((h.rigid ?? []).length * 7)
    for (const [mode, key] of Object.entries(h.paths)) {
      const samples = clip.floats(key)
      const keys = samples.length / (12 * n)
      if (!Number.isInteger(keys) || keys < 2) throw new Error(`Damaged path "${key}"`)
      this.paths.set(mode, {
        samples,
        keys,
        bar: h.prop && !h.propJoints ? clip.floats(key + 'Bar') : null,
        parts: moving ? clip.floats(key + 'Parts') : null,
        rigid: h.rigid ? clip.floats(key + 'Rigid') : null,
        loops: samples.subarray(0, 12 * n).every((v, c) => Math.abs(v - samples[(keys - 1) * 12 * n + c]) < 0.002),
      })
    }
    for (const mode of h.offsets ?? []) {
      // From no offset, over the steps in between, to the whole offset.
      const middle = clip.has(mode + 'Ramp') ? clip.floats(mode + 'Ramp') : new Float32Array()
      const end = clip.floats(mode)
      const ramp = new Float32Array(end.length + middle.length + end.length)
      ramp.set(middle, end.length)
      ramp.set(end, end.length + middle.length)
      this.ramps.set(mode, ramp)
    }

    this.spans = rig.array('spans', Uint8Array)
    this.bones = rig.array('bones', Uint8Array)
    this.bind = rig.floats('bind')
    this.weld = rig.array('weld', Uint16Array)
    this.middles = this.joints.map(() => new Vector3())
    const share = new Float64Array(n)
    for (let c = 0; c < this.bones.length; c++) {
      this.middles[this.bones[c]].add(va.fromArray(this.bind, 4 * c))
      share[this.bones[c]] += this.bind[4 * c + 3]
    }
    this.middles.forEach((m, i) => m.divideScalar(share[i] || 1))
    this.points = new Float32Array(this.spans.length * 3)
    this.normals = new Float32Array(this.spans.length * 3)
    this.arm = new Uint8Array(this.spans.length)
    this.rest = new Float32Array(this.spans.length * 3)
    for (let i = 0, c = 0; i < this.spans.length; i++) {
      va.set(0, 0, 0)
      for (let j = 0; j < this.spans[i]; j++, c++) {
        const joint = this.joints[this.bones[c]]
        const w = this.bind[4 * c + 3]
        va.add(vb.fromArray(this.bind, 4 * c).applyQuaternion(joint.rest)).addScaledVector(joint.origin, w)
        if (this.spans[i] > 1 && w > 0 && /^(upper|fore)/.test(joint.name)) this.arm[i] = 1
      }
      va.toArray(this.rest, 3 * i)
    }

    const source = rig.array('indices', Uint16Array)
    const faces = clip.array('faces', Uint16Array)
    const used = new Set(faces)
    const order: number[] = []
    for (let f = 0; f < source.length / 3; f++) if (!used.has(f)) order.push(f)
    order.push(...faces)
    this.indices = new Uint16Array(source.length)
    order.forEach((f, i) => this.indices.set(source.subarray(3 * f, 3 * f + 3), 3 * i))
    this.triangles = this.indices.map((i) => this.weld[i])
  }

  /** Forms this clip can show besides "good". */
  get modes() {
    const { paths, offsets, timings } = this.clip.header
    return [...new Set([...Object.keys(paths), ...(offsets ?? []), ...Object.keys(timings ?? {})])].filter((m) => m !== 'good')
  }

  /** A "tempo" mistake without its own timing is the good form at double speed. */
  get rushes() {
    return this.paths.has('tempo') && !this.timings.has('tempo')
  }

  pose(frame: number, weights: Weights = { good: 1 }) {
    const { joints, now, ends, places } = this
    const n = joints.length
    now.fill(0)
    ends.fill(0)
    places.fill(0)
    this.bar.set(0, 0, 0)
    let total = 0
    for (const [mode, weight] of Object.entries(weights)) {
      if (!(weight > 0)) continue
      const path = this.paths.get(mode) ?? this.paths.get('good')!
      const x = this.depthAt(mode, frame, weights) * (path.keys - 1)
      const key = Math.max(0, Math.min(Math.floor(x), path.keys - 2))
      this.around(path, key, x - key)
      const w = mix
      for (let i = 0; i < n; i++) {
        const k = 12 * i
        const pivot = joints[i].pivot
        if (pivot && total === 0) {
          sample(path.samples, 12 * n, near, w, i, pivot, now, k)
        } else if (pivot) {
          sample(path.samples, 12 * n, near, w, i, pivot, scratch, 0)
          blend(now, k, scratch, 0, weight / (total + weight), pivot, now, k)
        } else {
          sample(path.samples, 12 * n, near, w, i, null, scratch, 0)
          for (let c = 0; c < 12; c++) now[k + c] += weight * scratch[c]
        }
      }
      total += weight
      for (let j = 0; j < 4; j++) {
        const share = weight * w[j]
        if (path.bar) this.bar.addScaledVector(va.fromArray(path.bar, 3 * near[j]), share)
        if (path.parts) for (let c = 0; c < ends.length; c++) ends[c] += share * path.parts[ends.length * near[j] + c]
        if (path.rigid) for (let c = 0; c < places.length; c++) places[c] += share * path.rigid[places.length * near[j] + c]
      }
      const ramp = this.ramps.get(mode)
      if (ramp) {
        const size = 12 * n
        const progress = weight * (ramp.length / size - 1)
        const step = Math.min(Math.floor(progress), ramp.length / size - 2)
        for (let c = 0; c < size; c++) {
          const a = ramp[step * size + c]
          now[c] += a + (progress - step) * (ramp[(step + 1) * size + c] - a)
        }
      }
    }
    this.bend()
    this.shade()
  }

  /** The four keys around a point of a path. A path that ends where it began runs on without a stop. */
  private around(path: Path, key: number, t: number) {
    const last = path.keys - 1
    near[0] = key > 0 ? key - 1 : path.loops ? last - 1 : 0
    near[1] = key
    near[2] = key + 1
    near[3] = key + 2 <= last ? key + 2 : path.loops ? 1 : last
    cubic(t, mix)
  }

  /** Where the middle of a joint is at every key of a form, three numbers each. */
  track(joint: string, mode = 'good') {
    const i = this.joints.findIndex((j) => j.name === joint)
    const path = this.paths.get(mode)
    if (i < 0 || !path) return null
    const n = this.joints.length
    const out = new Float32Array(path.keys * 3)
    for (let key = 0; key < path.keys; key++) apply(path.samples, 12 * (n * key + i), this.middles[i], va).toArray(out, 3 * key)
    return out
  }

  /** The path of the bar at every key of the good form, for clips with one bar. */
  get barTrack() {
    return this.paths.get('good')?.bar ?? null
  }

  /** Where a hand holds its dumbbell. */
  hold(joint: number, position: Vector3, turn: Quaternion) {
    const k = 12 * joint
    position.set(this.now[k + 3], this.now[k + 7], this.now[k + 11])
    rotation(this.now, k, turn)
  }

  private depthAt(mode: string, frame: number, weights: Weights) {
    const values = this.timings.get(mode) ?? this.depth
    const i = Math.min(Math.floor(frame), values.length - 1)
    // After the last frame the clip starts again, one whole path further.
    const next = i + 1 < values.length ? values[i + 1] : values[0] + 1
    const value = values[i] + (frame - i) * (next - values[i])
    // Lift the bar clear of the head before it changes sides.
    const amount = weights[this.clip.header.overheadSwitch ?? ''] ?? 0
    if (amount <= 0 || amount >= 1) return value
    const t = Math.min(1, Math.min(amount, 1 - amount) / 0.29)
    return value * (1 - t * t * (3 - 2 * t))
  }

  private bend() {
    const { joints, now, real, dual, spans, bones, bind, arm, rest, points } = this
    for (let i = 0; i < joints.length; i++) {
      const k = 12 * i
      rotation(now, k, qa).multiply(qb.copy(joints[i].rest).conjugate())
      va.set(now[k + 3], now[k + 7], now[k + 11]).sub(vb.copy(joints[i].origin).applyQuaternion(qa))
      qa.toArray(real, 4 * i)
      qb.set(va.x / 2, va.y / 2, va.z / 2, 0).multiply(qa).toArray(dual, 4 * i)
    }
    for (let i = 0, c = 0; i < spans.length; i++) {
      const end = c + spans[i]
      let x = 0
      let y = 0
      let z = 0
      if (arm[i]) {
        // Dual quaternions keep the shoulder and elbow round.
        let rx = 0, ry = 0, rz = 0, rw = 0, dx = 0, dy = 0, dz = 0, dw = 0
        for (; c < end; c++) {
          const b = 4 * bones[c]
          let w = bind[4 * c + 3]
          if (rx * real[b] + ry * real[b + 1] + rz * real[b + 2] + rw * real[b + 3] < 0) w = -w
          rx += w * real[b]
          ry += w * real[b + 1]
          rz += w * real[b + 2]
          rw += w * real[b + 3]
          dx += w * dual[b]
          dy += w * dual[b + 1]
          dz += w * dual[b + 2]
          dw += w * dual[b + 3]
        }
        const length = Math.hypot(rx, ry, rz, rw) || 1
        qa.set(rx / length, ry / length, rz / length, rw / length)
        va.fromArray(rest, 3 * i).applyQuaternion(qa)
        qb.set(dx / length, dy / length, dz / length, dw / length).multiply(qa.conjugate())
        x = va.x + 2 * qb.x
        y = va.y + 2 * qb.y
        z = va.z + 2 * qb.z
      } else {
        for (; c < end; c++) {
          const k = 12 * bones[c]
          const bx = bind[4 * c]
          const by = bind[4 * c + 1]
          const bz = bind[4 * c + 2]
          const w = bind[4 * c + 3]
          x += now[k] * bx + now[k + 1] * by + now[k + 2] * bz + now[k + 3] * w
          y += now[k + 4] * bx + now[k + 5] * by + now[k + 6] * bz + now[k + 7] * w
          z += now[k + 8] * bx + now[k + 9] * by + now[k + 10] * bz + now[k + 11] * w
        }
      }
      points[3 * i] = x
      points[3 * i + 1] = y
      points[3 * i + 2] = z
    }
  }

  private shade() {
    const { points: p, normals: n, triangles } = this
    n.fill(0)
    for (let i = 0; i < triangles.length; i += 3) {
      const a = 3 * triangles[i]
      const b = 3 * triangles[i + 1]
      const c = 3 * triangles[i + 2]
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2]
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]
      const x = uy * vz - uz * vy
      const y = uz * vx - ux * vz
      const z = ux * vy - uy * vx
      for (const k of [a, b, c]) {
        n[k] += x
        n[k + 1] += y
        n[k + 2] += z
      }
    }
    for (let i = 0; i < n.length; i += 3) {
      const length = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1
      n[i] /= length
      n[i + 1] /= length
      n[i + 2] /= length
    }
  }
}

const scratch = new Float64Array(12)
const mix = new Float64Array(4)
const near = new Int32Array(4)
