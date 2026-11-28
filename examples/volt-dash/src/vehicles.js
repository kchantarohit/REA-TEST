// Original rideables and machines (v4 toon pass):
//  - the Kick Scooter consumable (rides under the hero's feet),
//  - Clank, a rusty runaway municipal street-sweeper mech that chases the runner: spinning
//    gutter brushes, a roller broom, glaring headlight eyes, a rotating beacon, a steaming stack.
// Rounded, inked shapes with cel shading. Clank can fade (setFade) so he never hides the
// runner when he closes in. Both face -z like everything else on the road.
import {
  AdditiveBlending, BackSide, BoxGeometry, Matrix4, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry,
  SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { stencilTexture } from './textures.js';
import { aoTexture } from './citytex.js';
import { glow, inkMaterial, outlines, registerInk, toonMaterial } from './toon.js';

const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
};
const rbox = (w, h, d, r = 0.06) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2));

/**
 * Merge every static mesh under `root` into one mesh per material (fewer draw calls).
 * Meshes inside `keep` (animated parts) and textured meshes are left alone.
 */
function mergeStatic(root, keep = new Set()) {
  root.updateMatrixWorld(true);
  const inv = new Matrix4().copy(root.matrixWorld).invert();
  const m = new Matrix4();
  const byMat = new Map();
  const gone = [];
  root.traverse((o) => {
    if (!o.isMesh || o === root || o.material.map) return;
    for (let p = o; p && p !== root; p = p.parent) if (keep.has(p)) return;
    const g = o.geometry.clone().applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    g.deleteAttribute('uv');
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g.index ? g.toNonIndexed() : g);
    gone.push(o);
  });
  for (const o of gone) {
    o.parent?.remove(o);
    outlines.delete(o);
  }
  for (const [mat, geos] of byMat) {
    const mesh = new Mesh(mergeGeometries(geos), mat);
    root.add(mesh);
    if (mat.side === BackSide) registerInk(mesh); // the merged ink hulls
  }
}

/** Ink hull helper bound to one ink material (so Clank can fade his own lines). */
function inker(mat) {
  return (mesh) => {
    const hull = new Mesh(mesh.geometry, mat);
    mesh.add(hull);
    registerInk(hull);
    return mesh;
  };
}

/** Kick scooter: deck, two wheels, T-bar with grips and a little front lamp. Origin = road level under the deck. */
export function buildScooter() {
  const g = new Group();
  const ink = inker(inkMaterial());
  const deck = toonMaterial({ color: '#ff4f7b' });
  const dark = toonMaterial({ color: '#2a1d30', rim: 0.5 });
  const metal = toonMaterial({ color: '#d8d2e4' });
  const grip = toonMaterial({ color: '#fff1dc' });
  ink(add(g, rbox(0.22, 0.06, 0.8, 0.03), deck, 0, 0.11, 0.02));
  const tape = toonMaterial({ color: '#2a1540', rim: 0 });
  add(g, new BoxGeometry(0.17, 0.012, 0.6), tape, 0, 0.145, 0.05); // grip tape
  const wheels = [-0.36, 0.38].map((z) => {
    const w = ink(add(g, new CylinderGeometry(0.085, 0.085, 0.07, 16), dark, 0, 0.085, z));
    w.rotation.z = Math.PI / 2;
    add(w, new CylinderGeometry(0.045, 0.045, 0.076, 10), metal);
    return w;
  });
  ink(add(g, rbox(0.08, 0.04, 0.16, 0.018), deck, 0, 0.16, 0.42)).rotation.x = -0.6; // rear fender
  const stem = new Group();
  stem.position.set(0, 0.12, -0.36);
  stem.rotation.x = -0.18;
  g.add(stem);
  ink(add(stem, new CylinderGeometry(0.026, 0.032, 0.95, 10).translate(0, 0.475, 0), metal));
  add(stem, new CylinderGeometry(0.022, 0.022, 0.48, 8), metal, 0, 0.95, 0).rotation.z = Math.PI / 2;
  for (const sx of [-1, 1]) ink(add(stem, new CylinderGeometry(0.032, 0.032, 0.13, 10), grip, sx * 0.21, 0.95, 0)).rotation.z = Math.PI / 2;
  add(stem, new CylinderGeometry(0.05, 0.05, 0.05, 12), glow('#fff3c4'), 0, 0.72, -0.04).rotation.x = Math.PI / 2;
  return {
    group: g,
    /** v5 Route Pass skins: recolour deck, grips and tape. */
    setSkin(sk) {
      deck.color.set(sk.deck);
      grip.color.set(sk.trim);
      tape.color.set(sk.grip);
    },
    /** @param {number} dt @param {number} speed */
    update(dt, speed) {
      for (const w of wheels) w.rotation.x -= (dt * speed) / 0.085;
    },
  };
}

/** Clank: origin at road level, centred; brushes at the front (-z). */
export function buildClank() {
  const g = new Group();
  const inkMat = inkMaterial();
  const ink = inker(inkMat);
  const rust = toonMaterial({ color: '#c4612f' });
  const rustDark = toonMaterial({ color: '#7f3a22' });
  const paint = toonMaterial({ color: '#e3a83c' }); // faded municipal yellow
  const steel = toonMaterial({ color: '#6c6678' });
  const dark = toonMaterial({ color: '#241a26', rim: 0.4 });
  const bristle = toonMaterial({ color: '#4d3626', rim: 0.3 });
  const eyeMat = glow('#fff4c8');
  const beaconMat = glow('#ffb02e');
  const beamMat = new MeshBasicMaterial({ color: '#fff0b0', transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const steamMat = toonMaterial({ color: '#efe8f2', transparent: true, opacity: 0.6, depthWrite: false, rim: 0 });
  const stencils = [stencilTexture('C-14'), stencilTexture('CLANK')].map((map) => new MeshBasicMaterial({ map, transparent: true }));
  const fadeable = [rust, rustDark, paint, steel, dark, bristle, eyeMat, inkMat, ...stencils];

  const body = new Group(); // bobs and rattles
  g.add(body);
  // soft contact shadow on the road
  const shadow = new Mesh(new PlaneGeometry(3.2, 4.2).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: aoTexture(), transparent: true, depthWrite: false, color: '#000000' }));
  shadow.position.set(0, 0.02, 0);
  g.add(shadow);
  // chassis + hopper (kept low so the chase camera sees over him)
  ink(add(body, rbox(2.3, 0.8, 2.7, 0.14), rust, 0, 0.82, 0.2));
  add(body, rbox(2.36, 0.14, 2.76, 0.05), rustDark, 0, 0.48, 0.2);
  ink(add(body, rbox(1.9, 0.95, 1.45, 0.16), paint, 0, 1.68, 0.78));
  add(body, rbox(1.96, 0.1, 1.5, 0.04), rustDark, 0, 2.16, 0.78);
  for (let i = 0; i < 4; i++) add(body, new BoxGeometry(0.05, 0.62, 0.04), rustDark, -0.6 + i * 0.4, 1.68, 0.03); // hopper ribs
  const plate = new Mesh(new PlaneGeometry(1.1, 0.42), stencils[0]);
  plate.position.set(0, 1.72, 1.515);
  body.add(plate);
  const backPlate = new Mesh(new PlaneGeometry(1.4, 0.5), stencils[1]);
  backPlate.position.set(0, 0.92, 1.56);
  body.add(backPlate);
  // cab "face": a scowling front with two headlight eyes and a grille mouth
  const face = new Group();
  face.position.set(0, 1.38, -1.0);
  body.add(face);
  ink(add(face, rbox(1.9, 0.9, 0.55, 0.14), rust));
  const eyes = [-1, 1].map((sx) => {
    add(face, new CylinderGeometry(0.25, 0.27, 0.12, 20), dark, sx * 0.5, 0.08, -0.28).rotation.x = Math.PI / 2;
    const e = add(face, new CylinderGeometry(0.18, 0.18, 0.1, 20), eyeMat, sx * 0.5, 0.08, -0.33);
    e.rotation.x = Math.PI / 2;
    const brow = ink(add(face, rbox(0.56, 0.13, 0.16, 0.05), rustDark, sx * 0.48, 0.36, -0.3));
    brow.rotation.z = sx * 0.32;
    return e;
  });
  add(face, rbox(1.0, 0.24, 0.1, 0.04), dark, 0, -0.28, -0.28);
  for (let i = 0; i < 6; i++) add(face, rbox(0.05, 0.22, 0.12, 0.02), steel, -0.4 + i * 0.16, -0.28, -0.3);
  for (const sx of [-1, 1]) {
    const beam = add(face, new ConeGeometry(0.9, 4.2, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -2.1), beamMat, sx * 0.5, 0.05, -0.35);
    beam.rotation.x = -0.28;
  }
  // short smokestack + beacon (low, so the steam stays out of the runner's way)
  ink(add(body, new CylinderGeometry(0.15, 0.19, 0.55, 14), steel, 0.65, 2.45, 1.15));
  add(body, new TorusGeometry(0.17, 0.04, 6, 16), rustDark, 0.65, 2.72, 1.15).rotation.x = Math.PI / 2;
  const beacon = new Group();
  beacon.position.set(-0.55, 2.2, 0.78);
  body.add(beacon);
  add(beacon, new CylinderGeometry(0.15, 0.19, 0.2, 14), beaconMat, 0, 0.1, 0);
  const flare = add(beacon, new BoxGeometry(0.7, 0.06, 0.08), new MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.7, blending: AdditiveBlending, depthWrite: false }), 0, 0.12, 0);
  // wheels with hub caps
  const wheels = [];
  for (const [x, z] of [[-1.12, -0.6], [1.12, -0.6], [-1.12, 1.15], [1.12, 1.15]]) {
    const w = ink(add(g, new CylinderGeometry(0.42, 0.42, 0.34, 18), dark, x, 0.42, z));
    w.rotation.z = Math.PI / 2;
    add(w, new CylinderGeometry(0.22, 0.22, 0.36, 10), steel);
    wheels.push(w);
  }
  // front roller broom + two gutter brushes
  const roller = ink(add(g, new CylinderGeometry(0.32, 0.32, 2.2, 14), bristle, 0, 0.33, -1.35));
  roller.rotation.z = Math.PI / 2;
  const tuft = new BoxGeometry(0.07, 2.24, 0.07);
  const tuftMat = toonMaterial({ color: '#6a4c36', rim: 0 });
  for (let i = 0; i < 8; i++) {
    const r = add(roller, tuft, tuftMat);
    const a = (i / 8) * Math.PI * 2;
    r.position.set(Math.cos(a) * 0.31, 0, Math.sin(a) * 0.31);
  }
  const bristleGeo = new ConeGeometry(0.06, 0.62, 5);
  const brushes = [-1, 1].map((sx) => {
    const arm = ink(add(g, rbox(0.12, 0.12, 0.9, 0.04), steel, sx * 1.05, 0.45, -1.4));
    arm.rotation.y = sx * -0.5;
    const b = new Group();
    b.position.set(sx * 1.3, 0.12, -1.75);
    g.add(b);
    ink(add(b, new CylinderGeometry(0.15, 0.15, 0.2, 12), steel, 0, 0.18, 0));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const t = add(b, bristleGeo, bristle, Math.cos(a) * 0.3, 0.05, Math.sin(a) * 0.3);
      t.rotation.set(Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25);
    }
    return b;
  });
  // grabber arms (raised in the lunge)
  const grabbers = [-1, 1].map((sx) => {
    const p = new Group();
    p.position.set(sx * 0.95, 1.85, -0.6);
    body.add(p);
    ink(add(p, rbox(0.16, 0.16, 1.3, 0.05).translate(0, 0, -0.65), steel));
    const claw = ink(add(p, rbox(0.5, 0.36, 0.14, 0.05), rustDark, 0, -0.08, -1.32));
    claw.rotation.x = 0.3;
    p.rotation.x = 0.9; // folded down along the face at rest
    return p;
  });
  // steam puffs (pooled)
  const puffGeo = new SphereGeometry(0.22, 10, 7);
  const puffs = Array.from({ length: 7 }, (_, i) => {
    const m = add(g, puffGeo, steamMat, 0.65, 2.8, 1.15);
    m.userData.t = i / 7;
    return m;
  });

  // Bake the static parts: ~60 small meshes become a handful of draws.
  mergeStatic(face, new Set(eyes));
  mergeStatic(body, new Set([face, beacon, ...grabbers, plate, backPlate]));
  for (const b of brushes) mergeStatic(b);
  mergeStatic(roller);
  mergeStatic(g, new Set([body, roller, ...brushes, ...wheels, ...puffs]));

  let rage = 0;
  let lunge = 0;
  let fade = 1;
  let sweepK = 0; // v5: brushes swing out across the lanes
  const brushHome = brushes.map((b) => b.position.x);
  const tmp = new Vector3();
  return {
    group: g,
    /** World position of brush i (0 left, 1 right) at road level, for spark particles. */
    brushPos(i, out = tmp) {
      return brushes[i].getWorldPosition(out);
    },
    /** 1 = solid, lower = see-through (used when he would cover the runner). */
    setFade(a) {
      if (Math.abs(a - fade) < 0.01) return;
      fade = a;
      const see = a < 0.99;
      for (const m of fadeable) {
        const was = m.transparent;
        m.transparent = see || m.map != null;
        m.opacity = a;
        m.depthWrite = !see;
        if (was !== m.transparent) m.needsUpdate = true;
      }
      steamMat.opacity = 0.6 * a;
    },
    /**
     * @param {number} dt
     * @param {{time: number, speed: number, danger: number, lunge: boolean, lowFx: boolean, sweep?: number, rage?: boolean}} s
     *   sweep 0..1 swings the gutter brushes out wide (the brush-sweep attack)
     */
    update(dt, s) {
      sweepK += ((s.sweep || 0) - sweepK) * (1 - Math.exp(-dt * 14));
      brushes.forEach((b, i) => (b.position.x = brushHome[i] * (1 + sweepK * 1.9)));
      rage += ((s.danger > 0 || s.rage ? 1 : 0) - rage) * (1 - Math.exp(-dt * 4));
      lunge += ((s.lunge ? 1 : 0) - lunge) * (1 - Math.exp(-dt * 6));
      const roll = dt * Math.max(8, s.speed);
      for (const w of wheels) w.rotation.x -= roll / 0.42;
      roller.rotation.x -= roll / 0.32;
      brushes[0].rotation.y += dt * (9 + rage * 10);
      brushes[1].rotation.y -= dt * (9 + rage * 10);
      body.position.y = Math.abs(Math.sin(s.time * 17)) * (0.03 + rage * 0.05);
      body.rotation.z = Math.sin(s.time * 9) * (0.012 + rage * 0.02);
      body.rotation.x = -lunge * 0.18;
      beacon.rotation.y += dt * (4 + rage * 6);
      beaconMat.color.setHSL(0.09, 1, 0.55 + 0.15 * Math.sin(s.time * 12));
      flare.material.opacity = (0.35 + 0.35 * Math.abs(Math.sin(s.time * 6))) * fade;
      const glare = 0.85 + 0.15 * Math.sin(s.time * 20) + rage * 0.3;
      for (const e of eyes) e.scale.set(1, 1, 1 + rage * 0.1);
      eyeMat.color.setRGB(1, 0.96 - rage * 0.35 * glare, 0.78 - rage * 0.5);
      beamMat.opacity = (0.1 + rage * 0.08) * fade;
      for (const [i, p] of grabbers.entries()) p.rotation.x = 0.9 - lunge * (1.9 + Math.sin(s.time * 14 + i) * 0.15);
      for (const p of puffs) {
        p.visible = !s.lowFx || p.userData.t < 0.34;
        p.userData.t = (p.userData.t + dt * (0.55 + rage * 0.5)) % 1;
        const t = p.userData.t;
        // puffs rise a little and trail backwards, away from the chase camera's view of the runner
        p.position.set(0.65 + Math.sin(t * 9 + p.id) * 0.15, 2.8 + t * 0.7, 1.15 + t * 1.6);
        p.scale.setScalar(0.5 + t * 0.9);
      }
    },
  };
}
