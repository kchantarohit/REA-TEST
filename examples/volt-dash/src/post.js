// High-graphics post stack: render -> bloom (only HDR-boosted neon, lamps, pickups and lit
// windows cross the threshold) -> per-stage colour grade (shadow lift tint, highlight gain,
// saturation, soft vignette) -> sRGB output. Medium and Low render straight to the canvas.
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
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec3 lift; uniform vec3 gain; uniform float sat; uniform float vig;
    varying vec2 vUv;
    void main() {
      vec4 t = texture2D(tDiffuse, vUv);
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
    render() {
      composer.render();
    },
  };
}
