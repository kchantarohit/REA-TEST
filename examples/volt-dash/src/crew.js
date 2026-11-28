// v4 courier models: the six skinned meshes authored in art/build_models.py, shipped as one
// .glb inlined into index.html (base64, decoded once at boot, so it works from file://
// with no fetch). Each courier is one SkinnedMesh + one ink hull sharing its skeleton.
//
// Colour: every face carries a palette slot in its UV, so a 16x1 palette texture paints
// skin, hair and the worn outfit; setOutfit() rewrites 5 texels.
// Animation: procedural, on the bones. Poses (run, jump, roll, scooter, idle, crash,
// caught) are blended by weights exactly like the v3 rig, but expressed as rotations in
// model axes and applied on top of each bone's rest pose (q = P0^-1 * D * W0), so one pose
// table drives every body type. Secondary motion: hair tails, bags and scarves ride damped
// springs fed by speed, landing and lane changes; eyes blink and the mouth shouts via
// face bones.
import {
  Color, DataTexture, Euler, Group, NearestFilter, Quaternion, RGBAFormat, SRGBColorSpace, SkinnedMesh, Vector3,
  BufferAttribute,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import crewB64 from './models/crew.glb';
import { CHARACTERS, RIVAL } from './catalog.js';
import { inkMaterial, registerInk, toonMaterial } from './toon.js';

/** Palette slots (must match art/build_models.py). */
export const PAL = { SKIN: 0, SKIN2: 1, HAIR: 2, TOP: 3, TOP2: 4, LEGS: 5, SHOES: 6, ACC: 7, SOLE: 8, DARK: 9, WHITE: 10, IRIS: 11, METAL: 12, STRAP: 13, BAG: 14, LIP: 15 };
const FIXED = { [PAL.SOLE]: '#f4ecdf', [PAL.DARK]: '#22141f', [PAL.WHITE]: '#fffaf2', [PAL.METAL]: '#4a3a40', [PAL.STRAP]: '#2a1d30' };
const THIN_INK = new Set([PAL.DARK, PAL.WHITE, PAL.IRIS, PAL.METAL]);

/** @type {import('three/examples/jsm/loaders/GLTFLoader.js').GLTF|null} */
let gltf = null;

/** Decode and parse the inlined .glb once. Rejects if the WebView cannot. */
export function loadCrew() {
  if (gltf) return Promise.resolve(gltf);
  return new Promise((resolve, reject) => {
    try {
      const bin = atob(crewB64);
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      new GLTFLoader().parse(buf.buffer, '', (g) => resolve((gltf = g)), reject);
    } catch (err) {
      reject(err);
    }
  });
}
export const crewLoaded = () => !!gltf;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (cur, to, k) => cur + (to - cur) * k;
const _e = new Euler();
const _d = new Quaternion();
const _v = new Vector3();
const UP = new Vector3(0, 1, 0);
const LEGS = [[1, 'L'], [-1, 'R']];
const ARMS = [[1, 'L', 0], [-1, 'R', 1]];

/** A damped spring on one angle. */
class Spring {
  constructor(k = 60, c = 9) {
    this.k = k;
    this.c = c;
    this.a = 0;
    this.v = 0;
  }
  step(target, dt) {
    this.v += (this.k * (target - this.a) - this.c * this.v) * dt;
    this.a += this.v * dt;
    return this.a;
  }
}

/** Fill a palette from a character's look and an outfit. */
function paint(data, def, o) {
  const set = (slot, hex) => {
    const c = new Color(hex);
    // store sRGB bytes; the texture is tagged sRGB so three linearises them
    const s = c.getHexString();
    data[slot * 4] = parseInt(s.slice(0, 2), 16);
    data[slot * 4 + 1] = parseInt(s.slice(2, 4), 16);
    data[slot * 4 + 2] = parseInt(s.slice(4, 6), 16);
    data[slot * 4 + 3] = 255;
  };
  const L = def.look;
  const shade = (hex, k) => `#${new Color(hex).multiplyScalar(k).getHexString()}`;
  set(PAL.SKIN, L.skin);
  set(PAL.SKIN2, shade(L.skin, 0.82));
  set(PAL.LIP, shade(L.skin, 0.72));
  set(PAL.HAIR, L.hair);
  set(PAL.IRIS, L.iris || '#3a2418');
  set(PAL.TOP, o.top);
  set(PAL.TOP2, o.top2);
  set(PAL.LEGS, o.legs);
  set(PAL.SHOES, o.shoes);
  set(PAL.ACC, o.acc);
  set(PAL.BAG, L.bag === 'messenger' ? o.top2 : o.acc);
  for (const [slot, hex] of Object.entries(FIXED)) set(Number(slot), hex);
}

/**
 * Build one courier instance.
 * @param {string} id
 * @returns {import('./characters.js').Model & {mesh: SkinnedMesh, bones: Record<string, import('three').Bone>}}
 */
export function buildCrewModel(id) {
  if (!gltf) throw new Error('crew models not loaded');
  const def = [...CHARACTERS, RIVAL].find((c) => c.id === id) || CHARACTERS[0];
  const src = gltf.scene.getObjectByName(def.id);
  if (!src) throw new Error(`no model for ${def.id}`);
  const root = cloneSkinned(src);
  root.position.set(0, -0.8, 0); // feet at y = -0.8 like the v3 rig
  const group = new Group();
  group.add(root);

  /** @type {SkinnedMesh} */
  let mesh = null;
  root.traverse((o) => {
    if (o.isSkinnedMesh) mesh = o;
  });
  const bones = {};
  for (const b of mesh.skeleton.bones) bones[b.name.slice(def.id.length + 1)] = b;

  // palette material (one per courier so outfits recolour independently)
  const pal = new Uint8Array(16 * 4);
  const tex = new DataTexture(pal, 16, 1, RGBAFormat);
  tex.colorSpace = SRGBColorSpace;
  tex.magFilter = tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  mesh.material = toonMaterial({ map: tex, rim: 1, paletteRimMask: true });
  mesh.frustumCulled = false;
  mesh.castShadow = false;

  // ink hull: thin lines on eyes/mouth/glasses (by palette slot), full width elsewhere
  const geo = mesh.geometry;
  if (!geo.getAttribute('aInk')) {
    const uv = geo.getAttribute('uv');
    const ink = new Float32Array(uv.count);
    for (let i = 0; i < uv.count; i++) ink[i] = THIN_INK.has(Math.floor(uv.getX(i) * 16)) ? 0.25 : 1;
    geo.setAttribute('aInk', new BufferAttribute(ink, 1));
  }
  const hull = new SkinnedMesh(geo, crewInk());
  hull.bind(mesh.skeleton, mesh.bindMatrix);
  hull.frustumCulled = false;
  mesh.parent.add(hull);
  registerInk(hull);

  // rest frames for model-axis posing
  root.updateMatrixWorld(true);
  const rootQ = root.getWorldQuaternion(new Quaternion()).invert();
  const R = {};
  for (const [name, b] of Object.entries(bones)) {
    const W0 = b.getWorldQuaternion(new Quaternion()).premultiply(rootQ);
    const P0 = b.parent.getWorldQuaternion(new Quaternion()).premultiply(rootQ);
    const A = P0.clone().invert();
    // local axis that points most "up" in model space (for blink / mouth scales)
    const axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
    let up = 0;
    let best = -1;
    axes.forEach((ax, i) => {
      const dd = Math.abs(ax.clone().applyQuaternion(W0).dot(UP));
      if (dd > best) {
        best = dd;
        up = i;
      }
    });
    R[name] = { A, B: W0, pos: b.position.clone(), up, upInParent: UP.clone().applyQuaternion(A) };
  }
  const rot = (name, x, y = 0, z = 0) => {
    const r = R[name];
    if (!r) return;
    _e.set(x, y, z, 'XYZ');
    _d.setFromEuler(_e);
    bones[name].quaternion.copy(r.A).multiply(_d).multiply(r.B);
  };
  const offset = (name, x, y, z) => {
    const r = R[name];
    _v.set(x, y, z).applyQuaternion(r.A);
    bones[name].position.copy(r.pos).add(_v);
  };
  const scaleUp = (name, k, side = 1) => {
    const r = R[name];
    if (!r) return;
    const s = bones[name].scale;
    s.set(side, side, side);
    s.setComponent(r.up, k);
  };

  const hipY = R.hips.pos.clone();
  const P = { phase: Math.random() * 6, air: 0, tuck: 0, ride: 0, idle: 1, crash: 0, caught: 0, look: 0, lastVy: 0, shout: 0 };
  const sp = { swingX: new Spring(70, 8), swingZ: new Spring(60, 8), bagX: new Spring(55, 7), bagZ: new Spring(50, 7), scarfX: new Spring(40, 5), scarfZ: new Spring(40, 5) };
  void hipY;

  paint(pal, def, def.outfits[0]);
  tex.needsUpdate = true;
  return {
    group,
    mesh,
    bones,
    rollSquash: 0.12,
    /** @param {{top: string, top2: string, legs: string, shoes: string, acc: string}} o */
    setOutfit(o) {
      paint(pal, def, o);
      tex.needsUpdate = true;
    },
    /** @param {number} dt @param {import('./characters.js').ModelCtx & {laneVel?: number}} c */
    update(dt, c) {
      const k = (r) => 1 - Math.exp(-r * dt);
      const air = !c.grounded && c.running && !c.ride ? 1 : 0;
      P.air = damp(P.air, air, k(14));
      P.tuck = damp(P.tuck, c.rolling ? 1 : 0, k(22));
      P.ride = damp(P.ride, c.ride ? 1 : 0, k(10));
      P.idle = damp(P.idle, c.running || c.crashed ? 0 : 1, k(6));
      P.crash = damp(P.crash, c.crashed && !c.caught ? 1 : 0, k(10));
      P.caught = damp(P.caught, c.caught ? 1 : 0, k(12));
      P.shout = damp(P.shout, c.crashed || c.caught ? 1 : 0, k(14));
      const sp01 = clamp(c.speed / 46, 0, 1);
      const cadence = 1.45 + clamp(c.speed, 0, 46) * 0.05; // strides per second
      P.phase += dt * Math.PI * 2 * (c.running ? (c.ride ? 0.9 : cadence) : 0.3);
      const ph = P.phase;
      const s = Math.sin(ph);
      const run = (1 - P.air) * (1 - P.tuck) * (1 - P.ride) * (1 - P.idle) * (1 - P.crash) * (1 - P.caught);
      const t = c.time;

      // ---- legs ----
      for (const [side, n] of LEGS) {
        const sw = s * side;
        const back = Math.max(0, -Math.sin(ph + (side > 0 ? 0 : Math.PI) - 0.6));
        let th = run * (sw * 0.8 + 0.08);
        let kn = run * -(0.25 + back * 1.45);
        th += P.air * (side > 0 ? 1.2 : 0.3);
        kn += P.air * (side > 0 ? -1.6 : -0.95);
        th += P.tuck * 1.85;
        kn += P.tuck * -2.25;
        const kick = Math.sin(ph);
        th += P.ride * (side > 0 ? 0.1 : -0.2 + kick * 0.5);
        kn += P.ride * (side > 0 ? -0.18 : -0.35 - Math.max(0, kick) * 0.55);
        th += P.idle * (side > 0 ? 0.03 : -0.05) * (1 + Math.sin(t * 1.3) * 0.5);
        kn += P.idle * (side > 0 ? -0.04 : -0.12);
        th += P.crash * (side > 0 ? 0.7 : -0.25) + P.caught * (side > 0 ? 0.5 : 0.15) * (1 + 0.3 * Math.sin(t * 18 + side));
        kn += P.crash * -0.6 + P.caught * -0.8;
        const out = side * (0.03 + P.air * 0.07 + P.crash * 0.2 + P.idle * 0.04 + P.caught * 0.12);
        rot('thigh' + n, th, 0, out);
        rot('shin' + n, kn);
        rot('foot' + n, -th * 0.2 - kn * 0.45 - run * 0.15 * Math.max(0, sw));
      }
      // ---- arms (rest pose hangs 9 degrees out) ----
      const A_OUT = 0.157;
      for (const [side, n, i] of ARMS) {
        const sw = -s * side;
        let sh = run * sw * 0.85;
        let el = run * (1.35 + Math.max(0, sw) * 0.35);
        let out = run * 0.16;
        sh += P.air * 2.2;
        el += P.air * 0.4;
        out += P.air * 0.55;
        sh += P.tuck * 1.4;
        el += P.tuck * 1.7;
        out += P.tuck * 0.12;
        sh += P.ride * 0.95;
        el += P.ride * 0.5;
        out += P.ride * 0.12;
        sh += P.idle * (0.06 + Math.sin(t * 1.3 + i) * 0.04);
        el += P.idle * 0.3;
        out += P.idle * 0.13;
        sh += P.crash * (1.9 + Math.sin(t * 22 + i * 2) * 0.5);
        out += P.crash * 0.9;
        sh += P.caught * (2.75 + Math.sin(t * 16 + i * 2) * 0.12);
        el += P.caught * 0.35;
        out += P.caught * 0.35;
        rot('upperarm' + n, sh, 0, side * (out - A_OUT));
        rot('forearm' + n, el);
        rot('hand' + n, run * 0.2 + P.tuck * 0.4);
      }
      // ---- spine, head ----
      const lean = c.lean || 0;
      rot('hips', 0, -run * s * 0.1, 0);
      rot('spine', -run * (0.1 + sp01 * 0.08) - P.tuck * 0.6 - P.air * 0.1 - P.ride * 0.12 + P.caught * 0.25 + P.idle * 0.015 * Math.sin(t * 2.1), run * s * 0.12, -lean * 0.25);
      rot('chest', -run * 0.06 - P.tuck * 0.35 + P.caught * 0.15 + P.idle * 0.02 * Math.sin(t * 2.1 + 0.6), run * s * 0.08, -lean * 0.2);
      P.look = damp(P.look, P.idle * Math.sin(t * 0.5) * 0.35, k(3));
      rot('neck', run * 0.08 + P.tuck * -0.3, P.look * 0.4, lean * 0.15);
      rot('head', run * 0.08 + P.tuck * -0.25 - P.caught * 0.25 + P.idle * 0.03 * Math.sin(t * 0.8), P.look * 0.6, lean * 0.1);
      offset('hips', 0, -P.tuck * 0.33 - P.ride * 0.03 - run * 0.03 * (1 - Math.abs(Math.cos(ph))), 0);

      // ---- face ----
      const blink = c.eyesOpen ? 1 : 0.08;
      scaleUp('eyeL', blink * (1 + P.shout * 0.18));
      scaleUp('eyeR', blink * (1 + P.shout * 0.18));
      scaleUp('mouth', 1 + P.shout * 3.2, 1 - P.shout * 0.25);
      if (R.brows) offset('brows', R.brows.upInParent.x * P.shout * 0.012, R.brows.upInParent.y * P.shout * 0.012, R.brows.upInParent.z * P.shout * 0.012);

      // ---- secondary motion ----
      const vy = c.vy || 0;
      const jolt = (vy - P.lastVy) / Math.max(dt, 1e-3);
      P.lastVy = vy;
      const bounce = run * Math.sin(ph * 2) * 0.15;
      const drag = c.running ? 0.2 + sp01 * 0.55 : 0.03;
      const sideV = clamp((c.laneVel || 0) / 12, -1, 1);
      const joltK = clamp(-jolt / 400, -0.5, 0.5);
      // hair tail / wrap tail: blown back by speed, lifts when falling, swings with lane changes
      rot('swing', -sp.swingX.step(drag * 0.5 + bounce + joltK - P.air * 0.25, dt), 0, sp.swingZ.step(-sideV * 0.4 + P.idle * Math.sin(t * 1.1) * 0.05, dt));
      rot('bag', sp.bagX.step(-drag * 0.3 - bounce * 1.5 + joltK * 1.2 + P.tuck * 0.4, dt), 0, sp.bagZ.step(-sideV * 0.5 + run * s * 0.12, dt));
      rot('scarf', -sp.scarfX.step(drag * 1.4 + bounce + joltK - P.air * 0.6, dt), 0, sp.scarfZ.step(-sideV * 0.7 + Math.sin(t * 7) * 0.12 * drag, dt));
    },
  };
}

let inkShared = null;
const crewInk = () => (inkShared ||= inkMaterial({ perVertex: true }));
