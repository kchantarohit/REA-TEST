// Tiny WebAudio synth: every sound is a few oscillator/noise blips, no audio files.
// Music is an original procedural step-sequencer loop with one progression/tempo/timbre per
// stage theme; menus play a calmer version. v5: a real drum kit (kick, snare, closed and open
// hats), a filtered 8th-note bassline that follows the chords, and an intensity layer (16th
// hats, chord stabs, a siren line) that rises with speed and during Clank attacks. Laser Alley
// locks the tempo so the gates toggle on the beat.

/** @typedef {'cell'|'gem'|'jump'|'roll'|'power'|'hyper'|'bump'|'shield'|'crash'|'start'|'click'|'buy'|'error'|'claim'|'levelup'|'open'|'stage'|'tick'|'toggle'|'rumble'|'caught'|'combo'|'letter'|'word'|'scooter'|'scooterBreak'|'trophy'|'escape'|'whoosh'|'thud'|'siren'|'roar'|'slam'|'count'|'go'|'shook'|'newbest'|'sweep'|'crate'|'rival'|'piece'|'ready'|'ability'|'zip'|'glide'|'stomp'|'drone'|'block'|'unbox'|'jackpot'|'pickup'|'delivered'|'missed'|'pcombo'|'impact'} SoundName */

const SONGS = [
  // [tempo, lead wave, chords (MIDI), bass octave shift, lead octave shift]
  { tempo: 112, wave: 'square', chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], lead: 12 }, // Neon City
  { tempo: 118, wave: 'triangle', chords: [[50, 53, 57, 60], [55, 59, 62], [57, 60, 64, 67], [55, 59, 62]], lead: 12 }, // Sunset Canyon
  { tempo: 104, wave: 'sine', chords: [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]], lead: 24 }, // Frost Line
  { tempo: 128, wave: 'sawtooth', chords: [[48, 51, 55], [44, 48, 51], [46, 50, 53], [43, 47, 50]], lead: 12 }, // Storm Foundry
  { tempo: 122, wave: 'triangle', chords: [[53, 57, 60, 64], [55, 59, 62, 66], [52, 55, 59, 62], [57, 60, 64, 67]], lead: 24 }, // Cosmic Skyway
];
const hzBase = (m) => 440 * 2 ** ((m - 69) / 12);
const hz = hzBase;
// semitone offsets from the chord root for the 16 bass steps (null = rest)
const BASS = [0, null, 0, 12, null, 0, 7, null, 0, null, 0, 12, null, 7, 10, null];
// pentatonic steps for chained Spark pickups (the chain climbs a scale, then wraps an octave up)
const CHAIN = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

// v6: louder mix. sfx + music -> master -> limiter (DynamicsCompressor) -> speakers, so the
// louder buses never clip; per-bus volume sliders (0..1) sit on top of the on/off toggles.
export function createAudio({ sound = true, music = true, sfxVol = 0.8, musicVol = 0.8 } = {}) {
  /** @type {AudioContext|null} */
  let ctx = null;
  /** @type {GainNode|null} */
  let sfx = null;
  /** @type {GainNode|null} */
  let mus = null;
  /** @type {AudioBuffer|null} */
  let noiseBuf = null;
  let soundOn = sound;
  let musicOn = music;
  let sfxK = sfxVol;
  let musK = musicVol;
  const SFX_VOL = 1.1; // v5: 0.4 (at slider 80% this is ~2.2x louder)
  const MUSIC_VOL = 0.42; // v5: 0.11; SFX stay clearly above the music
  const seq = { theme: 0, mode: 'menu', step: 0, next: 0, timer: 0, intensity: 0, target: 0, lock: 0, pitch: 1 };
  const sfxGain = () => (soundOn ? SFX_VOL * sfxK : 0);
  const musGain = () => (musicOn ? MUSIC_VOL * musK : 0);

  function unlock() {
    try {
      if (!ctx) {
        const AC = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -10;
        limiter.knee.value = 6;
        limiter.ratio.value = 12;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.18;
        const master = ctx.createGain();
        master.gain.value = 0.95;
        master.connect(limiter).connect(ctx.destination);
        sfx = ctx.createGain();
        sfx.gain.value = sfxGain();
        sfx.connect(master);
        mus = ctx.createGain();
        mus.gain.value = musGain();
        mus.connect(master);
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        seq.next = ctx.currentTime + 0.1;
        seq.timer = window.setInterval(schedule, 40);
      }
      if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    } catch {
      ctx = null; // audio is optional; the game runs silently
    }
  }

  function blip(type, f0, f1, dur, vol, delay = 0, out = sfx, at = null) {
    const t = (at ?? ctx.currentTime) + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, vol, f0, f1, out = sfx, at = null, type = 'lowpass') {
    const t = at ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = noiseBuf;
    filter.type = type;
    filter.frequency.setValueAtTime(f0, t);
    filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(out);
    src.start(t);
    src.stop(t + dur);
  }

  /** A filtered saw bass note (the low end the v4 loop was missing). */
  function bass(f, dur, vol, t, cut) {
    const o = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f, t);
    flt.type = 'lowpass';
    flt.Q.value = 6;
    flt.frequency.setValueAtTime(cut * 2.2, t);
    flt.frequency.exponentialRampToValueAtTime(cut, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(flt).connect(g).connect(mus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const kick = (t, v = 0.7) => {
    blip('sine', 160, 42, 0.2, v, 0, mus, t);
    noise(0.02, 0.18, 3000, 900, mus, t);
  };
  const snare = (t, v = 0.32) => {
    noise(0.16, v, 2600, 900, mus, t, 'bandpass');
    blip('triangle', 210, 160, 0.08, v * 0.7, 0, mus, t);
  };
  const hat = (t, open = false, v = 0.1) => noise(open ? 0.18 : 0.035, v, 9500, 6500, mus, t, 'highpass');

  /** Lookahead scheduler: queue the 16th notes that fall in the next 150 ms. */
  function schedule() {
    if (!ctx || ctx.state !== 'running' || !musicOn) {
      if (ctx) seq.next = ctx.currentTime + 0.05;
      return;
    }
    const song = SONGS[seq.theme];
    const run = seq.mode === 'run';
    // intensity eases towards its target (speed, attacks) so layers fade rather than pop
    seq.intensity += (seq.target - seq.intensity) * 0.08;
    const I = run ? seq.intensity : 0;
    const tempo = (run ? seq.lock || song.tempo + Math.round(I * 8) : song.tempo * 0.75) * seq.pitch;
    const hz = (m) => hzBase(m) * seq.pitch; // Slipstream drops the whole loop
    const sixteenth = 60 / tempo / 4;
    while (seq.next < ctx.currentTime + 0.15) {
      const t = seq.next;
      const step = seq.step % 16;
      const bar = Math.floor(seq.step / 16);
      const chord = song.chords[bar % song.chords.length];
      const root = chord[0] - 24;
      try {
        // bassline: 8ths in the run (follows the chord root), long notes on the menu
        if (run) {
          const off = BASS[step];
          if (off != null) bass(hz(root + off), sixteenth * 1.7, 0.42, t, 380 + I * 900);
        } else if (step === 0 || step === 8) bass(hz(root), sixteenth * 7, 0.3, t, 300);
        // arpeggio lead: every 16th in the run once things heat up, else every 8th
        if ((run && (I > 0.3 || step % 2 === 0)) || (!run && step % 2 === 0)) {
          const n = chord[(step >> (run ? 0 : 1)) % chord.length] + song.lead + (run && I > 0.75 && step % 8 >= 4 ? 12 : 0);
          blip(song.wave, hz(n), hz(n), sixteenth * 0.9, song.wave === 'sawtooth' || song.wave === 'square' ? 0.06 : 0.12, 0, mus, t);
        }
        if (run) {
          // drums: four on the floor, backbeat snare, hats denser with intensity
          if (step % 4 === 0) kick(t);
          if (I > 0.55 && step === 14) kick(t, 0.45);
          if (step === 4 || step === 12) snare(t);
          if (step % 2 === 1 || (I > 0.4 && step % 2 === 0 && step % 4 !== 0)) hat(t, false, 0.08 + I * 0.05);
          if (I > 0.7 && step === 15) hat(t, true, 0.08);
          // intensity layer: chord stabs, and a rising siren line while Clank attacks
          if (I > 0.6 && (step === 0 || step === 10)) for (const m of chord) blip('square', hz(m), hz(m), sixteenth * 1.2, 0.025, 0, mus, t);
          if (seq.target >= 0.95 && step % 8 === 0) blip('sawtooth', hz(chord[0] + 12), hz(chord[0] + 19), sixteenth * 7, 0.04, 0, mus, t);
        } else if (step % 8 === 4) hat(t, false, 0.05);
      } catch {
        /* a dropped note is harmless */
      }
      seq.next += sixteenth;
      seq.step = (seq.step + 1) % (16 * 4);
    }
  }

  /** @type {Record<SoundName, (arg?: number) => void>} */
  const SOUNDS = {
    // consecutive Sparks climb a pentatonic scale, so a clean line sings
    cell: (streak = 0) => {
      const p = 2 ** ((CHAIN[Math.min(streak, CHAIN.length - 1)] + (streak >= CHAIN.length ? 2 : 0)) / 12);
      blip('triangle', 880 * p, 1320 * p, 0.08, 0.26);
      if (streak >= 4) blip('sine', 1760 * p, 1760 * p, 0.06, 0.08, 0.02);
    },
    gem: () => [1320, 1760, 2637].forEach((f, i) => blip('sine', f, f * 1.01, 0.12, 0.25, i * 0.05)),
    jump: () => blip('square', 260, 640, 0.14, 0.12),
    roll: () => {
      blip('sawtooth', 380, 120, 0.16, 0.1);
      noise(0.16, 0.18, 2200, 300);
    },
    power: () => [523, 659, 784, 1047].forEach((f, i) => blip('triangle', f, f * 1.02, 0.13, 0.25, i * 0.06)),
    hyper: () => {
      blip('sawtooth', 200, 1600, 0.45, 0.18);
      noise(0.5, 0.25, 600, 6000, sfx, null, 'bandpass');
    },
    bump: () => {
      blip('sine', 190, 55, 0.2, 0.5);
      noise(0.12, 0.25, 900, 200);
    },
    shield: () => blip('sine', 1300, 260, 0.35, 0.3),
    crash: () => {
      noise(0.55, 0.55, 3000, 120);
      blip('sawtooth', 170, 38, 0.55, 0.3);
    },
    start: () => {
      blip('triangle', 440, 880, 0.15, 0.25);
      blip('triangle', 660, 1320, 0.15, 0.2, 0.09);
    },
    click: () => blip('sine', 620, 940, 0.06, 0.18),
    toggle: () => blip('square', 520, 780, 0.05, 0.08),
    tick: () => blip('sine', 1000, 1000, 0.05, 0.15),
    buy: () => {
      blip('triangle', 988, 988, 0.08, 0.25);
      blip('triangle', 1319, 1319, 0.22, 0.25, 0.08);
    },
    error: () => {
      blip('square', 160, 120, 0.12, 0.15);
      blip('square', 160, 110, 0.14, 0.15, 0.13);
    },
    claim: () => [659, 784, 988, 1319].forEach((f, i) => blip('triangle', f, f, 0.12, 0.22, i * 0.07)),
    levelup: () => [523, 659, 784, 1047, 1319].forEach((f, i) => blip('square', f, f, 0.16, 0.12, i * 0.09)),
    open: () => {
      noise(0.25, 0.3, 400, 4000, sfx, null, 'bandpass');
      [784, 1047, 1568].forEach((f, i) => blip('sine', f, f, 0.2, 0.2, 0.15 + i * 0.06));
    },
    // Clank: low diesel rumble + brush hiss (played in pulses while he is close).
    rumble: () => {
      blip('sawtooth', 55, 42, 0.7, 0.32);
      blip('square', 38, 30, 0.7, 0.12);
      noise(0.7, 0.18, 500, 160);
    },
    caught: () => {
      noise(0.6, 0.6, 1800, 90);
      blip('sawtooth', 120, 30, 0.8, 0.35);
      [330, 247, 196].forEach((f, i) => blip('square', f, f * 0.96, 0.18, 0.1, 0.25 + i * 0.12));
    },
    escape: () => [392, 523].forEach((f, i) => blip('triangle', f, f * 1.01, 0.12, 0.18, i * 0.08)),
    combo: (tier = 1) => {
      const base = 523 * 2 ** ((Math.min(tier, 6) * 2) / 12);
      [1, 1.25, 1.5, 2].forEach((m, i) => blip('triangle', base * m, base * m, 0.11, 0.2, i * 0.05));
    },
    letter: () => {
      blip('sine', 880, 1320, 0.12, 0.28);
      blip('triangle', 1760, 1760, 0.18, 0.15, 0.08);
    },
    word: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => blip('triangle', f, f, 0.16, 0.2, i * 0.07)),
    scooter: () => {
      blip('square', 300, 520, 0.1, 0.1);
      blip('sine', 2100, 2100, 0.08, 0.12, 0.12); // the bell
      blip('sine', 2100, 2100, 0.08, 0.1, 0.24);
    },
    scooterBreak: () => {
      noise(0.35, 0.45, 4000, 400, sfx, null, 'bandpass');
      blip('square', 600, 140, 0.3, 0.12);
    },
    trophy: () => [784, 988, 1175, 1568].forEach((f, i) => blip('sine', f, f, 0.22, 0.2, i * 0.09)),
    stage: () => {
      noise(0.6, 0.2, 300, 5000, sfx, null, 'bandpass');
      [392, 494, 587, 784].forEach((f) => blip('triangle', f, f, 0.6, 0.12, 0.2));
    },
    // v5 juice
    whoosh: () => {
      noise(0.32, 0.5, 6000, 500, sfx, null, 'bandpass');
      blip('sine', 900, 300, 0.25, 0.12);
    },
    thud: () => {
      blip('sine', 95, 28, 0.55, 0.8);
      noise(0.35, 0.6, 900, 80);
      blip('square', 60, 32, 0.3, 0.12);
    },
    siren: () => [0, 0.25, 0.5, 0.75, 1.0, 1.25].forEach((d, i) => blip('square', i % 2 ? 620 : 830, i % 2 ? 600 : 800, 0.22, 0.09, d)),
    roar: () => {
      blip('sawtooth', 120, 46, 0.9, 0.3);
      blip('square', 62, 40, 0.9, 0.14);
      noise(0.9, 0.35, 1400, 120);
    },
    slam: () => {
      noise(0.22, 0.5, 1800, 120);
      blip('sine', 140, 40, 0.25, 0.55);
    },
    count: () => blip('square', 660, 660, 0.12, 0.12),
    go: () => {
      blip('square', 990, 990, 0.3, 0.14);
      blip('triangle', 1320, 1320, 0.35, 0.12, 0.02);
    },
    shook: () => [523, 659, 784, 1047, 1568].forEach((f, i) => blip('triangle', f, f * 1.01, 0.14, 0.22, i * 0.06)),
    newbest: () => [784, 988, 1175, 1568, 1976].forEach((f, i) => blip('square', f, f, 0.18, 0.1, i * 0.08)),
    sweep: () => {
      noise(0.45, 0.45, 300, 3500, sfx, null, 'bandpass');
      blip('sawtooth', 80, 160, 0.4, 0.15);
    },
    crate: () => {
      noise(0.2, 0.45, 1200, 200);
      blip('sine', 180, 60, 0.18, 0.4);
    },
    rival: () => [659, 880, 1109, 1319].forEach((f, i) => blip('triangle', f, f, 0.16, 0.2, i * 0.07)),
    piece: () => {
      noise(0.4, 0.18, 500, 6000, sfx, null, 'bandpass');
      [523, 784, 1047].forEach((f, i) => blip('square', f, f, 0.14, 0.09, 0.1 + i * 0.08));
    },
    // ---------- v6 ----------
    ready: () => [1047, 1319, 1568, 2093].forEach((f, i) => blip('sine', f, f * 1.003, 0.32, 0.2, i * 0.07)), // meter full chime
    /** One signature per courier ability. */
    ability: (k = 0) => {
      noise(0.5, 0.3, 300, 7000, sfx, null, 'bandpass');
      const sig = [
        [262, 392, 523, 784], // Rio: rising power chord
        [659, 880, 988, 1319], // Mina: bright bells
        [98, 131, 196, 262], // Tomas: low brass hits
        [1047, 1568, 2093, 2637], // Esme: sparkle run
        [392, 587, 784, 1175], // Noor: airy fifths
        [196, 196, 392, 784], // Oskar: stamp thump then a ding
        [587, 494, 392, 294], // Juno: falling, time slows
      ][k % 7];
      sig.forEach((f, i) => blip(k === 2 ? 'sawtooth' : k === 3 || k === 1 ? 'sine' : 'square', f, f, 0.22, k === 2 ? 0.16 : 0.12, i * 0.08));
      if (k === 5) blip('sine', 120, 40, 0.3, 0.6);
      if (k === 6) blip('sine', 600, 150, 0.9, 0.18);
    },
    zip: () => {
      blip('sawtooth', 420, 1400, 0.3, 0.1);
      noise(0.6, 0.2, 2000, 5000, sfx, null, 'highpass');
    },
    glide: () => {
      noise(0.7, 0.22, 600, 2400, sfx, null, 'bandpass');
      blip('triangle', 523, 784, 0.4, 0.14);
    },
    stomp: () => {
      blip('sine', 110, 30, 0.45, 0.8);
      noise(0.4, 0.55, 2400, 100);
    },
    drone: () => [1568, 2093].forEach((f, i) => blip('square', f, f, 0.07, 0.08, i * 0.07)),
    block: () => {
      blip('square', 900, 200, 0.25, 0.14);
      noise(0.25, 0.4, 5000, 600, sfx, null, 'bandpass');
    },
    unbox: () => {
      noise(0.2, 0.3, 800, 3000, sfx, null, 'bandpass');
      [784, 988, 1319].forEach((f, i) => blip('triangle', f, f, 0.14, 0.2, 0.28 + i * 0.06));
    },
    jackpot: () => [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => blip('square', f, f, 0.14, 0.11, i * 0.06)),
    pickup: () => {
      blip('triangle', 392, 784, 0.18, 0.22);
      blip('sine', 1175, 1175, 0.2, 0.14, 0.12);
    },
    delivered: () => {
      blip('sine', 140, 50, 0.3, 0.7); // the stamp
      [523, 659, 784, 1047, 1319].forEach((f, i) => blip('triangle', f, f * 1.01, 0.18, 0.22, 0.18 + i * 0.07));
    },
    missed: () => [392, 330, 262].forEach((f, i) => blip('square', f, f * 0.97, 0.18, 0.1, i * 0.12)),
    pcombo: () => [659, 988, 1319, 1976].forEach((f, i) => blip('sawtooth', f, f, 0.12, 0.08, i * 0.05)),
    impact: () => noise(0.12, 0.5, 6000, 1500, sfx, null, 'highpass'),
  };

  return {
    unlock,
    /** @param {SoundName} name */
    play(name, arg) {
      if (!ctx || !soundOn || ctx.state !== 'running') return;
      try {
        SOUNDS[name](arg);
      } catch {
        /* a dropped blip is harmless */
      }
    },
    setSound(on) {
      soundOn = on;
      if (sfx) sfx.gain.value = sfxGain();
    },
    setMusic(on) {
      musicOn = on;
      if (mus) mus.gain.value = musGain();
    },
    /** v6 volume sliders, 0..1 per bus. */
    setVolumes(sfxV, musV) {
      sfxK = Math.max(0, Math.min(1, sfxV));
      musK = Math.max(0, Math.min(1, musV));
      if (sfx) sfx.gain.value = sfxGain();
      if (mus) mus.gain.value = musGain();
    },
    /** v6 Slipstream: 1 = normal, <1 drops the loop's tempo and pitch together. */
    setPitch(k) {
      seq.pitch = Math.max(0.5, Math.min(1, k));
    },
    /** Running right now? (false while the browser holds it suspended) */
    get live() {
      return !!ctx && ctx.state === 'running';
    },
    /** @param {number} theme 0..4 @param {'menu'|'run'} mode */
    song(theme, mode) {
      if (theme !== seq.theme || mode !== seq.mode) seq.step = 0;
      seq.theme = theme % SONGS.length;
      seq.mode = mode;
    },
    /** 0..1: rises with speed; 1 during a Clank attack. */
    setIntensity(x) {
      seq.target = Math.max(0, Math.min(1, x));
    },
    /** Lock the run tempo (Laser Alley: the gates toggle on the beat), or 0 to release. */
    lockTempo(bpm, untilBeat = -1) {
      seq.lock = bpm > 0 ? Math.max(70, Math.min(190, bpm)) : 0;
      // phase-align: the next quarter note lands when the next gate toggles
      if (ctx && seq.lock && untilBeat >= 0) {
        seq.step = Math.ceil(seq.step / 4) * 4 % 64;
        seq.next = ctx.currentTime + Math.max(0.02, untilBeat);
      }
    },
    /** Let the audio hardware sleep while paused/backgrounded. */
    suspend() {
      if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
    },
  };
}
