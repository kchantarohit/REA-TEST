// v4 particles: two pooled point systems (soft toon puffs with normal blending, bright
// sparks with additive blending). Ring-buffer allocation and preallocated typed arrays: no
// per-frame allocations. Emitters: running dust, landing puff, Clank's brush sparks, pickup
// bursts, rain splashes and steam vents. Low graphics scales every emitter down.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, Points, ShaderMaterial } from 'three';

const N = 420;
const _c = new Color();

function system(additive) {
  const geo = new BufferGeometry();
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const size = new Float32Array(N);
  const alpha = new Float32Array(N);
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new BufferAttribute(col, 3));
  geo.setAttribute('aSize', new BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new BufferAttribute(alpha, 1));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? AdditiveBlending : NormalBlending,
    uniforms: { scale: { value: 400 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
      uniform float scale;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vColor = aColor;
        vAlpha = aAlpha * smoothstep(1.2, 3.2, -mv.z); // fade out before reaching the lens
        gl_PointSize = aAlpha > 0.0 ? min(56.0, aSize * scale / max(0.5, -mv.z)) : 0.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor; varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        ${additive
          ? 'float a = smoothstep(0.5, 0.0, d); a *= a;'
          : 'float a = 1.0 - smoothstep(0.4, 0.47, d); vec3 c = mix(vColor, vColor * 1.18, step(d, 0.24));'}
        gl_FragColor = vec4(${additive ? 'vColor' : 'c'}, a * vAlpha);
        #include <colorspace_fragment>
      }`,
  });
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 2;
  const st = {
    pts, geo, pos, col, size, alpha, mat,
    vel: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N), s0: new Float32Array(N), s1: new Float32Array(N),
    grav: new Float32Array(N), drag: new Float32Array(N), anchor: new Uint8Array(N), a0: new Float32Array(N), next: 0,
  };
  return st;
}

export function createFx(scene) {
  const soft = system(false);
  const glow = system(true);
  scene.add(soft.pts, glow.pts);
  let rate = 1;
  let dustAcc = 0;
  let sparkAcc = 0;
  let rainAcc = 0;
  let steamAcc = 0;

  /** @param {ReturnType<typeof system>} S */
  function spawn(S, x, y, z, vx, vy, vz, life, s0, s1, color, { grav = 0, drag = 0, anchor = 1, alpha = 1 } = {}) {
    const i = S.next;
    S.next = (S.next + 1) % N;
    S.pos[i * 3] = x;
    S.pos[i * 3 + 1] = y;
    S.pos[i * 3 + 2] = z;
    S.vel[i * 3] = vx;
    S.vel[i * 3 + 1] = vy;
    S.vel[i * 3 + 2] = vz;
    S.life[i] = life;
    S.max[i] = life;
    S.s0[i] = s0;
    S.s1[i] = s1;
    _c.set(color);
    S.col[i * 3] = _c.r;
    S.col[i * 3 + 1] = _c.g;
    S.col[i * 3 + 2] = _c.b;
    S.grav[i] = grav;
    S.drag[i] = drag;
    S.anchor[i] = anchor;
    S.a0[i] = alpha;
  }
  const r = (a, b) => a + Math.random() * (b - a);

  /** @param {ReturnType<typeof system>} S */
  function step(S, dt, worldV) {
    for (let i = 0; i < N; i++) {
      if (S.life[i] <= 0) {
        S.alpha[i] = 0;
        continue;
      }
      S.life[i] -= dt;
      const j = i * 3;
      const k = 1 - Math.min(1, S.drag[i] * dt);
      S.vel[j] *= k;
      S.vel[j + 1] = S.vel[j + 1] * k - S.grav[i] * dt;
      S.vel[j + 2] *= k;
      S.pos[j] += S.vel[j] * dt;
      S.pos[j + 1] += S.vel[j + 1] * dt;
      S.pos[j + 2] += (S.vel[j + 2] + (S.anchor[i] ? worldV : 0)) * dt;
      const t = 1 - Math.max(0, S.life[i]) / S.max[i];
      S.size[i] = S.s0[i] + (S.s1[i] - S.s0[i]) * t;
      S.alpha[i] = S.a0[i] * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85);
    }
    S.geo.attributes.position.needsUpdate = true;
    S.geo.attributes.aColor.needsUpdate = true;
    S.geo.attributes.aSize.needsUpdate = true;
    S.geo.attributes.aAlpha.needsUpdate = true;
  }

  return {
    /** Particle size scale for the current viewport (pixels per world unit at 1 m). */
    setScale(px) {
      soft.mat.uniforms.scale.value = px;
      glow.mat.uniforms.scale.value = px;
    },
    setQuality(tierFx) {
      rate = tierFx;
    },
    /** Kicked-up dust behind the runner's feet. */
    dust(dt, x, y, speed, color) {
      dustAcc += dt * speed * 0.55 * rate;
      while (dustAcc > 1) {
        dustAcc -= 1;
        spawn(soft, x + r(-0.25, 0.25), y + 0.05, r(0.1, 0.4), r(-0.4, 0.4), r(0.3, 0.9), r(0.5, 1.5), r(0.35, 0.6), 0.12, 0.42, color, { drag: 2, alpha: 0.55 });
      }
    },
    /** A ring of puffs on landing (k 0..1 = how hard). */
    land(x, y, k, color) {
      const n = Math.round((6 + 10 * k) * Math.max(0.35, rate));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        spawn(soft, x + Math.cos(a) * 0.3, y + 0.06, Math.sin(a) * 0.3, Math.cos(a) * (1.6 + 2 * k), r(0.2, 0.8), Math.sin(a) * (1.6 + 2 * k), r(0.35, 0.55), 0.18, 0.5, color, { drag: 4, alpha: 0.7 });
      }
    },
    /** Bright burst where something was grabbed. */
    burst(x, y, z, color, n = 8) {
      const m = Math.max(2, Math.round(n * Math.max(0.4, rate)));
      for (let i = 0; i < m; i++) {
        const a = (i / m) * Math.PI * 2 + r(0, 0.4);
        spawn(glow, x, y, z, Math.cos(a) * r(2, 3.5), Math.sin(a) * r(2, 3.5) + 1, r(-1, 1), r(0.25, 0.4), 0.22, 0.05, color, { drag: 3, anchor: 0, alpha: 1 }); // stays with the runner
      }
    },
    /** Sparks flying off Clank's spinning gutter brushes (positions in world space). */
    brushSparks(dt, p0, p1, rage) {
      sparkAcc += dt * (18 + rage * 50) * rate;
      while (sparkAcc > 1) {
        sparkAcc -= 1;
        const p = Math.random() < 0.5 ? p0 : p1;
        const out = p.x < (p0.x + p1.x) / 2 ? -1 : 1;
        spawn(glow, p.x, p.y + 0.05, p.z, out * r(1, 4), r(1.5, 4), r(-2, 1), r(0.25, 0.5), 0.13, 0.04, Math.random() < 0.5 ? '#ffd27a' : '#ff8a3c', { grav: 12, drag: 0.5, alpha: 1 });
      }
    },
    /** Rain hitting the road around the camera. */
    rain(dt, camX) {
      if (rate < 0.5) return;
      rainAcc += dt * 40 * rate;
      while (rainAcc > 1) {
        rainAcc -= 1;
        const x = camX + r(-5, 5);
        const z = r(-26, 3);
        for (let k = 0; k < 3; k++) spawn(soft, x, 0.04, z, r(-0.6, 0.6), r(0.8, 1.6), r(-0.6, 0.6), 0.22, 0.05, 0.1, '#cfd8ff', { grav: 9, alpha: 0.75 });
      }
    },
    /** Steam rising from street vents ahead. @param {Array<[number, number]>} vents [s, x] @param {number} d */
    steam(dt, vents, d) {
      if (rate < 0.5) return;
      steamAcc += dt * 9 * rate;
      while (steamAcc > 1) {
        steamAcc -= 1;
        for (const [s, x] of vents) {
          const z = -(s - d);
          if (z > 4 || z < -45) continue;
          spawn(soft, x + r(-0.3, 0.3), 0.2, z + r(-0.2, 0.2), r(-0.15, 0.15), r(1.2, 2.2), r(-0.1, 0.1), r(1.0, 1.6), 0.3, 1.3, '#e8e0f2', { drag: 0.8, alpha: 0.4 });
        }
      }
    },
    update(dt, worldV) {
      step(soft, dt, worldV);
      step(glow, dt, worldV);
    },
    clear() {
      soft.life.fill(0);
      glow.life.fill(0);
    },
  };
}
