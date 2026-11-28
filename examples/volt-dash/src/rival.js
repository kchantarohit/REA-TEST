// v5 Rival Dash: Vex, an original rival courier, races you in the next lane. His lead (in
// metres) drifts up over time and drops with every Spark you chain; get past him to win
// Gems. The race rules are pure (raceStep) so the self-check can test them; the model reuses
// the crew rig (his own body in crew.glb) and only renders during the race.
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { RIVAL } from './catalog.js';
import { blobTexture } from './textures.js';

export const RACE = {
  START_LEAD: 7, // metres ahead when the race starts
  PULL: 1.15, // metres per second he gains on you
  PER_SPARK: 0.34, // metres you gain per Spark
  STREAK_BONUS: 1.5, // ... times this once the chain is 6+ long
  WIN: -1.5, // you are this far ahead: you win
};

/** One step of the race. lead > 0: he is ahead. Returns the new lead. */
export const raceStep = (lead, dt, sparks, streak) =>
  lead + RACE.PULL * dt - sparks * RACE.PER_SPARK * (streak >= 6 ? RACE.STREAK_BONUS : 1);

/** @param {import('three').Scene} scene @param {(id: string) => any} buildModel */
export function createRival(scene, buildModel) {
  const root = new Group();
  root.visible = false;
  scene.add(root);
  const shadow = new Mesh(new PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }));
  shadow.position.y = -0.77;
  root.add(shadow);
  let model = null;
  const st = { hopT: 1, lean: 0 };
  const ctx = { lean: 0, crashed: false, eyesOpen: true, time: 0, running: true, speed: 0, vy: 0, grounded: true, rolling: false, ride: false, caught: false, laneVel: 0 };
  return {
    get visible() {
      return root.visible;
    },
    show(on) {
      if (on && !model) {
        model = buildModel(RIVAL.id);
        model.setOutfit(RIVAL.outfits[0]);
        root.add(model.group);
      }
      root.visible = on;
    },
    /** Jump over the courier when they barge into his lane. */
    hop() {
      if (st.hopT >= 1) st.hopT = 0;
    },
    /** @param {number} dt @param {{x: number, z: number, speed: number, time: number}} f */
    update(dt, f) {
      if (!root.visible || !model) return;
      st.hopT = Math.min(1, st.hopT + dt / 0.6);
      const air = st.hopT < 1 ? Math.sin(st.hopT * Math.PI) : 0;
      root.position.set(f.x, 0.8 + air * 1.6, f.z);
      shadow.position.y = -0.77 - air * 1.6;
      ctx.time = f.time;
      ctx.speed = f.speed;
      ctx.grounded = air === 0;
      ctx.vy = st.hopT < 0.5 ? 6 : -6;
      model.update(dt, ctx);
    },
  };
}
