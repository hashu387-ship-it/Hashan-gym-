/** Shaders of the living body. Heat is data here: cold is indigo, working is orange, hottest is near white. */

/** The heat scale, cold to hot, in sRGB. The interface uses the same colours (see styles.css). */
export const HEAT = {
  dark: ['#2a1c63', '#5a2389', '#a92a72', '#ee5340', '#ff9a2e', '#ffe7a3'],
  light: ['#c9c2e6', '#a892d6', '#c2548f', '#ee5a3c', '#ff8f22', '#ffd25e'],
};

const RAMP = /* glsl */ `
uniform vec3 ramp[6];
vec3 heat(float t) {
  t = clamp(t, 0.0, 1.0) * 5.0;
  vec3 c = mix(ramp[0], ramp[1], smoothstep(0.0, 1.0, t));
  c = mix(c, ramp[2], smoothstep(1.0, 2.0, t));
  c = mix(c, ramp[3], smoothstep(2.0, 3.0, t));
  c = mix(c, ramp[4], smoothstep(3.0, 4.0, t));
  return mix(c, ramp[5], smoothstep(4.0, 5.0, t));
}`;

const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

/** Chest and belly rise a few millimetres with each breath. */
const BREATHE = /* glsl */ `
uniform float breath;
vec3 breathe(vec3 p, vec3 n) {
  float chest = exp(-pow((p.y - 1.31) / 0.15, 2.0)) + 0.5 * exp(-pow((p.y - 1.1) / 0.1, 2.0));
  float trunk = smoothstep(0.24, 0.14, abs(p.x));
  p += n * breath * 0.007 * chest * trunk;
  p.y += breath * 0.004 * smoothstep(1.15, 1.5, p.y);
  return p;
}`;

export const BODY_VERTEX = /* glsl */ `
attribute float heatA; attribute float heatB;
uniform float blend;
varying float vHeat; varying vec3 vNormal2; varying vec3 vView; varying vec3 vPlace; varying vec2 vUv2;
${BREATHE}
void main() {
  vHeat = mix(heatA, heatB, blend);
  vec3 p = breathe(position, normal);
  p += normal * 0.004 * vHeat * (0.5 + 0.5 * breath);
  vPlace = p; vUv2 = uv;
  vec4 v = modelViewMatrix * vec4(p, 1.0);
  vNormal2 = normalMatrix * normal; vView = -v.xyz;
  gl_Position = projectionMatrix * v;
}`;

export const BODY_FRAGMENT = /* glsl */ `
uniform sampler2D map; uniform float hasMap;
uniform float time, warmth, dark, water, wWater, wPulse, wGlass, beat, wave, gain;
uniform vec3 heart, pool, foam;
varying float vHeat; varying vec3 vNormal2; varying vec3 vView; varying vec3 vPlace; varying vec2 vUv2;
${RAMP}
${NOISE}
void main() {
  vec3 n = normalize(vNormal2), v = normalize(vView);
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float edge = pow(1.0 - facing, 2.6);
  vec3 grainColor = texture2D(map, vUv2).rgb;
  float grain = mix(0.62, dot(grainColor, vec3(0.3333)), hasMap);

  // Warm trunk, cool hands and feet, as a thermal camera sees a person.
  float core = exp(-pow((vPlace.y - 1.32) / 0.42, 2.0)) * smoothstep(0.42, 0.06, abs(vPlace.x));
  float t = 0.05 + warmth * (0.1 + 0.4 * core);
  float drift = noise(vPlace * 5.0 + vec3(0.0, -time * 0.35, time * 0.1)) - 0.5;
  t += drift * (0.05 + 0.1 * warmth);
  float muscle = smoothstep(0.02, 1.0, vHeat);
  t = mix(t, max(t, 0.38 + 0.6 * vHeat), smoothstep(0.03, 0.35, vHeat));
  t += muscle * 0.05 * sin(time * 1.7 + vPlace.y * 9.0);

  // The pulse starts at the heart and runs out to the hands and feet.
  float far = distance(vPlace, heart);
  float pulse = beat * exp(-far * far * 46.0) * 1.1 + 0.42 * exp(-pow((far - wave) / 0.075, 2.0)) * exp(-wave * 1.5);
  t += wPulse * pulse;
  t += (grain - 0.62) * (0.42 + 0.3 * muscle);
  t -= 0.09 * edge;

  // Soft studio light keeps the shape readable.
  float key = clamp(dot(n, normalize(vec3(-0.45, 0.65, 0.6))), 0.0, 1.0);
  float side = clamp(dot(n, normalize(vec3(0.85, 0.15, 0.2))), 0.0, 1.0);
  float shade = 0.5 + 0.62 * key + 0.16 * side;
  vec3 color = heat(t) * mix(shade, 1.0, 0.45 * muscle);
  color *= mix(0.62, 1.12, grain) / 0.9;
  color += heat(min(1.0, t + 0.22)) * edge * mix(0.12, 0.6, dark);

  // Glass: the figure steps back so the outer layer can speak.
  color = mix(color, mix(color, heat(0.1) * shade, 0.45), wGlass * (1.0 - muscle));

  // Water rises inside the body.
  float level = water + 0.008 * sin(vPlace.x * 26.0 + time * 2.4) + 0.006 * sin(vPlace.z * 31.0 - time * 1.9);
  float under = smoothstep(0.004, -0.004, vPlace.y - level);
  float light = noise(vPlace * vec3(13.0, 9.0, 13.0) + vec3(time * 0.4, -time * 0.9, 0.0));
  vec3 wet = pool * (0.55 + 0.55 * shade * grain + 0.35 * pow(light, 3.0)) + foam * edge * 0.5;
  float line = exp(-pow((vPlace.y - level) / 0.006, 2.0));
  vec3 dry = mix(heat(0.06), color, 0.35) * mix(0.8, 1.0, shade);
  color = mix(color, mix(dry, wet, under) + foam * line * 0.9, wWater);

  gl_FragColor = vec4(color * gain, 1.0);
  #include <colorspace_fragment>
}`;

/** The outer layer: clear like glass, bright at the edge. */
export const LAYER_VERTEX = /* glsl */ `
attribute vec3 out1; attribute float mask;
uniform float amount;
varying vec3 vNormal2; varying vec3 vView; varying float vFat; varying vec3 vPlace;
${BREATHE}
void main() {
  vec3 p = position + out1 * (0.005 + amount * mask);
  p = breathe(p, out1);
  vFat = amount * mask; vPlace = p;
  vec4 v = modelViewMatrix * vec4(p, 1.0);
  vNormal2 = normalMatrix * out1; vView = -v.xyz;
  gl_Position = projectionMatrix * v;
}`;

export const LAYER_FRAGMENT = /* glsl */ `
uniform float strength, time, dark, scan; uniform vec3 tint;
varying vec3 vNormal2; varying vec3 vView; varying float vFat; varying vec3 vPlace;
void main() {
  float facing = abs(dot(normalize(vNormal2), normalize(vView)));
  float edge = pow(1.0 - facing, 2.2);
  float body = smoothstep(0.0, 0.05, vFat);
  float lines = 0.5 + 0.5 * sin(vPlace.y * 190.0 - time * 1.4);
  float sweep = exp(-pow((vPlace.y - scan) / 0.03, 2.0));
  float a = edge * 1.1 + body * (0.13 + 0.12 * lines) + sweep * 0.45;
  gl_FragColor = vec4(tint * (0.75 + 0.6 * edge + sweep), clamp(a * strength, 0.0, 0.95));
  #include <colorspace_fragment>
}`;

/** The ring around the feet: how much of the day's goal is done. */
export const RING_VERTEX = /* glsl */ `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const RING_FRAGMENT = /* glsl */ `
uniform float value, time, dark, cool; uniform vec3 track, pool;
varying vec2 vP;
${RAMP}
void main() {
  float r = length(vP);
  float turn = fract(atan(vP.x, -vP.y) / 6.2831853 + 1.0);
  float w = fwidth(r) * 1.2;
  float band = smoothstep(0.605 - w, 0.605, r) * smoothstep(0.655 + w, 0.655, r);
  float over = max(0.0, value - 1.0);
  float full = step(turn, clamp(value, 0.0, 1.0));
  float tick = 0.0;
  vec3 hot = mix(heat(0.35 + 0.6 * turn / max(0.05, min(1.0, value))), pool, cool);
  vec3 floorColor = mix(heat(0.5), pool, cool);
  float head = exp(-pow((turn - clamp(value, 0.0, 0.998)) / 0.012, 2.0)) * step(0.004, value);
  float glow = exp(-pow((r - 0.63) / 0.06, 2.0)) * full * 0.35;
  vec3 color = mix(track, hot, full) + hot * head;
  float a = band * mix(0.28 + 0.2 * tick, 1.0, full) + glow * (0.7 + 0.3 * sin(time * 2.0));
  float ground = smoothstep(0.95, 0.1, r) * mix(0.0, 0.22, dark);
  gl_FragColor = vec4(mix(floorColor, color, clamp(a * 1.5, 0.0, 1.0)), max(clamp(a, 0.0, 1.0), ground * (0.35 + 0.65 * min(1.0, value))));
  #include <colorspace_fragment>
}`;

/** Sparks that rise from muscles that worked. */
export const SPARK_VERTEX = /* glsl */ `
attribute float seed; attribute float power;
uniform float time, size, amount;
varying float vLife; varying float vPower;
void main() {
  float life = fract(time * (0.1 + 0.12 * fract(seed * 7.3)) + seed);
  vLife = life; vPower = power * step(fract(seed * 13.7), amount);
  vec3 p = position;
  p.y += life * (0.28 + 0.4 * fract(seed * 3.1));
  p.x += 0.05 * sin(life * 7.0 + seed * 40.0) * life;
  p.z += 0.05 * cos(life * 6.0 + seed * 23.0) * life + 0.03 * sign(p.z + 0.19);
  vec4 v = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = size * (0.5 + fract(seed * 5.7)) * (1.0 - 0.6 * life) / -v.z;
  gl_Position = projectionMatrix * v;
}`;
export const SPARK_FRAGMENT = /* glsl */ `
varying float vLife; varying float vPower;
${RAMP}
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d) * sin(vLife * 3.14159) * vPower;
  if (a < 0.01) discard;
  gl_FragColor = vec4(heat(0.98 - 0.55 * vLife), a);
  #include <colorspace_fragment>
}`;

/** Warm air behind the body. */
export const AIR_VERTEX = /* glsl */ `varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
export const AIR_FRAGMENT = /* glsl */ `
uniform float time, warmth, dark, aspect, middle, cool; uniform vec3 ground, pool;
varying vec2 vP;
${RAMP}
${NOISE}
void main() {
  vec2 p = vec2(vP.x * aspect, vP.y - middle);
  float n = noise(vec3(p * 2.2 + vec2(0.0, -time * 0.12), time * 0.07)) * 0.6 + noise(vec3(p * 5.0 + vec2(0.0, -time * 0.25), 4.0)) * 0.4;
  float glow = exp(-dot(p * vec2(1.7, 0.95), p * vec2(1.7, 0.95))) * (0.55 + 0.9 * n);
  vec3 c = mix(heat(0.12 + 0.34 * warmth), pool * 0.7, cool);
  float a = glow * mix(0.26, 0.5, dark) * (0.5 + 0.7 * warmth + 0.4 * cool);
  vec3 color = mix(ground, c, clamp(a, 0.0, 1.0));
  // A little grain stops the dark from showing bands.
  color += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;
