// The highway and its surroundings for the five stage themes (v4 graphics overhaul):
//  - sky: gradient + drifting fbm clouds per stage, setting sun, stars
//  - three layered skyline silhouettes (city / mesas / peaks / spires) for depth
//  - worn asphalt road with neon lane lines, raised curbs, paved sidewalks
//  - Neon City street: instanced facade buildings (baked ground AO, lit windows), shopfronts
//    with our invented shop names, awnings, neon blade signs, rooftop tanks/AC/antennas,
//    lamp posts, vending machines, planters, crates, parked cargo bikes and steam vents
//  - the other stages keep their v3 prop families, rebuilt as instanced toon props
//  - weather: snow (Frost Line), rain + lightning + reflective puddles (Storm Foundry),
//    embers (Storm Foundry), stars (Cosmic Skyway)
// Every prop lives in an InstancedMesh pool (PropSet). Five 40 m chunks recycle ahead of the
// runner by rewriting their slots; each theme's props sit in one group that sinks / rises
// over ~2 s when the stage changes, while every colour lerps.
import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry,
  DirectionalLight, DodecahedronGeometry, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry,
  InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
  OctahedronGeometry, PlaneGeometry, Points, PointsMaterial, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LANE_W } from './track.js';
import { dotTexture, sunTexture } from './textures.js';
import {
  aoTexture, asphaltTexture, awningTexture, bladeAtlas, facadeAtlas, pavingTexture, shopAtlas, skylineTexture, vendingTexture,
} from './citytex.js';
import { TOON, addInk, glow, toonMaterial } from './toon.js';

export const FOG_COLOR = '#6b2a72';
const ROAD_W = LANE_W * 3 + 1.0;
const ROAD_LEN = 260;
const CHUNK_LEN = 40;
const CHUNKS = 5;
const SWAP_TIME = 2;
const WALK_W = 3.2; // sidewalk width
const FRONT = ROAD_W / 2 + 0.4 + WALK_W; // building line
const FLASH_C = new Color('#d8ccff');
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

/** Colour sets per theme. road/ground/walk are multiplied over textures; grade feeds the post pass. */
const THEMES = [
  { // Neon City
    top: '#0c0724', mid: '#3a1863', low: '#6b2a72', glow: '#ff8a63', fog: '#6b2a72', hemi: '#a596ff', hemiG: '#2b1036',
    key: '#ffc9a6', road: '#ffffff', ground: '#ffffff', lane: '#45f3ff', edge: '#ff4fd8', ridge: '#2a1142', curb: '#3a2a5c',
    roadE: '#000000', groundE: '#000000', walk: '#9a8cb8', cloud: '#8a4a9a', far: '#4a2a74', midL: '#341a58', near: '#24123f',
    lamp: '#ffc46b', rim: '#ff9ad2', lift: '#140626', gain: '#fff2ea',
    sun: 1, snow: 0, sparks: 0, stars: 0, groundA: 1, rain: 0, clouds: 0.45, sat: 1.12, kind: 'city',
  },
  { // Sunset Canyon
    top: '#2a1035', mid: '#b5452e', low: '#e0773f', glow: '#ffd27a', fog: '#c9683b', hemi: '#ffd2a8', hemiG: '#5a2416',
    key: '#ffe0b0', road: '#ffd2b4', ground: '#ffb48a', lane: '#ffe07a', edge: '#ff6a2e', ridge: '#7c3320', curb: '#8a4a2c',
    roadE: '#3a1a10', groundE: '#8a3a18', walk: '#e0a07a', cloud: '#ffc08a', far: '#c8643c', midL: '#a04a2c', near: '#7a3020',
    lamp: '#ffe0a0', rim: '#ffd27a', lift: '#260c06', gain: '#fff4e2',
    sun: 1, snow: 0, sparks: 0, stars: 0, groundA: 1, rain: 0, clouds: 0.55, sat: 1.08, kind: 'mesa',
  },
  { // Frost Line
    top: '#0b2550', mid: '#3d7bb6', low: '#b4dbf4', glow: '#effaff', fog: '#a7d0ec', hemi: '#e6f6ff', hemiG: '#557590',
    key: '#ffffff', road: '#d8ecff', ground: '#ffffff', lane: '#4fd8ff', edge: '#ffffff', ridge: '#8db4d6', curb: '#9ab8d4',
    roadE: '#24364e', groundE: '#b4cde2', walk: '#e8f2ff', cloud: '#f2f8ff', far: '#b0cde8', midL: '#86aacc', near: '#6488ae',
    lamp: '#bff4ff', rim: '#ffffff', lift: '#081830', gain: '#f6fbff',
    sun: 0.35, snow: 1, sparks: 0, stars: 0, groundA: 1, rain: 0, clouds: 0.7, sat: 0.96, kind: 'peaks',
  },
  { // Storm Foundry
    top: '#040406', mid: '#1b1114', low: '#3a1916', glow: '#8a2a14', fog: '#2b1513', hemi: '#8a6a74', hemiG: '#1a0a0a',
    key: '#ff9a70', road: '#b0a0a0', ground: '#8a6060', lane: '#ff3b30', edge: '#ffb02e', ridge: '#150a0a', curb: '#4a3434',
    roadE: '#0c0606', groundE: '#1a0a08', walk: '#7a6466', cloud: '#2e2022', far: '#2c1c1e', midL: '#201416', near: '#170d10',
    lamp: '#d8743a', rim: '#ff7a3a', lift: '#120606', gain: '#ffeadf',
    sun: 0, snow: 0, sparks: 0.6, stars: 0, groundA: 1, rain: 1, clouds: 0.9, sat: 0.92, kind: 'city',
  },
  { // Cosmic Skyway
    top: '#04021a', mid: '#170d48', low: '#2a1062', glow: '#18c6b8', fog: '#1d0f4a', hemi: '#a090ff', hemiG: '#0a0420',
    key: '#b0f0ff', road: '#b8a8ff', ground: '#40308a', lane: '#2affd5', edge: '#c058ff', ridge: '#120830', curb: '#2a1a66',
    roadE: '#0c0630', groundE: '#000000', walk: '#4a3aa0', cloud: '#5a2ab0', far: '#2e1c74', midL: '#22145a', near: '#1a0e44',
    lamp: '#2affd5', rim: '#8af0ff', lift: '#08031c', gain: '#f2ecff',
    sun: 0, snow: 0, sparks: 0, stars: 1, groundA: 0, rain: 0, clouds: 0.35, sat: 1.15, kind: 'spires',
  },
];
const COLOR_KEYS = ['top', 'mid', 'low', 'glow', 'fog', 'hemi', 'hemiG', 'key', 'road', 'ground', 'lane', 'edge', 'ridge', 'curb', 'roadE', 'groundE',
  'walk', 'cloud', 'far', 'midL', 'near', 'lamp', 'rim', 'lift', 'gain'];
const NUM_KEYS = ['sun', 'snow', 'sparks', 'stars', 'groundA', 'rain', 'clouds', 'sat'];
const toState = (t) => ({
  ...Object.fromEntries(COLOR_KEYS.map((k) => [k, new Color(t[k])])),
  ...Object.fromEntries(NUM_KEYS.map((k) => [k, t[k]])),
});

function skyMaterial() {
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new Color() }, mid: { value: new Color() }, low: { value: new Color() }, glow: { value: new Color() },
      cloud: { value: new Color() }, cloudAmt: { value: 0.5 }, time: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 glow; uniform vec3 cloud;
      uniform float cloudAmt; uniform float time;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 c = mix(low, glow, smoothstep(0.0, 0.05, h));
        c = mix(c, mid, smoothstep(0.05, 0.28, h));
        c = mix(c, top, smoothstep(0.28, 0.7, h));
        // cloud band: flattened fbm on the sky dome, drifting slowly sideways
        vec2 uv = vec2(atan(d.x, -d.z) * 2.2 + time * 0.004, h * 9.0);
        float n = fbm(uv * vec2(1.6, 1.0) + vec2(0.0, time * 0.01));
        float band = smoothstep(0.04, 0.16, h) * (1.0 - smoothstep(0.32, 0.6, h));
        float cl = smoothstep(0.52, 0.78, n) * band * cloudAmt;
        // toon clouds: two flat tones with a lit rim on the underside
        vec3 cc = mix(cloud * 0.72, cloud, step(0.66, n));
        cc = mix(cc, glow, 0.25 * smoothstep(0.1, 0.0, h - 0.06));
        c = mix(c, cc, step(0.02, cl) * min(1.0, cl * 2.4));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

const DOT = { tex: null };
function particles(count, color, size, attenuate, additive) {
  DOT.tex = DOT.tex || dotTexture();
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  const mat = new PointsMaterial({ color, size, map: DOT.tex, sizeAttenuation: attenuate, transparent: true, opacity: 0, depthWrite: false, fog: false });
  if (additive) mat.blending = AdditiveBlending;
  const p = new Points(geo, mat);
  p.frustumCulled = false;
  return p;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const ZERO = new Matrix4().makeScale(0, 0, 0);
const _c = new Color();

/**
 * A pool of instances of one prop, CHUNKS x perChunk slots. Slots are written in track
 * space (z = -s); the theme group scrolls with the runner so nothing moves per frame.
 */
class PropSet {
  constructor(group, geo, mat, perChunk, { ink = false, inkGeo = null, colors = false } = {}) {
    this.per = perChunk;
    this.mesh = new InstancedMesh(geo, mat, perChunk * CHUNKS);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < perChunk * CHUNKS; i++) this.mesh.setMatrixAt(i, ZERO);
    if (colors) for (let i = 0; i < perChunk * CHUNKS; i++) this.mesh.setColorAt(i, _c.set('#ffffff'));
    group.add(this.mesh);
    if (ink) addInk(this.mesh, undefined, inkGeo);
    this.dirty = true;
  }
  /** Place slot i of chunk ci. */
  put(ci, i, x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) {
    if (i >= this.per) return;
    _q.setFromAxisAngle(_up, ry);
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    this.mesh.setMatrixAt(ci * this.per + i, _m);
    this.dirty = true;
  }
  tint(ci, i, color) {
    if (i < this.per && this.mesh.instanceColor) this.mesh.setColorAt(ci * this.per + i, _c.set(color));
  }
  /** Hide every slot of chunk ci from index `from` on. */
  clear(ci, from = 0) {
    for (let i = from; i < this.per; i++) this.mesh.setMatrixAt(ci * this.per + i, ZERO);
    this.dirty = true;
  }
  flush() {
    if (!this.dirty) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.dirty = false;
  }
}

// ---------- shared prop geometry (built once, merged so each prop is one draw) ----------
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2));
/** Non-indexed copy (mergeGeometries needs every part in the same form). */
const ni = (g) => (g.index ? g.toNonIndexed() : g);
function lampGeometry() {
  // pole + curved arm reaching over the road (+x side; mirrored by rotation)
  const pole = new CylinderGeometry(0.08, 0.11, 6.2, 8).translate(0, 3.1, 0);
  const arm = new TorusGeometry(0.7, 0.06, 6, 10, Math.PI / 2).rotateY(Math.PI).translate(-0.7, 6.2, 0);
  const head = rbox(0.7, 0.16, 0.34, 0.06).translate(-1.45, 6.82, 0);
  const base = new CylinderGeometry(0.2, 0.24, 0.35, 8).translate(0, 0.17, 0);
  return mergeGeometries([pole, arm, head, base].map(ni));
}
function tankGeometry() {
  const legs = [];
  for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) legs.push(new BoxGeometry(0.1, 1.0, 0.1).translate(x, 0.5, z));
  const body = new CylinderGeometry(0.95, 0.95, 1.6, 12).translate(0, 1.8, 0);
  const roof = new ConeGeometry(1.0, 0.6, 12).translate(0, 2.9, 0);
  return mergeGeometries([...legs, body, roof].map(ni));
}
function acGeometry() {
  const box = rbox(1.2, 0.8, 0.9, 0.08).translate(0, 0.4, 0);
  const fan = new CylinderGeometry(0.3, 0.3, 0.06, 12).rotateX(Math.PI / 2).translate(0.15, 0.42, -0.46);
  return mergeGeometries([box, fan].map(ni));
}
function antennaGeometry() {
  const mast = new CylinderGeometry(0.04, 0.06, 3.2, 6).translate(0, 1.6, 0);
  const bars = [0.6, 1.0, 1.4].map((w, i) => new BoxGeometry(w, 0.04, 0.04).translate(0, 2.0 + i * 0.4, 0));
  const dish = new SphereGeometry(0.35, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2.4).translate(0, 1.2, 0.2);
  return mergeGeometries([mast, ...bars, dish].map(ni));
}
function bikeGeometry() {
  // a parked cargo bike: two wheels, frame tubes, a box at the front
  const parts = [];
  for (const z of [-0.75, 0.75]) parts.push(new TorusGeometry(0.33, 0.045, 6, 16).rotateY(Math.PI / 2).translate(0, 0.36, z));
  parts.push(new CylinderGeometry(0.035, 0.035, 1.3, 6).rotateX(Math.PI / 2).translate(0, 0.62, 0.1));
  parts.push(new CylinderGeometry(0.035, 0.035, 0.6, 6).translate(0, 0.7, 0.55));
  parts.push(rbox(0.32, 0.06, 0.18, 0.02).translate(0, 1.02, 0.55)); // saddle
  parts.push(new CylinderGeometry(0.03, 0.03, 0.75, 6).translate(0, 0.9, -0.55));
  parts.push(new CylinderGeometry(0.025, 0.025, 0.5, 6).rotateZ(Math.PI / 2).translate(0, 1.25, -0.55)); // bars
  parts.push(rbox(0.62, 0.42, 0.62, 0.05).translate(0, 0.75, -0.95)); // cargo box
  return mergeGeometries(parts.map(ni));
}
function planterGeometry() {
  const box = rbox(1.1, 0.55, 1.1, 0.08).translate(0, 0.27, 0);
  const bush = [[0, 0.85, 0, 0.45], [0.25, 0.75, 0.2, 0.32], [-0.25, 0.78, -0.15, 0.34]].map(([x, y, z, r]) => new IcosahedronGeometry(r, 1).translate(x, y, z));
  return [box, mergeGeometries(bush.map(ni))];
}
function cratesGeometry() {
  return mergeGeometries([
    rbox(0.8, 0.8, 0.8, 0.05).translate(0, 0.4, 0),
    rbox(0.7, 0.7, 0.7, 0.05).rotateY(0.4).translate(0.1, 1.15, 0.05),
    rbox(0.6, 0.6, 0.6, 0.05).rotateY(-0.3).translate(-0.85, 0.3, 0.15),
  ].map(ni));
}
function cactusGeometry() {
  const trunk = new CylinderGeometry(0.28, 0.32, 3.2, 8).translate(0, 1.6, 0);
  const top = new SphereGeometry(0.28, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 3.2, 0);
  const armA = new CylinderGeometry(0.18, 0.18, 1.0, 8).translate(0.55, 1.9, 0);
  const elbowA = new CylinderGeometry(0.18, 0.18, 0.5, 8).rotateZ(Math.PI / 2).translate(0.32, 1.45, 0);
  const armB = new CylinderGeometry(0.16, 0.16, 0.8, 8).translate(-0.5, 2.3, 0);
  const elbowB = new CylinderGeometry(0.16, 0.16, 0.42, 8).rotateZ(Math.PI / 2).translate(-0.3, 1.95, 0);
  return mergeGeometries([trunk, top, armA, elbowA, armB, elbowB].map(ni));
}
function pineGeometry() {
  const tiers = [0, 1, 2].map((i) => new ConeGeometry(1.6 - i * 0.4, 2.2, 8).translate(0, 1.9 + i * 1.3, 0));
  const trunk = new CylinderGeometry(0.18, 0.22, 1.2, 6).translate(0, 0.6, 0);
  const snow = [0, 1, 2].map((i) => new ConeGeometry(0.9 - i * 0.22, 0.9, 8).translate(0, 2.6 + i * 1.3 + 0.35, 0));
  return [mergeGeometries([...tiers, trunk].map(ni)), mergeGeometries(snow.map(ni))];
}

/** Facade shader patch: world-scaled UVs from instance scale, 2-style atlas, baked ground AO, lit windows above the shop floor. */
function facadeHook(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('void main() {', 'varying vec3 vFac; varying float vRoof; varying float vStyle;\nvoid main() {')
    .replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
       vec3 fsc = vec3(1.0);
       #ifdef USE_INSTANCING
         fsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
         float fseed = fract(sin(float(gl_InstanceID) * 12.9898 + 4.1) * 43758.5453);
       #else
         float fseed = 0.3;
       #endif
       vec3 fp = position * fsc;
       vec2 fuv = abs(normal.x) > 0.5 ? vec2(fp.z, fp.y) : vec2(fp.x, fp.y);
       vFac = vec3(fuv / 12.0 + vec2(floor(fseed * 4.0) * 0.25, floor(fract(fseed * 7.0) * 4.0) * 0.25), fp.y);
       vRoof = step(0.5, normal.y);
       vStyle = step(0.55, fract(fseed * 3.7));`,
    );
  sh.fragmentShader = sh.fragmentShader
    .replace('void main() {', 'varying vec3 vFac; varying float vRoof; varying float vStyle;\nvoid main() {')
    .replace(
      '#include <map_fragment>',
      `vec2 fa = vec2((fract(vFac.x) + vStyle) * 0.5, fract(vFac.y));
       vec4 facC = texture2D(map, fa);
       facC = mix(facC, vec4(0.16, 0.14, 0.2, 1.0), vRoof);
       diffuseColor *= facC;
       diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(0.0, 5.0, vFac.z)); // baked ground AO`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `totalEmissiveRadiance *= texture2D(emissiveMap, fa).rgb * (1.0 - vRoof) * step(3.6, vFac.z);`,
    );
}
/** Atlas-cell patch: per-instance cell offset (aCell) into a cols x rows atlas. */
const cellHook = (cols, rows) => (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('void main() {', 'attribute vec2 aCell;\nvoid main() {')
    .replace('#include <uv_vertex>', `#include <uv_vertex>
      #ifdef USE_MAP
        vMapUv = (uv + aCell) * vec2(${1 / cols}, ${1 / rows});
      #endif
      #ifdef USE_EMISSIVEMAP
        vEmissiveMapUv = (uv + aCell) * vec2(${1 / cols}, ${1 / rows});
      #endif`);
};

export function createWorld(scene, renderer) {
  const fog = new Fog(FOG_COLOR, 38, 170);
  scene.fog = fog;
  const hemi = new HemisphereLight('#a596ff', '#2b1036', 1.8);
  scene.add(hemi);
  const key = new DirectionalLight('#ffc9a6', 2.1);
  key.position.set(-5, 12, 9);
  scene.add(key);

  const skyMat = skyMaterial();
  const sky = new Mesh(new SphereGeometry(450, 32, 16), skyMat);
  sky.renderOrder = -2;
  scene.add(sky);

  const sunMat = new MeshBasicMaterial({ map: sunTexture(), transparent: true, fog: false, depthWrite: false });
  const sun = new Mesh(new PlaneGeometry(170, 170), sunMat);
  sun.position.set(0, 30, -420);
  sun.renderOrder = -1;
  scene.add(sun);

  // ---------- skyline layers (far -> near), A/B per layer to cross-fade between kinds ----------
  const KINDS = ['city', 'mesa', 'peaks', 'spires'];
  const skyTex = {};
  const skylineTex = (kind, layer) => (skyTex[kind + layer] ||= skylineTexture(kind, layer + 1));
  const layers = [
    { r: 330, h: 95, y: -8, key: 'far' },
    { r: 250, h: 68, y: -6, key: 'midL' },
    { r: 190, h: 46, y: -4, key: 'near' },
  ].map((L, li) => {
    const geo = new CylinderGeometry(L.r, L.r, L.h, 64, 1, true, Math.PI * 0.55, Math.PI * 0.9);
    const mk = () => {
      const mat = new MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, side: BackSide, alphaTest: 0.02 });
      const m = new Mesh(geo, mat);
      m.position.y = L.h / 2 + L.y;
      m.renderOrder = -1;
      scene.add(m);
      return m;
    };
    return { ...L, li, a: mk(), b: mk(), kindA: '', kindB: '' };
  });
  for (const L of layers) {
    for (const m of [L.a, L.b]) {
      m.material.map = skylineTex('city', L.li);
      m.material.map.repeat.set(2, 1);
    }
  }

  // ---------- road, curbs, sidewalks, ground ----------
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const roadTex = asphaltTexture();
  roadTex.repeat.set(1, ROAD_LEN / 16);
  roadTex.anisotropy = aniso;
  const walkTex = pavingTexture();
  walkTex.repeat.set(WALK_W / 2, ROAD_LEN / 2);
  walkTex.anisotropy = aniso;
  const strip = (w, len, mat, x, y, z = 20 - len / 2) => {
    const m = new Mesh(new PlaneGeometry(w, len), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };
  const roadMat = toonMaterial({ map: roadTex, rim: 0 });
  const groundMat = toonMaterial({ color: '#1d1230', transparent: true, rim: 0 });
  const walkMat = toonMaterial({ map: walkTex, transparent: true, rim: 0 });
  strip(ROAD_W, ROAD_LEN, roadMat, 0, 0);
  const groundMesh = strip(400, ROAD_LEN, groundMat, 0, -0.05);
  const walks = [-1, 1].map((s) => strip(WALK_W, ROAD_LEN, walkMat, s * (ROAD_W / 2 + 0.4 + WALK_W / 2), 0.16));
  const laneMat = glow('#45f3ff');
  const edgeMat = glow('#ff4fd8');
  const curbMat = toonMaterial({ color: '#3a2a5c' });
  for (const x of [-LANE_W / 2, LANE_W / 2]) strip(0.09, ROAD_LEN, laneMat, x, 0.012);
  const curbGeo = new RoundedBoxGeometry(0.42, 0.34, ROAD_LEN, 2, 0.06);
  for (const s of [-1, 1]) {
    strip(0.16, ROAD_LEN, edgeMat, s * (ROAD_W / 2 - 0.12), 0.012);
    const curb = new Mesh(curbGeo, curbMat);
    curb.position.set(s * (ROAD_W / 2 + 0.2), 0.12, 20 - ROAD_LEN / 2);
    scene.add(curb);
    const cap = new Mesh(new BoxGeometry(0.06, 0.03, ROAD_LEN), edgeMat);
    cap.position.set(s * (ROAD_W / 2 + 0.02), 0.3, 20 - ROAD_LEN / 2);
    scene.add(cap);
  }

  // ---------- materials ----------
  const fac = facadeAtlas();
  const shop = shopAtlas();
  const lampGlow = glow('#ffc46b');
  const M = {
    facade: toonMaterial({ map: fac.map, emissive: '#ffffff', emissiveMap: fac.glow, emissiveIntensity: 1.0, hook: facadeHook, key: 'facade', rim: 0.6 }),
    shop: toonMaterial({ map: shop.map, emissive: '#ffffff', emissiveMap: shop.glow, emissiveIntensity: 1.0, hook: cellHook(4, 2), key: 'shop', rim: 0 }),
    blade: toonMaterial({ map: bladeAtlas(), emissive: '#ffffff', emissiveIntensity: 0, hook: cellHook(6, 1), key: 'blade', rim: 0 }),
    awning: toonMaterial({ map: awningTexture(), rim: 0.5 }),
    roof: toonMaterial({ color: '#5a4e70' }),
    steel: toonMaterial({ color: '#5a5268' }),
    lamp: toonMaterial({ color: '#2e2640' }),
    vend: toonMaterial({ map: vendingTexture(), emissive: '#ffffff', emissiveMap: null, emissiveIntensity: 0.0 }),
    vendBody: toonMaterial({ color: '#ff4f7b' }),
    planter: toonMaterial({ color: '#8a6a9a' }),
    bush: toonMaterial({ color: '#3fae7a' }),
    crate: toonMaterial({ color: '#c08a52' }),
    bike: toonMaterial({ color: '#3ee6f0' }),
    vent: toonMaterial({ color: '#3a3448' }),
    ao: new MeshBasicMaterial({ map: aoTexture(), transparent: true, depthWrite: false, color: '#000000', opacity: 1 }),
    arch: toonMaterial({ color: '#2a2048' }),
    archGlow: glow('#2a9aa3'), // v6: dimmer, so arches passing overhead do not flash across the HUD band
    sand: toonMaterial({ color: '#c8643a' }),
    sand2: toonMaterial({ color: '#a84a2c' }),
    sandCap: toonMaterial({ color: '#e89a5a' }),
    cactus: toonMaterial({ color: '#4f9a5c' }),
    sign: toonMaterial({ color: '#f2dcb8' }),
    pine: toonMaterial({ color: '#1f6a62' }),
    snow: toonMaterial({ color: '#ffffff' }),
    ice: toonMaterial({ color: '#9fe8ff', emissive: '#2a7fa8', transparent: true, opacity: 0.88 }),
    rust: toonMaterial({ color: '#6a3a2c' }),
    warn: glow('#ff2a1a'),
    hazard: glow('#ffb02e'),
    pipe: toonMaterial({ color: '#7a6a70' }),
    plat: toonMaterial({ color: '#2f2470', emissive: '#120a40' }),
    platGlow: glow('#2affd5'),
    ringGlow: glow('#c058ff'),
    asteroid: toonMaterial({ color: '#6a5a9a' }),
    orb: glow('#2affd5'),
  };
  M.vend.emissiveMap = M.vend.map;
  M.vend.emissiveIntensity = 0.55;
  M.blade.emissiveMap = M.blade.map;
  M.blade.emissiveIntensity = 1.2;
  const G = {
    box: new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
    plane: new PlaneGeometry(1, 1).translate(0, 0.5, 0),
    blade: rbox(0.22, 1, 1, 0.04).translate(0, 0.5, 0),
    awning: rbox(1, 0.08, 1.1, 0.03).rotateZ(0.32),
    lamp: lampGeometry(),
    lampHead: new BoxGeometry(0.56, 0.06, 0.26).translate(-1.45, 6.72, 0),
    tank: tankGeometry(),
    ac: acGeometry(),
    antenna: antennaGeometry(),
    vend: rbox(1.0, 2.0, 0.8, 0.08).translate(0, 1.0, 0),
    vendFront: new PlaneGeometry(0.8, 1.7).translate(0, 1.05, 0),
    bike: bikeGeometry(),
    planter: planterGeometry(),
    crates: cratesGeometry(),
    vent: rbox(1.2, 0.12, 0.8, 0.04).translate(0, 0.06, 0),
    ao: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    archPost: rbox(0.5, 8, 0.5, 0.1).translate(0, 4, 0),
    archBeam: rbox(ROAD_W + 4, 0.6, 0.6, 0.12),
    archStrip: new BoxGeometry(ROAD_W + 3.6, 0.1, 0.62),
    pillar: new CylinderGeometry(1, 1.15, 1, 9).translate(0, 0.5, 0),
    rock: new DodecahedronGeometry(1, 1),
    cactus: cactusGeometry(),
    signPost: mergeGeometries([new CylinderGeometry(0.08, 0.08, 3, 6).translate(-1.3, 1.5, 0), new CylinderGeometry(0.08, 0.08, 3, 6).translate(1.3, 1.5, 0),
      rbox(3.2, 1.4, 0.14, 0.06).translate(0, 3.2, 0)].map(ni)),
    pine: pineGeometry(),
    crystal: new OctahedronGeometry(1, 0),
    snowbank: new SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    stack: new CylinderGeometry(1, 1.2, 1, 12).translate(0, 0.5, 0),
    lampBall: new SphereGeometry(0.35, 10, 8),
    pipe: new CylinderGeometry(0.35, 0.35, CHUNK_LEN, 10).rotateX(Math.PI / 2),
    plat: rbox(1, 0.5, 1, 0.1),
    platEdge: new BoxGeometry(1.02, 0.08, 1.02),
    ring: new TorusGeometry(ROAD_W / 2 + 1.6, 0.22, 8, 40),
  };

  // ---------- theme groups + their prop pools ----------
  const groups = THEMES.map(() => {
    const g = new Group();
    g.visible = false;
    scene.add(g);
    return g;
  });
  const P = (t, geo, mat, per, o) => new PropSet(groups[t], geo, mat, per, o);
  const S = [
    { // 0 Neon City
      bld: P(0, G.box, M.facade, 6, { colors: true }),
      shop: P(0, G.plane, M.shop, 6),
      awning: P(0, G.awning, M.awning, 6, { colors: true, ink: true }),
      blade: P(0, G.blade, M.blade, 4, { ink: true }),
      tank: P(0, G.tank, M.roof, 4),
      ac: P(0, G.ac, M.steel, 8),
      antenna: P(0, G.antenna, M.steel, 4),
      lamp: P(0, G.lamp, M.lamp, 4, { ink: true }),
      lampHead: P(0, G.lampHead, lampGlow, 4),
      vend: P(0, G.vend, M.vendBody, 2, { ink: true, colors: true }),
      vendFront: P(0, G.vendFront, M.vend, 2),
      planter: P(0, G.planter[0], M.planter, 3, { ink: true }),
      bush: P(0, G.planter[1], M.bush, 3, { ink: true }),
      crates: P(0, G.crates, M.crate, 2, { ink: true }),
      bike: P(0, G.bike, M.bike, 2, { colors: true }),
      vent: P(0, G.vent, M.vent, 2),
      ao: P(0, G.ao, M.ao, 20),
      archPost: P(0, G.archPost, M.arch, 2, { ink: true }),
      archBeam: P(0, G.archBeam, M.arch, 1, { ink: true }),
      archStrip: P(0, G.archStrip, M.archGlow, 1),
    },
    { // 1 Sunset Canyon
      base: P(1, G.pillar, M.sand, 8, { ink: true, colors: true }),
      cap: P(1, G.pillar, M.sandCap, 8, { ink: true }),
      rock: P(1, G.rock, M.sand2, 4, { ink: true }),
      cactus: P(1, G.cactus, M.cactus, 4, { ink: true }),
      sign: P(1, G.signPost, M.sign, 1, { ink: true }),
      ao: P(1, G.ao, M.ao, 12),
    },
    { // 2 Frost Line
      pine: P(2, G.pine[0], M.pine, 8, { ink: true }),
      pineSnow: P(2, G.pine[1], M.snow, 8),
      crystal: P(2, G.crystal, M.ice, 2),
      lamp: P(2, G.lamp, M.lamp, 2, { ink: true }),
      lampHead: P(2, G.lampHead, lampGlow, 2),
      bank: P(2, G.snowbank, M.snow, 6, { ink: true }),
      ao: P(2, G.ao, M.ao, 10),
    },
    { // 3 Storm Foundry
      stack: P(3, G.stack, M.steel, 6, { ink: true, colors: true }),
      band: P(3, G.stack, M.hazard, 6),
      light: P(3, G.lampBall, M.warn, 6),
      tank: P(3, G.box, M.rust, 2, { ink: true }),
      pipe: P(3, G.pipe, M.pipe, 2, { ink: true }),
      lamp: P(3, G.lamp, M.lamp, 2, { ink: true }),
      lampHead: P(3, G.lampHead, lampGlow, 2),
      archPost: P(3, G.archPost, M.steel, 2, { ink: true }),
      archBeam: P(3, G.archBeam, M.rust, 1, { ink: true }),
      archStrip: P(3, G.archStrip, M.hazard, 1),
      ao: P(3, G.ao, M.ao, 10),
    },
    { // 4 Cosmic Skyway
      plat: P(4, G.plat, M.plat, 6, { ink: true }),
      platEdge: P(4, G.platEdge, M.platGlow, 6),
      rock: P(4, G.rock, M.asteroid, 3, { ink: true }),
      ring: P(4, G.ring, M.ringGlow, 1),
      orb: P(4, G.lampBall, M.orb, 4),
    },
  ];
  // per-instance atlas cells for shopfronts and blade signs
  const cellAttr = (set, n) => {
    const a = new InstancedBufferAttribute(new Float32Array(set.per * CHUNKS * 2), 2);
    set.mesh.geometry = set.mesh.geometry.clone();
    set.mesh.geometry.setAttribute('aCell', a);
    return { a, n };
  };
  const shopCells = cellAttr(S[0].shop, 8);
  const bladeCells = cellAttr(S[0].blade, 6);
  const setCell = (cells, set, ci, i, k, cols) => {
    if (i >= set.per) return;
    cells.a.setXY(ci * set.per + i, k % cols, Math.floor(k / cols));
    cells.a.needsUpdate = true;
  };
  // dusk facades: plum, indigo, teal-grey, brick and mauve, so the lit windows carry the light
  const BLD_TINTS = ['#6f5a8e', '#5a5488', '#4f6680', '#8a5a6e', '#7a6a9a', '#5e4a76', '#8a6a7a'];
  const AWNING_TINTS = ['#ff4f7b', '#3ee6f0', '#ffc46b', '#5be3a1', '#b58cff', '#ff9a3c'];

  /** Lay out every theme's props for chunk ci starting at track position s0. */
  function layoutChunk(ci, s0) {
    const Z = (local) => -(s0 + local);
    // ----- 0: Neon City street -----
    {
      const c = S[0];
      let b = 0;
      let ao = 0;
      let bl = 0;
      let tk = 0;
      let ac = 0;
      let an = 0;
      for (const side of [-1, 1]) {
        let z = rand(0, 1.5);
        for (let k = 0; k < 3; k++) {
          const depth = rand(10.5, 13.2);
          const w = rand(7, 11);
          const h = rand(9, 27);
          const zc = z + depth / 2;
          const x = side * (FRONT + w / 2 + rand(0, 0.6));
          c.bld.put(ci, b, x, 0, Z(zc), 0, w, h, depth);
          c.bld.tint(ci, b, pick(BLD_TINTS));
          // shopfront on the street face, awning above it
          const fx = side * (FRONT - 0.03);
          c.shop.put(ci, b, fx, 0, Z(zc), side > 0 ? -Math.PI / 2 : Math.PI / 2, depth - 1.2, 3.4, 1);
          setCell(shopCells, c.shop, ci, b, (Math.random() * 8) | 0, 4);
          const aw = Math.random() < 0.75;
          if (aw) {
            c.awning.put(ci, b, side * (FRONT - 0.55), 3.5, Z(zc), side > 0 ? 0 : Math.PI, 1.2, 1, (depth - 2) / 1.1);
            c.awning.tint(ci, b, pick(AWNING_TINTS));
          } else c.awning.put(ci, b, 0, -50, 0, 0, 0);
          if (bl < c.blade.per && Math.random() < 0.55) {
            c.blade.put(ci, bl, side * (FRONT - 0.45), rand(4.6, 6), Z(zc + rand(-depth / 3, depth / 3)), 0, 1, rand(3.2, 4.4), 0.9);
            setCell(bladeCells, c.blade, ci, bl, (Math.random() * 6) | 0, 6);
            bl++;
          }
          // rooftop clutter
          if (tk < c.tank.per && Math.random() < 0.5) c.tank.put(ci, tk++, x + rand(-w / 4, w / 4), h, Z(zc + rand(-2, 2)), rand(0, 6), rand(0.9, 1.3));
          const nac = 1 + ((Math.random() * 2) | 0);
          for (let q = 0; q < nac && ac < c.ac.per; q++) c.ac.put(ci, ac++, x + rand(-w / 3, w / 3), h, Z(zc + rand(-depth / 3, depth / 3)), rand(0, 6));
          if (an < c.antenna.per && Math.random() < 0.4) c.antenna.put(ci, an++, x + rand(-w / 4, w / 4), h, Z(zc + rand(-3, 3)), rand(0, 6), 1, rand(0.8, 1.6), 1);
          z += depth + rand(0.2, 1.2);
          b++;
        }
      }
      c.tank.clear(ci, tk);
      c.ac.clear(ci, ac);
      c.antenna.clear(ci, an);
      c.blade.clear(ci, bl);
      // lamps on the curb, arm over the road
      let l = 0;
      for (const side of [-1, 1]) {
        for (const lz of [6, 26]) {
          const x = side * (ROAD_W / 2 + 0.75);
          const ry = side > 0 ? 0 : Math.PI;
          c.lamp.put(ci, l, x, 0.16, Z(lz + (side > 0 ? 0 : 10)), ry);
          c.lampHead.put(ci, l, x, 0.16, Z(lz + (side > 0 ? 0 : 10)), ry);
          c.ao.put(ci, ao++, x, 0.17, Z(lz + (side > 0 ? 0 : 10)), 0, 1.2);
          l++;
        }
      }
      // street furniture on the sidewalks, between lamps
      const counts = { vend: 0, planter: 0, crates: 0, bike: 0, vent: 0 };
      const slots = [12, 19, 33, 38];
      for (const side of [-1, 1]) {
        for (const sz of slots) {
          if (Math.random() < 0.25) continue;
          const kind = pick(['vend', 'planter', 'planter', 'crates', 'bike', 'vent']);
          if (counts[kind] >= c[kind].per) continue;
          const i = counts[kind]++;
          const x = side * (ROAD_W / 2 + 0.4 + rand(1.2, WALK_W - 0.7));
          const z = Z(sz + rand(-1.5, 1.5));
          const face = side > 0 ? -Math.PI / 2 : Math.PI / 2; // front towards the road
          if (kind === 'vend') {
            const vx = side * (FRONT - 0.5);
            c.vend.put(ci, i, vx, 0.16, z, face);
            c.vend.tint(ci, i, pick(['#ff4f7b', '#3ee6f0', '#ffc46b']));
            c.vendFront.put(ci, i, vx - side * 0.41, 0.16, z, face);
            c.ao.put(ci, ao++, vx, 0.17, z, 0, 1.6);
          } else if (kind === 'planter') {
            c.planter.put(ci, i, x, 0.16, z, rand(0, 3));
            c.bush.put(ci, i, x, 0.16, z, rand(0, 3));
            c.ao.put(ci, ao++, x, 0.17, z, 0, 1.6);
          } else if (kind === 'crates') {
            c.crates.put(ci, i, x, 0.16, z, rand(0, 6));
            c.ao.put(ci, ao++, x, 0.17, z, 0, 1.8);
          } else if (kind === 'bike') {
            c.bike.put(ci, i, side * (FRONT - 1.2), 0.16, z, rand(-0.2, 0.2));
            c.bike.tint(ci, i, pick(['#3ee6f0', '#ff4f7b', '#ffc46b', '#5be3a1']));
            c.ao.put(ci, ao++, side * (FRONT - 1.2), 0.17, z, 0, 1.2, 1, 2.6);
          } else {
            c.vent.put(ci, i, x, 0.16, z, 0);
            ventSpots.push([s0 + sz, x]);
          }
        }
      }
      for (const k of Object.keys(counts)) {
        c[k].clear(ci, counts[k]);
        if (k === 'vend') c.vendFront.clear(ci, counts[k]);
        if (k === 'planter') c.bush.clear(ci, counts[k]);
      }
      c.ao.clear(ci, ao);
      const arch = Math.random() < 0.3;
      for (const s of [0, 1]) c.archPost.put(ci, s, (s ? 1 : -1) * (ROAD_W / 2 + 1.7), 0, Z(16), 0, arch ? 1 : 0);
      c.archBeam.put(ci, 0, 0, 8, Z(16), 0, arch ? 1 : 0);
      c.archStrip.put(ci, 0, 0, 7.68, Z(16), 0, arch ? 1 : 0);
    }
    // ----- 1: Sunset Canyon -----
    {
      const c = S[1];
      let ao = 0;
      let i = 0;
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const h = rand(6, 22);
          const r = rand(1.4, 3.2);
          const x = side * (FRONT + 0.5 + r + rand(0, 7) + (k % 2) * 6);
          const z = Z(k * 10 + rand(0, 6));
          const ry = rand(0, Math.PI);
          c.base.put(ci, i, x, 0, z, ry, r, h, r);
          c.base.tint(ci, i, k % 2 ? '#ffffff' : '#d8b0a0');
          c.cap.put(ci, i, x, h, z, ry, r * 1.18, rand(0.8, 1.6), r * 1.18);
          c.ao.put(ci, ao++, x, 0.02, z, 0, r * 3.2);
          i++;
        }
      }
      for (let k = 0; k < 4; k++) {
        const side = k % 2 ? 1 : -1;
        const x = side * (ROAD_W / 2 + rand(1.6, 6));
        const z = Z(rand(0, CHUNK_LEN));
        if (k < 2) c.rock.put(ci, k, x, 0.2, z, rand(0, 6), rand(0.8, 1.6), rand(0.6, 1.2), rand(0.8, 1.6));
        else c.rock.put(ci, k, side * rand(14, 22), -0.5, z, rand(0, 6), rand(3, 6));
        c.cactus.put(ci, k, side * (ROAD_W / 2 + rand(2.5, 9)), 0, Z(rand(0, CHUNK_LEN)), rand(0, 6), rand(0.7, 1.3));
        c.ao.put(ci, ao++, x, 0.02, z, 0, 2.4);
      }
      const sign = Math.random() < 0.35;
      c.sign.put(ci, 0, (Math.random() < 0.5 ? -1 : 1) * (ROAD_W / 2 + 3), 0, Z(20), Math.PI / 2 + 0.3, sign ? 1 : 0);
      c.ao.clear(ci, ao);
    }
    // ----- 2: Frost Line -----
    {
      const c = S[2];
      let i = 0;
      let ao = 0;
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const s = rand(0.8, 1.9);
          const x = side * (ROAD_W / 2 + 3 + rand(0, 12));
          const z = Z(k * 10 + rand(0, 6));
          const show = Math.random() < 0.9 ? s : 0;
          c.pine.put(ci, i, x, 0, z, rand(0, 6), show);
          c.pineSnow.put(ci, i, x, 0, z, rand(0, 6), show);
          c.ao.put(ci, ao++, x, 0.02, z, 0, show * 3);
          i++;
        }
        c.crystal.put(ci, side > 0 ? 1 : 0, side * rand(10, 20), 1.5, Z(rand(0, CHUNK_LEN)), rand(0, Math.PI), rand(1, 2), rand(3, 6), rand(1, 2));
        c.lamp.put(ci, side > 0 ? 1 : 0, side * (ROAD_W / 2 + 0.75), 0.16, Z(12), side > 0 ? 0 : Math.PI);
        c.lampHead.put(ci, side > 0 ? 1 : 0, side * (ROAD_W / 2 + 0.75), 0.16, Z(12), side > 0 ? 0 : Math.PI);
        for (let k = 0; k < 3; k++) {
          c.bank.put(ci, (side > 0 ? 3 : 0) + k, side * (ROAD_W / 2 + rand(1, 2.4)), 0.12, Z(k * 13 + rand(0, 8)), rand(0, 6), rand(1.2, 2.2), rand(0.35, 0.6), rand(2, 4));
        }
      }
      c.ao.clear(ci, ao);
    }
    // ----- 3: Storm Foundry -----
    {
      const c = S[3];
      let i = 0;
      let ao = 0;
      for (const side of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          const h = rand(10, 26);
          const r = rand(1, 2.2);
          const x = side * (FRONT + 1 + r + rand(0, 8));
          const z = Z(k * 13 + rand(2, 7));
          c.stack.put(ci, i, x, 0, z, 0, r, h, r);
          c.stack.tint(ci, i, k === 1 ? '#c88070' : '#ffffff');
          c.band.put(ci, i, x, h - 2.5, z, 0, r * 1.04, 1.2, r * 1.04);
          c.light.put(ci, i, x, h + 0.4, z, 0, 1);
          c.ao.put(ci, ao++, x, 0.02, z, 0, r * 3.4);
          i++;
        }
        const ti = side > 0 ? 1 : 0;
        c.tank.put(ci, ti, side * (FRONT + 1), 0, Z(28), 0, 3, 3, 7);
        c.pipe.put(ci, ti, side * (ROAD_W / 2 + WALK_W + 0.2), 1.2, Z(CHUNK_LEN / 2), 0, 1);
        c.lamp.put(ci, ti, side * (ROAD_W / 2 + 0.75), 0.16, Z(6), side > 0 ? 0 : Math.PI);
        c.lampHead.put(ci, ti, side * (ROAD_W / 2 + 0.75), 0.16, Z(6), side > 0 ? 0 : Math.PI);
      }
      const arch = Math.random() < 0.45;
      for (const s of [0, 1]) c.archPost.put(ci, s, (s ? 1 : -1) * (ROAD_W / 2 + 1.7), 0, Z(20), 0, arch ? 1 : 0);
      c.archBeam.put(ci, 0, 0, 8, Z(20), 0, arch ? 1 : 0);
      c.archStrip.put(ci, 0, 0, 7.68, Z(20), 0, arch ? 1 : 0);
      c.ao.clear(ci, ao);
      // puddles on the road (rain stage)
      for (let k = 0; k < PUDDLES; k++) {
        const lane = (Math.random() * 3) | 0;
        puddles.put(ci, k, (lane - 1) * LANE_W + rand(-0.5, 0.5), 0.014, Z(rand(0, CHUNK_LEN)), rand(0, 3), rand(1.2, 2.2), 1, rand(1.8, 3.6));
      }
    }
    // ----- 4: Cosmic Skyway -----
    {
      const c = S[4];
      let i = 0;
      for (const side of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          const w = rand(3, 7);
          const d = rand(3, 7);
          const x = side * (ROAD_W / 2 + 3 + w / 2 + rand(0, 8));
          const y = rand(-2, 9);
          const z = Z(k * 13 + rand(0, 6));
          c.plat.put(ci, i, x, y, z, 0, w, 1, d);
          c.platEdge.put(ci, i, x, y + 0.25, z, 0, w, 1, d);
          i++;
        }
        c.orb.put(ci, side > 0 ? 1 : 0, side * (ROAD_W / 2 + 1.2), rand(2.5, 4), Z(rand(0, 20)), 0, 1);
        c.orb.put(ci, side > 0 ? 3 : 2, side * (ROAD_W / 2 + 1.2), rand(2.5, 4), Z(rand(20, 40)), 0, 1);
      }
      for (let k = 0; k < 3; k++) c.rock.put(ci, k, (k % 2 ? 1 : -1) * rand(12, 24), rand(4, 16), Z(rand(0, CHUNK_LEN)), rand(0, 6), rand(1.2, 3));
      c.ring.put(ci, 0, 0, 3.2, Z(18), 0, Math.random() < 0.4 ? 1 : 0);
    }
  }

  // ---------- puddles (Storm Foundry): fake reflections of the sky, lamps and ripples ----------
  const PUDDLES = 6;
  const puddleMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      sky: { value: new Color() }, glow: { value: new Color() }, lamp: { value: new Color() }, time: { value: 0 }, amount: { value: 0 },
      fogColor: { value: new Color() }, fogNear: { value: 1 }, fogFar: { value: 2 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vW; varying float vFogDepth;
      #include <common>
      void main() {
        vUv = uv;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vec4 mv = viewMatrix * w;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 sky; uniform vec3 glow; uniform vec3 lamp; uniform float time; uniform float amount;
      uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
      varying vec2 vUv; varying vec3 vW; varying float vFogDepth;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p * vec2(1.0, 1.0));
        float edge = 1.0 - smoothstep(0.32, 0.5, r + 0.04 * sin(vUv.x * 19.0 + vUv.y * 13.0));
        // reflected sky: dark at the near edge, horizon glow at the far edge, neon streak down the middle
        vec3 c = mix(sky * 0.35, glow * 0.55, smoothstep(0.2, 1.0, vUv.y));
        c += lamp * 0.45 * exp(-pow(p.x * 9.0, 2.0)) * smoothstep(0.0, 0.8, vUv.y);
        // ripple rings from raindrops
        float rip = 0.0;
        for (int i = 0; i < 3; i++) {
          vec2 cen = vec2(fract(sin(float(i) * 7.3 + floor(time * 1.3 + float(i) * 0.37)) * 91.7), fract(sin(float(i) * 3.1 + floor(time * 1.3 + float(i) * 0.37)) * 47.3)) - 0.5;
          float t = fract(time * 1.3 + float(i) * 0.37);
          float d = length(p - cen * 0.6);
          rip += smoothstep(0.02, 0.0, abs(d - t * 0.3)) * (1.0 - t);
        }
        c += vec3(0.8, 0.85, 1.0) * rip * 0.5;
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
        c = mix(c, fogColor, fogF);
        gl_FragColor = vec4(c, edge * 0.72 * amount);
        #include <colorspace_fragment>
      }`,
  });
  const puddleGroup = new Group();
  scene.add(puddleGroup);
  const puddles = new PropSet(puddleGroup, new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), puddleMat, PUDDLES);
  puddles.mesh.renderOrder = 1;
  /** Steam vent track positions [s, x] (Neon City) for fx. */
  let ventSpots = [];

  const chunks = Array.from({ length: CHUNKS }, () => ({ s: 0 }));

  // ---------- weather particles ----------
  const quality = { n: 1 };
  const snow = particles(700, '#ffffff', 0.16, true, false);
  const sparks = particles(260, '#ffae42', 0.18, true, true);
  const stars = particles(1400, '#ffffff', 4, true, false); // attenuated: non-attenuated points did not show on SwiftShader
  scene.add(snow, sparks, stars);
  const SNOW_BOX = { x: 30, y: 16, z: 70 };
  {
    const p = snow.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, rand(-SNOW_BOX.x, SNOW_BOX.x), rand(0, SNOW_BOX.y), rand(-SNOW_BOX.z, 8));
    const q = sparks.geometry.attributes.position;
    for (let i = 0; i < q.count; i++) q.setXYZ(i, (Math.random() < 0.5 ? -1 : 1) * rand(ROAD_W / 2 + 2, 16), rand(0, 14), rand(-90, 8));
    const st = stars.geometry.attributes.position;
    for (let i = 0; i < st.count; i++) {
      const u = rand(-0.15, 1);
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(1 - u * u);
      st.setXYZ(i, Math.cos(a) * r * 400, u * 400, Math.sin(a) * r * 400);
    }
  }
  // Rain: slanted streaks (two vertices each) that fall fast and rush towards the camera.
  const RAIN_N = 900;
  const RAIN_BOX = { x: 22, y: 14, z: 60 };
  const rainGeo = new BufferGeometry();
  rainGeo.setAttribute('position', new BufferAttribute(new Float32Array(RAIN_N * 6), 3));
  const rain = new LineSegments(rainGeo, new LineBasicMaterial({ color: '#b8c8ff', transparent: true, opacity: 0, depthWrite: false, fog: false }));
  rain.frustumCulled = false;
  scene.add(rain);
  const rainHead = Float32Array.from({ length: RAIN_N * 3 }, (_, i) => (i % 3 === 0 ? rand(-RAIN_BOX.x, RAIN_BOX.x) : i % 3 === 1 ? rand(0, RAIN_BOX.y) : rand(-RAIN_BOX.z, 6)));
  const flash = { t: 0, next: 3 };
  const sparkVel = Float32Array.from({ length: sparks.geometry.attributes.position.count }, () => rand(2, 7));

  // ---------- theme state ----------
  const cur = toState(THEMES[0]);
  let from = toState(THEMES[0]);
  let to = toState(THEMES[0]);
  let blend = 1;
  let rainBoost = 0; // v5: Slick Street rain on top of the theme
  let rainCur = 0;
  let style = 0;
  let prevStyle = 0;
  let swapT = SWAP_TIME;
  let time = 0;
  /** Current colour grade, read by the post pass (High graphics). */
  const grade = { lift: new Color(), gain: new Color(), sat: 1 };

  function skylineKinds() {
    const kA = THEMES[prevStyle].kind;
    const kB = THEMES[style].kind;
    const k = swapT >= SWAP_TIME ? 1 : Math.min(1, swapT / SWAP_TIME);
    for (const L of layers) {
      if (L.kindA !== kA) {
        L.a.material.map = skylineTex(kA, L.li);
        L.a.material.map.repeat.set(2, 1);
        L.a.material.needsUpdate = true;
        L.kindA = kA;
      }
      if (L.kindB !== kB) {
        L.b.material.map = skylineTex(kB, L.li);
        L.b.material.map.repeat.set(2, 1);
        L.b.material.needsUpdate = true;
        L.kindB = kB;
      }
      const same = kA === kB;
      L.a.visible = !same && k < 1;
      L.a.material.opacity = 1 - k;
      L.b.material.opacity = same ? 1 : k;
      L.b.visible = true;
    }
  }
  void KINDS;

  function apply() {
    const k = blend * blend * (3 - 2 * blend);
    for (const key of COLOR_KEYS) cur[key].copy(from[key]).lerp(to[key], k);
    for (const key of NUM_KEYS) cur[key] = from[key] + (to[key] - from[key]) * k;
    cur.rain = Math.max(cur.rain, rainCur);
    const u = skyMat.uniforms;
    u.top.value.copy(cur.top);
    u.mid.value.copy(cur.mid);
    u.low.value.copy(cur.low);
    u.glow.value.copy(cur.glow);
    u.cloud.value.copy(cur.cloud);
    u.cloudAmt.value = cur.clouds;
    fog.color.copy(cur.fog);
    renderer.setClearColor(cur.fog);
    hemi.color.copy(cur.hemi);
    hemi.groundColor.copy(cur.hemiG);
    key.color.copy(cur.key);
    roadMat.color.copy(cur.road);
    roadMat.emissive.copy(cur.roadE);
    groundMat.color.copy(cur.ground).multiplyScalar(0.14);
    groundMat.emissive.copy(cur.groundE).multiplyScalar(0.3);
    groundMat.opacity = cur.groundA;
    groundMesh.visible = cur.groundA > 0.01;
    walkMat.color.copy(cur.walk);
    walkMat.opacity = cur.groundA;
    for (const w of walks) w.visible = cur.groundA > 0.01;
    laneMat.color.copy(cur.lane);
    edgeMat.color.copy(cur.edge);
    curbMat.color.copy(cur.curb);
    lampGlow.color.copy(cur.lamp);
    TOON.rimColor.value.copy(cur.rim);
    for (const L of layers) {
      L.a.material.color.copy(cur[L.key]);
      L.b.material.color.copy(cur[L.key]);
    }
    sunMat.opacity = cur.sun;
    sun.visible = cur.sun > 0.01;
    snow.material.opacity = 0.9 * cur.snow;
    snow.visible = cur.snow > 0.01;
    sparks.material.opacity = cur.sparks;
    sparks.visible = cur.sparks > 0.01;
    stars.material.opacity = cur.stars;
    stars.visible = cur.stars > 0.01;
    rain.material.opacity = 0.55 * cur.rain;
    rain.visible = cur.rain > 0.01;
    puddleMat.uniforms.amount.value = cur.rain;
    puddleMat.uniforms.sky.value.copy(cur.mid);
    puddleMat.uniforms.glow.value.copy(cur.glow);
    puddleMat.uniforms.lamp.value.copy(cur.lamp);
    puddleGroup.visible = cur.rain > 0.01;
    grade.lift.copy(cur.lift);
    grade.gain.copy(cur.gain);
    grade.sat = cur.sat;
  }
  apply();

  /** Show one theme's props; during a swap the old set sinks and the new one rises. */
  function styleScale() {
    const half = SWAP_TIME / 2;
    for (let i = 0; i < groups.length; i++) {
      let y = 0;
      if (swapT >= SWAP_TIME) y = i === style ? 1 : 0;
      else if (swapT < half) y = i === prevStyle ? 1 - swapT / half : 0;
      else y = i === style ? (swapT - half) / half : 0;
      groups[i].visible = y > 0.001;
      groups[i].scale.y = Math.max(0.001, y);
    }
    skylineKinds();
  }
  const allSets = [...S.flatMap((set) => Object.values(set)), puddles];
  const flushAll = () => {
    for (let i = 0; i < allSets.length; i++) allSets[i].flush();
  };
  function relayout(c, ci) {
    ventSpots = ventSpots.filter(([s]) => s >= c.s - (CHUNKS - 1) * CHUNK_LEN && s < c.s); // drop the recycled chunk's old vents
    layoutChunk(ci, c.s);
  }

  return {
    sky,
    grade,
    /** Track positions of steam vents ahead, [s, x] (for the fx system). */
    get vents() {
      return ventSpots;
    },
    /** Is the city street theme on screen (vents, puddles...)? */
    get theme() {
      return style;
    },
    /** Lay chunks out fresh around track position d. */
    reset(d) {
      ventSpots = [];
      chunks.forEach((c, i) => {
        c.s = d - 20 + i * CHUNK_LEN;
        relayout(c, i);
      });
      flushAll();
      styleScale();
    },
    /** Switch to theme index 0..4; instant skips the 2 s blend (run start, debug jumps). */
    setTheme(index, instant = false) {
      const t = THEMES[index % THEMES.length];
      if (instant) {
        from = toState(t);
        to = toState(t);
        blend = 1;
        prevStyle = style = index % THEMES.length;
        swapT = SWAP_TIME;
        apply();
        styleScale();
        return;
      }
      from = toState(t);
      for (const k of COLOR_KEYS) from[k].copy(cur[k]);
      for (const k of NUM_KEYS) from[k] = cur[k];
      to = toState(t);
      blend = 0;
      prevStyle = style;
      style = index % THEMES.length;
      swapT = prevStyle === style ? SWAP_TIME : 0;
    },
    /** 'low' trims particle counts and the far skyline layer; 'medium' trims a little. */
    setQuality(q) {
      quality.n = q === 'low' ? 0.3 : q === 'medium' ? 0.7 : 1;
      for (const p of [snow, sparks, stars]) p.geometry.setDrawRange(0, Math.floor(p.geometry.attributes.position.count * quality.n));
      rainGeo.setDrawRange(0, Math.floor(RAIN_N * quality.n) * 2);
      layers[0].a.material.alphaTest = layers[0].b.material.alphaTest = 0.02;
      layers[0].hidden = q === 'low';
    },
    update(d, camera, dt) {
      time += dt;
      skyMat.uniforms.time.value = time;
      puddleMat.uniforms.time.value = time;
      if (blend < 1) {
        blend = Math.min(1, blend + dt / SWAP_TIME);
        apply();
      } else if (Math.abs(rainCur - rainBoost) > 0.001) {
        rainCur += Math.sign(rainBoost - rainCur) * Math.min(dt * 1.5, Math.abs(rainBoost - rainCur));
        apply();
      }
      if (swapT < SWAP_TIME) swapT = Math.min(SWAP_TIME, swapT + dt);
      roadTex.offset.y = (d / 16) % 1;
      walkTex.offset.y = (d / 2) % 1;
      for (let i = 0; i < CHUNKS; i++) {
        const c = chunks[i];
        if (c.s + CHUNK_LEN < d - 20) {
          c.s += CHUNKS * CHUNK_LEN;
          relayout(c, i);
        }
      }
      flushAll();
      for (const g of groups) g.position.z = d;
      puddleGroup.position.z = d;
      styleScale();
      if (layers[0].hidden) layers[0].a.visible = layers[0].b.visible = false;
      M.warn.color.setRGB(Math.sin(time * 6) > 0 ? 1 : 0.25, 0.08, 0.05);
      sky.position.copy(camera.position);
      stars.position.copy(camera.position);
      for (const L of layers) {
        L.a.position.x = L.b.position.x = camera.position.x * 0.9;
        L.a.position.z = L.b.position.z = camera.position.z;
      }
      if (snow.visible) {
        const p = snow.geometry.attributes.position;
        const fall = dt * 3.2;
        const drift = d - (snow.userData.d ?? d);
        for (let i = 0; i < p.count; i++) {
          let y = p.getY(i) - fall;
          let z = p.getZ(i) + drift; // road moves towards the camera
          if (y < 0) y += SNOW_BOX.y;
          if (z > 8) z -= SNOW_BOX.z + 8;
          p.setXYZ(i, p.getX(i) + Math.sin(time + i) * dt * 0.6, y, z);
        }
        p.needsUpdate = true;
      }
      snow.userData.d = d;
      if (sparks.visible) {
        const p = sparks.geometry.attributes.position;
        const drift = d - (sparks.userData.d ?? d);
        for (let i = 0; i < p.count; i++) {
          let y = p.getY(i) - sparkVel[i] * dt;
          let z = p.getZ(i) + drift;
          if (y < 0) y = rand(8, 14);
          if (z > 8) z -= 98;
          p.setXYZ(i, p.getX(i), y, z);
        }
        p.needsUpdate = true;
      }
      sparks.userData.d = d;
      if (rain.visible) {
        const p = rainGeo.attributes.position.array;
        const drift = d - (rain.userData.d ?? d);
        const n = Math.floor(RAIN_N * quality.n);
        for (let i = 0; i < n; i++) {
          const j = i * 3;
          let y = rainHead[j + 1] - dt * 26;
          let z = rainHead[j + 2] + drift + dt * 4;
          if (y < 0) y += RAIN_BOX.y;
          if (z > 6) z -= RAIN_BOX.z + 6;
          rainHead[j + 1] = y;
          rainHead[j + 2] = z;
          const x = rainHead[j] + camera.position.x;
          const k = i * 6;
          p[k] = x;
          p[k + 1] = y;
          p[k + 2] = z;
          p[k + 3] = x - 0.12;
          p[k + 4] = y + 1.1;
          p[k + 5] = z - 0.5;
        }
        rainGeo.attributes.position.needsUpdate = true;
        flash.next -= dt;
        if (flash.next <= 0) {
          flash.t = 0.35;
          flash.next = rand(3.5, 8);
        }
      }
      rain.userData.d = d;
      puddleMat.uniforms.fogColor.value.copy(fog.color);
      puddleMat.uniforms.fogNear.value = fog.near;
      puddleMat.uniforms.fogFar.value = fog.far;
      if (flash.t > 0) {
        flash.t = Math.max(0, flash.t - dt);
        const f = (flash.t > 0.22 || (flash.t < 0.15 && flash.t > 0.08) ? 1 : 0.2) * cur.rain;
        hemi.intensity = 1.8 + f * 2.2;
        skyMat.uniforms.glow.value.copy(cur.glow).lerp(FLASH_C, f * 0.8);
      } else if (hemi.intensity !== 1.8) {
        hemi.intensity = 1.8;
        skyMat.uniforms.glow.value.copy(cur.glow);
      }
    },
    /** Lightning flashes are off-screen effects too; expose whether one is lit (for audio). */
    get flashing() {
      return flash.t > 0.2;
    },
    /** Is it raining (for splash particles)? */
    get raining() {
      return cur.rain > 0.5;
    },
    /** v5 Slick Street: bring rain into any stage for a while (eases in); 0 hands back to the theme. */
    setRain(k) {
      rainBoost = k;
    },
  };
}
