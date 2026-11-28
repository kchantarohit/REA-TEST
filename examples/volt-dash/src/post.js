// High-graphics post stack: render -> bloom (only HDR-boosted neon, lamps, pickups and lit
// windows cross the threshold) -> per-stage colour grade (shadow lift tint, highlight gain,
// saturation, soft vignette) -> sRGB output. Medium and Low render straight to the canvas.
// v5 (High only, folded into the grade pass so it costs no extra pass): a subtle radial
// motion blur at high speed and a chromatic split flash on crashes and near-misses.
import { Color, HalfFloatType, Vector2 } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { TOON } from './toon.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    lift: { value: new Color('#140626') },
    gain: { value: new Color('#fff2ea') },
    sat: { value: 1.1 },
    vig: { value: 0.28 },
    blur: { value: 0 },
    chroma: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec3 lift; uniform vec3 gain; uniform float sat; uniform float vig;
    uniform float blur; uniform float chroma;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - vec2(0.5, 0.42);
      vec4 t = texture2D(tDiffuse, vUv);
      if (blur > 0.001) {
        // radial streak towards the edges only; the centre (the runner) stays sharp
        float k = blur * smoothstep(0.12, 0.6, length(dir));
        t = (t + texture2D(tDiffuse, vUv - dir * k * 0.04) + texture2D(tDiffuse, vUv - dir * k * 0.08) + texture2D(tDiffuse, vUv - dir * k * 0.12)) * 0.25;
      }
      if (chroma > 0.001) {
        vec2 o = dir * chroma * 0.02;
        t.r = texture2D(tDiffuse, vUv + o).r;
        t.b = texture2D(tDiffuse, vUv - o).b;
      }
      vec3 c = t.rgb * gain + lift * 3.0 * (1.0 - clamp(t.rgb * 4.0, 0.0, 1.0));
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(l), c, sat), 0.0);
      c *= 1.0 - vig * smoothstep(0.42, 0.95, length((vUv - 0.5) * vec2(1.0, 1.35)));
      gl_FragColor = vec4(c, t.a);
    }`,
};

/** @param {import('three').WebGLRenderer} renderer */
export function createPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  composer.renderTarget1.texture.type = HalfFloatType;
  composer.renderTarget2.texture.type = HalfFloatType;
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(256, 256), 0.42, 0.32, 1.0);
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  let on = false;
  return {
    get on() {
      return on;
    },
    /** Turn the stack on/off; glows get their HDR boost only while bloom runs. */
    enable(v) {
      on = v;
      TOON.glowBoost.value = v ? 1.9 : 1;
      TOON.emissiveBoost.value = v ? 1.3 : 1;
    },
    setSize(w, h, ratio) {
      composer.setPixelRatio(ratio);
      composer.setSize(w, h);
      bloom.resolution.set(Math.round((w * ratio) / 2), Math.round((h * ratio) / 2));
    },
    /** @param {{lift: Color, gain: Color, sat: number}} g current stage grade from world.js */
    setGrade(g) {
      grade.uniforms.lift.value.copy(g.lift);
      grade.uniforms.gain.value.copy(g.gain);
      grade.uniforms.sat.value = g.sat;
    },
    /** Speed blur (0..1) and chromatic flash (0..1) for this frame. */
    setFx(b, c) {
      grade.uniforms.blur.value = b;
      grade.uniforms.chroma.value = c;
    },
    render() {
      composer.render();
    },
  };
}
