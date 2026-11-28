# Volt Dash design system (v5, "night-shift dispatch board" + toon dusk city)

Built world, documented after the v3 build. Source of truth: `src/index.html` tokens and components.

## Scene
A courier checks their kit between runs on a phone held in one hand, often at night, on a bus or a couch. So the ground is dark (dusk plum) and the information sits on bright cream labels that read at a glance.

## Colour tokens
| Token | Value | Role |
|---|---|---|
| `--night` | #140a22 | deepest ground, nav strip, chips over 3D |
| `--dusk` | #22113a | list-page ground, sheets |
| `--plum` / `--plum-2` / `--plum-3` | #321a4b / #43235f / #57307a | panels, locked trophies, neutral buttons |
| `--cream` | #fff1dc | label stock (cards, stickers, modals, active tab) |
| `--paper-line` | #ead2b0 | dashed rules, empty bars on cream |
| `--ink` / `--ink-2` / `--ink-3` | #26122f / #5b3c63 / #8a6a86 | text on cream |
| `--text` / `--text-2` / `--text-3` | #fff6ea / #dcc8e8 / #b59fc6 | text on dusk |
| `--pink` (+`--pink-d` #b8274f) | #ff4f7b | the one primary action ("Hit the road", Run again), letter stickers |
| `--cyan` | #3ee6f0 | route accent, focus ring, stage progress |
| `--amber` | #ffc46b | stamps, level badge, multiplier, buy buttons |
| `--green` / `--red` | #5be3a1 / #ff5a5f | ok and claim, danger and Clank warnings |
| `--spark` / `--gem` | #ffd84a / #ff5fc8 | currencies (drawn inside their icons) |

## Type
Bricolage Grotesque (OFL, bundled). Display: weight 800, `font-stretch: 75%`, tracking -0.01 to -0.02em, sizes 30-64px. UI and body: weight 600-700, `font-stretch: 92%`, 12-17px. Numbers use tabular numerals.

## Components
- **Label card**: cream, radius 18px, `--shadow-1` (0 4px 10px -2px). Holds list rows, the crew card, jobs and the logbook.
- **Sticker button**: solid fill plus a 2.5px cream die-cut edge plus a soft shadow; pressing moves it down 2px. Variants: go (pink), ok (green), buy (amber), ghost, poor.
- **Ticket**: cream with punched side notches (radial-gradient mask): the wallet and the Today card (with a tape strip).
- **Stamp**: outlined uppercase condensed label, rotated -4deg, with an amber outline on night (hire count, trophy count) or green on cream ("Earned", "Maxed").
- **Tilt**: stickers, badges and toasts sit 1-3deg off true; list rows stay straight for scanning.
- **Icons**: 24px hand-drawn SVG, 2.3px round strokes in `currentColor`, slightly off-true paths.
- **Motion**: one ease, `cubic-bezier(.16,1,.3,1)`. Combo pops, stage banners, Clank warnings and the "Swept up!" stamp are the authored moments. Reduced motion swaps these for fades.

## Bans kept
No gradient text, no zero-offset glow halos, no glossy bevel buttons, no hard offset shadows, no glyph icons. The red danger vignette is the one intentional coloured inset, and it is functional.

## 3D art direction (v4)
The menus stayed the v3 dispatch board; v4 rebuilt everything behind them in one consistent toon style.

- **Shading.** `MeshToonMaterial` with a 3-step ramp (92 / 178 / 255), plus a hard-stepped rim light tinted per stage (`TOON.rimColor`). Face features (eyes, mouth, glasses) skip the rim.
- **Ink.** Inverted-hull outlines in `#1b0e26`. Their width scales with view depth, so lines stay about 1.5 CSS px on screen; eyes, mouth and glasses get 25% width. Outlines go on couriers, Clank, the scooter, obstacles, pickups and street furniture, but not on facades or skylines. Low graphics turns them off.
- **Couriers.** One skinned mesh each (4.7-5.2k tris) on a 24-bone rig, with realistic proportions (head about 1/7 of height, never chibi). Colour is a 16-slot palette texture (skin, skin shade, hair, top, top accent, legs, shoes, accessory, sole, dark, white, iris, metal, strap, bag, lip), so outfits recolour instantly. Each courier has a distinct silhouette: Rio (twists, headphones, messenger bag), Mina (bob, big headphones, raincoat with hood, boots), Tomas (broad, beanie, full beard, hi-vis vest, big backpack), Esme (high puff, scarf with a swinging tail, bomber, hip bag), Noor (sport head wrap, track stripes, sling bag), Oskar (flat cap, glasses, white beard, postal jacket, satchel).
- **Motion.** Poses are blended procedurally on the bones (run cadence follows speed). Hair tails, bags and scarves ride damped springs. The squash and stretch, take-off stretch, landing squash, camera landing dip, the FOV kick in Hyper Dash and a slight camera roll on lane changes are all authored moments; nothing else bobs.
- **City.** Dusk facades in plum, indigo, teal-grey, brick and mauve, with warm, cyan and pink lit windows. The facades carry baked ground AO: darker for the first 5 m. Shopfronts use invented names only (Lumo Noodles, Pip's Repairs, Okra Bakery, Halo Laundry, Ginkgo Books, Tandem Cycles, Night Owl Deli, Kite Pharmacy), and blade signs use generic words. Street furniture: lamp posts arching over the road, vending machines, planters, crates, parked cargo bikes and steam vents, each with a soft AO blob under it. Three skyline layers per stage (city, mesas, peaks, spires), plus toon clouds in the sky shader.
- **Glow.** Only neon strips, lamps, pickups, Clank's eyes and beacon, and lit windows may bloom. They get an HDR boost on High only, and the bloom threshold sits at 1.0, so lit clothing and skin never bloom.
- **Stage grades (High).** Shadow lift, highlight gain and saturation per stage: Neon City purple lift (sat 1.12), Sunset Canyon warm (1.08), Frost Line cool and slightly desaturated (0.96), Storm Foundry ember (0.92), Cosmic Skyway violet (1.15). A soft vignette is applied in every stage.
- **Clank framing.** When he closes in, the camera climbs and backs off. If his roof would still cover the runner's feet on screen, he fades to 38% until he drops back.

## Components added in v4
- **Crew strip**: six 44px die-cut portrait stickers rendered from the models (the selected one lifts and tilts -3deg; unhired ones are desaturated with an ink hatch). The profile avatar is a model portrait too.
- **Graphics segment**: Low / Med / High with a one-line note per tier.
- **Credits sheet**: cream label cards per credit, with the licence text in a disclosure.
- **Boot splash**: the wordmark and a pink progress sliver while the crew models decode; it does not animate when reduced motion is on.

## v5: game-feel layer (same tokens, same type)
v5 kept every token and component above; the additions are run-time moments, built from the same label stock, stamps and stickers.

- **Countdown**: a cream sticker numeral (3, 2, 1) with an ink rim, rotated -6deg; GO is a pink sticker. One line of night-strip copy under the first number.
- **CLOSE! stamp**: an amber sticker with an ink rim and a one-line reason (Near-miss, Tight hop, Late slide). Short and loud: 0.8 s, then it lifts away.
- **Spark chain chip**: a small cream label ("+12") under the runner that ticks on every pickup once a chain reaches 3. It replaces per-pickup number popups (no allocation per Spark).
- **Clank meter**: Clank's face icon plus a 62px bar on the night strip in the HUD corner; green far, amber closer, red on your heels.
- **Attack stamp**: the red danger label with a title, a one-line instruction and a draining fuse that shows the 1.5 s telegraph. On the road the threatened lanes pulse red. A surge adds an amber and red edge glow (functional, like the danger vignette).
- **Set-piece card**: the stage-banner pattern recoloured per piece (Rooftop amber, Laser pink, Slick cyan, Rival green, Spark Rush spark yellow), placed under the stage banner so both can show at a stage start.
- **Race chip**: a cream label with Vex's lead and a two-dot track.
- **Route Pass ticket (home)**: a cream ticket above the stats chips: the pass icon, a tier stamp, a pink progress bar and the next reward.
- **Route Pass sheet**: a 5 x 6 grid of tier tiles (earned: dimmed with a green dot; next: cream with a pink rim, tilted; tier 30: amber), then the scooter skin swatches.
- **Weekly cards**: job-card layout with a pink-ink bar and a "new set in n days" note.
- **Results**: six tally tiles in three columns (distance, Sparks, best combo, near-misses, Shook Clank, XP), a Route Pass bar that fills from where the run started, and one dashed "next goal" ticket. The card slides up rather than popping.
- **Feel panel** (hidden: 5 taps on the version label): night-sheet sliders with cream thumbs on pink rims and amber tabular values.

### 3D additions
- **Ghost best line**: a cyan floor strip and a thin finish-line arch with a cream "YOUR BEST" sign, additive, one material.
- **Attack telegraph**: additive red strips on the threatened lanes. Clank rolls into shot during a telegraph; his gutter brushes swing out wide on a sweep.
- **Crate**: a painted slat crate (stencilled C-14) that tumbles over the runner into its lane.
- **Speed lines**: thin cream streaks past the road edges above about 27 m/s (Medium and High). High also adds a radial blur at the screen edges and a chromatic split on crashes and near-misses, both inside the colour-grade pass.
- **Camera**: lower and closer than v4 (3.55 m high instead of 4.35); Feel can move it. Stage changes swing it out and back over 1.3 s; crashes punch the FOV in and freeze the framing for the hit-stop.

### Motion moments (v5)
Countdown, CLOSE!, Shook Clank!, NEW BEST!, Passed Vex! and the set-piece card are the authored moments; each runs once per event. Reduced motion swaps them for fades and stops the surge glow's pulse.

## v6: abilities, pickups and deliveries (same tokens, same type)
- **Ability button**: a 76px round sticker in the bottom-right safe area. The outer ring is a conic meter in the courier's colour on night; the core is night with a 50% cream icon while charging, and turns cream with an ink icon (plus a name tag in the courier colour) when full, with a slow -4deg pulse. While the ability runs the core fills with the courier colour and the ring drains.
- **Ability callout**: the ability name on a sticker in the courier's colour with a cream die-cut edge, a round cream icon badge tilted 8deg on top and a night strip under it. It sits just under the HUD column (214px from the top), above the road's horizon band, for 1.4 s.
- **Combo callout**: a "Combo" cream tag over a name sticker split in the two power-up colours.
- **Delivery ticket**: a cream ticket in the bottom-left safe area: parcel icon, "Door 312 m", a draining green bar (red under 6 s), the seconds left, and three lane pips with the door's lane in amber. The DELIVERED! stamp reuses the v3 stamp (green ink on cream, -8deg); Oskar's STAMPED uses the same stamp in his colour.
- **Unboxing**: a cardboard sticker that shakes, pops, and leaves the prize on a cream label (amber for a jackpot).
- **Edge tints**: Slipstream and Shortcut tint only the screen edges (inset shadow), so the road stays clear. A short top scrim (night, 50% to 0) sits behind the HUD band so passing arches never flash through it.
- **Pickups in 3D**: every pickup has its own silhouette (hook, kite, boot, drone, a "?" box) and a tall light column in its colour that fades as it nears; tokens are drawn 1.45x when far away.
