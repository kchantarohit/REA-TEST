// Volt Dash entry: app state machine (menu / run / revive / results), player physics,
// collisions, Clank's chase, combos, letters, the scooter, stage progression and the frame loop. Economy rules live in meta.js,
// screens in ui.js, the save in save.js.
// v5 (fun and feel): buffered input with coyote time and a punchier jump arc (feel.js), the
// run-start countdown, near-miss slow-mo, crash hit-stop, Clank's telegraphed attacks
// (attacks.js), set pieces (setpieces.js) with the Rival Dash, the ghost best line, the Route
// Pass and weekly challenges, and the hidden Feel panel.
import {
  Color, DirectionalLight, HemisphereLight, PerspectiveCamera, SRGBColorSpace, Scene, Vector3, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { createFx } from './fx.js';
import { createPost } from './post.js';
import { TIERS, detectQuality, pixelRatio } from './quality.js';
import { setOutlines } from './toon.js';
import * as T from './track.js';
import * as C from './catalog.js';
import * as M from './meta.js';
import { openSave } from './save.js';
import { createAudio } from './audio.js';
import { createChase } from './chase.js';
import { buildClank } from './vehicles.js';
import { POWER_COLORS, createEntities } from './entities.js';
import { buildModel, createHero } from './hero.js';
import { crewLoaded, loadCrew } from './crew.js';
import { createInput } from './input.js';
import { createUI, rewardText } from './ui.js';
import { FOG_COLOR, createWorld } from './world.js';
import { BUFFER, SLAM_V, canJump, createActionBuffer, gravityAt, launchSpeed, openFeel } from './feel.js';
import { ATTACK, planAttack, sweepLanes, sweptAt, warnStarts } from './attacks.js';
import { PIECES } from './setpieces.js';
import { RACE, createRival, raceStep } from './rival.js';

const MAX_DT = 1 / 30; // a long frame never advances the sim more than this
const SUBSTEP = 1 / 120; // physics step, keeps per-step travel < 0.5 units at top speed
const SPRING_H = 3.4; // high enough to land on a pod top
const ROLL_TIME = 0.55;
const STEP = 0.4; // how far below a surface the hero may be and still step onto it
const HALF_D = T.HALF_D;
// v5 forgiving hitbox: a little narrower and shorter than the courier you see
const HIT_D = HALF_D * 0.75; // depth used for front hits
const STAND_H = 1.35;
const ROLL_H = 0.65;
const HIT_X = 0.95; // lateral overlap for front hits (v4: 1.15)
const SIDE_X = 1.2; // lateral distance at which a pod's side bounces the hero back (v4: 1.45)
const INVULN_TIME = 1.5;
const REVIVE_INVULN = 2.5;
const MAGNET_RANGE = 30;
const HYPER_Y = 3.0; // Hyper Dash flies above every obstacle
const HYPER_MUL = 1.6;
const HYPER_AFTER = 1.2; // grace period after a dash ends
const MENU_FOV = 58;
const HUD_COLORS = { ...POWER_COLORS, scooter: '#ff4f7b' };
const CAUSES = {
  pod: 'Face-first into a cargo pod. Switch lanes or run up a ramp.',
  barrier: 'Tripped on a barrier. Swipe up to hop it.',
  gate: 'Clipped a gate. Swipe down to slide under.',
  caught: 'Clank swept you up. Two side-bumps while he is close is one too many.',
  roller: 'Flattened by a rolling boulder. Dodge to another lane.',
  slider: 'A sliding pod caught you. Watch its flashing arrow.',
  laser: 'Zapped by a laser gate. Pass while its lights are green.',
  gap: 'Fell through a gap. Jump the missing road.',
  crate: "Ate one of Clank's crates. When it lands in your lane, hop it or dodge.",
};
const INTRO_CAM = 1.7; // run-start camera swing from Clank's side to the chase view
const NEAR_MISS = 0.8; // seconds after leaving a lane that dodging its obstacle still counts
const CLOSE = 0.45; // ...and a dodge this late is a near-miss ("CLOSE!": slow-mo, whoosh, combo)
const SLOW_T = 0.25; // near-miss slow-mo, real seconds at SLOW_K speed
const SLOW_K = 0.4;
const HIT_STOP = 0.11; // crash freeze
const COUNT_STEP = 0.62; // 3-2-1-GO beat
const ATTACK_TITLES = {
  sweep: ['Brush sweep!', 'Get out of the red lane'],
  smash: ['Barrier smash!', 'Crate incoming: hop it or dodge'],
  surge: ['Clank surge!', "4 seconds. Don't bump anything"],
};

async function boot() {
  const params = new URLSearchParams(location.search);
  // Debug-only URL params (the APK loads index.html without a query string).
  const fixedSeed = params.has('seed') ? Number(params.get('seed')) >>> 0 : null;
  const debugStage = Math.max(1, Math.min(20, Math.floor(Number(params.get('stage'))) || 1));
  let god = params.get('god') === '1';

  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    /* storage blocked: play without saving */
  }
  const save = openSave(storage);
  const S = () => save.data;
  const feel = openFeel(storage); // the Feel panel's values live in their own key
  const F = () => feel.data;
  const forcePiece = params.get('piece') || '';
  const audio = createAudio({ sound: S().settings.sound, music: S().settings.music });
  const today = () => C.dayKey(new Date());
  const week = () => C.weekKey(new Date());
  const weekLeft = () => {
    const n = 7 - ((new Date().getDay() + 6) % 7);
    return n === 1 ? 'New set tomorrow' : `New set in ${n} days`;
  };
  const view = { charIndex: 0, shopTab: 'upgrades', trophyTab: 'ach', outfitPick: -1 };
  const debug = params.get('debug') === '1';
  const fmtMult = (m) => String(Math.round(m * 10) / 10);
  const viewState = () => ({
    ...view,
    mult: fmtMult(C.scoreMultiplier(S().missions.tier, S().level, false)),
    badges: { ...M.badges(S(), today()), ...(M.weeklyReady(S(), week()) ? { missions: true } : {}) },
    missions: M.missions(S()),
    weekly: M.weeklyStatus(S(), week()),
    weekLeft: weekLeft(),
    pass: M.passStatus(S()),
    feel: F(),
    daily: C.dailyStatus(S().daily, today()),
    word: M.wordStatus(S(), today()),
    achievements: M.achievements(S()),
  });
  /** Colours of the outfit `id` currently wears (or the one being previewed on the Crew page). */
  const outfitOf = (id, preview = -1) => {
    const c = C.charById(id);
    return c.outfits[preview >= 0 ? preview : S().outfits[id].sel];
  };
  const vibrate = (p) => {
    try {
      if (S().settings.vibe && navigator.vibrate) navigator.vibrate(p);
    } catch {
      /* haptics are optional */
    }
  };

  const ui = createUI({ act: (a, arg, el) => act(a, arg, el) });
  const refresh = () => ui.render(S(), viewState());
  const commit = () => {
    save.persist();
    refresh();
  };

  /** @type {WebGLRenderer} */
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: (window.devicePixelRatio || 1) < 2, powerPreference: 'high-performance' });
  } catch (err) {
    console.warn('WebGL init failed', err);
    ui.fatal('Volt Dash needs WebGL, which this device could not start. Try updating Android System WebView.');
    hideBoot();
    window.__onBack = () => 'exit'; // never trap the Back button on the error screen
    return;
  }
  renderer.setClearColor(FOG_COLOR);
  renderer.info.autoReset = false;
  document.getElementById('game').appendChild(renderer.domElement);

  // The crew .glb is inlined; decoding takes a moment. If it fails the v3 primitive rig steps in.
  await loadCrew().catch((err) => console.warn('crew models unavailable, using the primitive rig', err));
  const scene = new Scene();
  const camera = new PerspectiveCamera(MENU_FOV, 1, 0.1, 600);
  try {
    await document.fonts?.ready; // shop signs are painted with the bundled display face
  } catch {
    /* fonts API missing: canvas falls back to the system face */
  }
  const world = createWorld(scene, renderer);
  const hero = createHero(scene);
  const fx = createFx(scene);
  const post = createPost(renderer, scene, camera);
  // Graphics tier: chosen once by a quick device check, then the player's choice wins.
  if (!S().settings.quality) {
    const gl = renderer.getContext();
    let gpu = '';
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    } catch {
      /* renderer string hidden: decide from the other hints */
    }
    S().settings.quality = detectQuality({
      gpu, dpr: window.devicePixelRatio, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory, maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    });
    save.persist();
  }
  const tier = () => TIERS[S().settings.quality] || TIERS.medium;

  // ---------- portraits rendered from the 3D models (avatar, crew strip, app icon) ----------
  const portraitCache = new Map();
  let kit = null;
  function makePortraitKit() {
    const sc = new Scene();
    sc.add(new HemisphereLight('#d8ccff', '#3a1d4a', 1.6));
    const keyL = new DirectionalLight('#ffe0c4', 2.4);
    keyL.position.set(1.5, 2, 3);
    const rimL = new DirectionalLight('#7ff6ff', 1.6);
    rimL.position.set(-2, 1.5, -2);
    sc.add(keyL, rimL);
    const cam = new PerspectiveCamera(22, 1, 0.05, 20);
    const rt = new WebGLRenderTarget(128, 128, { samples: 4 });
    rt.texture.colorSpace = SRGBColorSpace;
    const models = {};
    const idle = { lean: 0, crashed: false, caught: false, eyesOpen: true, time: 1.2, running: false, speed: 0, vy: 0, grounded: true, rolling: false, ride: false, laneVel: 0 };
    const prevClear = new Color();
    const headPos = new Vector3();
    return (id, outfit, size) => {
      const m = models[id] || (models[id] = buildModel(id));
      if (!m.bones) return '';
      sc.add(m.group);
      m.setOutfit(outfit);
      m.group.rotation.y = Math.PI - 0.32; // three-quarter view
      for (let i = 0; i < 40; i++) m.update(1 / 30, idle);
      m.group.updateMatrixWorld(true);
      m.bones.head.getWorldPosition(headPos);
      // head bone sits at the jaw: aim a little above it so the face fills the circle
      cam.position.set(headPos.x + 0.3, headPos.y + 0.16, headPos.z + 0.98);
      cam.lookAt(headPos.x + 0.02, headPos.y + 0.06, headPos.z);
      rt.setSize(size, size);
      renderer.getClearColor(prevClear);
      const prevAlpha = renderer.getClearAlpha();
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(sc, cam);
      const px = new Uint8Array(size * size * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
      renderer.setRenderTarget(null);
      renderer.setClearColor(prevClear, prevAlpha);
      sc.remove(m.group);
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const g = cv.getContext('2d');
      const img = g.createImageData(size, size);
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4); // flip Y
      g.putImageData(img, 0, 0);
      return cv.toDataURL('image/png');
    };
  }
  /** Image URL of a courier's portrait in an outfit (cached), or '' while models are unavailable. */
  function portraitURL(id, outfit, size = 128) {
    if (!crewLoaded()) return '';
    const key = `${id}|${outfit.name}|${size}`;
    if (!portraitCache.has(key)) {
      try {
        kit ||= makePortraitKit();
        portraitCache.set(key, kit(id, outfit, size));
      } catch (err) {
        console.warn('portrait failed', err);
        portraitCache.set(key, '');
      }
    }
    return portraitCache.get(key);
  }
  ui.setPortraits((id, outfit) => portraitURL(id, outfit));
  /** Dust colour kicked up per stage theme. */
  const DUST = ['#b9a8d8', '#e8b48a', '#ffffff', '#8a7474', '#8a7aff'];
  const _v1 = new Vector3();
  const _v2 = new Vector3();
  let clankFade = 1;
  let clankCovers = false;
  const entities = createEntities(scene);
  const rival = createRival(scene, buildModel);
  const chase = createChase();
  const clank = buildClank();
  clank.group.visible = false;
  clank.group.scale.setScalar(0.62);
  scene.add(clank.group);
  const clankPos = { x: 0 };
  entities.setLetterSource(() => {
    const w = M.wordStatus(S(), today());
    return w.done ? null : w.word[w.next];
  });

  const G = {
    /** @type {'menu'|'playing'|'paused'|'dying'|'revive'|'over'} */
    mode: 'menu',
    time: 0, run: 0, d: 0, d0: 0, speed: 0, score: 0, cells: 0, gems: 0, streak: 0, lastCell: -9,
    shake: 0, dyingT: 0, invulnT: 0, cause: 'pod', stage: 1, mult: 1, dashTo: -1, wasHyper: false,
    shieldHits: 0, revivesPaid: 0, tokenUsed: false, tut: 0, missionT: 0,
    useHeadstart: false, useBooster: false, reviveAllowed: false, useScooter: false,
    perk: { id: 'rio', kind: 'distance', value: 0, level: 1 }, jumpV: 0, springV: 0, grav: T.GRAVITY,
    combo: { n: 0, last: -99 }, comboM: 1, introT: 0, rumbleT: 0, caughtBy: false,
    // v5
    base: 0, countT: 0, countStep: -1, hitStop: 0, slowT: 0, slowCd: 0, chroma: 0, lastClose: -9, sweepT: 0, opening: false,
    attack: { plan: /** @type {import('./attacks.js').AttackPlan|null} */ (null), phase: 'idle', t: 0, lanes: /** @type {number[]} */ ([]), crateS: 0, ok: true, sweepK: 0 },
    piece: /** @type {{id: string}|null} */ (null), slick: false, race: { on: false, lead: 0, won: false, lane: 0, sparks: 0 },
    ghostAt: -1, ghostDone: false, laneTime: T.LANE_TIME, practiceUsed: false, pausedFrom: 'playing',
    stats: /** @type {Record<string, number>} */ ({}),
    doneAtStart: [false, false, false],
    toasted: [false, false, false],
  };
  const P = {
    lane: 1, laneFrom: 1, x: 0, xFrom: 0, xTo: 0, laneT: 1, laneVel: 0, y: 0, vy: 0,
    grounded: true, floor: 0, rollT: 0, jumpBuf: 0, leftLane: -1, leftAt: -99, scooter: 0,
    airT: 0, jumped: false, slam: false, rollAt: -9, bounceT: 0,
    power: { magnet: 0, spring: 0, shield: 0, x2: 0, hyper: 0 },
    powerMax: { magnet: 1, spring: 1, shield: 1, x2: 1, hyper: 1 },
  };

  function resetPlayer() {
    Object.assign(P, { lane: 1, laneFrom: 1, x: 0, xFrom: 0, xTo: 0, laneT: 1, laneVel: 0, y: 0, vy: 0 });
    Object.assign(P, { grounded: true, floor: 0, rollT: 0, jumpBuf: 0, leftLane: -1, leftAt: -99, scooter: 0 });
    Object.assign(P, { airT: 0, jumped: false, slam: false, rollAt: -9, bounceT: 0 });
    for (const k in P.power) P.power[k] = 0;
    inputBuf.clear();
  }
  const inputBuf = createActionBuffer(BUFFER);
  const isHyper = () => P.power.hyper > 0 || G.d < G.dashTo;
  const safe = () => G.invulnT > 0 || god;

  // ---------- menu actions ----------
  function setTab(name) {
    if (G.mode !== 'menu') return;
    ui.closeSheet();
    if (name === 'chars') view.charIndex = Math.max(0, C.CHARACTERS.findIndex((c) => c.id === S().selected));
    view.outfitPick = -1;
    const id = name === 'chars' ? C.CHARACTERS[view.charIndex].id : S().selected;
    hero.setModel(id, outfitOf(id));
    ui.setTab(name);
    refresh();
  }

  /** Shared feedback for anything that spends currency. */
  function spend(r, el, kind) {
    if (r.ok) {
      audio.play('buy');
      vibrate(15);
      ui.fly(kind, el, 6, true);
      commit();
      return true;
    }
    audio.play('error');
    vibrate([30, 40, 30]);
    ui.shake(el);
    if (r.reason === 'funds') ui.toast({ ic: kind === 'gems' ? 'gem' : 'cell', tone: 'bad', title: `Not enough ${kind === 'gems' ? 'Gems' : 'Sparks'}`, sub: 'Runs and jobs fill your pockets.' });
    if (r.reason === 'level') ui.toast({ ic: 'lock', tone: 'bad', title: 'Your level is too low', sub: 'Finish runs and jobs to level up.' });
    return false;
  }
  function earn(prize, el) {
    if (prize.cells) ui.fly('cells', el, 10);
    if (prize.gems) ui.fly('gems', el, 6);
  }
  function levelToast(ups) {
    if (!ups) return;
    audio.play('levelup');
    ui.toast({ ic: 'star', tone: 'gold', title: `Level ${S().level}! Nice work`, sub: `${S().level % 2 === 0 ? '+1 Gem. ' : ''}Score bonus now +${2 * (S().level - 1)}%` });
  }
  function trophyToasts(list) {
    for (const a of list || []) {
      audio.play('trophy');
      ui.toast({ ic: 'trophy', tone: 'gold', title: `Trophy: ${a.name}`, sub: `${a.desc} (+${a.gems} Gems)` });
    }
  }
  const priceKind = (p) => (p.gems && !p.cells ? 'gems' : 'cells');

  /** @param {string} a @param {string|undefined} arg @param {HTMLElement} el */
  function act(a, arg, el) {
    audio.unlock();
    switch (a) {
      case 'tab':
        if (ui.tab !== arg) audio.play('click');
        setTab(arg);
        break;
      case 'shop':
        audio.play('click');
        view.shopTab = arg || 'upgrades';
        if (G.mode === 'menu') setTab('shop');
        break;
      case 'shop-tab':
        audio.play('click');
        view.shopTab = arg;
        refresh();
        break;
      case 'trophy-tab':
        audio.play('click');
        view.trophyTab = arg;
        refresh();
        break;
      case 'word':
        audio.play('click');
        ui.openSheet('word', S(), viewState());
        break;
      case 'claim-word': {
        const r = M.claimWord(S(), today());
        if (!r.ok) {
          ui.shake(el);
          audio.play('error');
          break;
        }
        audio.play('word');
        vibrate([20, 40, 20]);
        earn(r.prize, el);
        ui.toast({ ic: 'word', tone: 'good', title: `Word spelled! +${C.WORD_GEMS} Gems`, sub: 'A new word lands tomorrow.' });
        trophyToasts(r.unlocked);
        commit();
        break;
      }
      case 'outfit': {
        const c = C.CHARACTERS[view.charIndex];
        const i = Number(arg);
        audio.play('click');
        if (S().chars[c.id] && S().outfits[c.id].own.includes(i)) {
          M.wearOutfit(S(), c.id, i);
          view.outfitPick = -1;
          hero.setModel(c.id, outfitOf(c.id));
          hero.pop();
          commit();
        } else {
          view.outfitPick = i;
          hero.setModel(c.id, outfitOf(c.id, i));
          hero.pop();
          refresh();
        }
        break;
      }
      case 'outfit-buy': {
        const c = C.CHARACTERS[view.charIndex];
        const i = view.outfitPick;
        if (i < 0) break;
        if (spend(M.wearOutfit(S(), c.id, i), el, 'gems')) {
          view.outfitPick = -1;
          hero.setModel(c.id, outfitOf(c.id));
          hero.pop();
          ui.toast({ ic: 'shirt', tone: 'good', title: `${c.outfits[i].name} unlocked`, sub: `${c.name.split(' ')[0]} is wearing it now.` });
          refresh();
        }
        break;
      }
      case 'play':
        if (G.mode !== 'menu') break;
        audio.play('click');
        vibrate(10);
        ui.openSheet('loadout', S(), viewState());
        break;
      case 'go':
      case 'again':
        beginRun();
        break;
      case 'pause':
        pause();
        break;
      case 'resume':
        resume();
        break;
      case 'quit':
        quitRun();
        break;
      case 'home':
        audio.play('click');
        goHome();
        break;
      case 'close':
        audio.play('click');
        ui.closeSheet();
        refresh();
        break;
      case 'settings':
        audio.play('click');
        ui.openSheet('settings', S(), viewState());
        break;
      case 'set': {
        const st = S().settings;
        st[arg] = !st[arg];
        applySettings();
        audio.play('toggle');
        if (arg === 'vibe') vibrate(30);
        commit();
        break;
      }
      case 'quality':
        S().settings.quality = TIERS[arg] ? arg : 'medium';
        applySettings();
        audio.play('toggle');
        commit();
        break;
      case 'reset':
        audio.play('click');
        ui.openSheet('confirm', S(), viewState());
        break;
      case 'reset-yes':
        save.reset();
        applySettings();
        ui.closeSheet();
        setTab('home');
        ui.toast({ ic: 'reset', tone: 'bad', title: 'Progress reset', sub: 'Fresh start. Rio is waiting.' });
        refresh();
        break;
      case 'daily':
        audio.play('click');
        ui.openSheet('daily', S(), viewState());
        break;
      case 'claim-daily': {
        const r = M.claimDaily(S(), today());
        if (!r.ok) {
          ui.shake(el);
          audio.play('error');
          break;
        }
        audio.play('claim');
        vibrate(25);
        earn(r.prize, el);
        ui.toast({ ic: 'calendar', tone: 'good', title: `Day ${r.slot + 1} reward claimed`, sub: 'See you tomorrow, courier.' });
        commit();
        break;
      }
      case 'up':
        spend(M.buyUpgrade(S(), arg), el, 'cells');
        break;
      case 'item':
        spend(M.buyItem(S(), arg), el, priceKind(C.ITEMS[arg].price));
        break;
      case 'open-box': {
        const r = M.openMystery(S(), Math.random());
        if (!r.ok) break;
        audio.play('open');
        vibrate([20, 60, 40]);
        save.persist();
        ui.mystery(r.prize);
        refresh();
        break;
      }
      case 'char': {
        const n = C.CHARACTERS.length;
        view.charIndex = (view.charIndex + Number(arg) + n) % n;
        view.outfitPick = -1;
        hero.setModel(C.CHARACTERS[view.charIndex].id, outfitOf(C.CHARACTERS[view.charIndex].id));
        hero.pop();
        audio.play('click');
        refresh();
        break;
      }
      case 'char-pick':
        if (Number(arg) === view.charIndex) break;
        view.charIndex = Math.max(0, Math.min(C.CHARACTERS.length - 1, Number(arg) || 0));
        view.outfitPick = -1;
        hero.setModel(C.CHARACTERS[view.charIndex].id, outfitOf(C.CHARACTERS[view.charIndex].id));
        hero.pop();
        audio.play('click');
        refresh();
        break;
      case 'credits':
        audio.play('click');
        ui.openSheet('credits', S(), viewState());
        break;
      case 'char-select':
        if (M.selectChar(S(), arg).ok) {
          audio.play('claim');
          vibrate(15);
          hero.pop();
          commit();
        }
        break;
      case 'char-unlock': {
        const c = C.charById(arg);
        const r = M.unlockChar(S(), arg);
        if (spend(r, el, priceKind(c.unlock))) {
          hero.pop();
          ui.toast({ ic: 'chars', tone: 'good', title: `${c.name.split(' ')[0]} joined the crew`, sub: 'Ready for your next run.' });
          trophyToasts(r.unlocked);
        }
        break;
      }
      case 'char-upgrade':
        if (spend(M.upgradeChar(S(), arg), el, 'cells')) {
          hero.pop();
          const c = C.charById(arg);
          ui.toast({ ic: 'star', tone: 'gold', title: `${c.name.split(' ')[0]} is now level ${S().chars[arg]}`, sub: c.perkText(S().chars[arg]) });
        }
        break;
      case 'claim': {
        const r = M.claimMission(S(), Number(arg));
        if (!r.ok) break;
        audio.play('claim');
        vibrate(25);
        earn(r.reward, el);
        if (r.tierUp) ui.toast({ ic: 'missions', tone: 'gold', title: `Score multiplier x${S().missions.tier}`, sub: 'Three fresh jobs on the board.' });
        levelToast(r.levelUps);
        commit();
        break;
      }
      case 'lo':
        S().loadout[arg] = !S().loadout[arg];
        audio.play('toggle');
        commit();
        break;
      case 'rv-token':
      case 'rv-gems':
        doRevive(a === 'rv-token');
        break;
      case 'rv-skip':
        if (G.mode === 'revive') gameOver();
        break;
      case 'tick':
        audio.play('tick');
        break;
      // ---------- v5 ----------
      case 'pass':
        audio.play('click');
        ui.openSheet('pass', S(), viewState());
        break;
      case 'skin':
        if (M.wearSkin(S(), Number(arg)).ok) {
          audio.play('toggle');
          hero.setSkin(C.SKINS[S().skins.sel]);
          commit();
        }
        break;
      case 'claim-week': {
        const r = M.claimWeekly(S(), week(), Number(arg));
        if (!r.ok) break;
        audio.play('claim');
        vibrate(25);
        earn(r.reward, el);
        passToasts(r.pass);
        levelToast(r.levelUps);
        commit();
        break;
      }
      case 'ver': {
        // five quick taps on the version label open the hidden Feel panel
        const now = performance.now();
        verTaps = now - verAt < 700 ? verTaps + 1 : 1;
        verAt = now;
        if (verTaps >= 5) {
          verTaps = 0;
          audio.play('levelup');
          ui.openSheet('feel', S(), viewState());
        }
        break;
      }
      case 'feel': {
        const v = Number(/** @type {HTMLInputElement} */ (el).value);
        feel.set(arg, v);
        ui.feelValue(arg, F()[arg]);
        applyFeel();
        break;
      }
      case 'feel-reset':
        feel.reset();
        applyFeel();
        audio.play('toggle');
        ui.openSheet('feel', S(), viewState());
        break;
      default:
        break;
    }
  }

  let verTaps = 0;
  let verAt = 0;
  /** Physics from the Feel values (gravity, jump, lane time); speed applies from the next run. */
  function applyFeel() {
    const f = F();
    const nimbus = G.perk.kind === 'jump' ? 1 + G.perk.value / 100 : 1;
    G.grav = f.gravity * (G.perk.kind === 'jump' ? 0.86 : 1);
    G.jumpV = launchSpeed(f.jump * nimbus, G.grav);
    G.springV = launchSpeed(SPRING_H, G.grav);
    G.laneTime = f.lane;
  }
  function passToasts(paid) {
    for (const p of paid || []) {
      audio.play('trophy');
      ui.toast({ ic: 'pass', tone: 'gold', title: `Route Pass tier ${p.tier}!`, sub: rewardText(p.reward) });
    }
    if (paid?.some((p) => p.reward.skin != null)) hero.setSkin(C.SKINS[S().skins.sel]);
  }

  function applySettings() {
    const st = S().settings;
    audio.setSound(st.sound);
    audio.setMusic(st.music);
    world.setQuality(st.quality);
    const t = tier();
    fx.setQuality(t.fx);
    setOutlines(t.ink);
    post.enable(t.post);
    resize();
  }

  // ---------- run lifecycle ----------
  function beginRun() {
    if (G.mode === 'playing' || G.mode === 'dying' || G.mode === 'revive') return;
    const s = S();
    const use = (k) => s.loadout[k] && s.items[k] > 0;
    G.useHeadstart = use('headstart');
    G.useBooster = use('booster');
    G.reviveAllowed = use('revive');
    G.useScooter = use('scooter');
    if (G.useScooter) s.items.scooter--;
    if (G.useHeadstart) s.items.headstart--;
    if (G.useBooster) s.items.booster--;
    save.persist();
    startRun();
  }

  function startRun() {
    audio.unlock();
    ui.closeSheet();
    const s = S();
    const d0 = T.stageStart(debugStage);
    resetPlayer();
    hero.setModel(s.selected, outfitOf(s.selected));
    hero.reset();
    hero.setSkin(C.SKINS[s.skins.sel]);
    G.perk = M.perk(s);
    applyFeel();
    G.tut = s.tutorialDone ? 0 : 1;
    // a brand-new courier gets the scripted opening (near-miss, gentle Clank sweep, Rooftop Run)
    G.opening = !s.tutorialDone && debugStage === 1 && !forcePiece;
    const base = T.entrySpeed(debugStage);
    Object.assign(G, {
      d: d0, d0, run: 0, score: 0, cells: 0, gems: 0, streak: 0, invulnT: 0, shake: 0, base, speed: base * F().speed,
      stage: debugStage, revivesPaid: 0, tokenUsed: false, dashTo: G.useHeadstart ? d0 + C.HEADSTART_M : -1, wasHyper: false,
      shieldHits: 0, missionT: 0, toasted: [false, false, false],
      mult: C.scoreMultiplier(s.missions.tier, s.level, G.useBooster),
      stats: { jumps: 0, gates: 0, powers: 0, lanes: 0, rolls: 0, bestCombo: 0, escapes: 0, caught: 0, scooter: G.useScooter ? 1 : 0, near: 0, shook: 0, pieces: 0, rivals: 0 },
      combo: { n: 0, last: -99 }, comboM: 1, introT: 0, rumbleT: 0.4, caughtBy: false,
      countT: 0, countStep: -1, hitStop: 0, slowT: 0, slowCd: 0, chroma: 0, lastClose: -9, sweepT: 0, bannerT: -1,
      piece: null, slick: false, practiceUsed: false,
    });
    G.attack = { plan: null, phase: 'idle', t: 0, lanes: [], crateS: 0, ok: true, sweepK: 0 };
    G.race = { on: false, lead: 0, won: false, lane: 0, sparks: 0 };
    rival.show(false);
    audio.lockTempo(0);
    world.setRain?.(0);
    if (G.useScooter) {
      P.scooter = C.SCOOTER_TIME;
      hero.ride(true);
    }
    chase.start();
    clankPos.x = 0;
    fx.clear();
    G.doneAtStart = M.missions(s).map((m) => m.done);
    entities.reset(fixedSeed ?? (Math.random() * 2 ** 31) >>> 0, d0, T.START_S + (forcePiece ? 70 : 0), { speedMul: F().speed, opening: G.opening, first: forcePiece });
    // the personal-best ghost line (from the longest run so far)
    const best = s.stats.bestMeters;
    G.ghostAt = best >= 60 ? d0 + best : -1;
    G.ghostDone = false;
    entities.setGhost(G.ghostAt, best);
    entities.spawn(d0);
    const theme = T.themeOf(G.stage);
    world.setTheme(theme, true);
    world.reset(d0);
    audio.song(theme, 'run');
    audio.setIntensity(0.15);
    // 3-2-1-GO: the courier strikes a pose, Clank revs behind them
    G.mode = 'countdown';
    ui.show('hud');
    ui.tutorial(0);
    ui.clearBanner();
    if (G.useBooster) ui.toast({ ic: 'booster', tone: 'gold', title: 'Score Booster on', sub: `Multiplier x${fmtMult(G.mult)} this run` });
    ui.letters(M.wordStatus(s, today()));
    ui.combo(0, 0, 1);
    ui.chain(0);
    ui.race(null);
    last = performance.now();
  }

  /** Countdown tick (real time): 3, 2, 1, GO, then the run starts. */
  function updateCountdown(dt) {
    G.countT += dt;
    const step = Math.floor(G.countT / COUNT_STEP);
    if (step !== G.countStep) {
      G.countStep = step;
      if (step < 3) {
        ui.countdown(String(3 - step), step === 0 ? (G.opening ? 'Swipe to dodge. Clank is right behind you.' : 'Clank is right behind you') : '');
        audio.play('count');
        hero.pop();
        if (step === 0) audio.play('roar');
        vibrate(8);
      } else if (step === 3) {
        ui.countdown('GO');
        audio.play('go');
        audio.play('roar');
        G.shake = 0.35;
        vibrate([20, 30, 40]);
        goRun();
      }
    }
  }
  function goRun() {
    G.mode = 'playing';
    G.introT = INTRO_CAM;
    G.bannerT = 0.75;
    ui.tutorial(G.tut);
    audio.play('start');
    if (G.useHeadstart) {
      audio.play('hyper');
      chase.push(8);
    }
    if (G.useScooter) {
      audio.play('scooter');
      chase.push(6);
    }
    setTimeout(() => G.mode !== 'countdown' && ui.countdown(''), 650);
    last = performance.now();
  }

  function pause() {
    if (G.mode !== 'playing' && G.mode !== 'countdown') return;
    G.pausedFrom = G.mode;
    G.mode = 'paused';
    ui.show('pause');
    audio.suspend();
  }

  function resume() {
    if (G.mode !== 'paused') return;
    ui.closeSheet();
    audio.unlock();
    G.mode = G.pausedFrom === 'countdown' ? 'countdown' : 'playing';
    last = performance.now();
    ui.show('hud');
  }

  function goHome() {
    G.mode = 'menu';
    entities.clear();
    resetPlayer();
    hero.reset();
    G.d = 0;
    G.dashTo = -1;
    world.setTheme(0, true);
    world.setRain?.(0);
    world.reset(0);
    chase.hide();
    fx.clear();
    rival.show(false);
    audio.lockTempo(0);
    audio.setIntensity(0);
    audio.song(0, 'menu');
    audio.unlock();
    ui.tutorial(0);
    ui.chase(0);
    ui.clearBanner();
    ui.closeSheet();
    ui.show('menu');
    setTab('home');
  }

  const SOLID = new Set(['pod', 'roller', 'slider']);
  /** After a forgiven hit on something solid, hop the courier into the nearest open lane (never ghost through a pod). */
  function sidestep(cause) {
    if (!SOLID.has(cause)) return;
    const open = [0, 1, 2].filter((l) => !entities.obstacles.some((o) => T.meetLane(o) === l && T.blocksAtMeet(o) && o.s + o.len > G.d - 1 && o.s < G.d + 14));
    if (!open.length) return;
    const to = open.sort((a, b) => Math.abs(a - P.lane) - Math.abs(b - P.lane))[0];
    if (to === P.lane) return;
    P.laneFrom = P.lane;
    P.lane = to;
    P.xFrom = P.x;
    P.xTo = T.laneX(to);
    P.laneT = 0;
  }
  /** A deadly hit. Shield, then scooter, soak it up; otherwise the courier goes down and Clank lunges. */
  function crash(cause) {
    if (god) return false;
    if (P.power.shield > 0) {
      G.shieldHits--;
      if (G.shieldHits <= 0) P.power.shield = 0;
      G.invulnT = INVULN_TIME;
      G.shake = 0.35;
      sidestep(cause);
      audio.play('shield');
      vibrate(40);
      return false;
    }
    if (P.scooter > 0) {
      P.scooter = 0;
      hero.scooterBreak();
      G.invulnT = INVULN_TIME;
      sidestep(cause);
      G.shake = 0.5;
      audio.play('scooterBreak');
      vibrate(60);
      ui.toast({ ic: 'scooter', tone: 'bad', title: 'Scooter took the hit', sub: 'You are on foot now.' });
      return false;
    }
    if (G.opening && G.run < 34) {
      // the scripted first run forgives: a knock, not a crash, so the opening plays out
      G.invulnT = 1.3;
      G.shake = 0.5;
      sidestep(cause);
      hero.stumble();
      audio.play('bump');
      vibrate(40);
      if (!G.practiceUsed) ui.toast({ ic: 'check', tone: 'good', title: 'Shake it off!', sub: 'First shift is on the house. Keep running.' });
      G.practiceUsed = true;
      return false;
    }
    G.mode = 'dying';
    G.dyingT = 0;
    G.cause = cause;
    G.caughtBy = cause === 'caught';
    // impact juice: hit-stop, screen punch + shake, chromatic flash (High), debris, thud + rumble
    G.hitStop = HIT_STOP;
    G.shake = 0.95;
    G.chroma = 1;
    camFx.punch = 1;
    G.slowT = 0;
    fx.debris(P.x, P.y + 0.4, -0.8, DEBRIS[cause] || '#c98a4a');
    chase.lunge();
    audio.play('thud');
    audio.play('rumble');
    if (G.caughtBy) {
      G.stats.caught++;
      hero.caught();
      audio.play('caught');
      ui.caught();
    } else {
      hero.crash();
      audio.play('crash');
    }
    endAttack(true);
    vibrate(G.caughtBy ? [80, 60, 160] : [120, 40, 200]);
    resetCombo();
    return true;
  }
  const DEBRIS = { pod: '#7b5cff', barrier: '#ff8a2b', gate: '#ff3d6e', roller: '#c06c3e', slider: '#dcefff', laser: '#ff2a4a', crate: '#c98a4a', caught: '#e3a83c', gap: '#9a8ab8' };

  function reviveOffer() {
    const s = S();
    const tokenOk = G.reviveAllowed && !G.tokenUsed && s.items.revive > 0;
    const cost = C.reviveGems(G.revivesPaid);
    const gemsOk = G.revivesPaid < 4 && s.gems >= cost;
    return { tokens: s.items.revive, tokenOk, cost, gemsOk };
  }

  function afterDeath() {
    const offer = reviveOffer();
    if (!offer.tokenOk && !offer.gemsOk) return gameOver();
    G.mode = 'revive';
    ui.revive(offer, () => act('rv-skip'));
  }

  function doRevive(token) {
    if (G.mode !== 'revive') return;
    const s = S();
    const offer = reviveOffer();
    if (token && offer.tokenOk) {
      s.items.revive--;
      G.tokenUsed = true;
    } else if (!token && offer.gemsOk) {
      s.gems -= offer.cost;
      G.revivesPaid++;
    } else return;
    save.persist();
    entities.clearAhead(G.d - 6, G.d + 50);
    hero.revive();
    hero.reset();
    Object.assign(P, { y: 0, vy: 0, grounded: true, floor: 0, rollT: 0, jumpBuf: 0, scooter: 0 });
    chase.hide();
    ui.chase(0);
    endAttack(true);
    G.invulnT = REVIVE_INVULN;
    G.mode = 'playing';
    ui.show('hud');
    audio.play('power');
    vibrate(30);
    last = performance.now();
  }

  /** Bank the run into the save; returns applyRun's summary. */
  function finishRun() {
    const s = S();
    const score = Math.floor(G.score);
    const stats = liveStats();
    const res = M.applyRun(s, { score, meters: stats.meters, cells: G.cells, gems: G.gems, stats, today: week() });
    s.tutorialDone = true;
    save.persist();
    levelToast(res.levelUps);
    trophyToasts(res.unlocked);
    passToasts(res.pass);
    res.week.forEach((fresh, i) => fresh && ui.toast({ ic: 'week', tone: 'good', title: 'Weekly challenge done!', sub: M.weeklyStatus(s, week())[i].text }));
    return { score, stats, res };
  }

  function gameOver() {
    G.mode = 'over';
    const { score, stats, res } = finishRun();
    const ms = M.missions(S());
    const pass = M.passStatus(S());
    const frac = (p) => (p.need ? p.into / p.need : 1);
    ui.results({
      score,
      isBest: res.isBest,
      cause: CAUSES[G.cause],
      stage: G.stage,
      caught: G.caughtBy,
      tally: [
        { ic: 'flag', label: 'Distance', value: stats.meters, suffix: ' m' },
        { ic: 'cell', label: 'Sparks', value: G.cells },
        { ic: 'combo', label: 'Best combo', value: G.stats.bestCombo },
        { ic: 'near', label: 'Near-misses', value: G.stats.near },
        { ic: 'clank', label: 'Shook Clank', value: G.stats.shook + G.stats.escapes },
        { ic: 'star', label: 'XP', value: res.xp },
      ],
      pass: { tier: pass.tier, before: res.passBefore.tier, done: pass.done, frac: frac(pass), fromFrac: pass.tier > res.passBefore.tier ? 0 : frac(res.passBefore), gained: res.passXp },
      goal: M.nextGoal(S(), { meters: stats.meters }),
      missions: ms.map((m) => ({ text: m.text, progress: m.progress, target: m.target, done: m.done })),
    });
    ui.show('over');
    if (res.isBest) {
      audio.play('levelup');
      vibrate([30, 50, 30]);
    }
    refresh();
  }

  function quitRun() {
    if (G.mode !== 'paused') return;
    finishRun();
    goHome();
  }

  const liveStats = () => ({
    ...G.stats,
    cells: G.cells,
    meters: Math.floor(G.d - G.d0),
    score: Math.floor(G.score),
    stage: G.stage,
    combo: G.stats.bestCombo, // weekly "chain an n-trick combo"
  });

  function checkMissions() {
    const ms = M.missions(S(), liveStats());
    ms.forEach((m, i) => {
      if (m.done && !G.doneAtStart[i] && !G.toasted[i]) {
        G.toasted[i] = true;
        audio.play('claim');
        ui.toast({ ic: 'missions', tone: 'good', title: 'Job done!', sub: m.text });
      }
    });
  }

  // ---------- actions ----------
  /**
   * Try one buffered action now. false keeps it in the input buffer (up to BUFFER s), so a
   * swipe made just before landing, or while recoiling from a bump, still fires.
   */
  function tryAction(a) {
    if (a === 'left' || a === 'right') return changeLane(a === 'left' ? -1 : 1);
    if (a === 'up') return jump();
    if (a === 'down') return roll();
    return true;
  }
  function changeLane(dir) {
    if (P.bounceT > 0) return false;
    const target = P.lane + dir;
    if (target < 0 || target >= T.LANES) return true; // nowhere to go: drop it
    if (P.laneT < 1) return false; // lane by lane: a swipe mid-change stays buffered until this one lands
    P.laneFrom = P.lane;
    P.leftLane = P.lane;
    P.leftAt = G.run;
    P.lane = target;
    P.xFrom = P.x;
    P.xTo = T.laneX(target);
    P.laneT = 0;
    G.stats.lanes++;
    if (G.slick || world.raining) fx.splash(P.x, Math.max(0, P.floor), 0.8);
    if (G.tut === 1) setTut(2);
    return true;
  }

  function doJump() {
    P.vy = P.power.spring > 0 ? G.springV : G.jumpV;
    P.grounded = false;
    P.jumped = true;
    P.slam = false;
    P.rollT = 0; // a slide chains straight into a jump
    G.stats.jumps++;
    hero.jump(P.power.spring > 0 || P.scooter > 0);
    audio.play('jump');
    if (G.tut === 2) setTut(3);
  }

  function jump() {
    if (isHyper()) return true;
    if (canJump(P.grounded, P.airT, P.jumped)) {
      doJump();
      return true;
    }
    return false; // in the air: wait in the buffer for touchdown
  }

  function roll() {
    if (isHyper()) return true;
    if (!P.grounded) {
      P.vy = Math.min(P.vy, SLAM_V); // slam down hard
      P.slam = true;
    }
    P.rollT = ROLL_TIME;
    P.rollAt = G.run;
    hero.rollNow();
    G.stats.rolls++;
    audio.play('roll');
    if (G.tut === 3) setTut(0);
    return true;
  }

  function setTut(step) {
    G.tut = step;
    ui.tutorial(step);
    if (step === 0) ui.toast({ ic: 'check', tone: 'good', title: "You've got this", sub: 'Grab Sparks. Keep ahead of Clank.' });
  }

  /** @param {import('./input.js').Action} a */
  function onAction(a) {
    audio.unlock();
    if (G.mode === 'menu') {
      if (ui.tab === 'chars' && !ui.sheet && (a === 'left' || a === 'right')) act('char', a === 'left' ? '-1' : '1', document.body);
      else if (a === 'confirm') act(ui.sheet === 'loadout' ? 'go' : ui.sheet ? 'close' : 'play', undefined, document.body);
      return;
    }
    if (G.mode === 'over') {
      if (a === 'confirm') beginRun();
      return;
    }
    if (G.mode === 'paused') {
      if (a === 'confirm' || a === 'pause') resume();
      return;
    }
    if (a === 'pause' && (G.mode === 'playing' || G.mode === 'countdown')) {
      pause();
      return;
    }
    if (G.mode !== 'playing') return;
    if (a === 'left' || a === 'right' || a === 'up' || a === 'down') {
      inputBuf.push(a, G.run);
      inputBuf.drain(G.run, tryAction);
    }
  }

  // ---------- physics ----------
  const laneOf = (x) => Math.max(0, Math.min(T.LANES - 1, Math.round(x / T.LANE_W) + 1));

  function overGap(lane, d) {
    for (const ob of entities.obstacles) {
      if (ob.kind === 'gap' && ob.lane === lane && d > ob.s + 0.2 && d < ob.s + ob.len - 0.2) return true;
    }
    return false;
  }

  /** Highest surface in `lane` at d that the hero (feet at y) can stand on; -20 over a gap. */
  function floorAt(lane, d, y) {
    let f = overGap(lane, d) && !safe() ? -20 : 0;
    for (const ob of entities.obstacles) {
      if (ob.kind !== 'pod' || ob.lane !== lane) continue;
      const h = T.podSurface(ob, d);
      if (h > f && h <= y + STEP) f = h;
    }
    return f;
  }

  /** Would moving sideways into `lane` hit the side of a pod (or a ramp too high to step on)? */
  function sideBlocked(lane, d, y) {
    for (const ob of entities.obstacles) {
      if (ob.kind !== 'pod' || ob.lane !== lane) continue;
      const front = T.podFront(ob);
      if (d + HALF_D * 0.6 > front && d - HALF_D * 0.6 < ob.s + ob.len && y < T.POD_H - STEP) return true;
      if (ob.ramp && d >= ob.s && d < front && T.podSurface(ob, d) > y + STEP) return true;
    }
    return false;
  }

  /** @returns {keyof typeof CAUSES | null} */
  function hitTest(d) {
    const top = P.y + (P.rollT > 0 ? ROLL_H : STAND_H);
    for (const ob of entities.obstacles) {
      if (ob.kind === 'gap') continue;
      const ox = ob.kind === 'slider' ? T.sliderX(ob, d) : T.laneX(ob.lane);
      if (Math.abs(P.x - ox) >= HIT_X) continue;
      const front = ob.kind === 'pod' ? T.podFront(ob) : ob.kind === 'roller' ? T.rollerS(ob, d) : ob.s;
      const back = ob.kind === 'roller' ? front + ob.len : ob.s + ob.len;
      if (d + HIT_D <= front || d - HIT_D >= back) continue;
      switch (ob.kind) {
        case 'crate':
          if (P.y < T.CRATE_H - 0.2) return 'crate';
          break;
        case 'pod':
          if (P.y < T.POD_H - STEP) return 'pod';
          break;
        case 'barrier':
          if (P.y < T.BARRIER_H - 0.2) return 'barrier';
          break;
        case 'gate':
          if (top > T.GATE_BOTTOM + 0.05) return 'gate';
          break;
        case 'roller':
          if (P.y < T.ROLLER_H - STEP) return 'roller';
          break;
        case 'slider':
          if (P.y < T.SLIDER_H - STEP) return 'slider';
          break;
        case 'laser':
          if (T.laserOn(ob, d)) return 'laser';
          break;
        default:
          break;
      }
    }
    return null;
  }

  /** Side bump: Clank closes in; a second bump while he is close gets you caught. */
  function stumble(force = false) {
    G.shake = 0.4;
    hero.stumble();
    audio.play('bump');
    vibrate(30);
    resetCombo();
    if (safe() && !force) return;
    if (chase.stumble() === 'caught') {
      if (!crash('caught')) {
        chase.release(); // a shield or the scooter shook him off
        ui.chase(0);
      }
      return;
    }
    G.shake = 0.75;
    G.rumbleT = 0;
    ui.chaseWarn();
    vibrate([40, 30, 60]);
  }

  // ---------- combo ----------
  function resetCombo() {
    G.combo = { n: 0, last: -99 };
    G.comboM = 1;
    ui.combo(0, 0, 1);
  }
  /** @param {'jump'|'roll'|'near'} kind */
  function trick(kind) {
    G.combo = C.comboAdd(G.combo, G.run);
    const n = G.combo.n;
    G.stats.bestCombo = Math.max(G.stats.bestCombo, n);
    G.comboM = C.comboMult(n);
    const word = C.comboWord(n);
    ui.combo(n, 1, G.comboM, kind);
    if (word) {
      ui.comboPop(word, n, G.comboM);
      audio.play('combo', Math.floor(n / 3));
      vibrate(15);
    }
  }
  /**
   * A near-miss: a brief slow-mo, a whoosh, a "CLOSE!" popup and two tricks of combo.
   * @param {'dodge'|'hop'|'slide'} kind
   */
  function nearMiss(kind) {
    trick('near');
    if (G.run - G.lastClose < 0.5) return; // a burst of them still counts, but shouts once
    G.lastClose = G.run;
    G.stats.near++;
    trick('near');
    if (G.slowCd <= 0) {
      G.slowT = SLOW_T;
      G.slowCd = 1.1;
    }
    G.chroma = Math.max(G.chroma, 0.45);
    if (G.perk.kind === 'close') G.cells += G.perk.value;
    ui.closePop('CLOSE!', kind === 'hop' ? 'Tight hop' : kind === 'slide' ? 'Late slide' : G.perk.kind === 'close' ? `+${G.perk.value} Sparks` : 'Near-miss');
    audio.play('whoosh');
    vibrate(14);
  }
  const JUMP_TRICK = new Set(['barrier', 'gap', 'crate']);
  const DODGE_TRICK = new Set(['pod', 'roller', 'slider', 'barrier', 'gate', 'laser', 'crate']);
  const TOP = { barrier: T.BARRIER_H, crate: T.CRATE_H };
  /** Score tricks for every obstacle the hero has just cleared. */
  function scoreTricks(d, hyper) {
    for (const ob of entities.obstacles) {
      if (ob.passed) continue;
      const back = ob.kind === 'roller' ? T.rollerS(ob, d) + ob.len : ob.s + ob.len;
      if (d - HALF_D <= back) continue;
      ob.passed = true;
      if (hyper || G.mode !== 'playing') continue;
      const lane = T.meetLane(ob);
      const ox = ob.kind === 'slider' ? T.sliderX(ob, d) : T.laneX(ob.lane);
      if (Math.abs(P.x - ox) < HIT_X) {
        if (ob.kind === 'gate' && P.rollT > 0) {
          trick('roll');
          if (G.run - P.rollAt < 0.3) nearMiss('slide');
        } else if (JUMP_TRICK.has(ob.kind) && !P.grounded && P.y > 0.35) {
          trick('jump');
          if (TOP[ob.kind] && P.y - TOP[ob.kind] < 0.45) nearMiss('hop');
        }
      } else if (DODGE_TRICK.has(ob.kind) && P.leftLane === lane && (ob.kind !== 'laser' || T.laserOn(ob, ob.s))) {
        const since = G.run - P.leftAt;
        if (since < (G.opening ? NEAR_MISS : CLOSE)) nearMiss('dodge');
        else if (since < NEAR_MISS) trick('near');
      }
    }
  }

  function bounce() {
    const back = P.laneFrom;
    P.lane = back;
    P.xFrom = P.x;
    P.xTo = T.laneX(back);
    P.laneT = 0;
    P.bounceT = 0.12; // swipes during the recoil wait in the buffer
    stumble();
  }

  const x2 = () => (P.power.x2 > 0 ? 2 : 1);

  function collectCell() {
    G.cells++;
    fx.burst(P.x, P.y + 0.9, -0.4, '#ffd84a', 4);
    G.score += 5 * G.mult * x2() * G.comboM;
    G.streak = G.time - G.lastCell < 0.45 ? G.streak + 1 : 0;
    G.lastCell = G.time;
    audio.play('cell', G.streak);
    ui.chain(G.streak + 1);
    if (G.race.on) G.race.sparks++;
    if (G.perk.kind === 'gems' && Math.random() * 100 < G.perk.value) {
      G.gems++;
      audio.play('gem');
    }
  }

  function givePower(kind) {
    const dur = M.powerDuration(S(), kind);
    P.power[kind] = dur;
    P.powerMax[kind] = dur;
    if (kind === 'shield') G.shieldHits = G.perk.kind === 'shield' && G.perk.level >= 5 ? 2 : 1;
    G.stats.powers++;
    audio.play(kind === 'hyper' ? 'hyper' : 'power');
    vibrate(20);
    if (kind === 'hyper') pushClank();
  }
  /** Hyper Dash and the scooter shove Clank far back (and call off a telegraphed attack). */
  function pushClank() {
    chase.push(8);
    ui.chase(0);
    if (G.attack.phase === 'warn' || G.attack.phase === 'hit') {
      endAttack(true);
      ui.attackResult('Clank shoved back!', true, 'hyper');
    }
  }

  function pickups(d, hyper) {
    const cy = P.y + (P.rollT > 0 ? 0.4 : 0.75);
    const near = (s, x, y, rs, rx, ry) => Math.abs(s - d) <= rs && Math.abs(x - P.x) <= rx && (hyper || Math.abs(y - cy) <= ry);
    const cells = entities.cells;
    for (let i = cells.length - 1; i >= 0; i--) {
      const c = cells[i];
      if (c.pulled || !near(c.s, c.x, c.y, 0.9, 0.95, 1.0)) continue;
      entities.removeCell(i);
      collectCell();
    }
    const powers = entities.powers;
    for (let i = powers.length - 1; i >= 0; i--) {
      const p = powers[i];
      if (!near(p.s, T.laneX(p.lane), p.y, 1.0, 1.1, 1.3)) continue;
      givePower(p.kind);
      fx.burst(P.x, P.y + 0.9, -0.4, POWER_COLORS[p.kind], 14);
      entities.removePower(i);
    }
    const gems = entities.gems;
    for (let i = gems.length - 1; i >= 0; i--) {
      const g = gems[i];
      if (!near(g.s, T.laneX(g.lane), g.y, 1.0, 1.1, 1.3)) continue;
      G.gems++;
      entities.removeGem(i);
      fx.burst(P.x, P.y + 0.9, -0.4, '#ff5fc8', 10);
      audio.play('gem');
      vibrate(20);
    }
    const letters = entities.letters;
    for (let i = letters.length - 1; i >= 0; i--) {
      const l = letters[i];
      if (!near(l.s, T.laneX(l.lane), l.y, 1.0, 1.15, 1.4)) continue;
      entities.removeLetter(i);
      fx.burst(P.x, P.y + 1, -0.4, '#fff1dc', 12);
      const idx = M.collectLetter(S(), today());
      if (idx < 0) continue;
      save.persist(); // letters persist across runs today, even if this run ends badly
      const w = M.wordStatus(S(), today());
      ui.letters(w, idx);
      audio.play(w.done ? 'word' : 'letter');
      vibrate(25);
      if (w.done) ui.toast({ ic: 'word', tone: 'good', title: `You spelled ${w.word}!`, sub: `Claim ${C.WORD_GEMS} Gems on the home screen.` });
    }
  }

  function step(h, v, hyper) {
    G.d += v * h;
    const voltBonus = G.perk.kind === 'distance' ? 1 + G.perk.value / 100 : 1;
    G.score += v * h * G.mult * x2() * voltBonus * G.comboM; // 1 point per metre at x1
    const d = G.d;

    inputBuf.drain(G.run, tryAction);
    P.bounceT = Math.max(0, P.bounceT - h);
    if (P.laneT < 1) {
      // snappy ease-out; on Slick Street it takes longer and slides past the lane a little
      P.laneT = Math.min(1, P.laneT + h / (G.slick ? G.laneTime * 1.7 : G.laneTime));
      const u = P.laneT;
      const e = G.slick ? 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2 : 1 - (1 - u) ** 3;
      P.x = P.xFrom + (P.xTo - P.xFrom) * e;
      if (P.lane !== P.laneFrom && Math.abs(P.x - T.laneX(P.lane)) < SIDE_X && sideBlocked(P.lane, d, P.y)) {
        bounce();
        if (G.mode !== 'playing') return;
      }
    }

    P.rollT = Math.max(0, P.rollT - h);
    if (hyper) {
      P.y += (HYPER_Y - P.y) * Math.min(1, h * 8);
      P.vy = 0;
      P.grounded = false;
      P.rollT = 0;
      P.floor = Math.max(0, floorAt(laneOf(P.x), d, P.y));
    } else {
      // fast rise, a short hang at the apex, a faster fall; a slam drops like a stone
      P.vy -= (P.slam ? G.grav * 2 : gravityAt(P.vy, G.grav)) * h;
      P.y += P.vy * h;
      P.floor = floorAt(laneOf(P.x), d, P.y);
      if (P.y <= P.floor) {
        if (!P.grounded) {
          const k = Math.min(1, -P.vy / 26);
          hero.land(P.slam ? 1 : k);
          camFx.dipV -= (P.slam ? 1.6 : k) * 2.6;
          fx.land(P.x, P.floor, P.slam ? 1 : k, DUST[T.themeOf(G.stage)]);
          if (world.raining || G.slick) fx.splash(P.x, P.floor, 0.6 + k);
          if (P.slam) {
            // slam landing: impact, then the slide carries on
            G.shake = Math.max(G.shake, 0.3);
            audio.play('slam');
            vibrate(18);
            P.rollT = ROLL_TIME;
            P.rollAt = G.run;
            hero.rollNow();
          }
        }
        P.y = P.floor;
        P.vy = 0;
        P.grounded = true;
        P.airT = 0;
        P.jumped = false;
        P.slam = false;
        inputBuf.drain(G.run, tryAction); // a jump swiped just before touchdown fires now
      } else if (P.y > P.floor + 0.02) {
        P.grounded = false;
        P.airT += h; // coyote time counts from here
      }
      if (P.y < -0.6 && crash('gap')) return;
      if (P.y < -0.6) {
        P.y = 0; // shield saved us: pop back up onto the road
        P.vy = 0;
      }
    }

    if (!hyper && !safe()) {
      const hit = hitTest(d);
      if (hit && crash(hit)) return;
    }
    scoreTricks(d, hyper);
    for (const ob of entities.obstacles) {
      if (ob.kind !== 'gate' || ob.done || d - HALF_D <= ob.s + ob.len) continue;
      ob.done = true;
      if (Math.abs(P.x - T.laneX(ob.lane)) < HIT_X && P.rollT > 0) G.stats.gates++;
    }
    pickups(d, hyper);
  }

  /** Magnet (and Hyper Dash) pull nearby cells off the track; pulled cells fly to the hero. */
  function magnet(dt, hyper) {
    const cells = entities.cells;
    const cy = P.y + 0.75;
    const pulling = P.power.magnet > 0 || hyper;
    const range = hyper ? 45 : MAGNET_RANGE;
    let trails = true;
    for (let i = cells.length - 1; i >= 0; i--) {
      const c = cells[i];
      if (!c.pulled) {
        const ahead = c.s - G.d;
        if (!pulling || ahead > range || ahead < -1) continue;
        Object.assign(c, { pulled: true, px: c.x, py: c.y, pz: -ahead });
      }
      const dx = P.x - c.px;
      const dy = cy - c.py;
      const dz = -c.pz;
      const dist = Math.hypot(dx, dy, dz);
      if (trails) trails = fx.trail(dt, c.px, c.py, c.pz); // magnet trail
      const move = (G.speed * (hyper ? HYPER_MUL : 1) + 28) * dt;
      if (dist <= Math.max(move, 0.7)) {
        entities.removeCell(i);
        collectCell();
        continue;
      }
      c.px += (dx / dist) * move;
      c.py += (dy / dist) * move;
      c.pz += (dz / dist) * move;
    }
  }

  // ---------- camera ----------
  const camPos = new Vector3(1.15, 1.85, 5.0);
  const camLook = new Vector3(0, 1.05, 0);
  const tgtPos = new Vector3();
  const tgtLook = new Vector3();
  const introPos = new Vector3();
  const introLook = new Vector3();
  let runFov = 70;
  /** Camera juice: landing dip (spring), FOV kick on boosts, roll on lane changes. */
  const camFx = { dip: 0, dipV: 0, fovK: 0, roll: 0, punch: 0 };

  /** Vertical FOV that keeps ~50 degrees horizontally, so all three lanes fit in portrait. */
  const fitFov = (aspect) => {
    const v = (2 * Math.atan(Math.tan((50 * Math.PI) / 360) / aspect) * 180) / Math.PI;
    return Math.min(92, Math.max(56, v));
  };

  function updateCamera(dt) {
    const menu = G.mode === 'menu';
    if (menu && ui.tab === 'chars') {
      // Close enough to read faces; the courier stands in the band between title and card.
      tgtPos.set(0, 1.35, 4.2);
      tgtLook.set(0, 0.55, 0);
    } else if (menu) {
      tgtPos.set(1.15, 1.85, 5.0);
      tgtLook.set(0, 1.05, 0);
    } else if (G.mode === 'countdown' || (G.mode === 'paused' && G.pausedFrom === 'countdown')) {
      // 3-2-1: in front of the courier, Clank revving right behind them
      tgtPos.set(P.x + 1.7, 1.55, -4.3);
      tgtLook.set(P.x * 0.6 + 0.15, 1.05, 1.6);
    } else if (G.mode === 'dying' || G.mode === 'revive' || G.mode === 'over') {
      // Swing round in front of the courier so Clank's lunge reads face-on.
      tgtPos.set(P.x + 2.4, 2.3 + Math.max(0, P.floor), -6.4);
      tgtLook.set(P.x * 0.6, 1.3 + Math.max(0, P.floor), 1.8);
    } else {
      const floor = Math.max(0, P.floor);
      const lift = floor * 0.75 + Math.max(0, P.y - floor) * 0.2;
      // While Clank is close the camera climbs and backs off and looks down more steeply, so
      // his roof and steam sit below the runner on screen (plus he fades if he still overlaps).
      const dg = chase.mode === 'intro' ? 1 : Math.max(chase.danger(), chase.gap < 6 ? 0.6 : 0);
      // v5: lower and a touch closer than v4 (4.35 / 5.25) to sell the speed; Feel can move it
      tgtPos.set(P.x * 0.42, F().cam + lift + dg * 2.7, 4.75 + dg * 1.7);
      tgtLook.set(P.x * 0.5, 0.55 + lift * 0.8, -15 + dg * 5);
      if (G.sweepT > 0) {
        // stage change: a quick cinematic swing out to the side and back, gameplay never stops
        const u = 1 - G.sweepT / 1.3;
        const w = Math.sin(u * Math.PI);
        tgtPos.x += w * 3.4;
        tgtPos.y += w * 1.1;
        tgtPos.z -= w * 1.2;
        tgtLook.x -= w * 1.2;
      }
      if (G.introT > 0) {
        // Run start: begin beside the courier with Clank looming behind, then swing to the chase view.
        const u = G.introT / INTRO_CAM;
        const w = u * u * (3 - 2 * u);
        tgtPos.lerp(introPos.set(P.x + 1.7, 1.55, -4.3), w);
        tgtLook.lerp(introLook.set(0.15, 1.05, 1.6), w);
      }
    }
    // hit-stop freezes the framing on the impact (only the punch and shake move)
    const k = G.hitStop > 0 ? 0 : 1 - Math.exp(-dt * (menu ? 3 : G.mode === 'dying' ? 4 : G.mode === 'countdown' ? 10 : 7));
    camPos.lerp(tgtPos, k);
    camLook.lerp(tgtLook, k);
    // FOV widens with speed and kicks out during Hyper Dash / Head Start; a crash punches in
    const boost = G.mode === 'playing' ? (isHyper() ? 1 : 0) : 0;
    camFx.fovK += (boost - camFx.fovK) * (1 - Math.exp(-dt * (boost ? 5 : 2.5)));
    camFx.punch = Math.max(0, camFx.punch - dt * 3.2);
    const speedK = G.mode === 'playing' ? Math.min(1, G.speed / 46) : 0;
    const fov = menu ? MENU_FOV : runFov + speedK * 6 + camFx.fovK * 11 - camFx.punch * 9;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov += (fov - camera.fov) * Math.max(k, 1 - Math.exp(-dt * (camFx.punch > 0 ? 30 : 6)));
      camera.updateProjectionMatrix();
    }
    camFx.dipV += (-90 * camFx.dip - 12 * camFx.dipV) * dt;
    camFx.dip += camFx.dipV * dt;
    camera.position.copy(camPos);
    camera.position.y += camFx.dip * 0.5;
    if (G.shake > 0) {
      G.shake = Math.max(0, G.shake - dt * 1.6);
      const a = G.shake * 0.35;
      camera.position.x += (Math.random() - 0.5) * a;
      camera.position.y += (Math.random() - 0.5) * a;
    }
    camera.lookAt(camLook);
    const rollTo = G.mode === 'playing' ? -P.laneVel * 0.0035 : 0;
    camFx.roll += (rollTo - camFx.roll) * (1 - Math.exp(-dt * 10));
    camera.rotateZ(camFx.roll);
  }

  // ---------- frame ----------
  /** @type {import('./hero.js').HeroFrame} */
  const heroFrame = {
    time: 0, running: false, speed: 0, x: 0, y: 0, floor: 0, grounded: true, vy: 0,
    rolling: false, laneVel: 0, facing: Math.PI, spring: false, shield: false, hyper: false, invuln: 0, spinY: 0,
  };
  const powerFracs = { magnet: 0, spring: 0, shield: 0, x2: 0, hyper: 0, scooter: 0 };
  const rivalFrame = { x: 0, z: 0, speed: 0, time: 0 };

  // ---------- v5: Clank's attacks ----------
  const attackRnd = T.mulberry32(0x5eed);
  /** Plan the next attack around the set pieces ahead and ask the road to clear its stretch. */
  function planNext(minAhead) {
    const st = T.stageAt(G.d);
    const avoid = [...T.pieceWindows(st, F().speed), ...T.pieceWindows(st + 1, F().speed)];
    const plan = planAttack({ d: G.d, stage: st, rnd: attackRnd, speedMul: F().speed, avoid, minAhead });
    setPlan(plan);
  }
  function setPlan(plan) {
    G.attack = { plan, phase: 'idle', t: 0, lanes: [], crateS: 0, ok: true, sweepK: 0 };
    if (plan.quiet) entities.quiet(plan.quiet[0], plan.quiet[1]);
  }
  /** Drop the current attack (crash, revive, Hyper Dash shove) and plan the next one later. */
  function endAttack(cancel) {
    const A = G.attack;
    if (A.phase !== 'idle' || cancel) {
      chase.stalk(false);
      entities.warnLanes([], 0, 0);
      ui.surge(false);
      if (A.phase === 'warn' || cancel) ui.clearWarn();
    }
    G.attack = { plan: null, phase: 'idle', t: 0, lanes: [], crateS: 0, ok: true, sweepK: 0 };
  }
  /** Escaped an attack cleanly: Sparks, two tricks of combo and a stamp. */
  function shookClank() {
    const bonus = ATTACK.BONUS(G.stage);
    G.cells += bonus;
    G.stats.shook++;
    trick('near');
    trick('near');
    ui.clearWarn();
    ui.bigPop('Shook Clank!', `+${bonus} Sparks`, '#5be3a1');
    audio.play('shook');
    vibrate([15, 30, 15]);
    endAttack(false);
  }
  function updateAttack(dt) {
    const A = G.attack;
    if (!A.plan) {
      // the scripted first run brings its own gentle sweep; everyone else gets planned attacks
      if (!G.opening || G.run > 30) planNext(G.run < 20 ? 25 * G.speed : 320);
      return;
    }
    const p = A.plan;
    A.t += dt;
    if (A.phase === 'idle') {
      if (!warnStarts(p, G.d, G.speed)) return;
      if (isHyper() || P.scooter > 0 || chase.pushed || chase.mode !== 'away') {
        // he cannot get at you right now: try again further on
        G.attack.plan = null;
        return;
      }
      A.phase = 'warn';
      A.t = 0;
      const secs = (p.sHit - G.d) / G.speed;
      const [title, sub] = ATTACK_TITLES[p.kind];
      if (p.kind === 'sweep') {
        A.lanes = sweepLanes(P.lane, p.two, attackRnd());
        entities.warnLanes(A.lanes, -4, 7, true);
        ui.attackWarn(title, A.lanes.length > 1 ? 'Get out of the red lanes' : sub, secs);
      } else if (p.kind === 'smash') {
        A.lanes = [P.lane];
        A.crateS = p.sHit + ATTACK.CRATE_LEAD * G.speed;
        entities.warnLanes(A.lanes, G.d + 3, A.crateS + 3); // a red path down the lane to where it lands
        ui.attackWarn(title, sub, secs);
      } else ui.attackWarn(title, sub, secs);
      chase.stalk(true);
      audio.play('siren');
      audio.play('rumble');
      G.shake = Math.max(G.shake, 0.25);
      vibrate([30, 60, 30]);
      return;
    }
    if (A.phase === 'warn' && G.d >= p.sHit) {
      A.phase = 'hit';
      A.t = 0;
      if (p.kind === 'sweep') {
        A.sweepK = 1;
        audio.play('sweep');
        G.shake = Math.max(G.shake, 0.35);
        if (sweptAt(A.lanes, P.x, P.y) && !safe()) {
          A.ok = false;
          stumble(true);
          ui.attackResult('Swept!', false, 'siren');
        }
      } else if (p.kind === 'smash') {
        entities.addCrate(A.lanes[0], A.crateS, G.time, clankPos.x);
        audio.play('crate');
        G.shake = Math.max(G.shake, 0.4);
        ui.clearWarn();
      } else {
        chase.surge(ATTACK.SURGE_TIME);
        ui.surge(true);
        audio.play('roar');
        ui.attackResult('Hold steady!', false, 'clank');
      }
      chase.stalk(false);
      return;
    }
    if (A.phase === 'hit') {
      if (p.kind === 'sweep' && A.t > 0.45) {
        entities.warnLanes([], 0, 0);
        if (A.ok) shookClank();
        else endAttack(false);
      } else if (p.kind === 'smash' && G.d > A.crateS + T.CRATE_LEN + 2) {
        entities.warnLanes([], 0, 0);
        shookClank(); // passed the crate (a crash would have ended the run)
      }
      // surge resolves through chase.update() -> 'surged'
    }
  }

  // ---------- v5: set pieces, the rival, the ghost line ----------
  function startPiece(id) {
    const pc = PIECES[id];
    if (!pc) return;
    G.piece = { id };
    ui.pieceCard(pc.title, pc.sub, pc.color);
    audio.play('piece');
    vibrate(15);
    if (pc.slick) G.slick = true;
    if (pc.rain) world.setRain?.(1);
    if (pc.beat) {
      // lock the tempo so a quarter note = one gate toggle (half a laser period)
      const toggle = T.LASER_PERIOD / 2 / G.speed;
      const ph = ((G.d % (T.LASER_PERIOD / 2)) + T.LASER_PERIOD / 2) % (T.LASER_PERIOD / 2);
      audio.lockTempo(60 / toggle, (T.LASER_PERIOD / 2 - ph) / G.speed);
    }
    if (pc.rival != null) {
      G.race = { on: true, lead: RACE.START_LEAD, won: false, lane: pc.rival, sparks: 0 };
      rival.show(true);
    }
  }
  function endPiece(id) {
    if (!G.piece || G.piece.id !== id) return;
    G.stats.pieces++;
    G.piece = null;
    G.slick = false;
    world.setRain?.(0);
    audio.lockTempo(0);
    if (G.race.on) {
      if (!G.race.won) ui.toast({ ic: 'rival', tone: 'info', title: 'Vex took the drop', sub: 'Chain more Sparks next time to pass him.' });
      G.race.on = false;
    }
  }
  function updateEvents() {
    const ev = entities.events;
    for (let i = ev.length - 1; i >= 0; i--) {
      const e = ev[i];
      const lead = e.type === 'piece' || e.type === 'title' ? 1.4 * G.speed : e.type === 'sweep' ? (ATTACK.WARN + 1) * G.speed : 0;
      if (e.s - G.d > lead) continue;
      ev.splice(i, 1);
      if (e.type === 'piece') startPiece(e.id);
      else if (e.type === 'pieceEnd') endPiece(e.id);
      else if (e.type === 'title') {
        const pc = PIECES[e.id];
        ui.pieceCard(pc.title, pc.sub, pc.color);
        audio.play('piece');
      } else if (e.type === 'sweep' && G.attack.phase === 'idle') {
        // the scripted opening: one gentle one-lane sweep on an empty stretch
        G.attack = { plan: { kind: 'sweep', sHit: e.s, quiet: null, two: false, gentle: true }, phase: 'idle', t: 0, lanes: [], crateS: 0, ok: true, sweepK: 0 };
      }
    }
  }
  function updateRace(dt) {
    const R = G.race;
    if (!R.on && !rival.visible) return;
    if (R.on) {
      R.lead = raceStep(R.lead, dt, R.sparks, G.streak + 1);
      R.sparks = 0;
      if (!R.won && R.lead <= RACE.WIN) {
        R.won = true;
        G.gems += C.RIVAL_GEMS;
        G.cells += C.RIVAL_SPARKS;
        G.stats.rivals++;
        ui.bigPop('Passed Vex!', `+${C.RIVAL_GEMS} Gem, +${C.RIVAL_SPARKS} Sparks`, '#5be3a1');
        audio.play('rival');
        vibrate([20, 40, 20]);
      }
      if (R.won) R.lead -= 2.5 * dt; // he fades back once beaten
      ui.race(R.lead);
    } else {
      R.lead -= 4 * dt;
      ui.race(null);
    }
    if (Math.abs(P.x - T.laneX(R.lane)) < 1 && Math.abs(R.lead) < 1.6) rival.hop();
    if (!R.on && R.lead < -14) rival.show(false);
  }
  function updateGhost() {
    if (G.ghostAt < 0 || G.ghostDone || G.d < G.ghostAt) return;
    G.ghostDone = true;
    ui.bigPop('NEW BEST!', `Past ${Math.floor(G.ghostAt - G.d0).toLocaleString('en-US')} m`, '#3ee6f0');
    audio.play('newbest');
    fx.burst(P.x, P.y + 1, -0.4, '#3ee6f0', 18);
    vibrate([20, 40, 60]);
  }

  /** @param {number} dt sim seconds (0 during hit-stop, scaled in slow-mo) @param {number} realDt wall-clock seconds */
  function update(dt, realDt) {
    G.time += dt;
    const prevX = P.x;
    G.slowCd = Math.max(0, G.slowCd - realDt);
    G.chroma = Math.max(0, G.chroma - realDt * 2.5);
    G.sweepT = Math.max(0, G.sweepT - realDt);
    if (G.mode === 'countdown') {
      updateCountdown(realDt);
      chase.stalk(false);
    } else if (G.mode === 'playing' && dt > 0) {
      G.run += dt;
      G.base = T.accelerate(G.base, dt, T.stageAt(G.d));
      G.speed = G.base * F().speed;
      const hyper = isHyper();
      if (G.wasHyper && !hyper) {
        G.invulnT = Math.max(G.invulnT, HYPER_AFTER);
        P.vy = 0;
      }
      if (hyper && !G.wasHyper) pushClank();
      G.wasHyper = hyper;
      const v = G.speed * (hyper ? HYPER_MUL : 1);
      const n = Math.ceil(dt / SUBSTEP - 1e-9);
      for (let i = 0; i < n && G.mode === 'playing'; i++) step(dt / n, v, hyper);
      for (const k in P.power) P.power[k] = Math.max(0, P.power[k] - dt);
      G.invulnT = Math.max(0, G.invulnT - dt);
      G.introT = Math.max(0, G.introT - dt);
      if (G.bannerT > 0 && (G.bannerT -= dt) <= 0) ui.banner(G.stage, T.stageName(G.stage), T.themeOf(G.stage));
      if (P.scooter > 0) {
        P.scooter = Math.max(0, P.scooter - dt);
        if (P.scooter === 0) {
          hero.ride(false);
          ui.toast({ ic: 'scooter', tone: 'gold', title: 'Scooter ride over', sub: 'Back on foot. Legs, do your thing.' });
        }
      }
      if (G.combo.n && !C.comboLive(G.combo, G.run)) resetCombo();
      else if (G.combo.n) ui.combo(G.combo.n, 1 - (G.run - G.combo.last) / C.COMBO_WINDOW, G.comboM);
      if (G.time - G.lastCell > 0.6) ui.chain(0);
      const cev = chase.update(dt);
      if (cev === 'escaped') {
        G.stats.escapes++;
        audio.play('escape');
        ui.chaseEscaped();
      } else if (cev === 'surged' && G.attack.plan?.kind === 'surge') {
        ui.surge(false);
        shookClank();
      }
      const danger = chase.danger();
      if (danger > 0) {
        G.shake = Math.max(G.shake, 0.06 + 0.06 * danger);
        G.rumbleT -= dt;
        if (G.rumbleT <= 0) {
          G.rumbleT = 0.75;
          audio.play('rumble');
          vibrate(18);
        }
      }
      ui.chase(danger);
      ui.clankMeter(chase.meter());
      if (G.mode === 'playing') {
        magnet(dt, hyper);
        entities.spawn(G.d);
        updateEvents();
        updateAttack(dt);
        updateRace(dt);
        updateGhost();
        const st = T.stageAt(G.d);
        if (st !== G.stage) {
          G.stage = st;
          const theme = T.themeOf(st);
          world.setTheme(theme);
          audio.song(theme, 'run');
          audio.play('stage');
          vibrate([20, 40, 20]);
          ui.banner(st, T.stageName(st), theme);
          G.sweepT = 1.3; // cinematic camera swing
        }
        G.missionT -= dt;
        if (G.missionT <= 0) {
          G.missionT = 0.5;
          checkMissions();
        }
      }
      // music: speed raises the intensity layer; an attack maxes it out
      const A = G.attack;
      audio.setIntensity(A.phase === 'warn' || chase.surging ? 1 : Math.min(0.9, (G.speed - 18) / 26));
      for (const k in P.power) powerFracs[k] = P.power[k] > 0 ? P.power[k] / P.powerMax[k] : 0;
      powerFracs.scooter = P.scooter / C.SCOOTER_TIME;
      if (G.d < G.dashTo) powerFracs.hyper = Math.max(powerFracs.hyper, (G.dashTo - G.d) / C.HEADSTART_M);
      ui.hud(G.score, G.cells, G.gems, `x${fmtMult(G.mult * x2())}`);
      ui.powers(powerFracs, HUD_COLORS);
      ui.stage(G.stage, (G.d - T.stageStart(G.stage)) / T.STAGE_LEN, T.stageName(G.stage));
    } else if (G.mode === 'dying') {
      G.dyingT += dt;
      chase.update(dt);
      if (G.dyingT >= (G.caughtBy ? 1.6 : 1.15)) afterDeath();
    } else if (G.mode === 'revive' || G.mode === 'over') {
      chase.update(dt);
    }
    if (dt > 0) P.laneVel = (P.x - prevX) / dt;

    world.update(G.d, camera, dt);
    entities.sync(G.d, G.time);
    const menu = G.mode === 'menu';
    const counting = G.mode === 'countdown';
    Object.assign(heroFrame, {
      time: G.time,
      running: G.mode === 'playing',
      speed: G.mode === 'playing' ? G.speed : 0,
      x: P.x,
      y: P.y,
      floor: P.floor,
      grounded: P.grounded,
      vy: P.vy,
      rolling: P.rollT > 0,
      laneVel: P.laneVel,
      facing: menu ? Math.PI : counting ? Math.sin(G.time * 2) * 0.15 : 0,
      spinY: menu && ui.tab === 'chars' ? Math.sin(G.time * 0.7) * 0.6 : 0,
      spring: P.power.spring > 0,
      shield: P.power.shield > 0,
      hyper: G.mode === 'playing' && isHyper(),
      invuln: G.invulnT,
      ride: P.scooter > 0,
    });
    hero.update(dt || realDt * 0.15, heroFrame);
    if (rival.visible) {
      rivalFrame.x = T.laneX(G.race.lane);
      rivalFrame.z = -G.race.lead;
      rivalFrame.speed = G.speed;
      rivalFrame.time = G.time;
      rival.update(dt, rivalFrame);
    }
    // Clank trails the courier's lane lazily and rides on the road whatever the courier stands on.
    const showClank = !menu && (chase.gap < 7.5 || chase.mode === 'caught');
    clank.group.visible = showClank;
    const A = G.attack;
    if (A.sweepK > 0) A.sweepK = Math.max(0, A.sweepK - dt * 2.2);
    if (showClank) {
      // during a sweep telegraph he lines up on the lanes he is about to brush
      const aimX = A.phase === 'warn' && A.plan?.kind === 'sweep' ? A.lanes.reduce((a, l) => a + T.laneX(l), 0) / A.lanes.length : P.x;
      clankPos.x += (aimX - clankPos.x) * (1 - Math.exp(-dt * (chase.mode === 'caught' ? 8 : A.phase === 'warn' ? 5 : 2.2)));
      clank.group.position.set(clankPos.x, 0, chase.gap);
      const rage = counting || A.phase === 'warn' || chase.surging;
      clank.update(dt || realDt * 0.2, { time: G.time, speed: G.mode === 'playing' ? G.speed : 4, danger: chase.danger(), lunge: chase.mode === 'caught', lowFx: S().settings.quality === 'low', sweep: A.sweepK, rage });
      if (chase.danger() > 0 || chase.mode === 'intro' || rage) fx.brushSparks(dt, clank.brushPos(0, _v1), clank.brushPos(1, _v2), rage ? 1 : chase.danger());
    }
    // Clank must never hide the runner: if his roof would sit over the runner's feet on
    // screen (chase view only), he turns see-through until he drops back.
    let fadeTo = 1;
    if (showClank && G.mode === 'playing' && G.introT <= 0) {
      camera.updateMatrixWorld();
      const feet = _v1.set(P.x, P.y, 0).project(camera).y;
      const roof = _v2.set(clankPos.x, 1.75 * 0.62, chase.gap - 0.6).project(camera).y;
      fadeTo = roof > feet - 0.06 ? 0.38 : 1;
    }
    clankCovers = fadeTo < 1;
    clankFade += (fadeTo - clankFade) * (1 - Math.exp(-realDt * 8));
    clank.setFade(clankFade);
    // particles: running dust, the slide trail, rain splashes, steam vents, speed lines
    const playing = G.mode === 'playing';
    if (playing && P.grounded && P.rollT <= 0 && !isHyper()) fx.dust(dt, P.x, Math.max(0, P.floor), G.speed * (P.scooter > 0 ? 0.12 : 0.25), DUST[T.themeOf(G.stage)]);
    if (playing && P.grounded && P.rollT > 0) fx.slide(dt, P.x, Math.max(0, P.floor), DUST[T.themeOf(G.stage)]);
    if (world.raining && !menu) fx.rain(dt, camera.position.x);
    if (world.theme === 0) fx.steam(dt, world.vents, G.d);
    const worldV = playing ? G.speed * (isHyper() ? HYPER_MUL : 1) : 0;
    fx.speedLines(dt || realDt, playing ? Math.max(isHyper() ? 1 : 0, Math.min(1, (worldV - 27) / 12)) : 0, worldV, camera.position.x);
    fx.update(dt, worldV);
    if (post.on) post.setFx(playing ? Math.min(1, Math.max(0, (worldV - 30) / 16) + (isHyper() ? 0.5 : 0)) * 0.9 : 0, G.chroma);
    updateCamera(realDt);
  }

  const render = () => {
    if (post.on) {
      post.setGrade(world.grade);
      post.render();
    } else renderer.render(scene, camera);
  };
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_DT);
    last = now;
    if (G.mode === 'paused' || dt <= 0) return; // the canvas keeps showing the last frame
    // hit-stop freezes the sim for a beat; a near-miss runs it at SLOW_K for SLOW_T s
    let sim = dt;
    if (G.hitStop > 0) {
      G.hitStop -= dt;
      sim = 0;
    } else if (G.slowT > 0) {
      G.slowT -= dt;
      sim = dt * (G.slowT > SLOW_T * 0.3 ? SLOW_K : SLOW_K + (1 - SLOW_K) * (1 - G.slowT / (SLOW_T * 0.3)));
    }
    update(sim, dt);
    renderer.info.reset(); // count every pass of the frame (scene + post), not just the last
    render();
  }

  function resize() {
    const ratio = pixelRatio(S().settings.quality, window.devicePixelRatio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight, ratio);
    fx.setScale((window.innerHeight * ratio) / (2 * Math.tan((70 * Math.PI) / 360)));
    camera.aspect = window.innerWidth / window.innerHeight;
    runFov = fitFov(camera.aspect);
    camera.updateProjectionMatrix();
    if (G.mode === 'paused') render();
  }

  // ---------- wiring ----------
  createInput(renderer.domElement, onAction, () => F().swipe);
  for (const ev of ['touchend', 'click', 'keydown']) window.addEventListener(ev, () => audio.unlock(), { passive: true });
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      audio.suspend();
    } else if (G.mode === 'menu') audio.unlock();
  });
  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // allow three.js to restore the context
    pause();
  });

  // Host hooks for the Android shell (MainActivity) and tests.
  window.__pause = () => pause();
  /** Back button: close sheet -> pause -> leave run/results -> home tab -> exit. */
  window.__onBack = () => {
    if (ui.sheet) {
      const fromCredits = ui.sheet === 'credits';
      ui.closeSheet();
      if (fromCredits) ui.openSheet('settings', S(), viewState()); // Credits -> Settings -> closed
      refresh();
      return 'closed';
    }
    switch (G.mode) {
      case 'playing':
        pause();
        return 'paused';
      case 'paused':
        quitRun();
        return 'home';
      case 'revive':
        act('rv-skip', undefined, document.body);
        return 'results';
      case 'over':
        goHome();
        return 'home';
      case 'dying':
        return 'busy';
      case 'countdown':
        pause();
        return 'paused';
      default:
        if (ui.tab !== 'home') {
          setTab('home');
          return 'home';
        }
        return 'exit';
    }
  };
  window.__voltState = () => ({
    mode: G.mode, lane: P.lane, d: G.d, score: Math.floor(G.score), cells: G.cells, gems: G.gems, stage: G.stage,
    hyper: isHyper(), tab: ui.tab, sheet: ui.sheet, tut: G.tut, y: Math.round(P.y * 100) / 100, grounded: P.grounded, rolling: P.rollT > 0,
    quality: S().settings.quality, clankFade: Math.round(clankFade * 100) / 100, clankCovers, clankShown: clank.group.visible,
    chase: chase.mode, gap: Math.round(chase.gap * 10) / 10, combo: G.combo.n, scooter: P.scooter, cause: G.cause,
    // v5
    speed: Math.round(G.speed * 10) / 10, run: Math.round(G.run * 100) / 100, attack: G.attack.phase, attackKind: G.attack.plan?.kind || '',
    attackIn: G.attack.plan ? Math.round(G.attack.plan.sHit - G.d) : -1, piece: G.piece?.id || '', race: G.race.on ? Math.round(G.race.lead * 10) / 10 : null,
    raceWon: G.race.won, slow: G.slowT > 0, hitStop: G.hitStop > 0, near: G.stats.near || 0, shook: G.stats.shook || 0, ghost: G.ghostAt > 0 ? Math.round(G.ghostAt - G.d) : null,
    ghostDone: G.ghostDone, opening: G.opening, meter: Math.round(chase.meter() * 100) / 100, surging: chase.surging,
    ahead: entities.obstacles.map((o) => ({ k: o.kind, a: Math.round(o.s - G.d), l: o.lane })),
    letters: entities.letters.map((l) => ({ ch: l.ch, a: Math.round(l.s - G.d), l: l.lane })),
  });
  // Test hooks for the screenshot script only (?debug=1); the APK never passes it.
  if (debug) {
    window.__voltDebug = {
      stumble: () => G.mode === 'playing' && stumble(true), // bypasses god/invulnerability so Clank can be filmed
      trick: (n = 1) => {
        for (let i = 0; i < n; i++) trick('jump');
      },
      /** Draw calls / triangles of the last frame (for the perf log). */
      info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
      /** v5: throw an attack soon on a cleared stretch (screens only). */
      attack: (kind = 'sweep') => {
        if (G.mode !== 'playing') return false;
        const sHit = G.d + 2.2 * G.speed;
        entities.clearAhead(G.d + 4, sHit + ATTACK.CRATE_LEAD * G.speed * 1.3 + 30);
        setPlan({ kind, sHit, quiet: null, two: kind === 'sweep', gentle: false });
        return true;
      },
      /** Trigger a near-miss; `hold` stretches its slow-mo so a screenshot can catch it. */
      nearMiss: (hold = 0) => {
        if (G.mode !== 'playing') return false;
        G.slowCd = 0;
        G.lastClose = -9;
        nearMiss('dodge');
        if (hold) G.slowT = hold;
        return true;
      },
      /** A real crash even with ?god=1, for the hit-stop shot; `hold` stretches the freeze. */
      crash: (hold = 0) => {
        if (G.mode !== 'playing') return false;
        G.invulnT = 0;
        P.power.shield = 0;
        P.scooter = 0;
        G.opening = false;
        const was = god;
        god = false;
        crash('pod');
        god = was;
        if (hold) G.hitStop = hold;
        return true;
      },
    };
  }
  window.__voltSave = () => JSON.parse(JSON.stringify(S()));
  if (debug) window.__voltPortrait = (id, size = 512) => portraitURL(id, C.charById(id).outfits[0], size); // app icon renderer

  applySettings();
  world.setTheme(0, true);
  world.reset(0);
  audio.song(0, 'menu');
  if (save.migrated) ui.toast({ ic: 'check', tone: 'good', title: 'Welcome to Volt Dash 5.0', sub: save.migrated === 'v1' ? 'Your best score and Sparks came with you.' : 'Your crew, Sparks and upgrades came with you. New: the Route Pass.' });
  hero.setSkin(C.SKINS[S().skins.sel]);
  ui.show('menu');
  setTab('home');
  hideBoot();
  requestAnimationFrame(frame);
}

/** Fade out the boot splash (models decoded, or startup failed and the error shows). */
function hideBoot() {
  document.getElementById('boot')?.classList.add('gone');
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('fatal-msg').textContent = 'Volt Dash could not start. Try restarting the app.';
  document.getElementById('fatal').hidden = false;
  hideBoot();
});
