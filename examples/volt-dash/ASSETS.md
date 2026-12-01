# Volt Dash assets and licences (1.0.0)

Everything that ships inside `index.html` / the APK is listed here. The in-app copy is
**Settings > Credits**, which shows the same entries and the full licence texts.

## Third-party assets that ship

| Asset | What | Author | Source | Version / commit | Licence | Licence text shipped |
|---|---|---|---|---|---|---|
| Bricolage Grotesque (latin subset, variable wght/wdth) | Display and UI typeface, `src/fonts/bricolage-grotesque-latin.woff2`, inlined as a data URI | The Bricolage Grotesque Project Authors (Mathieu Triay) | https://github.com/ateliertriay/bricolage | Bundled in v3 (file sha1 `cbb496eae639d213622b78060e797b09e79239c7`). Upstream licence re-verified for v4 at commit `84745e5b96261ae5f8c6c856e262fe78d1d6efdd` (`OFL.txt`). The exact packaging source of the v3 subset was not recorded in v3. | SIL Open Font License 1.1 | `src/fonts/OFL-bricolage-grotesque.txt` (shown in Credits) |
| three.js | 3D engine, plus its addons `GLTFLoader`, `SkeletonUtils`, `RoundedBoxGeometry`, `BufferGeometryUtils`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass` (bundled by esbuild) | three.js authors | https://github.com/mrdoob/three.js (npm `three`) | 0.170.0 (tag `r170`), pinned in `package-lock.json` | MIT | `src/licenses/three-LICENSE.txt` (copied from `node_modules/three/LICENSE`, shown in Credits) |

No other third-party art, audio, fonts or code ships. esbuild is a build tool only and is not bundled.

## Original assets (made for Volt Dash)

| Asset | How it is made |
|---|---|
| The seven couriers (Rio, Mina, Tomas, Esme, Noor, Oskar, and v5's Juno) and Vex, the v5 rival courier | `art/build_models.py`, run in Blender 4.0 headless (`blender -b --factory-startup -P art/build_models.py -- src/models/crew.glb`). Bodies are a Skin modifier over a joint graph + one Subdivision level, weighted with Blender's bone-heat automatic weights; heads, faces, hands, shoes, hair, hats, bags and clothing details are scripted meshes. One 24-bone skeleton per courier (face bones for blinking/shouting, swing bones for hair, bags and scarves). Output: `src/models/crew.glb` (one file, eight skinned meshes, ~4.7-5.2k triangles each, no textures). v5 added two entries to the same script: Juno and Vex reuse the scripted parts in new combinations; nothing was imported. Blender is a tool; its GPL does not apply to the generated files. |
| Courier animation | Procedural, in `src/crew.js`: run, jump, roll, scooter, idle, crash and caught poses blended on the bones, plus spring-driven secondary motion. |
| Clank, the Kick Scooter, obstacles and pickups | Built from three.js geometry in `src/vehicles.js` and `src/entities.js`. |
| City, road, skylines, sky, puddles, particles | Generated at runtime: `src/world.js`, `src/citytex.js` (canvas-painted facades, shopfronts, signs, skylines, asphalt, paving), `src/fx.js`, `src/post.js`. |
| Shop names on facades | Invented for Volt Dash: Lumo Noodles, Pip's Repairs, Okra Bakery, Halo Laundry, Ginkgo Books, Tandem Cycles, Night Owl Deli, Kite Pharmacy. Blade signs use generic words only (RAMEN, HOTEL, OPEN, 24 H, DINER, VOLT). |
| Icons, UI, audio | Hand-authored SVG (`src/icons.js`, v5 adds clank, pass, week, near, sliders and rival in the same pen style) and WebAudio synthesis (`src/audio.js`). The v5 soundtrack (drum kit, bassline, intensity layer, siren line) and the new effects (whoosh, thud, siren, roar, slam, countdown) are generated in code from oscillators and noise; no samples, no third-party music. |
| Clank's crate, the best-distance sign | Canvas-painted at runtime in `src/textures.js` (v5). |
| Set pieces, Clank's attacks, the Route Pass, weekly challenges | Original game design, authored as data in `src/setpieces.js`, `src/attacks.js` and `src/catalog.js`. |
| App icon | `scripts/make-icon.mjs`: Rio's portrait rendered from his v4 model in the built game (debug hook), composited on the dusk-highway background. |
| Google Play listing art (`store/`) | `scripts/store-assets.mjs` (1.0.0): the 512 px icon is `make-icon.mjs --store` (same art, full-bleed square); the feature graphic, phone and tablet screenshots are rendered from the game itself in headless Chromium, with the game's own wordmark. No stock art, no third-party assets. |
| Google Play ad screenshots (`store/ads/`) | `scripts/store-ads.mjs`: fresh renders of the test build (gameplay, menus, transparent courier portraits via the debug hooks) composed into ad layouts in headless Chromium with our wordmark, icons (`src/icons.js`) and the icon's sunset-disc motif, drawn in SVG/CSS. Type: Bricolage Grotesque; Thai text in **Kanit** (Cadson Demak, SIL OFL 1.1, from github.com/google/fonts `ofl/kanit`, kept in `art/fonts/kanit/` with `OFL.txt`). Kanit is store art only and does not ship in the app. No stock art, no third-party assets. |

## Sources evaluated for v4 and not used

| Source | Licence | Why not |
|---|---|---|
| KenneyNL/Starter-Kit-3D-Platformer `models/character.glb` (official Kenney repo; README states models are CC0, code MIT) | CC0 | A rigid-part antenna robot with no skeleton and chibi proportions: not a human courier, and banned by the brief's "no chibi big heads". |
| KhronosGroup glTF sample models (e.g. CesiumMan) | CC-BY 4.0 | Realistic textured sample figure; cannot be dressed into six distinct toon couriers. |
| kenney.nl, quaternius.com, poly.pizza, opengameart.org | various | Blocked from this build environment; not used. |
| Mixamo, re-uploads of unknown provenance, ripped game assets | n/a | Excluded by the brief. |

## Build tools (1.0.0 Play release; used to build, never shipped)

| Tool | Version | Source | Verification |
|---|---|---|---|
| Android 16 framework classes (javac `-cp`) | `org.robolectric:android-all:16-robolectric-13921718-2` (`ro.build.version.sdk=36`) | Maven Central, https://repo1.maven.org/maven2/org/robolectric/android-all/16-robolectric-13921718-2/ (Robolectric's official build of the AOSP framework, Apache 2.0) | SHA-256 `ead18e465e8a4c2b93a59d7d7a68c1830f3cd8f1b6bcdfd96f45d658ba979ce3`, equal to Maven Central's `.sha256`; pinned in build.sh |
| Android 14 framework resource table (aapt2 `-I`) | `org.robolectric:android-all:14-robolectric-10818077` (`sdk=34`) | Maven Central, same group | SHA-256 `6be2218c6a53fe3c57bc22ebdc723edcb7270a8a6f187545708aa5c0ed813977`, equal to Maven Central's `.sha256`; pinned in build.sh |
| aapt2 | 2.19-debian | Ubuntu 24.04 package `aapt` 1:14~beta1-2build3 (AOSP 14 source) | apt archive signature |
| dx (`dalvik-exchange`), zipalign, apksigner | Ubuntu 24.04 `android-sdk-build-tools` | apt | apt archive signature |
| JDK (javac, jarsigner, keytool) | OpenJDK 21.0.13 | Ubuntu 24.04 | apt archive signature |

Why two framework jars: the AOSP 14 aapt2 cannot parse the API 35+ `resources.arsc` encoding, so resources link against the API 34 table; the manifest uses no attribute newer than API 33 (`enableOnBackInvokedCallback`), and `targetSdkVersion 36` is a plain integer. Java compiles against the API 36 classes.

Not available from this build machine (maven.google.com redirects to dl.google.com, which is blocked; GitHub release downloads of google/bundletool are blocked): Google's aapt2 jar, d8/r8, and bundletool. build.sh therefore assembles the bundle in the documented format (developer.android.com/guide/app-bundle/app-bundle-format) and checks it with `scripts/check-aab.mjs`, a port of bundletool's zip/file/mandatory-file validators. With `BUNDLETOOL_JAR=/path/to/bundletool-all-1.18.3.jar` build.sh also runs `bundletool validate`.
