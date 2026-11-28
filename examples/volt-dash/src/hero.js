// The hero rig: positions, leans, squashes, flips and rolls whichever courier model
// is selected (v4 skinned models from crew.js; the v3 primitive rig in characters.js is the
// fallback if the WebView cannot decode the .glb), and carries the Kick Scooter when one is ridden. Faces -z while running (the chase camera sees its back);
// faces the camera on menus. The collision box is the same for every character.
import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Shape,
  TorusGeometry,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SphereGeometry,
} from 'three';
import { LANE_TIME, LANE_W } from './track.js';
import { buildModel as buildPrimitive } from './characters.js';
import { buildCrewModel, crewLoaded } from './crew.js';
import { buildScooter } from './vehicles.js';
import { blobTexture, parcelTexture } from './textures.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { addInk, glow, toonMaterial } from './toon.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => t * t * (3 - 2 * t);
/** A courier model: the skinned v4 mesh when it loaded, else the v3 primitive rig. */
export function buildModel(id) {
  if (crewLoaded()) {
    try {
      return buildCrewModel(id);
    } catch (err) {
      console.warn('crew model failed, using the primitive rig', err);
    }
  }
  return buildPrimitive(id);
}

/**
 * @typedef {{time: number, running: boolean, speed: number, x: number, y: number, floor: number,
 *   grounded: boolean, vy: number, rolling: boolean, laneVel: number, facing: number,
 *   spring: boolean, shield: boolean, hyper: boolean, invuln: number, spinY?: number, ride?: boolean,
 *   parcel?: boolean, kite?: ''|'held'|'glide', zip?: boolean, drone?: boolean, droneX?: number, aura?: string}} HeroFrame
 *   v6: parcel on the back (delivery), kite on the back or open overhead, zip pulley, the drone
 *   companion (it flies at droneX), and an ability aura colour ('' = none).
 */

export function createHero(scene) {
  // root (position, facing) > tilt (lean, stumble, crash) > squash (scale) > spin (flip/roll) > model
  const root = new Group();
  const tilt = new Group();
  const squash = new Group();
  const spin = new Group();
  root.add(tilt);
  tilt.add(squash);
  squash.add(spin);

  const shieldMat = new MeshBasicMaterial({ color: '#4dc3ff', transparent: true, opacity: 0.25, blending: AdditiveBlending, depthWrite: false });
  const shield = new Mesh(new SphereGeometry(0.98, 24, 16), shieldMat);
  shield.position.y = 0.8;
  root.add(shield);
  const trailMat = new MeshBasicMaterial({ color: '#b36bff', transparent: true, opacity: 0.4, blending: AdditiveBlending, depthWrite: false });
  const trail = new Mesh(new ConeGeometry(0.5, 2.6, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, 1.5), trailMat);
  const auraMat = new MeshBasicMaterial({ color: '#c9a2ff', transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false });
  const aura = new Mesh(new SphereGeometry(0.85, 20, 14), auraMat);
  trail.add(aura);
  aura.position.z = 0;
  trail.position.y = 0.8;
  root.add(trail);
  const shadow = new Mesh(
    new PlaneGeometry(1.4, 1.4),
    new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(root, shadow);

  /** @type {Record<string, import('./characters.js').Model>} */
  const cache = {};
  let model = null;
  let modelId = '';
  /** @param {string} id @param {object} [outfit] colours of the worn outfit */
  function setModel(id, outfit) {
    if (id !== modelId) {
      if (model) spin.remove(model.group);
      model = cache[id] || (cache[id] = buildModel(id));
      modelId = id;
      spin.add(model.group);
    }
    if (outfit) model.setOutfit(outfit);
  }
  /** Re-create cached models (after the crew .glb finished loading). */
  function rebuild() {
    for (const k of Object.keys(cache)) delete cache[k];
    const id = modelId;
    modelId = '';
    setModel(id);
  }
  setModel('rio');

  // Kick Scooter: rides inside the spin group so jump flips become scooter tricks.
  const scooter = buildScooter();
  scooter.group.position.y = -0.8;
  scooter.group.visible = false;
  spin.add(scooter.group);
  const wreck = { t: 1, vx: 0 }; // a broken scooter tumbling away

  // ---------- v6 gear ----------
  const gear = new Group();
  tilt.add(gear);
  const parcel = new Mesh(new RoundedBoxGeometry(0.46, 0.36, 0.32, 2, 0.04), toonMaterial({ map: parcelTexture('#ffc46b'), emissive: '#5a3008', emissiveIntensity: 0.4 }));
  parcel.position.set(0, 1.3, 0.3);
  addInk(parcel);
  const ks = new Shape();
  ks.moveTo(0, 0.7);
  ks.lineTo(0.5, 0.05);
  ks.lineTo(0, -0.6);
  ks.lineTo(-0.5, 0.05);
  ks.closePath();
  const kiteMat = toonMaterial({ color: '#7dffcf', emissive: '#1f7a5c', emissiveIntensity: 0.5 });
  const kite = new Mesh(new ExtrudeGeometry(ks, { depth: 0.05, bevelEnabled: false }), kiteMat);
  kite.add(new Mesh(new BoxGeometry(0.06, 1.25, 0.03).translate(0, 0.05, 0.05), toonMaterial({ color: '#26122f' })));
  addInk(kite);
  const pulley = new Mesh(mergeBox(), glow('#3ee6f0'));
  gear.add(parcel, kite, pulley);
  function mergeBox() {
    // a pulley wheel plus the strap down to the hands
    const g = new TorusGeometry(0.16, 0.05, 6, 14);
    return g;
  }
  const strap = new Mesh(new CylinderGeometry(0.025, 0.025, 0.5, 5).translate(0, -0.25, 0), toonMaterial({ color: '#26122f' }));
  pulley.add(strap);
  // the Buddy Drone flies beside the courier, over the other lanes
  const drone = new Group();
  const dMat = toonMaterial({ color: '#c8ff4a', emissive: '#4a6a00', emissiveIntensity: 0.5 });
  const dBody = new Mesh(new CylinderGeometry(0.22, 0.28, 0.14, 12), dMat);
  addInk(dBody);
  drone.add(dBody);
  const rotors = [];
  for (const [x, z] of [[-0.34, -0.34], [0.34, -0.34], [-0.34, 0.34], [0.34, 0.34]]) {
    const r = new Mesh(new TorusGeometry(0.14, 0.03, 5, 12).rotateX(Math.PI / 2), dMat);
    r.position.set(x, 0.06, z);
    drone.add(r);
    rotors.push(r);
  }
  const eye = new Mesh(new SphereGeometry(0.07, 8, 6), glow('#ffffff'));
  eye.position.set(0, -0.02, -0.26);
  drone.add(eye);
  drone.visible = false;
  scene.add(drone);
  const droneP = { x: 0 };
  const _aura = new Color();

  const st = { flipT: 1, landK: 0, jumpK: 0, stumbleK: 0, rollK: 0, lean: 0, yaw: 0, bob: 0, crashK: 0, crashed: false, caught: false, facing: Math.PI, blink: 2, popK: 0, tumbleT: 1 };
  const ctx = { lean: 0, crashed: false, eyesOpen: true, time: 0, running: false, speed: 0, vy: 0, grounded: true, rolling: false, ride: false, caught: false, laneVel: 0 };

  return {
    setModel,
    rebuild,
    get model() {
      return model;
    },
    get modelId() {
      return modelId;
    },
    /** Little hop + squash used when a new character is shown. */
    pop() {
      st.popK = 1;
    },
    reset() {
      Object.assign(st, { flipT: 1, landK: 0, stumbleK: 0, rollK: 0, crashK: 0, crashed: false, caught: false, tumbleT: 1 });
      spin.rotation.x = 0;
      root.visible = true;
      scooter.group.visible = false;
      wreck.t = 1;
    },
    /** Show or hide the scooter under the courier's feet. */
    ride(on) {
      if (on) wreck.t = 1;
      scooter.group.visible = on;
      scooter.group.position.set(0, -0.8, 0);
      scooter.group.rotation.set(0, 0, 0);
    },
    /** The scooter took the hit: it tumbles off to the side. */
    scooterBreak() {
      wreck.t = 0;
      wreck.vx = Math.random() < 0.5 ? -1 : 1;
    },
    /** Clank grabbed the courier. */
    caught() {
      st.crashed = true;
      st.caught = true;
    },
    /** @param {boolean} [flip] spring-boot and scooter jumps flip; plain jumps show the jump pose */
    jump(flip = false) {
      st.jumpK = 1;
      if (flip) st.flipT = 0;
    },
    land(k) {
      st.landK = Math.max(st.landK, k);
    },
    /** v5: the slide starts squashed at once (no ease-in), so it reads as instant. */
    rollNow() {
      st.rollK = 1;
      st.flipT = 1;
    },
    /** @param {{deck: string, trim: string, grip: string}} skin */
    setSkin(skin) {
      scooter.setSkin?.(skin);
    },
    stumble() {
      st.stumbleK = 1;
    },
    crash() {
      st.crashed = true;
      st.tumbleT = 0; // v5: a forward tumble before they lie still
    },
    revive() {
      st.crashed = false;
      st.caught = false;
      st.crashK = 0;
    },
    /** @param {number} dt @param {HeroFrame} s */
    update(dt, s) {
      const k = (rate) => 1 - Math.exp(-rate * dt);
      if (st.crashed) st.crashK = Math.min(1, st.crashK + dt * 3);
      st.facing += (s.facing - st.facing) * k(7);
      const lv = clamp(s.laneVel / (LANE_W / LANE_TIME), -1, 1);
      st.lean += (-lv * 0.5 - st.lean) * k(16);
      st.yaw += (-lv * 0.35 - st.yaw) * k(16);
      if (st.tumbleT < 1) st.tumbleT = Math.min(1, st.tumbleT + dt / 0.75);
      const tum = st.tumbleT < 1 ? Math.sin(st.tumbleT * Math.PI) * (1 - st.tumbleT) * 1.1 : 0;
      root.position.set(s.x, s.y + (st.caught ? smooth(st.crashK) * 0.9 : tum), smooth(st.crashK) * (st.caught ? 0.2 : 0.6) - (st.crashed && !st.caught ? (1 - (1 - st.tumbleT) ** 2) * 1.6 : 0));
      root.rotation.y = st.facing + st.yaw + (s.spinY || 0);

      st.stumbleK = Math.max(0, st.stumbleK - dt * 1.6);
      tilt.rotation.z = st.lean;
      // A crash pitches the courier forward; Clank's grab yanks them backwards off their feet.
      const fall = smooth(st.crashK) * (st.caught ? -0.9 : 1.35);
      tilt.rotation.x = fall + Math.sin(st.stumbleK * 26) * 0.28 * st.stumbleK + (s.hyper ? -0.25 : 0);

      st.rollK += ((s.rolling ? 1 : 0) - st.rollK) * k(20);
      st.landK = Math.max(0, st.landK - dt * 5);
      st.jumpK = Math.max(0, st.jumpK - dt * 4);
      st.popK = Math.max(0, st.popK - dt * 2.2);
      const pop = Math.sin(st.popK * Math.PI);
      const stretch = Math.sin(Math.min(1, st.jumpK * 1.4) * Math.PI) * 0.16; // take-off stretch, then settle
      const sy = (1 - model.rollSquash * st.rollK) * (1 - 0.25 * st.landK) * (1 + 0.12 * pop) * (1 + stretch);
      const sxz = (1 + 0.16 * st.rollK) * (1 + 0.14 * st.landK) * (1 - 0.06 * pop) * (1 - stretch * 0.45);
      squash.scale.set(sxz, sy, sxz);
      st.bob += dt * (s.running ? 16 : 3);
      const bobY = s.running ? (s.grounded ? Math.abs(Math.sin(st.bob)) * 0.07 : 0) : 0.05 + Math.sin(st.bob) * 0.05;
      squash.position.y = 0.8 * sy + bobY + pop * 0.35;

      if (s.rolling) st.flipT = 1;
      if (st.crashed && !st.caught && st.tumbleT < 1) {
        spin.rotation.x = -TAU * 1.15 * (1 - (1 - st.tumbleT) ** 3); // head over heels, forward
      } else if (st.flipT < 1) {
        st.flipT = Math.min(1, st.flipT + dt / 0.55);
        spin.rotation.x = -TAU * smooth(st.flipT);
      } else if (s.rolling) {
        spin.rotation.x -= dt * 15;
      } else {
        let a = spin.rotation.x % TAU;
        if (a > Math.PI) a -= TAU;
        if (a < -Math.PI) a += TAU;
        spin.rotation.x = a * (1 - k(14));
      }

      st.blink -= dt;
      if (st.blink < -0.12) st.blink = 2 + Math.random() * 3;
      Object.assign(ctx, {
        lean: st.lean, crashed: st.crashed, eyesOpen: st.crashed || st.blink > 0, time: s.time,
        running: s.running, speed: s.speed, vy: s.vy, grounded: s.grounded, rolling: s.rolling, ride: !!s.ride && scooter.group.visible,
        caught: st.caught, laneVel: s.laneVel,
      });
      model.update(dt, ctx);
      if (scooter.group.visible) {
        if (wreck.t < 1) {
          wreck.t = Math.min(1, wreck.t + dt / 0.9);
          const t = wreck.t;
          scooter.group.position.set(wreck.vx * t * 2.2, -0.8 + Math.sin(t * Math.PI) * 1.2, t * 2.5);
          scooter.group.rotation.set(t * 9, t * 4 * wreck.vx, t * 6);
          if (t >= 1) scooter.group.visible = false;
        } else scooter.update(dt, s.speed);
      }

      shield.visible = s.shield;
      shield.scale.setScalar(1 + Math.sin(s.time * 6) * 0.03);
      shieldMat.opacity = 0.2 + 0.08 * Math.sin(s.time * 9);
      trail.visible = s.hyper || !!s.aura;
      trailMat.color.copy(_aura.set(s.aura || '#b36bff'));
      auraMat.color.copy(_aura);
      trailMat.opacity = (s.aura && !s.hyper ? 0.14 : 0.25) + (s.aura && !s.hyper ? 0.05 : 0.1) * Math.sin(s.time * 30);
      auraMat.opacity = s.aura && !s.hyper ? 0.07 : 0.16; // an ability tints the courier, never hides them
      // v6 gear
      parcel.visible = !!s.parcel;
      kite.visible = !!s.kite;
      if (s.kite === 'glide') {
        kite.position.set(0, 2.55, 0.25);
        kite.rotation.set(-1.05, 0, Math.sin(s.time * 3) * 0.08); // a canopy over the head: reads as a kite, never hides the road
        kite.scale.setScalar(1.15);
      } else {
        kite.position.set(0, 1.35, 0.42);
        kite.rotation.set(0.25, 0, 0);
        kite.scale.setScalar(0.8);
      }
      pulley.visible = !!s.zip;
      pulley.position.set(0, 1.85, 0);
      drone.visible = !!s.drone;
      if (s.drone) {
        droneP.x += ((s.droneX ?? s.x) - droneP.x) * k(5);
        drone.position.set(droneP.x, 1.7 + Math.max(0, s.floor) + Math.sin(s.time * 5) * 0.12, -1.2);
        drone.rotation.z = (s.x - droneP.x) * 0.08;
        for (const r of rotors) r.rotation.y += dt * 40;
      } else droneP.x = s.x;
      aura.scale.setScalar(1 + 0.08 * Math.sin(s.time * 20));
      root.visible = !(s.invuln > 0 && !s.hyper && Math.floor(s.time * 14) % 2 === 0);

      const above = Math.max(0, s.y - Math.max(0, s.floor));
      const sc = 1 / (1 + above * 0.4);
      shadow.visible = s.floor >= 0;
      shadow.position.set(s.x, Math.max(0, s.floor) + 0.03, root.position.z);
      shadow.scale.setScalar(sc * (1 + 0.15 * st.rollK));
      shadow.material.opacity = 0.75 * sc;
    },
  };
}
