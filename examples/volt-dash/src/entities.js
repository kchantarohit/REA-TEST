// Spawns rows from the pattern generator and owns the pooled meshes for obstacles,
// Sparks (one InstancedMesh of inked 3D bolts), gems, power-up tokens and daily-word letter
// tokens. v4: cel-shaded materials, rounded shapes and ink hulls on everything you dodge or grab. Positions live in track space
// (s = distance along the road); render z = -(s - d), with the hero fixed at z = 0.
// v5: Clank's thrown crates, the red lane highlights of his attack telegraphs, the glowing
// personal-best ghost line, and row events (set-piece starts, the scripted sweep) for main.js.
// v6: the four new power-up tokens and the road Mystery Parcel (each with its own silhouette and
// a tall light column so it reads from far down the road), zipline cables, the glowing delivery
// parcel and its drop-off door, Mina's Shortcut path (one instanced draw), a landing marker
// under Clank's flying crate, and helpers to burst or convert obstacles.
import {
  AdditiveBlending,
  DoubleSide,
  BoxGeometry,
  ConeGeometry,
  DodecahedronGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import {
  BARRIER_D,
  BARRIER_H,
  CRATE_H,
  CRATE_LEN,
  GAP_LEN,
  GATE_BOTTOM,
  GATE_D,
  LANE_W,
  LASER_D,
  POD_H,
  POD_LEN,
  RAMP_LEN,
  ROLLER_LEN,
  SLIDER_H,
  SLIDER_LEN,
  START_S,
  TELEGRAPH,
  CABLE_Y,
  createGenerator,
  laneX,
  laserOn,
  podFront,
  rollerS,
  sliderProgress,
  sliderX,
} from './track.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bestTexture, crateTexture, doorTexture, gapTexture, letterTexture, panelTexture, parcelTexture, stripeTexture } from './textures.js';
import { aoTexture } from './citytex.js';
import { addInk, glow, toonMaterial } from './toon.js';

const SPAWN_AHEAD = 165;
const KEEP_BEHIND = 12;
const MAX_CELLS = 320;
const SPARK_SCALE = new Vector3(1.15, 1.15, 1.15);
export const POWER_COLORS = { magnet: '#ff3d6e', spring: '#4dff88', shield: '#4dc3ff', x2: '#ffb02e', hyper: '#b36bff', zip: '#3ee6f0', kite: '#7dffcf', stomp: '#ff8a2b', drone: '#c8ff4a', parcel: '#e0a060' };
const PATH_N = 20; // Shortcut path chevrons

/**
 * @typedef {import('./track.js').Obstacle & {mesh: Group}} LiveObstacle
 * @typedef {{s: number, x: number, y: number, pulled: boolean, px: number, py: number, pz: number}} LiveCell
 * @typedef {import('./track.js').PowerSpec & {mesh: Group}} LivePower
 * @typedef {import('./track.js').CellSpec & {mesh: Group}} LiveGem
 * @typedef {import('./track.js').CellSpec & {mesh: Group, ch: string}} LiveLetter
 */

/** Smooth-normal copy of a faceted geometry, so its ink hull has no cracks. */
function smoothCopy(geo) {
  const g = geo.clone();
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-3);
  m.computeVertexNormals();
  return m;
}

/** The Spark: a chunky lightning bolt (same silhouette as the HUD icon), bevelled. */
function boltGeometry() {
  const sh = new Shape();
  const pts = [[0.06, 0.42], [-0.2, -0.02], [-0.02, -0.02], [-0.1, -0.42], [0.2, 0.06], [0.02, 0.06], [0.12, 0.42]];
  sh.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) sh.lineTo(x, y);
  sh.closePath();
  const g = new ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -0.04);
  g.computeBoundingSphere();
  return g;
}

function rampGeometry() {
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.lineTo(RAMP_LEN, 0);
  shape.lineTo(0, POD_H);
  shape.lineTo(0, 0);
  const g = new ExtrudeGeometry(shape, { depth: 1.9, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); // shape x -> +z (towards the camera), extrusion -> -x
  g.translate(0.95, 0, 0);
  return g;
}

export function createEntities(scene) {
  const metal = toonMaterial({ color: '#3a3358' });
  const barTex = stripeTexture('#ff8a2b', '#1c1430');
  const barMat = toonMaterial({ map: barTex, emissive: '#ffffff', emissiveMap: barTex, emissiveIntensity: 0.35 });
  const gateTex = stripeTexture('#ff3d6e', '#1c1430');
  const gateMat = toonMaterial({ map: gateTex, emissive: '#ffffff', emissiveMap: gateTex, emissiveIntensity: 0.4 });
  const gateGlow = glow('#ff6aa8');
  const podTex = panelTexture();
  const podMats = ['#1fb8a9', '#7b5cff', '#ff9f2e'].map((c) => toonMaterial({ color: c, map: podTex }));
  const trimMat = glow('#c8fbff');
  const lampMat = glow('#fff3c4');
  const rampMat = toonMaterial({ color: '#3d3866' });
  const chevMat = glow('#45f3ff');
  const rockMat = toonMaterial({ color: '#c06c3e' });
  const magmaMat = glow('#ffb347');
  const sledTex = stripeTexture('#45f3ff', '#20344f');
  const sledMat = toonMaterial({ color: '#dcefff', map: panelTexture() });
  const sledBand = toonMaterial({ map: sledTex, emissive: '#ffffff', emissiveMap: sledTex, emissiveIntensity: 0.45 });
  const warnMat = new MeshBasicMaterial({ color: '#ffe14d', transparent: true, depthWrite: false });
  const beamMat = new MeshBasicMaterial({ color: '#ff2a4a', transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false });
  const idleBeamMat = new MeshBasicMaterial({ color: '#3dff8a', transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false });
  const laserPostMat = toonMaterial({ color: '#6a6488', emissive: '#1a1630' });
  const gapMat = new MeshBasicMaterial({ map: gapTexture(), color: '#ffffff' });
  const gapEdge = glow('#ff9f2e');

  // Every obstacle mesh has its front face at local z = 0 and extends towards -z.
  const geo = {
    bar: new RoundedBoxGeometry(2.0, 0.34, BARRIER_D, 2, 0.06).translate(0, BARRIER_H - 0.17, -BARRIER_D / 2),
    barLeg: new BoxGeometry(0.14, BARRIER_H - 0.3, 0.14).translate(0, (BARRIER_H - 0.3) / 2, -BARRIER_D / 2),
    gatePost: new BoxGeometry(0.16, 2.7, 0.16).translate(0, 1.35, -GATE_D / 2),
    gatePanel: new RoundedBoxGeometry(2.0, 1.0, GATE_D, 2, 0.05).translate(0, GATE_BOTTOM + 0.56, -GATE_D / 2),
    gateEdge: new BoxGeometry(2.0, 0.08, GATE_D + 0.04).translate(0, GATE_BOTTOM + 0.04, -GATE_D / 2),
    gateCap: new BoxGeometry(2.3, 0.14, 0.3).translate(0, 2.72, -GATE_D / 2),
    podBody: new RoundedBoxGeometry(1.9, POD_H, POD_LEN, 2, 0.14).translate(0, POD_H / 2, -POD_LEN / 2),
    podTrim: new BoxGeometry(0.07, 0.07, POD_LEN).translate(0, POD_H, -POD_LEN / 2),
    podLamp: new BoxGeometry(1.4, 0.14, 0.05).translate(0, 0.45, 0.02),
    ramp: rampGeometry(),
    chevron: new BoxGeometry(1.6, 0.04, 0.22),
    ring: new TorusGeometry(0.5, 0.06, 8, 28),
    rock: new IcosahedronGeometry(ROLLER_LEN / 2, 1),
    rockBand: new TorusGeometry(ROLLER_LEN / 2 + 0.02, 0.09, 6, 24),
    sled: new RoundedBoxGeometry(1.9, SLIDER_H - 0.35, SLIDER_LEN, 2, 0.12).translate(0, 0.35 + (SLIDER_H - 0.35) / 2, -SLIDER_LEN / 2),
    sledBand: new BoxGeometry(1.94, 0.3, SLIDER_LEN + 0.04).translate(0, 1.2, -SLIDER_LEN / 2),
    sledSkid: new BoxGeometry(1.5, 0.12, SLIDER_LEN - 0.6).translate(0, 0.2, -SLIDER_LEN / 2),
    arrowHead: new ConeGeometry(0.55, 0.8, 3).rotateZ(-Math.PI / 2),
    arrowTail: new BoxGeometry(0.8, 0.28, 0.12),
    floorArrow: new ConeGeometry(0.75, 1.2, 3).rotateX(-Math.PI / 2).scale(1, 0.05, 1),
    laserPost: new BoxGeometry(0.26, 3.2, 0.26).translate(0, 1.6, -LASER_D / 2),
    laserHead: new BoxGeometry(0.44, 0.44, 0.44).translate(0, 3.3, -LASER_D / 2),
    laserFloor: new BoxGeometry(LANE_W - 0.3, 0.04, 0.5).translate(0, 0.02, -LASER_D / 2),
    beam: new BoxGeometry(LANE_W - 0.3, 0.11, 0.11),
    gap: new PlaneGeometry(LANE_W + 0.1, GAP_LEN).rotateX(-Math.PI / 2).translate(0, 0.02, -GAP_LEN / 2),
    gapEdge: new BoxGeometry(LANE_W + 0.1, 0.08, 0.26),
    gem: new OctahedronGeometry(0.34, 0).scale(1, 1.25, 1),
    crate: new RoundedBoxGeometry(1.5, CRATE_H, CRATE_LEN, 2, 0.08).translate(0, CRATE_H / 2, -CRATE_LEN / 2),
  };
  const crateMat = toonMaterial({ map: crateTexture() });

  // soft contact shadow under every obstacle, so nothing floats on the asphalt
  const aoMat = new MeshBasicMaterial({ map: aoTexture(), transparent: true, depthWrite: false, color: '#000000' });
  const aoGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const AO = { crate: [2.2, 1.8, -CRATE_LEN / 2], barrier: [2.6, 1.0, 0], gate: [2.6, 0.9, 0], roller: [2.2, 2.2, -ROLLER_LEN / 2], slider: [2.6, SLIDER_LEN + 0.6, -SLIDER_LEN / 2], laser: [2.4, 0.9, 0], pod: [2.7, POD_LEN + 0.8, -POD_LEN / 2] };
  function build(kind) {
    const g = new Group();
    if (AO[kind]) {
      const [w, d, z] = AO[kind];
      const ao = new Mesh(aoGeo, aoMat);
      ao.scale.set(w, 1, d);
      ao.position.set(0, 0.015, z);
      ao.renderOrder = 1;
      g.add(ao);
    }
    const add = (geometry, material, x = 0) => {
      const m = new Mesh(geometry, material);
      m.position.x = x;
      g.add(m);
      return m;
    };
    if (kind === 'crate') {
      const body = new Group();
      addInk(body.add(new Mesh(geo.crate, crateMat)).children[0]);
      body.scale.set(1.25, 1.15, 1.25); // v6: bigger on screen (the hitbox is the lane, unchanged)
      g.add(body);
      g.userData.body = body;
    } else if (kind === 'barrier') {
      addInk(add(geo.bar, barMat));
      add(geo.barLeg, metal, -0.8);
      add(geo.barLeg, metal, 0.8);
    } else if (kind === 'gate') {
      add(geo.gatePost, metal, -1.02);
      add(geo.gatePost, metal, 1.02);
      addInk(add(geo.gatePanel, gateMat));
      add(geo.gateEdge, gateGlow);
      add(geo.gateCap, metal);
    } else if (kind === 'roller') {
      const spinner = new Group();
      spinner.position.y = ROLLER_LEN / 2;
      spinner.position.z = -ROLLER_LEN / 2;
      addInk(spinner.add(new Mesh(geo.rock, rockMat)).children[0]);
      const band = new Mesh(geo.rockBand, magmaMat);
      band.rotation.y = Math.PI / 2;
      spinner.add(band);
      const band2 = new Mesh(geo.rockBand, magmaMat);
      band2.rotation.x = Math.PI / 2;
      band2.scale.setScalar(0.98);
      spinner.add(band2);
      g.add(spinner);
      g.userData.spinner = spinner;
    } else if (kind === 'slider') {
      const body = new Group();
      const sled = new Mesh(geo.sled, sledMat);
      addInk(sled);
      body.add(sled, new Mesh(geo.sledBand, sledBand), new Mesh(geo.sledSkid, chevMat));
      const arrow = new Group();
      const head = new Mesh(geo.arrowHead, warnMat);
      head.position.x = 0.5;
      const tail = new Mesh(geo.arrowTail, warnMat);
      tail.position.x = -0.2;
      arrow.add(head, tail);
      arrow.position.set(0, SLIDER_H + 0.75, -SLIDER_LEN / 2);
      body.add(arrow);
      g.add(body);
      const marker = new Mesh(geo.floorArrow, warnMat); // ghost arrow on the target lane
      marker.position.y = 0.03;
      g.add(marker);
      Object.assign(g.userData, { body, arrow, marker });
    } else if (kind === 'laser') {
      add(geo.laserPost, laserPostMat, -LANE_W / 2 + 0.15);
      add(geo.laserPost, laserPostMat, LANE_W / 2 - 0.15);
      const headMat = glow('#ff2a4a');
      add(geo.laserHead, headMat, -LANE_W / 2 + 0.15);
      add(geo.laserHead, headMat, LANE_W / 2 - 0.15);
      add(geo.laserFloor, headMat);
      const beams = [];
      for (let i = 0; i < 6; i++) {
        const b = add(geo.beam, beamMat);
        b.position.set(0, 0.3 + i * 0.5, -LASER_D / 2);
        beams.push(b);
      }
      Object.assign(g.userData, { beams, headMat });
    } else if (kind === 'gap') {
      add(geo.gap, gapMat);
      const front = add(geo.gapEdge, gapEdge);
      front.position.y = 0.03;
      const back = add(geo.gapEdge, gapEdge);
      back.position.set(0, 0.03, -GAP_LEN);
    } else {
      g.userData.body = add(geo.podBody, podMats[0]);
      addInk(g.userData.body);
      add(geo.podTrim, trimMat, -0.95);
      add(geo.podTrim, trimMat, 0.95);
      add(geo.podLamp, lampMat);
      const ramp = new Group();
      ramp.add(new Mesh(geo.ramp, rampMat));
      const slope = Math.atan2(POD_H, RAMP_LEN);
      for (const u of [1.2, 2.8, 4.4]) {
        const c = new Mesh(geo.chevron, chevMat);
        c.position.set(0, POD_H * (1 - u / RAMP_LEN) + 0.03, u);
        c.rotation.x = slope;
        ramp.add(c);
      }
      g.add(ramp);
      g.userData.ramp = ramp;
    }
    scene.add(g);
    return g;
  }

  const beamGeo = new CylinderGeometry(0.16, 0.42, 8, 8, 1, true).translate(0, 3.6, 0);
  const beamMats = {};
  const parcelMats = toonMaterial({ map: parcelTexture() });
  const tapeMat = toonMaterial({ color: '#fff1dc' });
  function buildPower(kind) {
    const g = new Group();
    const color = POWER_COLORS[kind];
    g.add(new Mesh(geo.ring, glow(color)));
    const core = toonMaterial({ color, emissive: color, emissiveIntensity: 0.5 });
    if (kind === 'magnet') {
      const u = new Mesh(new TorusGeometry(0.2, 0.08, 8, 16, Math.PI), core);
      u.rotation.z = Math.PI;
      g.add(u);
    } else if (kind === 'spring') {
      for (let i = 0; i < 3; i++) {
        const coil = new Mesh(new TorusGeometry(0.16, 0.04, 6, 16), core);
        coil.rotation.x = Math.PI / 2;
        coil.position.y = -0.14 + i * 0.14;
        g.add(coil);
      }
      g.add(new Mesh(new CylinderGeometry(0.03, 0.03, 0.4, 6), core));
    } else if (kind === 'hyper') {
      for (const z of [-0.12, 0.14]) {
        const c = new Mesh(new ConeGeometry(0.22, 0.3, 3), core);
        c.rotation.z = -Math.PI / 2;
        c.position.x = z;
        g.add(c);
      }
    } else if (kind === 'shield') {
      g.add(new Mesh(new IcosahedronGeometry(0.26, 0), core));
    } else if (kind === 'zip') {
      // a carabiner hook: open ring plus a straight gate bar
      const hook = new Mesh(new TorusGeometry(0.2, 0.06, 8, 18, Math.PI * 1.5), core);
      hook.rotation.z = Math.PI * 0.75;
      g.add(hook, new Mesh(new CylinderGeometry(0.05, 0.05, 0.42, 6).translate(0.2, 0, 0), core));
    } else if (kind === 'kite') {
      // a diamond kite with a tail
      const sh = new Shape();
      sh.moveTo(0, 0.34);
      sh.lineTo(0.24, 0.04);
      sh.lineTo(0, -0.3);
      sh.lineTo(-0.24, 0.04);
      sh.closePath();
      g.add(new Mesh(new ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: false }).translate(0, 0, -0.03), core));
      g.add(new Mesh(new BoxGeometry(0.04, 0.3, 0.04).translate(0, -0.45, 0), core));
    } else if (kind === 'stomp') {
      // a chunky boot: shaft plus a long sole
      g.add(new Mesh(new BoxGeometry(0.2, 0.32, 0.2).translate(-0.06, 0.08, 0), core));
      g.add(new Mesh(new BoxGeometry(0.42, 0.13, 0.22).translate(0.04, -0.12, 0), core));
    } else if (kind === 'drone') {
      // a disc body with four rotor rings
      g.add(new Mesh(new CylinderGeometry(0.14, 0.17, 0.09, 12), core));
      for (const [x, z] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
        const r = new Mesh(new TorusGeometry(0.09, 0.025, 6, 12), core);
        r.rotation.x = Math.PI / 2;
        r.position.set(x, 0.04, z);
        g.add(r);
      }
    } else if (kind === 'parcel') {
      // the road Mystery Parcel: a cardboard box with a "?" label (no ring, so it reads as a box)
      g.children[0].visible = false;
      const box = new Mesh(new RoundedBoxGeometry(0.62, 0.52, 0.62, 2, 0.05), parcelMats);
      g.add(box);
      g.add(new Mesh(new BoxGeometry(0.64, 0.53, 0.12), tapeMat));
    } else {
      const ball = new SphereGeometry(0.13, 12, 8);
      for (const x of [-0.14, 0.14]) {
        const b = new Mesh(ball, core);
        b.position.x = x;
        g.add(b);
      }
    }
    if (kind !== 'parcel') {
      // v6: merge the token's parts into one mesh (one draw + one ink hull instead of up to ten)
      const parts = g.children.slice(1);
      const geos = parts.map((c) => {
        c.updateMatrix();
        const q = (c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone()).applyMatrix4(c.matrix);
        for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
        return q;
      });
      for (const c of parts) g.remove(c);
      const merged = new Mesh(mergeGeometries(geos), core);
      g.add(merged);
      addInk(merged, undefined, smoothCopy(merged.geometry));
    } else for (const c of g.children.slice(1)) addInk(c);
    // v6: a tall light column in the pickup's colour, readable from far down the road
    const col = new Mesh(beamGeo, beamMats[kind] || (beamMats[kind] = new MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false })));
    col.renderOrder = 3;
    g.add(col);
    g.userData.beam = col;
    scene.add(g);
    return g;
  }

  const bolt = boltGeometry();
  const cellMesh = new InstancedMesh(bolt, toonMaterial({ color: '#ffd84a', emissive: '#e09a00', emissiveIntensity: 0.55 }), MAX_CELLS);
  cellMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  cellMesh.frustumCulled = false; // instances move every frame; bounds would go stale
  cellMesh.count = 0;
  scene.add(cellMesh);
  const cellInk = addInk(cellMesh, undefined, smoothCopy(bolt));

  const gemMat = toonMaterial({ color: '#ff4fd8', emissive: '#a0168a', emissiveIntensity: 0.6 });
  const gemRing = glow('#ffd1f5');
  const gemHull = smoothCopy(geo.gem);
  function buildGem() {
    const g = new Group();
    addInk(g.add(new Mesh(geo.gem, gemMat)).children[0], undefined, gemHull);
    const r = new Mesh(geo.ring, gemRing);
    r.scale.setScalar(0.9);
    g.add(r);
    scene.add(g);
    return g;
  }

  const letterTex = {};
  const letterRim = toonMaterial({ color: '#ff4f7b', emissive: '#5a0f2a' });
  function buildLetter() {
    const g = new Group();
    const face = new Mesh(new PlaneGeometry(0.9, 0.9), new MeshBasicMaterial({ transparent: true, side: DoubleSide, depthWrite: false }));
    g.add(face);
    const rim = new Mesh(new TorusGeometry(0.44, 0.05, 6, 24), letterRim);
    g.add(rim);
    g.userData.face = face;
    scene.add(g);
    return g;
  }

  // attack telegraph: a pulsing red strip on each threatened lane (one shared material)
  const warnLaneMat = new MeshBasicMaterial({ color: '#ff2a3c', transparent: true, opacity: 0.4, blending: AdditiveBlending, depthWrite: false });
  const warnGeo = new PlaneGeometry(LANE_W - 0.25, 1).rotateX(-Math.PI / 2);
  const warnPlanes = [0, 1, 2].map(() => {
    const m = new Mesh(warnGeo, warnLaneMat);
    m.visible = false;
    m.renderOrder = 1;
    scene.add(m);
    return m;
  });
  const warn = { lanes: /** @type {number[]} */ ([]), from: 0, to: 0, follow: false };
  // personal-best ghost line: a glowing strip across the road plus a sign at the kerb
  const ghostMat = new MeshBasicMaterial({ color: '#3ee6f0', transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false });
  const ghost = new Group();
  const ghostStrip = new Mesh(new PlaneGeometry(LANE_W * 3 + 0.6, 1.4).rotateX(-Math.PI / 2), ghostMat);
  ghostStrip.position.y = 0.03;
  ghost.add(ghostStrip);
  // a thin finish-line arch over the road, so the line reads from far away
  const half = LANE_W * 1.5 + 0.5;
  const arch = new Mesh(mergeGeometries([
    new BoxGeometry(0.16, 3.6, 0.16).translate(-half, 1.8, 0),
    new BoxGeometry(0.16, 3.6, 0.16).translate(half, 1.8, 0),
    new BoxGeometry(half * 2 + 0.16, 0.16, 0.16).translate(0, 3.6, 0),
  ]), ghostMat);
  ghost.add(arch);
  const signMat = new MeshBasicMaterial({ transparent: true });
  const sign = new Mesh(new PlaneGeometry(2.4, 0.9), signMat);
  sign.position.set(0, 4.15, 0);
  ghost.add(sign);
  ghost.visible = false;
  scene.add(ghost);
  let ghostS = -1;
  /** @type {{type: string, s: number, id?: string, end?: number}[]} */
  const events = [];

  // ---------- v6 ----------
  // zipline: two anchor posts (merged) and a glowing cable stretched along the road
  const cableMat = glow('#3ee6f0');
  const postMat = toonMaterial({ color: '#3a3358' });
  const postGeo = new BoxGeometry(0.22, CABLE_Y + 0.4, 0.22).translate(LANE_W / 2 + 0.05, (CABLE_Y + 0.4) / 2, 0);
  const armGeo = new BoxGeometry(LANE_W / 2 + 0.2, 0.14, 0.14).translate(LANE_W / 4, CABLE_Y + 0.2, 0);
  const anchorGeo = mergeGeometries([postGeo, armGeo]);
  const cableGeo = new CylinderGeometry(0.04, 0.04, 1, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5);
  function buildZip() {
    const g = new Group();
    const a = new Mesh(anchorGeo, postMat);
    const b = new Mesh(anchorGeo, postMat);
    addInk(a);
    addInk(b);
    const cable = new Mesh(cableGeo, cableMat);
    cable.position.y = CABLE_Y;
    g.add(a, b, cable);
    Object.assign(g.userData, { a, b, cable });
    scene.add(g);
    return g;
  }
  // delivery parcel: a glowing taped box under a gold light column
  const delivMat = toonMaterial({ map: parcelTexture('#ffc46b'), emissive: '#7a4a10', emissiveIntensity: 0.5 });
  const delivBeam = new MeshBasicMaterial({ color: '#ffd84a', transparent: true, opacity: 0.7, blending: AdditiveBlending, depthWrite: false });
  function buildDelivery() {
    const g = new Group();
    const box = new Mesh(new RoundedBoxGeometry(0.8, 0.62, 0.8, 2, 0.06), delivMat);
    addInk(box);
    const ring = new Mesh(geo.ring, glow('#ffd84a'));
    ring.rotation.x = Math.PI / 2;
    ring.scale.setScalar(1.5);
    ring.position.y = -0.85;
    const beam = new Mesh(new CylinderGeometry(0.35, 0.75, 16, 10, 1, true).translate(0, 7.5, 0), delivBeam);
    beam.renderOrder = 3;
    g.add(box, ring, beam);
    g.userData.box = box;
    scene.add(g);
    return g;
  }
  // drop-off door: a frame over one lane, a glowing door panel, a sign and a tall beacon
  const doorMat = new MeshBasicMaterial({ map: doorTexture(), transparent: true, opacity: 0.85, side: DoubleSide, depthWrite: false });
  const frameMat = toonMaterial({ color: '#ffc46b', emissive: '#ffc46b', emissiveIntensity: 0.35 });
  function buildDoor() {
    const g = new Group();
    const w = LANE_W - 0.2;
    const frame = new Mesh(mergeGeometries([
      new BoxGeometry(0.24, 3.9, 0.3).translate(-w / 2, 1.95, 0),
      new BoxGeometry(0.24, 3.9, 0.3).translate(w / 2, 1.95, 0),
      new BoxGeometry(w + 0.24, 0.34, 0.34).translate(0, 4.0, 0),
    ]), frameMat);
    addInk(frame);
    const panel = new Mesh(new PlaneGeometry(w - 0.2, 3.7).translate(0, 1.85, 0), doorMat);
    panel.renderOrder = 2;
    const beam = new Mesh(new CylinderGeometry(0.3, 0.9, 18, 10, 1, true).translate(0, 9, 0), delivBeam);
    beam.renderOrder = 3;
    const floor = new Mesh(new PlaneGeometry(w, 10).rotateX(-Math.PI / 2).translate(0, 0.03, 5), new MeshBasicMaterial({ color: '#ffc46b', transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false }));
    g.add(frame, panel, beam, floor);
    Object.assign(g.userData, { panel, floor });
    scene.add(g);
    return g;
  }
  // Mina's Shortcut: glowing chevrons on the lane to be in (one instanced draw)
  const pathMat = new MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false });
  // a chevron: two flat bars meeting at a point up the road
  const chev = (sx) => new PlaneGeometry(0.42, 1.5).rotateX(-Math.PI / 2).rotateY(-sx * 0.75).translate(sx * 0.34, 0.035, 0.18); // points up the road
  const pathGeo = mergeGeometries([chev(1), chev(-1)]);
  const pathMesh = new InstancedMesh(pathGeo, pathMat, PATH_N);
  pathMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  pathMesh.frustumCulled = false;
  pathMesh.count = 0;
  pathMesh.renderOrder = 1;
  scene.add(pathMesh);
  /** @type {{s: number, lane: number}[]} */
  let path = [];
  // a red landing ring where Clank's crate will come down (it read as a speck in v5)
  const markMat = new MeshBasicMaterial({ color: '#ff2a3c', transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false });
  const mark = new Mesh(new TorusGeometry(0.95, 0.12, 6, 28).rotateX(Math.PI / 2), markMat);
  mark.visible = false;
  scene.add(mark);
  /** @type {{lane: number, s0: number, s1: number, mesh: Group}[]} */
  const zips = [];
  /** @type {{lane: number, s: number, y: number, mesh: Group}[]} */
  const parcels = [];
  /** @type {{lane: number, s: number, mesh: Group, done: boolean}[]} */
  const drops = [];

  const pools = { zipline: [], delivery: [], door: [], zip: [], kite: [], stomp: [], drone: [], parcel: [], crate: [], barrier: [], gate: [], pod: [], roller: [], slider: [], laser: [], gap: [], magnet: [], spring: [], shield: [], x2: [], hyper: [], gem: [], letter: [] };
  /** @type {LiveObstacle[]} */
  const obstacles = [];
  /** @type {LiveCell[]} */
  const cells = [];
  /** @type {LivePower[]} */
  const powers = [];
  /** @type {LiveGem[]} */
  const gems = [];
  /** @type {LiveLetter[]} */
  const letters = [];
  /** Returns the letter the player still needs, or null; set by main.js. */
  let letterFor = () => null;
  let gen = null;
  let nextS = START_S;

  function acquire(key) {
    const m = pools[key].pop() || (key === 'gem' ? buildGem() : key === 'letter' ? buildLetter() : key === 'zipline' ? buildZip() : key === 'delivery' ? buildDelivery() : key === 'door' ? buildDoor() : key in POWER_COLORS ? buildPower(key) : build(key));
    m.visible = true;
    return m;
  }
  function release(key, mesh) {
    mesh.visible = false;
    pools[key].push(mesh);
  }

  function spawnRow(row) {
    if (row.piece && row.piece.index === 0) events.push({ type: 'piece', id: row.piece.id, s: row.s });
    if (row.piece && row.piece.index === row.piece.count - 1) events.push({ type: 'pieceEnd', id: row.piece.id, s: row.end });
    if (row.events) events.push(...row.events);
    for (const ob of row.obstacles) {
      const mesh = acquire(ob.kind);
      if (ob.kind === 'pod') {
        mesh.userData.ramp.visible = ob.ramp;
        mesh.userData.body.material = podMats[(Math.floor(ob.s) + ob.lane) % podMats.length];
      }
      obstacles.push({ ...ob, mesh, done: false });
    }
    for (const c of row.cells) {
      if (cells.length >= MAX_CELLS) break;
      cells.push({ s: c.s, x: laneX(c.lane) + (c.dx || 0), y: c.y, pulled: false, px: 0, py: 0, pz: 0 });
    }
    if (row.zip) zips.push({ ...row.zip, mesh: acquire('zipline') });
    if (row.parcel) parcels.push({ ...row.parcel, mesh: acquire('delivery') });
    if (row.drop) drops.push({ ...row.drop, mesh: acquire('door'), done: false });
    if (row.power) powers.push({ ...row.power, mesh: acquire(row.power.kind) });
    if (row.gem) gems.push({ ...row.gem, mesh: acquire('gem') });
    const ch = row.letter && !letters.length ? letterFor() : null;
    if (ch) {
      const mesh = acquire('letter');
      const face = mesh.userData.face;
      face.material.map = letterTex[ch] || (letterTex[ch] = letterTexture(ch));
      face.material.needsUpdate = true;
      letters.push({ ...row.letter, ch, mesh });
    }
  }

  function clear() {
    for (const ob of obstacles) release(ob.kind, ob.mesh);
    for (const p of powers) release(p.kind, p.mesh);
    for (const g of gems) release('gem', g.mesh);
    for (const l of letters) release('letter', l.mesh);
    letters.length = 0;
    for (const z of zips) release('zipline', z.mesh);
    for (const p of parcels) release('delivery', p.mesh);
    for (const p of drops) release('door', p.mesh);
    zips.length = 0;
    parcels.length = 0;
    drops.length = 0;
    path = [];
    pathMesh.count = 0;
    mark.visible = false;
    events.length = 0;
    warn.lanes = [];
    for (const w of warnPlanes) w.visible = false;
    ghost.visible = false;
    obstacles.length = 0;
    powers.length = 0;
    gems.length = 0;
    cells.length = 0;
    cellMesh.count = 0;
    gen = null;
  }

  function removeCell(i) {
    cells[i] = cells[cells.length - 1];
    cells.pop();
  }
  function removeGem(i) {
    release('gem', gems[i].mesh);
    gems[i] = gems[gems.length - 1];
    gems.pop();
  }
  function removeLetter(i) {
    release('letter', letters[i].mesh);
    letters.splice(i, 1);
  }
  function removePower(i) {
    release(powers[i].kind, powers[i].mesh);
    powers[i] = powers[powers.length - 1];
    powers.pop();
  }

  const m4 = new Matrix4();
  const _s = new Vector3();
  /** Drop obstacle i (release its mesh). */
  function removeObstacle(i) {
    release(obstacles[i].kind, obstacles[i].mesh);
    obstacles[i] = obstacles[obstacles.length - 1];
    obstacles.pop();
  }

  return {
    obstacles,
    cells,
    powers,
    gems,
    letters,
    events,
    zips,
    parcels,
    drops,
    clear,
    removeObstacle,
    /** v6: drop the obstacle object `ob` if it is still live; returns whether it was. */
    removeOb(ob) {
      const i = obstacles.indexOf(ob);
      if (i < 0) return false;
      removeObstacle(i);
      return true;
    },
    /** v6: a burst of Sparks scattered over a lane at track s (Spark Storm, Rush smashes). */
    addCells(x, s, n, y0 = 0.75) {
      for (let k = 0; k < n && cells.length < MAX_CELLS; k++) {
        cells.push({ s: s - 1 + (k % 4) * 1.1, x: x + ((k * 0.37) % 1 - 0.5) * 1.1, y: y0 + (k % 3) * 0.42, pulled: false, px: 0, py: 0, pz: 0 });
      }
    },
    /** v6: a cable placed by hand (debug / screens only): no quiet landing behind it. */
    addZip(lane, s0, s1) {
      const z = { lane, s0, s1, mesh: acquire('zipline') };
      zips.push(z);
      return z;
    },
    removeParcel(i) {
      release('delivery', parcels[i].mesh);
      parcels.splice(i, 1);
    },
    removeDrop(i) {
      release('door', drops[i].mesh);
      drops.splice(i, 1);
    },
    /** v6 delivery requests, passed to the generator (rows not generated yet). */
    requestParcel(s) {
      gen?.parcel(s);
    },
    requestDrop(s) {
      gen?.dropoff(s);
    },
    cancelDelivery() {
      gen?.cancelDelivery();
      for (let i = parcels.length - 1; i >= 0; i--) this.removeParcel(i);
    },
    /** Screens only: the Shortcut path's live instances. */
    debugPath: () => ({ count: pathMesh.count, visible: pathMesh.visible, path: path.length, m: Array.from(pathMesh.instanceMatrix.array.slice(0, 16)) }),
    /** Screens only: a pooled mesh for a hand-placed parcel or door. */
    debugMesh(key) {
      return acquire(key);
    },
    /** v6 Mina's Shortcut path ({s, lane} per row ahead), or [] to hide it. */
    setPath(list) {
      path = list;
    },
    /** Keep a stretch free of obstacles (rows not generated yet). */
    quiet(from, to) {
      gen?.quiet(from, to);
    },
    /** Clank's barrier smash: a crate tumbles in from behind and lands in `lane` at s. */
    addCrate(lane, s, time, fromX) {
      const mesh = acquire('crate');
      obstacles.push({ kind: 'crate', lane, s, len: CRATE_LEN, ramp: false, mesh, done: false, fly: { t0: time, dur: 0.75, x: fromX } });
    },
    /** Red telegraph on `lanes` over [from, to] (follow: relative to the runner instead of the road). */
    warnLanes(lanes, from, to, follow = false) {
      Object.assign(warn, { lanes, from, to, follow });
      warnPlanes.forEach((w, i) => (w.visible = lanes.includes(i)));
    },
    /** Personal-best marker at track position s (or off when s <= 0). */
    setGhost(s, meters) {
      ghostS = s;
      if (s > 0) {
        signMat.map?.dispose();
        signMat.map = bestTexture(meters);
        signMat.needsUpdate = true;
      }
      ghost.visible = false;
    },
    /** @param {() => string|null} fn */
    setLetterSource(fn) {
      letterFor = fn;
    },
    /** Start a fresh run with a seeded generator; the first row sits `lead` metres after d0. */
    reset(seed, d0 = 0, lead = START_S, opts = {}) {
      clear();
      gen = createGenerator(seed, opts);
      nextS = d0 + lead;
    },
    /** Drop every obstacle in [from, to] (used when reviving). */
    clearAhead(from, to) {
      for (let i = obstacles.length - 1; i >= 0; i--) {
        const ob = obstacles[i];
        if (ob.s + ob.len < from || ob.s > to) continue;
        release(ob.kind, ob.mesh);
        obstacles[i] = obstacles[obstacles.length - 1];
        obstacles.pop();
      }
    },
    /** Generate rows up to the spawn horizon and recycle everything behind the hero. */
    spawn(d) {
      if (!gen) return;
      while (nextS < d + SPAWN_AHEAD) {
        const row = gen.next(nextS);
        spawnRow(row);
        nextS = row.nextS;
      }
      for (let i = obstacles.length - 1; i >= 0; i--) {
        const ob = obstacles[i];
        const back = ob.kind === 'roller' ? rollerS(ob, d) + ob.len : ob.s + ob.len;
        if (back > d - KEEP_BEHIND) continue;
        release(ob.kind, ob.mesh);
        obstacles[i] = obstacles[obstacles.length - 1];
        obstacles.pop();
      }
      for (let i = cells.length - 1; i >= 0; i--) {
        if (!cells[i].pulled && cells[i].s < d - 4) removeCell(i);
      }
      for (let i = powers.length - 1; i >= 0; i--) {
        if (powers[i].s < d - 4) removePower(i);
      }
      for (let i = gems.length - 1; i >= 0; i--) {
        if (gems[i].s < d - 4) removeGem(i);
      }
      for (let i = letters.length - 1; i >= 0; i--) {
        if (letters[i].s < d - 4) removeLetter(i);
      }
      for (let i = zips.length - 1; i >= 0; i--) {
        if (zips[i].s1 < d - KEEP_BEHIND) {
          release('zipline', zips[i].mesh);
          zips.splice(i, 1);
        }
      }
      for (let i = parcels.length - 1; i >= 0; i--) if (parcels[i].s < d - 4) this.removeParcel(i);
      for (let i = drops.length - 1; i >= 0; i--) if (drops[i].s < d - KEEP_BEHIND) this.removeDrop(i);
    },
    removeCell,
    removeLetter,
    removeGem,
    removePower,
    /** Place meshes for the current track position. */
    sync(d, time) {
      const flash = Math.floor(time * 8) % 2 === 0;
      if (warn.lanes.length) {
        const from = warn.follow ? d + warn.from : warn.from;
        const to = warn.follow ? d + warn.to : warn.to;
        warnLaneMat.opacity = 0.28 + 0.22 * Math.abs(Math.sin(time * 9));
        for (const i of warn.lanes) {
          const w = warnPlanes[i];
          w.position.set(laneX(i), 0.025, -((from + to) / 2 - d));
          w.scale.z = Math.max(0.1, to - from);
        }
      }
      const gz = -(ghostS - d);
      ghost.visible = ghostS > 0 && gz < 4 && gz > -140;
      if (ghost.visible) {
        ghost.position.z = gz;
        ghostMat.opacity = 0.65 + 0.3 * Math.sin(time * 6);
      }
      for (const ob of obstacles) {
        const u = ob.mesh.userData;
        if (ob.kind === 'crate') {
          const z = -(ob.s - d);
          const t = ob.fly ? Math.min(1, (time - ob.fly.t0) / ob.fly.dur) : 1;
          if (t < 1) {
            // tumbles out from behind Clank, over the runner, onto its lane; a red ring marks the landing spot
            mark.visible = true;
            mark.position.set(laneX(ob.lane), 0.05, z - CRATE_LEN / 2);
            mark.scale.setScalar(1.6 - 0.6 * t);
            markMat.opacity = 0.5 + 0.4 * Math.abs(Math.sin(time * 14));
            const e = t * (2 - t);
            ob.mesh.position.set(ob.fly.x + (laneX(ob.lane) - ob.fly.x) * e, Math.sin(t * Math.PI) * 6, 5 + (z - 5) * e);
            u.body.rotation.set(t * 7, t * 3, t * 2);
          } else {
            mark.visible = false;
            ob.mesh.position.set(laneX(ob.lane), 0, z);
            u.body.rotation.set(0, 0.12, 0);
          }
          continue;
        }
        if (ob.kind === 'roller') {
          const rs = rollerS(ob, d);
          ob.mesh.position.set(laneX(ob.lane), 0, -(rs - d));
          u.spinner.rotation.x = -rs / (ROLLER_LEN / 2); // roll towards the camera
          continue;
        }
        if (ob.kind === 'slider') {
          ob.mesh.position.set(laneX(ob.lane), 0, -(ob.s - d));
          const p = sliderProgress(ob, d);
          const ahead = ob.s - d;
          u.body.position.x = sliderX(ob, d) - laneX(ob.lane);
          u.body.position.y = 0.08 * Math.sin(time * 5 + ob.s);
          const dir = Math.sign(ob.to - ob.lane);
          u.arrow.scale.x = dir;
          const warn = ahead < TELEGRAPH && p < 1;
          u.arrow.visible = warn && flash;
          u.marker.visible = warn && !flash;
          u.marker.position.x = laneX(ob.to) - laneX(ob.lane);
          u.marker.rotation.y = -dir * Math.PI / 2;
          continue;
        }
        if (ob.kind === 'laser') {
          // On: solid red curtain. Off: faint green standby lines, so the rhythm reads at a glance.
          const on = laserOn(ob, d);
          for (const b of u.beams) {
            b.material = on ? beamMat : idleBeamMat;
            b.scale.y = on ? 1 : 0.4;
          }
          u.headMat.color.set(on ? '#ff2a4a' : '#3dff8a');
        }
        ob.mesh.position.set(laneX(ob.lane), 0, -((ob.kind === 'pod' ? podFront(ob) : ob.s) - d));
      }
      beamMat.opacity = 0.7 + 0.3 * Math.sin(time * 40);
      let n = 0;
      for (const c of cells) {
        m4.makeRotationY(time * 3 + c.s * 0.35).scale(SPARK_SCALE);
        if (c.pulled) m4.setPosition(c.px, c.py, c.pz);
        else m4.setPosition(c.x, c.y + Math.sin(time * 4 + c.s) * 0.08, -(c.s - d));
        cellMesh.setMatrixAt(n++, m4);
      }
      cellMesh.count = n;
      cellInk.count = n;
      cellMesh.instanceMatrix.needsUpdate = true;
      for (const p of powers) {
        p.mesh.position.set(laneX(p.lane), p.y + Math.sin(time * 3) * 0.15, -(p.s - d));
        p.mesh.rotation.y = time * 2.2;
        // a bigger token far away so its silhouette reads, and the light column fades as it nears
        const ahead = p.s - d;
        p.mesh.scale.setScalar(ahead > 40 ? 1.45 : 1 + 0.45 * Math.max(0, (ahead - 12) / 28));
        p.mesh.userData.beam.material.opacity = ahead < 14 ? Math.max(0, (ahead - 4) / 10) * 0.5 : 0.5;
      }
      for (const z of zips) {
        const u = z.mesh.userData;
        const z0 = -(z.s0 - d);
        z.mesh.position.set(laneX(z.lane), 0, 0);
        u.a.position.z = z0;
        u.b.position.z = -(z.s1 - d);
        u.b.rotation.y = Math.PI; // the end post stands on the other kerb side
        // the cable is drawn from the rider's hands forward: the stretch behind them would pass right under the lens
        const c0 = Math.max(z.s0, d + 0.3);
        u.cable.position.set(0, CABLE_Y, -(c0 - d));
        u.cable.scale.z = Math.max(0.01, z.s1 - c0);
      }
      for (const p of parcels) {
        p.mesh.position.set(laneX(p.lane), p.y + Math.sin(time * 3) * 0.18, -(p.s - d));
        p.mesh.userData.box.rotation.y = time * 1.8;
        p.mesh.scale.setScalar(p.s - d > 40 ? 1.6 : 1 + 0.6 * Math.max(0, (p.s - d - 12) / 28)); // reads from far away
      }
      for (const p of drops) {
        p.mesh.position.set(laneX(p.lane), 0, -(p.s - d));
        p.mesh.userData.panel.material.opacity = 0.6 + 0.3 * Math.sin(time * 5);
      }
      let pn = 0;
      if (path.length) {
        // a trail of chevrons every 3.4 m from the runner up the road, in the lane to be in for the next row
        let qi = 0;
        for (let k = 0; k < PATH_N; k++) {
          const ahead = 4 + k * 3.4;
          while (qi < path.length - 1 && path[qi].s - d < ahead - 1) qi++;
          if (path[qi].s - d < ahead - 1) break;
          m4.makeTranslation(laneX(path[qi].lane), 0, -ahead);
          m4.scale(_s.set(1, 1, 1).multiplyScalar(1 + Math.min(1, ahead / 60)));
          pathMesh.setMatrixAt(pn++, m4);
        }
      }
      pathMesh.count = pn;
      pathMesh.visible = pn > 0;
      if (pn) {
        pathMesh.instanceMatrix.needsUpdate = true;
        pathMat.opacity = 0.55 + 0.35 * Math.abs(Math.sin(time * 6));
      }
      for (const g of gems) {
        g.mesh.position.set(laneX(g.lane), g.y + Math.sin(time * 3 + 1) * 0.15, -(g.s - d));
        g.mesh.rotation.y = time * 2.6;
      }
      for (const l of letters) {
        l.mesh.position.set(laneX(l.lane), l.y + Math.sin(time * 2.5) * 0.12, -(l.s - d));
        l.mesh.rotation.y = Math.sin(time * 2) * 0.5; // wobbles but stays readable
        l.mesh.scale.setScalar(1 + 0.06 * Math.sin(time * 6));
      }
    },
  };
}
