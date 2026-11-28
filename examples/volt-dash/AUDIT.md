# Volt Dash UI audit (impeccable `/audit` + critique pass)

Target: the v2.0 menus, HUD and overlays (`src/index.html`, `src/ui.js`, `src/icons.js`), judged from `out/screens-v2/*.png` (390x844, 360x780, 412x915) and the detector.

How it ran: `impeccable context` loaded fine (no PRODUCT.md or DESIGN.md existed, so PRODUCT.md was written from the brief and marked as inferred). `impeccable detect --json` ran over the three UI files. The concept roll ran degraded (its roll service is unreachable from this sandbox), and the coordinator pinned the direction anyway: keep Volt Dash's dusk-city identity and stage themes, and evolve them. This was a subagent run with no question tool, so no decision page was served; that substitution is noted here.

## Audit health score (v2)

| # | Dimension | Score | Key finding |
|---|-----------|-------|-------------|
| 1 | Accessibility | 2 | The global `prefers-reduced-motion` kill sets every animation to 0.01ms and drops the feedback (coin fly, pop-ins); `--dim` (#8b7fbd) labels on the #120a33 nav are about 4.3:1 at 11px |
| 2 | Performance | 3 | Sound overall. All 5 prop styles are built per chunk (25 groups), and snow, sparks and stars update on the CPU every frame even on Low (Low only trims their counts) |
| 3 | Theming | 2 | Tokens exist, but ui.js and main.js hard-code about 25 hex values (ITEM_COLORS, toast colours, a `#ff4a5e` error red repeated 4 times) |
| 4 | Responsive | 3 | Targets are 44px or more, but at 360x780 the logo collides with the Daily button and the NEON COURIER RUN line runs into the scene; toasts cover page titles |
| 5 | Implementation integrity | 1 | Interchangeable with any neon mobile-game template: gradient text, glossy candy buttons, glow halos, robot cast |
| **Total** | | **11/20** | **Acceptable (significant work needed)** |

**Implementation integrity verdict: FAIL.** Nothing on screen belongs only to this game. The detector found 11 issues: gradient text on the logo; 5 glow halos (zero-offset `#45f3ff` text-shadows on the score and results, `#ffbe32` / `#ff961e` glows on PLAY and gold buttons); a radial-gradient halo on tiles; a 7px inset "side-tab" stripe on PLAY; and 4 bounce easings. Hard zero-blur offset shadows (`0 4px 0 #a8480a`) are a costume the world never chose. Every character is a robot or a sprite, so the menus have no people in them.

## Findings by severity

### P1 (major)
1. **Generic neon template identity.** Location: `index.html` `.logo` (gradient text + drop-shadow glow), `.btn.gold` and `.play-btn` (glossy gradient, glow), `.hud-score b` (cyan halo). Impact: it reads as an AI starter kit, not a studio game. Fix: solid-ink wordmark, sticker and label material, offset soft shadows. Command: `/impeccable bolder`, then `/impeccable colorize`.
2. **System font as the display voice.** Location: `--font: system-ui...` for every heading, the logo and the HUD score. Impact: no character; Roboto on Android. Fix: bundle an OFL display face locally (Bricolage Grotesque, wdth/wght variable) and use its condensed heavy cuts for display. Command: `/impeccable typeset`.
3. **Toasts cover the page title and top content.** Location: `.toasts { top: calc(var(--pad-t) + 64px) }`. Evidence: `04-characters.png` and `05-missions.png` show "Char..." and "Miss..." cut off by two stacked toasts. Fix: anchor toasts to the bottom above the nav, cap them at 2, and make them shorter. Command: `/impeccable layout`.
4. **The cast contradicts the product.** Six robots and sprites (`characters.js`), robot avatar glyph `ICONS.chars`, "Courier Bot", "Pocket Cube Bot". Fix: a human courier crew with names, bios and perks. Command: `/impeccable delight`.
5. **Reduced motion destroys feedback.** `@media (prefers-reduced-motion) { *{animation-duration:.01ms!important} }` freezes the sheet slide, the revive ring countdown (which then reads as empty), the coin fly and the pop-ins. Fix: stop only the looping and decorative motion (breathe, pulse, nudge) and keep short fades and state changes. Command: `/impeccable animate`.

### P2 (minor)
6. **Small-phone collisions.** At 360x780 the logo overlaps the Daily button column and the subtitle sits on busy buildings (`15-home-360x780.png`). Fix: a dedicated home layout with the logo in its own band. Command: `/impeccable adapt`.
7. **Unicode and text standing in for icons.** `.day.got::after { content: "\2713" }`, the `x2` icon is an SVG `<text>`, the mystery box draws a "?" glyph, and the arrow `&#9654;` sits in stat lines. Fix: drawn SVG glyphs in one stroke style. Command: `/impeccable polish`.
8. **Low-contrast floating chips over the 3D scene.** "Score x 3.4" and the best-score chip sit on 72%-opaque pills over bright windows, and the 10px side-button labels sit on busy backgrounds. Fix: opaque label stock with ink text. Command: `/impeccable layout`.
9. **Naming drift.** The nav says "Heroes", the page says "Characters", the copy says "Courier Bot", and the home side button says "Goals" while its page says "Missions". Fix: one vocabulary (Crew, Jobs, Trophies). Command: `/impeccable clarify`.
10. **Hard-coded colours outside tokens.** About 25 literals in ui.js and main.js toasts. Fix: route them through CSS custom properties and named roles. Command: `/impeccable extract`.
11. **Every red badge pulses forever.** All four nav badges `pulse` at once (`01-home.png`), so nothing stands out. Fix: a static badge, with motion only when a badge first appears. Command: `/impeccable quieter`.

### P3 (polish)
12. Browser surfaces were left at their defaults: the focus ring is plain white, and the selection and scrollbar are untouched. Fix: theme the focus ring from the palette.

## Patterns
- Glow and gloss were used as the depth system across buttons, chips, HUD and logo.
- Robots everywhere: avatar glyph, characters, copy and the currency name ("Cells").
- Toasts, chips and pills float over the live 3D scene without a ground of their own.

## Positive findings (keep)
- Touch targets are 44px or more throughout, safe-area insets are respected, and the Back routing is complete.
- The delegated `data-act` architecture and the save sanitizer are solid foundations.
- The revive countdown ring and the count-up results are good game feel.

## Recommended actions
1. [P1] `/impeccable bolder`: replace the neon template with Volt Dash's own dusk courier world.
2. [P1] `/impeccable typeset`: a bundled display face.
3. [P1] `/impeccable layout`: toast placement and the home composition.
4. [P1] `/impeccable animate`: a reduced-motion alternative that keeps feedback.
5. [P2] `/impeccable clarify`, `/impeccable adapt`, `/impeccable polish`.

---

## After (v3.0 re-audit of the shipped build)

Evidence: `out/screens-v3/*.png` (46 captures at 390x844, 360x780 and 412x915, zero console errors), `impeccable detect --json` over the v3 UI files, and an automated check that every visible button is at least 44px at 360x780 and 412x915. The finish review ran in-thread from `reference/degraded/finish-reviewer.md` because this subagent has no subagent tool.

| # | Dimension | v2 | v3 | What changed |
|---|-----------|----|----|--------------|
| 1 | Accessibility | 2 | 3 | Ink (#26122f) on cream (#fff1dc) is about 14:1; dusk-panel labels (#b59fc6 on #140a22) are about 8:1. Reduced motion now stops only loops, travel and bounces; fades and state changes stay. Focus ring is a dashed cyan outline. Toasts sit in an `aria-live` region. The 3D run itself stays visual-only |
| 2 | Performance | 3 | 3 | People share 9 unit geometries with about 11 materials each, and only one courier renders in a run. Clank renders only while he is within 14 m. Low graphics trims snow, sparks, stars, rain and Clank's steam |
| 3 | Theming | 2 | 3 | One token set (`--night/--dusk/--plum`, `--cream/--ink`, `--pink/--cyan/--amber`) drives every screen; toasts use named tones instead of hex. A few sticker tile colours remain as a JS table |
| 4 | Responsive | 3 | 4 | Home is a dedicated grid (wordmark, Today ticket, name tag, road button), so nothing collides at 360x780. Toasts sit on the nav strip, not on titles. The 44px check passes at both sizes |
| 5 | Implementation integrity | 1 | 3 | The detector went from 11 findings to 1. The one left is the red danger vignette, which the brief asks for: a deliberate warning effect, not decoration |
| **Total** | | **11/20** | **16/20** | **Good** |

### How each top finding was fixed
1. **Neon template identity (P1).** Replaced with a night-shift courier world: cream parcel-label cards and ticket stubs, rubber-stamp counters, tape strips, die-cut sticker buttons with cream edges and soft offset shadows. Gradient text, glow halos, glossy candy buttons and bounce easings are all gone; motion uses one expo-out curve.
2. **System display font (P1).** Bricolage Grotesque (SIL OFL 1.1, `src/fonts/`) is bundled and inlined as a data URI at build time, so the APK never touches the network. Condensed heavy cuts set display type; regular width sets labels.
3. **Toasts over titles (P1).** Toasts are anchored at the bottom over the nav strip, capped at 2, and let taps through.
4. **Robot cast (P1).** Six human couriers, each with a name, a one-line voice and a perk. The avatar is a drawn portrait of the courier on shift. The copy speaks in their language ("Hit the road", "End shift", "Call it a night").
5. **Reduced motion (P1).** A targeted alternative replaces the 0.01ms kill switch (see the Accessibility row).
6. **Small-phone collisions (P2).** Covered by the new home grid (see the Responsive row).
7. **Glyph icons (P2).** A new hand-drawn SVG set (46 icons, one marker-pen stroke voice). There are no Unicode checks, no `<text>` icons and no "?" glyph.
8. **Floating low-contrast chips (P2).** Every chip over the 3D scene sits on an opaque night or cream ground.
9. **Naming drift (P2).** One vocabulary everywhere: Crew, Jobs, Trophies, Supplies, Sparks.
10. **Everything pulsing (P2).** Badges are static dots; the one looping motion is the arrow nudge on the road button.

### Distinct identity (v3 versus the commercial runner the user named)
- **Kept and evolved Volt Dash's own world.** Same name; same dusk-city highway; the same five stages (Neon City, Sunset Canyon, Frost Line, Storm Foundry, Cosmic Skyway) with weather added: night lights, sunset, snow, rain with lightning, stars. The neon pink, cyan and dusk palette is still the signature, now warmed with cream label stock and amber.
- **Cast.** Couriers and messengers with realistic proportions: a small head, about 1/6 of the body height, so no big-head chibi style. A broad mix of looks, including a retired postman and a parkour courier in a sport head wrap. No kid in a cap with spray paint, and nothing graffiti or street-tag anywhere.
- **Wordmark and type.** A cream and pink condensed grotesque with a hand-drawn bolt, set at a slight tilt. No yellow or orange bubble lettering.
- **Layout.** One wallet ticket instead of separate coin and key pills. A "Today" ticket (word hunt, daily drop, jobs) beside a courier name tag. The action is "Hit the road", never "tap to play". No hoverboard slot: the consumable is our own Kick Scooter, and it lives in the loadout sheet.
- **Chaser.** Clank, a rusty municipal street-sweeper mech (gutter brushes, roller broom, headlight eyes, beacon, steam stack, stencilled C-14 plate). No inspector, guard or police, and no dog.

### Remaining (honest)
- The finish review was a degraded in-thread pass, not the shipped reviewer agent. The disposition was `fix` (minor): faces are readable but low-poly and small in the run camera; the outfit swatches are conic-gradient discs rather than drawn garments.
- The screenshots come from desktop Chromium with SwiftShader. No real Android WebView or device was tested, so frame rate on mid-range phones is untested.

---

## v4 (graphics overhaul): critique of the shipped build

⚠️ DEGRADED: single-context (delegated read-only run). This subagent cannot spawn the isolated reviewers, so Assessment A ran in this thread from `reference/critique-rubric.md`. Assessment B was `impeccable detect --json src/index.html src/ui.js`, run locally with nothing uploaded. No critique snapshot was persisted. Questions skipped: delegated run.

**Evidence:** `out/screens-v4/*.png` (390x844, plus 360x780 and 412x915; Chromium with SwiftShader, touch, DPR 1), the detector output, the self-check, and `scripts/screens.mjs` (zero console or page errors). No Android device or WebView was tested.

### Design specificity
v4 is unmistakably Volt Dash. The dusk-plum street, cyan/pink lane neon, cream dispatch-board labels, the six named couriers and Clank the sweeper all carry over. The 3D layer now speaks the same hand-made language as the UI: ink lines and stepped cel tones echo the sticker borders and stamps. The street is lived in: shopfronts with our own invented names, awnings, vending machines, cargo bikes, steam vents, rooftop tanks. No cartoon kid in a cap, graffiti, trains or rail yards, inspector and dog, hoverboards, or big-head proportions (heads are about 1/7 of body height).

### Heuristics (0-4)
| # | Heuristic | v3 | v4 | Note |
|---|---|---|---|---|
| 1 | Visibility of system status | 3 | 4 | Boot splash while the models decode. When Clank closes in, the camera now keeps the runner above his roof (asserted in the screen run), and he fades if he still overlaps |
| 2 | Match with the real world | 4 | 4 | The courier vocabulary is unchanged. The street reads as a real block at dusk |
| 3 | User control | 3 | 3 | The Back chain is intact and extended (Credits > Settings > closed) |
| 4 | Consistency | 3 | 4 | One toon and ink style across couriers, Clank, obstacles, pickups and props. Sparks are 3D bolts that match the HUD icon |
| 5 | Error prevention | 3 | 3 | Unchanged rules. Obstacles now carry contact shadows and ink outlines, so their depth reads better |
| 6 | Recognition over recall | 3 | 4 | The crew strip shows every courier's face (unhired ones are desaturated with a lock badge) instead of anonymous dots |
| 7 | Flexibility | 2 | 3 | Low / Medium / High graphics, auto-detected, with a one-line explanation for each |
| 8 | Aesthetic and minimalist | 3 | 4 | The run view gained detail, but the HUD is untouched and bloom is restricted to neon and pickups |
| 9 | Error recovery | 3 | 3 | Unchanged: the cause and the fix are named on the results card |
| 10 | Help | 3 | 3 | Tutorial unchanged |

**Cognitive load:** low (1 checklist miss). The Settings sheet now holds 6 rows, at the edge of chunking, but each row is a single control.

### Strengths
1. Six real, readable people. Each has a distinct silhouette from the hair, hat, bag and coat cut, and they recolour per outfit for free through the palette texture.
2. The street finally sells the "night shift" premise: lit windows, shop signs and lamps glow, and the facades stay in dusk tones.
3. Every movement has authored juice: take-off stretch, landing squash, camera dip, FOV kick in Hyper Dash, lane-change roll, and spring-driven hair, bags and scarves.

### Priority issues (all fixed in this build)
1. **[P1] Clank hid the runner** (v3). The camera now climbs and backs off as he closes in, his stack and steam are lower, and he fades to 38% if his roof would still cover the runner's feet on screen.
2. **[P1] Facades read as daytime pastel** in the first v4 pass. Fixed by retinting to dusk plum, indigo, teal-grey and brick, so the windows carry the light.
3. **[P2] Bloom washed out Storm Foundry and bled the lane lines.** Lowered to strength 0.42 with an HDR boost of 1.9, and only boosted glows cross the threshold.
4. **[P2] Pickup bursts and dust rushed into the lens as big blobs.** Bursts now stay with the runner, and points fade out near the camera and are capped at 56 px.
5. **[P2] Detector (v4 additions):** an infinite boot-bar loop and decorative stripe hatching on locked portraits. Replaced by a single fill animation and a drawn lock badge. The one remaining detector finding is the red danger vignette, an intentional, functional warning (unchanged from v3).

### Persona red flags
- *One-handed commuter on a mid-range phone:* Medium is the target tier. It runs without post-processing, with outlines and a 1.5x pixel-ratio cap. Device frame rate is unverified.
- *Low-end phone owner:* the auto-detect picks Low (no outlines, glow or most particles), and the cel-shaded scene still reads.
- *Returning v3 player:* their save migrates (crew, outfits, currencies, jobs). Their old default "high" is re-detected rather than forcing the heavier new High. An explicit "low" is kept.

### Remaining (honest)
- Software rendering only. Frame times in the screen run (below) are relative, not device numbers. On a real mid-range GPU the draw-call count, not fill rate, is the likeliest limit.
- Couriers are 4.7-5.2k triangles (Oskar, with glasses and beard, is the heaviest at 5.2k). Faces are small in the chase camera by design.
- Animation is procedural pose blending. There are no keyframed clips in the .glb.

**Frame timing from the screen run** (stage 1, headless Chromium with SwiftShader software GL, rAF quantised to 16.7 ms; relative only). High: median 66.6 ms, 98 draw calls (scene plus bloom passes), 149k triangles. Medium: median 50 ms, 89 calls, 151k triangles. Low: median 50 ms, 71 calls, 93k triangles. 54 screenshots, 0 console or page errors.

---

## v5 (fun and game feel): honest critique of the shipped build

DEGRADED: single-context subagent run. Evidence: `out/screens-v5/*.png` (49 captures at 390x844, plus 360x780 and 412x915; Chromium with SwiftShader, touch, isMobile, DPR 1; 0 console or page errors), `scripts/selfcheck.mjs`, `scripts/sim.mjs`, and `impeccable detect` over `src/index.html` and `src/ui.js`. Nothing was uploaded. **No Android device was tested**, so everything below about feel is a hypothesis until someone plays it with a thumb.

### What should now feel better (hypotheses)
- **The first 10 seconds.** The run starts at 19 m/s (v4: 14) after a 3-2-1-GO with Clank revving behind. New players get a scripted opening: a pod to dodge (a late dodge triggers CLOSE!), a gentle one-lane brush sweep, and a short Rooftop Run, all inside 30 s. The self-check measures the timing, and the opening forgives knocks.
- **Controls.** Swipes fire on touchmove (default 22 px) and are buffered for 120 ms, so a jump swiped just before touchdown still fires. There is 80 ms of coyote time off ledges and pod roofs. Lane changes take 0.1 s with a cubic ease-out, and a second swipe in the same gesture chains a double lane change. Air-swipe-down slams with an impact, and the slide is instant and chains into a jump. The hitbox is narrower and shorter than the model (HIT_X 0.95, side 1.2; v4: 1.15 / 1.45).
- **Readability of danger.** Every Clank attack has a red stamp with a draining 1.5 s fuse, red lane strips on the road, a siren and a rumble. The self-check proves a warning of at least 1.47 s at every speed, at 30, 60 and 120 fps, and at the slowest Feel lane-change setting.
- **Reward moments.** CLOSE! slow-mo, Shook Clank! (+Sparks, +2 combo), Passed Vex!, NEW BEST! at the ghost arch, a pitch-climbing Spark chain with a +N chip, and set-piece title cards. Each fires once per event.

### What is still weak (observed in the shots)
1. **Hit-stop is hard to see.** The freeze is 0.11 s and the debris freezes with it. In a still (`21-crash-hitstop.png`, held longer via a debug hook) it reads as just "Clank behind the runner". It needs a white impact frame or a ring burst to sell it. [P2]
2. **The smash crate is small in the telegraph.** The red lane path is clear (`31a`), but the crate itself is a speck when it lands about 70 m ahead. A shadow marker at the landing spot would help. [P2]
3. **The Spark Rush river reads as one line** from the chase camera (`44b`). It needs wider or two-row rivers. [P3]
4. **Arches pass overhead as bright cyan bars** with the lower camera (`12`, `31a`). They belong to the world, but they flash across the HUD band. [P3]
5. **Draw calls.** Steady state: Medium 84, High 99, Low 67. Spikes to about 127-141 on Medium while Clank is in shot (run start, attacks): his merged parts plus ink hulls. The target was about 90 at steady state; his share should be merged further. [P2]
6. **Laser Alley beat sync** locks the tempo and phase at the moment the piece starts. Speed creeps up slightly during the alley, so the gates can drift off the beat by its end. [P3]
7. **The economy favours long runs.** Average and good players finish the upgrades within days (see BALANCE.md). Casual pacing was the tuning target. [P2]

### Clean-room check
Volt Dash's own identity is kept: the dusk highway, the five stages, the dispatch-board UI, six couriers plus Juno (an original night-bus driver), Vex (an original rival), and Clank the street-sweeper. There are no trains or rail yards, no inspector and dog, no graffiti, no hoverboards and no chibi proportions. All music and sound are synthesised in code. The detector reports one finding, the red danger glow, which is functional (Clank's vignette and the surge edge), as in v3 and v4.

---

## v6 (abilities, new pickups, deliveries): honest critique of the shipped build

DEGRADED: single-context subagent run. Evidence: `out/screens-v6/*.png` (390x844, touch, isMobile, DPR 1, SwiftShader; `scripts/screens-v6.mjs`, 0 console or page errors), `scripts/selfcheck.mjs` (v6 section), `scripts/sim.mjs` and `impeccable detect` over `src/index.html` + `src/ui.js` (1 finding, the same functional red vignette as v3-v5). Nothing was uploaded. **No Android device was tested**: everything about feel, loudness and thumb comfort below is a hypothesis.

### What should now make runs less samey (hypotheses)
- **A button worth waiting for.** Every courier has a named ability with its own colour, icon, sound, camera pull-back and callout. A level-1 meter fills in about 30 s of normal running (sim and self-check agree), so an average run fires it 3-4 times. The meter pulses, chimes and buzzes when full, and the first time a tip says how to fire it (button or two-finger tap).
- **Pickups you notice.** Power-ups spawn about twice as often (6 in a 2 km run, self-checked; the v5 rate was about 4) and now also inside set pieces. Each has its own silhouette and a light column in its colour, and tokens draw 1.45x when far away.
- **Moments with an ending.** A delivery gives a run a 15-25 s goal: a parcel with a gold column, a ticket with distance, a clock and the door's lane, the parcel on the courier's back, and a DELIVERED! stamp. A Mystery Parcel shakes open on screen, and two power-ups together name a combo.
- **Pacing.** Parcels wait while a set piece, an attack (or one due within 420 m), a zipline or a stage swing is on. Attacks never land on the final 140 m before a door. Zipline landings, drop-off rows and set pieces never overlap (self-checked over 150 seeds with deliveries requested the way the game does).

### What is still weak (observed in the shots)
1. **Ability visuals are mostly HUD and particles.** The callout, aura tint, edge tint and camera pull are clear, but there are no new character animations: Rio's sprint is the run cycle a little faster, Tomas has no shoulder pose. [P2]
2. **The glide kite reads as a flat board** from the chase camera even after it was shrunk (v6 first pass covered two lanes, fixed). It needs a real fabric model with a tail. [P2]
3. **Mina's path is easy to miss on the Sunset Canyon road** (cream chevrons over orange). It was invisible in the first pass (flat cones); now a chevron trail. A stage-tinted colour would help. [P3]
4. **Drop-off door from far away**: the door is lit, but at 120 m and beyond only its gold column reads. The HUD ticket's lane pips do the real work. [P2]
5. **Street arches still cross the HUD band.** Dimmer glow and a 50% night scrim behind the top HUD make it less harsh, but the bar still passes through. A real fix is fading arches near the camera. [P3]
6. **The delivery timer rarely matters.** Speed only rises and the clock starts with the trip at the pickup speed plus 6 s, so you lose a parcel to a crash or the wrong door, almost never to time. The ticking clock is mostly tension. [P3]
7. **Draw calls.** Medium steady state at the same seed and moment: v5 93 / 93 / 100, v6 92 / 92 / 101. Power-up tokens were merged to one mesh plus one ink hull (a drone token was 12 calls). The ~90 target was not beaten, only held. [P2]
8. **Weekly challenges for the current week reshuffle once** after updating (the pool grew from 8 to 11 types, and sets are derived from the pool). Progress values carry into the new slots. [P3]

### v5 audit leftovers
- Hit-stop 0.11 s -> 0.15 s, plus a white impact frame and an expanding ring held through the freeze (`99a`). Fixed.
- Smash crate 25% bigger, with a pulsing red landing ring at its landing spot while it flies (`99b`). Fixed.
- Spark Rush river: two staggered rows instead of one line (`99c`). Fixed.
- Arches across the HUD band: softened only (see 5).

### Clean-room check
All new content is original: the seven ability names and effects, the zipline hook, kite, stomp boots, buddy drone, the "?" parcel, the delivery door and ticket, every icon (same hand-drawn set) and every sound (synthesised in code). No commercial runner's power-ups, characters or layout were referenced.
