// Shared cel-shading kit for v4: a 3-tone toon ramp, a stage-tinted rim light and
// inverted-hull ink outlines. Every toon material shares one uniform block, so world.js
// retints the rim per stage and main.js turns outlines off on Low with one call.
import {
  BackSide, Color, DataTexture, InstancedMesh, Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter, RedFormat,
} from 'three';

/** Uniforms shared by every toon material (rim light) and outline material (ink, width). */
export const TOON = {
  rimColor: { value: new Color('#ffb48a') },
  rimStrength: { value: 0.55 },
  ink: { value: new Color('#1b0e26') },
  /** Outline width per unit of view depth (~1.5 css px at the default FOV). */
  inkWidth: { value: 0.0026 },
  /** HDR boost for neon/glow materials and emissive maps; >1 only when bloom runs (High). */
  glowBoost: { value: 1 },
  emissiveBoost: { value: 1 },
};

let ramp = null;
/** 3-tone light ramp: shadow, mid, lit. Nearest filtering keeps the steps crisp. */
export function toonRamp() {
  if (!ramp) {
    ramp = new DataTexture(new Uint8Array([92, 178, 255]), 3, 1, RedFormat);
    ramp.minFilter = ramp.magFilter = NearestFilter;
    ramp.generateMipmaps = false;
    ramp.needsUpdate = true;
  }
  return ramp;
}

/**
 * MeshToonMaterial with the shared ramp and a hard-stepped rim light.
 * `hook(shader)` patches the shader further; give it a unique `key` (program cache).
 * @param {import('three').MeshToonMaterialParameters & {rim?: number, paletteRimMask?: boolean, hook?: (s: any) => void, key?: string}} params
 */
export function toonMaterial(params = {}) {
  const { rim = 1, paletteRimMask = false, hook = null, key = '', ...rest } = params;
  const m = new MeshToonMaterial({ gradientMap: toonRamp(), ...rest });
  m.onBeforeCompile = (sh) => {
    if (rim > 0) {
      sh.uniforms.rimColor = TOON.rimColor;
      sh.uniforms.rimStrength = TOON.rimStrength;
      sh.uniforms.rimScale = { value: rim };
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'uniform vec3 rimColor; uniform float rimStrength; uniform float rimScale;\nvoid main() {')
        .replace(
          '#include <opaque_fragment>',
          `{ float rimF = 1.0 - saturate(dot(normalize(normal), normalize(vViewPosition)));
             float rimM = 1.0;
             ${paletteRimMask ? 'float slot = floor(vMapUv.x * 16.0); rimM = (slot > 8.5 && slot < 12.5) || slot > 14.5 ? 0.0 : 1.0;' : ''}
             outgoingLight += rimColor * rimStrength * rimScale * rimM * smoothstep(0.62, 0.8, rimF) * (0.35 + 0.65 * saturate(normal.y + 0.6)); }
           #include <opaque_fragment>`,
        );
    }
    sh.uniforms.emissiveBoost = TOON.emissiveBoost;
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform float emissiveBoost;\nvoid main() {')
      .replace('#include <lights_fragment_begin>', 'totalEmissiveRadiance *= emissiveBoost;\n#include <lights_fragment_begin>');
    if (hook) hook(sh);
  };
  m.customProgramCacheKey = () => `toon${rim > 0}${paletteRimMask}${key}`;
  return m;
}

/**
 * Ink outline material for an inverted hull. Vertices push out along their normal by a
 * width that grows with view depth, so lines stay ~constant on screen. An optional
 * per-vertex `aInk` attribute (0..1) thins lines on small features like eyes.
 * @param {{perVertex?: boolean}} [o]
 */
export function inkMaterial(o = {}) {
  const m = new MeshBasicMaterial({ color: TOON.ink.value, side: BackSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.inkWidth = TOON.inkWidth;
    sh.uniforms.inkColor = TOON.ink;
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', `uniform float inkWidth;${o.perVertex ? '\nattribute float aInk;' : ''}\nvoid main() {`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         { float inkDepth = clamp(-(modelViewMatrix * vec4(position, 1.0)).z, 1.0, 60.0);
           transformed += normalize(normal) * inkWidth * inkDepth${o.perVertex ? ' * aInk' : ''}; }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec3 inkColor;\nvoid main() {')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( inkColor, opacity );');
  };
  m.customProgramCacheKey = () => `ink${o.perVertex ? 'v' : ''}`;
  return m;
}

/** All outline meshes, so quality tiers can hide them in one go. */
export const outlines = new Set();
let outlinesOn = true;
export function setOutlines(on) {
  outlinesOn = on;
  for (const m of outlines) m.visible = on;
}
/** Track an ink hull made elsewhere (skinned crew hulls, Clank) and match the current tier. */
export function registerInk(hull) {
  hull.visible = outlinesOn;
  outlines.add(hull);
  return hull;
}

/**
 * Give a mesh an ink hull (shares its geometry unless a smooth-normal copy is passed).
 * @param {import('three').Mesh} mesh
 * @param {MeshBasicMaterial} [mat]
 * @param {import('three').BufferGeometry} [geometry]
 */
let sharedInk = null;
export function addInk(mesh, mat, geometry) {
  const m = mat || (sharedInk ||= inkMaterial());
  const geo = geometry || mesh.geometry;
  let hull;
  if (mesh.isInstancedMesh) {
    hull = new InstancedMesh(geo, m, mesh.instanceMatrix.count);
    hull.instanceMatrix = mesh.instanceMatrix; // shared: one write moves both
    hull.count = mesh.count;
    hull.frustumCulled = false;
  } else hull = new Mesh(geo, m);
  hull.visible = outlinesOn;
  hull.renderOrder = mesh.renderOrder;
  mesh.add(hull);
  outlines.add(hull);
  return hull;
}

/** Neon / lamp material: unlit, and pushed above 1.0 (HDR) when bloom runs so only glows bloom. */
export function glow(color, extra = {}) {
  const m = new MeshBasicMaterial({ color, ...extra });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.glowBoost = TOON.glowBoost;
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform float glowBoost;\nvoid main() {')
      .replace('#include <opaque_fragment>', 'outgoingLight *= glowBoost;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'glow';
  return m;
}
export { BackSide };
