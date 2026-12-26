// All simulator sound: recorded samples (assets/sounds, credits in its README.md) + speechSynthesis.
// Every sampled element has a synthesised fallback: a missing or broken file is never silent.
// createAudio(testContext?, bank?) - both arguments are only for offline rendering in dev/test-audio-samples.html.

const num = (x, d = 0) => (Number.isFinite(x) ? x : d);
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const unit = (x) => clamp(num(x));
const mix = (a, b, t) => a + (b - a) * t;
const now = () => performance.now() / 1000;
const TAU = Math.PI * 2;

// Level of the engine/wind/ground bed. It must stay well under the warnings and the speech.
const BED = 0.36;
const DUCKED = BED * 0.5;        // -6 dB while somebody speaks

// ---------------------------------------------------------------- recorded samples

// name: [loop seconds (0 = one-shot), engine rpm in the recording]. Loops are normalised to -20 dBFS RMS.
export const SOUNDS = {
  shared: {
    air: [13.994535], 'air-hiss': [12.964762], rain: [13.964785], 'roll-asphalt': [5.551701], 'roll-grass': [3.740385],
    brake: [2.054921], 'radio-static': [3.020839], 'tyre-chirp': [0], 'thunder-near': [0], 'thunder-far': [0], crash: [0],
    'click-1': [0], 'click-2': [0], 'click-3': [0], 'flap-lever': [0], chime: [0],
  },
  c172: {
    'c172-idle': [5.647732, 699], 'c172-low': [12.999796, 1273.8], 'c172-mid': [9.54873, 2036.6],
    'c172-cruise': [13.015374, 2406.2], 'c172-power': [12.949184, 2520.7],
    'c172-prop-ext': [4.640091, 2253.8], 'c172-fly-ext': [3.256576, 2246.8],
    'c172-crank': [3.194966], 'c172-catch': [0], 'c172-cut': [0], 'c172-flaps': [4.55746], 'c172-stall': [2.252449],
    'c172-ap-off': [2], 'c172-touch': [0], gyro: [1.628435],
  },
  a320: {
    'a320-idle-in': [13.982653], 'a320-climb-in': [13.968299], 'a320-takeoff-in': [12.955669], 'a320-reverse-in': [11.034104],
    'a320-idle-ext': [14.043243], 'a320-takeoff-ext': [6.221474], 'a320-apu': [6.978254], 'a320-start': [0], 'a320-shutdown': [0],
    'a320-flaps': [5.974898], 'a320-gear-wind': [7.948413], 'a320-gear-door': [0], 'a320-gear-lock': [0], 'a320-touch': [0],
    'a320-cricket': [0.4788435], 'a320-cavalry': [0.4000227],
  },
  // Accidents: loaded a moment after the start, so that the first bang is ready. Cabin: with the A320, or at the first use.
  accident: {
    'boom-far': [0], 'boom-near': [0], 'metal-crash': [0], 'metal-crash-2': [0], fire: [9.018685], scrape: [6], siren: [9.026009],
  },
  cabin: {
    'cabin-murmur': [11.971179], 'cabin-panic': [5.474218], 'cabin-run': [6.004535], 'cabin-cart': [5.004989],
    'call-chime': [0], 'belt-1': [0], 'belt-2': [0], 'lav-flush': [0], 'lav-door': [0], 'slide-inflate': [0], 'mask-click': [0],
  },
};
const C172_LOOPS = ['c172-idle', 'c172-low', 'c172-mid', 'c172-cruise', 'c172-power', 'c172-fly-ext', 'c172-prop-ext', 'c172-crank'];
const A320_LOOPS = ['a320-idle-in', 'a320-climb-in', 'a320-takeoff-in', 'a320-idle-ext', 'a320-takeoff-ext', 'a320-reverse-in'];
const SPEC = Object.assign({}, ...Object.values(SOUNDS));
// Loop files hold 0.15 s of the loop's own end in front of it and of its start behind it, so the
// loop stays seamless however many priming samples a browser's AAC decoder leaves in.
const PAD = 0.15;
const GRACE = 4;               // s to wait for a download before the synthesised sound takes over

// Downloads and decodes sounds by group. One bank serves one AudioContext.
export function createBank(base = new URL('../assets/sounds/', import.meta.url)) {
  const files = {};                                     // name -> Promise<ArrayBuffer | null>
  const ready = {};                                     // name -> { buffer, onset }
  const asked = {};                                     // name -> time of the decode request, or 0 when it failed
  const fetchGroup = (group) => {
    for (const name in SOUNDS[group]) {
      files[name] ??= fetch(new URL(`${name}.m4a`, base))
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
        .catch((e) => { console.info('sound file not loaded, using the synthesised sound:', name, e.message); return null; });
    }
  };
  const decode = async (ctx, name) => {
    asked[name] = now();
    try {
      const bytes = await files[name];
      const buffer = bytes && await ctx.decodeAudioData(bytes);
      if (buffer) {
        // Decoders may leave ~50 ms of silence in front: a one-shot starts at its first real sample.
        const d = buffer.getChannelData(0);
        let i = 0;
        if (!SPEC[name][0]) while (i < d.length && i < 0.1 * buffer.sampleRate && Math.abs(d[i]) < 0.002) i++;
        ready[name] = { buffer, onset: i / buffer.sampleRate };
        return;
      }
    } catch (e) { console.info('sound file not decoded, using the synthesised sound:', name, e.message); }
    asked[name] = 0;
  };
  return {
    fetch: fetchGroup,
    load(ctx, group) {
      fetchGroup(group);
      return Promise.all(Object.keys(SOUNDS[group]).filter((n) => asked[n] === undefined).map((n) => decode(ctx, n)));
    },
    get: (name) => ready[name],
    waiting: (name) => !ready[name] && now() - (asked[name] ?? -GRACE) < GRACE,
  };
}

// ---------------------------------------------------------------- synthesised buffers (fallback)

function makeBuffer(ctx, seconds, fn) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.round(seconds * sr), sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = fn(i / sr, i);
  return buf;
}

const whiteBuffer = (ctx, s) => makeBuffer(ctx, s, () => Math.random() * 2 - 1);

// Low-passed random walk, cross-faded so the loop has no seam.
function brownBuffer(ctx, s) {
  const sr = ctx.sampleRate;
  const n = Math.round(s * sr);
  const fade = Math.round(0.4 * sr);
  const raw = new Float32Array(n + fade);
  let y = 0;
  let peak = 0;
  for (let i = -sr; i < raw.length; i++) {
    y = y * 0.985 + (Math.random() * 2 - 1) * 0.1;
    if (i >= 0) raw[i] = y;
  }
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    raw[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k);
  }
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(raw[i]));
  return makeBuffer(ctx, s, (t, i) => raw[i] / peak);
}

// Random drops hitting glass: short decaying ticks.
function rainBuffer(ctx, s) {
  const sr = ctx.sampleRate;
  const n = Math.round(s * sr);
  const d = new Float32Array(n);
  for (let k = 0; k < s * 130; k++) {
    const at = Math.floor(Math.random() * n);
    const amp = 0.15 + 0.85 * Math.random() ** 3;
    const f = 900 + 2600 * Math.random();
    const len = Math.floor(sr * 0.012);
    for (let i = 0; i < len; i++) {
      d[(at + i) % n] += amp * Math.exp((-6 * i) / len) * Math.sin((TAU * f * i) / sr);
    }
  }
  return makeBuffer(ctx, s, (t, i) => clamp(d[i], -1, 1));
}

// Warning tones. Each is a buffer that loops from loopStart to its end.
const pulse = (t, on) => (t < on ? Math.min(1, t / 0.004, (on - t) / 0.004) : 0);
const WARNINGS = {
  // Reed horn: pitch rises as the airflow builds, then holds.
  stallC172: { sample: 'c172-stall', sampleVol: 0.8, lp: 4500, dur: 2.2, loopStart: 1.2, vol: 0.2, fn: (t) => {
    const p = t < 1.2 ? 420 * t + (140 / 2.4) * t * t : 588 + 560 * (t - 1.2);
    let v = 0;
    for (let k = 1; k <= 7; k++) v += Math.sin(TAU * k * p) / k ** (k % 2 ? 0.7 : 1.4);
    return 0.4 * v * (0.85 + 0.15 * Math.sin(TAU * 25 * t)) * Math.min(1, t / 0.08);
  } },
  // Cricket: three fast chirps, short gap.
  stallA320: { sample: 'a320-cricket', sampleVol: 0.55, dur: 0.5, vol: 0.2, fn: (t) => {
    const c = t % 0.12;
    if (t >= 0.36) return 0;
    return pulse(c, 0.085) * (0.6 + 0.4 * Math.sin(TAU * 75 * t))
      * (0.6 * Math.sin(TAU * 2900 * t) + 0.4 * Math.sin(TAU * 3350 * t));
  } },
  // Continuous repetitive chime.
  crc: { dur: 0.52, vol: 0.34, fn: (t) =>
    Math.min(1, t / 0.003) * Math.exp(-t * 5) * Math.min(1, (0.52 - t) / 0.03)
      * (0.65 * Math.sin(TAU * 830 * t) + 0.3 * Math.sin(TAU * 1660 * t) + 0.1 * Math.sin(TAU * 2490 * t)) },
  beepC172: { dur: 0.5, vol: 0.24, fn: (t) =>
    pulse(t, 0.17) * (0.8 * Math.sin(TAU * 1000 * t) + 0.2 * Math.sin(TAU * 3000 * t)) },
  // Cavalry charge.
  cavalry: { sample: 'a320-cavalry', sampleVol: 0.5, dur: 0.9, vol: 0.2, fn: (t) => {
    const notes = [523, 659, 784, 1046, 784, 1046, 1046];
    const i = Math.floor(t / 0.11);
    if (i >= notes.length) return 0;
    const p = notes[i] * t;
    return pulse(t - i * 0.11, 0.1) * (0.6 * Math.sin(TAU * p) + 0.25 * Math.sin(TAU * 2 * p) + 0.15 * Math.sin(TAU * 3 * p));
  } },
};

WARNINGS.apOffC172 = { ...WARNINGS.beepC172, sample: 'c172-ap-off', sampleVol: 0.35 };

// One full four-stroke cycle (2 crank turns): four exhaust pulses of slightly
// different strength and timing. That unevenness is what makes idle sound lumpy.
function pistonWave(ctx) {
  const N = 160;
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const amp = [1, 0.8, 1.08, 0.72];
  const off = [0, 0.05, -0.03, 0.04];
  for (let k = 1; k < N; k++) {
    let cr = 0;
    let ci = 0;
    for (let j = 0; j < 4; j++) {
      const ph = -k * ((j * TAU) / 4 + off[j]);
      cr += amp[j] * Math.cos(ph);
      ci += amp[j] * Math.sin(ph);
    }
    const a = 11;                       // pulse decay: spectrum of 1/(a + ik)
    const m = a * a + k * k;
    re[k] = (cr * a + ci * k) / m;
    im[k] = -(ci * a - cr * k) / m;
  }
  return ctx.createPeriodicWave(re, im);
}

// ---------------------------------------------------------------- node graph

function buildGraph(ctx, bank) {
  const last = new Map();
  // Glide a parameter to v. Skips changes too small to hear.
  const set = (p, v, tc = 0.06) => {
    const l = last.get(p);
    if (l !== undefined && Math.abs(v - l) <= Math.abs(l) * 0.004 + 1e-5) return;
    last.set(p, v);
    p.setTargetAtTime(v, ctx.currentTime, tc);
  };
  const gain = (v, ...to) => {
    const n = ctx.createGain();
    n.gain.value = v;
    to.forEach((d) => n.connect(d));
    return n;
  };
  const filt = (type, f, q, to) => {
    const n = ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    if (to) n.connect(to);
    return n;
  };
  const osc = (type, f, ...to) => {
    const n = ctx.createOscillator();
    if (typeof type === 'string') n.type = type; else n.setPeriodicWave(type);
    n.frequency.value = f;
    to.forEach((d) => n.connect(d));
    n.start();
    return n;
  };

  // Output: ... -> master -> limiter -> soft clip (output can never reach 1.0)
  const clip = ctx.createWaveShaper();
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 512) - 1;
    const m = Math.abs(x);
    curve[i] = Math.sign(x) * (m < 0.7 ? m : 0.7 + 0.25 * Math.tanh((m - 0.7) / 0.25));
  }
  clip.curve = curve;
  clip.connect(ctx.destination);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  const trim = gain(0.8, clip);         // the compressor adds make-up gain; this keeps peaks in the straight part of the curve
  limiter.connect(trim);
  const master = gain(0, filt('highpass', 18, 0.7, limiter));   // nobody hears less than 18 Hz, but it takes the room of the other sounds
  const fx = gain(1, master);           // one-shots, audible while paused
  const world = gain(1, master);        // everything that stops in pause
  const live = gain(1, world);          // everything that belongs to a flight; stopAll closes it
  const warnBus = gain(1, live);
  const underWarn = gain(1, live);      // the same bed steps back 5 dB while a warning sounds
  const duck = gain(BED, underWarn);           // engine + wind, lowered under speech

  // Two different white and two different brown noise loops feed everything.
  const loop = (buffer, rate = 1) => {
    const n = ctx.createBufferSource();
    n.buffer = buffer;
    n.loop = true;
    n.playbackRate.value = rate;
    n.start(0, Math.random() * buffer.duration);
    return n;
  };
  const whiteBuf = whiteBuffer(ctx, 5);
  const brownBuf = brownBuffer(ctx, 7);
  const white = [loop(whiteBuf), loop(whiteBuf, 0.93)];
  const brown = [loop(brownBuf), loop(brownBuf, 0.93)];
  const band = (src, type, f, q, to) => {   // noise -> filter -> gain(0) -> to
    const g = gain(0, to);
    const b = filt(type, f, q, g);
    src.connect(b);
    return { f: b.frequency, g: g.gain };
  };

  const g = { ctx, set, gain, filt, master, fx, world, live, warnBus, underWarn, duck, whiteBuf, brownBuf, warn: {}, warnBuf: {}, shots: new Set(), prev: { engines: [] } };

  // ---- recorded layers. Returns false when the recording is not available: then the caller plays its synth.
  const layers = new Map();
  g.lay = (key, name, to, v, rate = 1, tc = 0.08) => {
    let l = layers.get(key);
    if (!l) {
      const s = bank?.get(name);
      if (!s) return !!bank?.waiting(name);              // still loading: quiet for a moment, no synth
      if (v < 0.001) return true;                        // the source is created when it is first heard
      const src = ctx.createBufferSource();
      const len = SPEC[name][0];
      const out = gain(0, to);
      src.buffer = s.buffer;
      src.loop = true;
      src.loopStart = PAD;
      src.loopEnd = PAD + len;
      src.playbackRate.value = rate;
      src.connect(out);
      src.start(0, PAD + Math.random() * len);
      layers.set(key, l = { v: out.gain, rate: src.playbackRate });
    }
    set(l.v, v < 0.001 ? 0 : v, tc);
    set(l.rate, rate, tc);
    return true;
  };
  // An engine needs its whole set: 2 = all decoded, 1 = still loading, 0 = something is missing.
  g.have = (names) => {
    const missing = names.filter((n) => !bank?.get(n));
    return missing.length === 0 ? 2 : missing.every((n) => bank?.waiting(n)) ? 1 : 0;
  };
  // Recorded one-shot. dur cuts a piece out of a loop file.
  g.play = (name, { at = 0, vol = 1, rate = 1, to = fx, lp = 0, dur = 0 } = {}) => {
    const s = bank?.get(name);
    if (!s) return null;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = rate;
    const v = gain(vol, lp ? filt('lowpass', lp, 0.5, to) : to);
    src.connect(v);
    if (dur) {
      v.gain.setValueAtTime(0, t);
      v.gain.linearRampToValueAtTime(vol, t + 0.004);
      v.gain.setTargetAtTime(0, t + dur * 0.6, dur * 0.12);
      src.start(t, PAD + Math.random() * (SPEC[name][0] - dur), dur * rate + 0.1);
    } else src.start(t, s.onset);
    g.shots.add(src);
    src.onended = () => { g.shots.delete(src); v.disconnect(); };
    const shotSrc = { rate, src, fade(tc) { v.gain.setTargetAtTime(0, ctx.currentTime, tc); src.stop(ctx.currentTime + tc * 7); } };
    if (to !== fx) src.hold = (on) => { src.playbackRate.value = on ? 0 : rate; };
    return shotSrc;
  };
  // Machines outside the cockpit (APU, engine start): muffled inside, open outside.
  const outerLp = filt('lowpass', 900, 0.5, duck);
  g.outer = gain(0, outerLp);
  const tyreLp = filt('lowpass', 2500, 0.5, duck);
  g.tyres = tyreLp;
  g.tyreLp = tyreLp.frequency;
  g.outerLp = outerLp.frequency;

  // ---- airframe sounds shared by both aircraft
  g.wind = band(white[0], 'bandpass', 400, 0.5, duck);
  g.windLow = band(brown[0], 'lowpass', 220, 0.5, duck);
  g.ground = band(brown[1], 'lowpass', 120, 0.8, duck);
  g.scrub = band(white[1], 'bandpass', 700, 0.6, duck);      // grass / water / spoiler hiss
  g.system = band(white[1], 'bandpass', 900, 0.4, duck);     // packs, avionics fans
  const shakeAm = gain(0.5, duck);
  osc('sine', 8.3, gain(0.5, shakeAm.gain));
  g.shake = band(brown[0], 'lowpass', 75, 1.2, shakeAm);
  const rainOut = gain(0, duck);
  loop(rainBuffer(ctx, 4)).connect(rainOut);
  g.rainTicks = rainOut.gain;
  g.rainHiss = band(white[1], 'highpass', 2600, 0.4, duck);
  const brakeOut = gain(0, duck);
  const brakeBp = filt('bandpass', 1150, 2, brakeOut);
  osc('sawtooth', 870, brakeBp);
  osc('triangle', 1163, brakeBp);
  g.brake = brakeOut.gain;
  const motor = (f1, f2) => {
    const out = gain(0, duck);
    const lp = filt('lowpass', 1100, 0.7, out);
    const o = [osc('sawtooth', f1, gain(0.5, lp)), osc('triangle', f2, gain(0.7, lp))];
    return { g: out.gain, f: o.map((x) => x.frequency) };
  };
  g.flaps = motor(170, 510);
  g.gear = motor(290, 435);

  // ---- engines: built on first use, only the active type is connected
  const engineVol = gain(1, duck);
  const engineOut = filt('lowpass', 2000, 0.5, engineVol);
  g.engineVol = engineVol.gain;
  g.engineLp = engineOut.frequency;

  const buildC172 = () => {
    const out = gain(1);
    // The cabin recordings are nearly all 80 Hz propeller tone, which small speakers cannot play:
    // less of it, and more of the exhaust and valve-gear range.
    const shelfHi = filt('highshelf', 500, 0.7, out);
    const shelfLo = filt('lowshelf', 110, 0.7, shelfHi);
    shelfLo.gain.value = -5;
    const synth = gain(0, out);
    const level = gain(0, synth);
    const body = filt('peaking', 130, 0.9, level);
    body.gain.value = 5;
    const tone = filt('lowpass', 500, 0.7, body);
    const am = gain(1, tone);
    const cyc = osc(pistonWave(ctx), 6, gain(0.75, am));
    const saw = osc('sawtooth', 23, gain(0.13, am));
    const blade = osc('sawtooth', 23, gain(0.1, am));
    const sub = osc('square', 12, gain(0.07, am));
    const throbDepth = gain(0, am.gain);
    const throb = osc('sine', 6, throbDepth);
    const wobble = gain(0);
    osc('sine', 1.7, wobble);
    osc('sine', 2.9, wobble);
    [cyc, saw, blade, sub].forEach((o) => wobble.connect(o.detune));
    // prop wash: noise chopped by the passing blades
    const washAm = gain(0.6, synth);
    const washLfo = osc('sine', 23, gain(0.4, washAm.gain));
    const wash = band(white[0], 'bandpass', 500, 0.6, washAm);
    // starter: motor + gear whine, slowed by each compression stroke
    const stOut = gain(0, synth);
    const stAm = gain(0.55, filt('lowpass', 1300, 0.8, stOut));
    const st1 = osc('sawtooth', 105, gain(0.5, stAm));
    const st2 = osc('triangle', 460, gain(0.5, stAm));
    const comp = osc('sine', 4.6, gain(0.45, stAm.gain));
    const compBend = gain(35);
    comp.connect(compBend);
    compBend.connect(st1.detune);
    compBend.connect(st2.detune);
    // Recorded engine: cabin loops at four speeds, each pitched to the real rpm; two recordings at high rpm,
    // light (cruise) and under load (climb). Outside, two exterior recordings take over from about 1500 rpm.
    const real = (a, cockpit) => {
      const state = g.have(C172_LOOPS);
      if (state < 2) return state === 1;
      const e = a.engines[0];
      const rpm = clamp(num(a.propRpm, e.running ? 700 + 2000 * e.n : 0), 0, 3000);
      const was = g.prev.engines[0] || {};
      const on = e.running ? 1 : 0;
      // Propeller load from the advance ratio: 1 at rest with full rpm, near 0 in a glide.
      const adv = (num(a.ias) * 0.5144) / Math.max(1, (rpm / 60) * 1.9);
      const load = clamp((0.95 - adv) / 0.5) * clamp((rpm - 1700) / 500);
      const outside = cockpit ? 0 : clamp((rpm - 1200) / 700);
      const level = on * (cockpit ? 4.3 : 3.3) * 10 ** ((-12 * (1 - clamp((rpm - 700) / 1900)) - 4 * (1 - load) * clamp((rpm - 1700) / 500)) / 20);
      const inner = level * Math.cos((outside * Math.PI) / 2);
      const outer = level * Math.sin((outside * Math.PI) / 2) * 1.15;
      const steps = ['c172-idle', 'c172-low', 'c172-mid', 'c172-cruise'];
      const at = (i) => Math.log(SPEC[steps[i]][1]);
      const x = Math.log(Math.max(rpm, 300));
      set(shelfHi.gain, cockpit ? 7 : 10);
      const put = (name, v) => g.lay(name, name, shelfLo, v, clamp(rpm / SPEC[name][1], 0.5, 1.6), 0.1);
      steps.forEach((name, i) => {
        let w = i === 3 || x < at(i + 1) ? 1 : 0;
        if (i > 0 && x < at(i)) w *= Math.sin((clamp((x - at(i - 1)) / (at(i) - at(i - 1))) * Math.PI) / 2);
        else if (i < 3 && w) w = Math.cos((clamp((x - at(i)) / (at(i + 1) - at(i))) * Math.PI) / 2);
        put(name, inner * w * (i === 3 ? Math.cos((load * Math.PI) / 2) : 1));
        if (i === 3) put('c172-power', inner * w * Math.sin((load * Math.PI) / 2));
      });
      put('c172-fly-ext', outer * 0.75);
      // Engine off in flight: the windmilling propeller still chops the air.
      put('c172-prop-ext', on ? outer * 0.6 + inner * 0.06 * clamp((rpm - 1500) / 900) : 0.25 * clamp((rpm - 300) / 900));
      g.lay('crank', 'c172-crank', out, e.starting ? 1.5 : 0, 1, 0.03);
      if (e.running && was.starting) g.play('c172-catch', { vol: 0.9, to: out });
      if (!e.running && was.running && rpm < 1500) g.play('c172-cut', { vol: 0.35, to: out });
      return true;
    };
    return { out, update(a, cockpit) {
      const isReal = real(a, cockpit);
      set(synth.gain, isReal ? 0 : 1);
      if (isReal) return true;
      const e = a.engines[0];
      const rpm = clamp(num(a.propRpm, e.running ? 700 + 2000 * e.n : 0), 0, 3000);
      const r = clamp((rpm - 600) / 2100);
      const load = 0.75 * r + 0.25 * e.n * r;
      const f = Math.max(1, rpm / 30);           // firing = blade pass = 2 per turn
      set(cyc.frequency, f / 4);
      set(throb.frequency, f / 4);
      set(saw.frequency, f * 1.004);
      set(blade.frequency, f * 0.995);
      set(sub.frequency, f / 2);
      set(washLfo.frequency, f);
      set(throbDepth.gain, mix(0.42, 0.1, r));
      set(wobble.gain, mix(16, 3, r));
      set(tone.frequency, mix(420, 1500, load));
      set(level.gain, e.running ? mix(0.3, 0.62, load) : 0, 0.12);
      set(wash.f, mix(350, 850, r));
      set(wash.g, 0.32 * (rpm / 2700) ** 2 * (cockpit ? 0.8 : 1.3));
      set(stOut.gain, e.starting ? 0.3 : 0, 0.05);
      return false;
    } };
  };

  const buildFan = (i) => {
    const out = gain(1);
    const pan = ctx.createStereoPanner();
    pan.pan.value = i ? 0.35 : -0.35;
    pan.connect(out);
    const k = i ? 1.008 : 1;                     // small mismatch -> slow beat
    const rumble = band(brown[i], 'lowpass', 120, 0.6, pan);
    const roar = band(white[i], 'bandpass', 300, 0.45, pan);
    const fanAir = band(white[i], 'bandpass', 700, 9, pan);
    const g1 = gain(0, pan);
    const g2 = gain(0, pan);
    const gb = gain(0, pan);
    const t1 = osc('triangle', 100, g1);
    const t2 = osc('sine', 100, g2);
    const t3 = osc('sine', 100, gain(0.5, g2));
    const buzzBp = filt('bandpass', 520, 0.8, gb);
    const buzz = osc('sawtooth', 40, buzzBp);
    const bright = filt('highshelf', 900, 0.7, pan);         // near a jet at high thrust the crackle and hiss come up
    let startT = 0;
    let spool = null;                            // the start or shut-down recording that plays now
    // Recorded body of one engine. Three cabin loops and two exterior loops follow N1.
    const real = (e, reverse, cockpit) => {
      const state = g.have(A320_LOOPS);
      if (state < 2) return state === 1;
      const was = g.prev.engines[i] || {};
      const n = e.n;
      const lit = clamp((n - 0.05) / 0.13) * (e.running || e.starting ? 1 : 0.25);
      const fade = (a, b) => clamp((n - a) / (b - a)) * (Math.PI / 2);
      const db = (range) => 10 ** ((-range * clamp((0.94 - n) / 0.74)) / 20);
      const inn = cockpit ? 2.3 * lit * db(15) : 0;
      const ext = cockpit ? 0 : 3.4 * lit * db(11);
      set(bright.gain, cockpit ? 0 : 9 * clamp((n - 0.35) / 0.5));
      const put = (name, v, rate) => g.lay(name + i, name, bright, v, rate * k, 0.15);
      put('a320-idle-in', inn * Math.cos(fade(0.35, 0.65)), clamp(0.85 + 0.75 * n, 0.8, 1.35));
      put('a320-climb-in', inn * Math.sin(fade(0.35, 0.65)) * Math.cos(fade(0.8, 0.92)), clamp(0.55 + 0.55 * n, 0.75, 1.1));
      put('a320-takeoff-in', inn * Math.sin(fade(0.8, 0.92)), clamp(0.3 + 0.75 * n, 0.85, 1.1));
      put('a320-idle-ext', ext * Math.cos(fade(0.4, 0.78)), clamp(0.8 + n, 0.7, 1.5));
      put('a320-takeoff-ext', ext * Math.sin(fade(0.4, 0.78)), clamp(0.35 + 0.7 * n, 0.7, 1.1));
      put('a320-reverse-in', (cockpit ? 1.5 : 2.2) * reverse * clamp((n - 0.25) / 0.45), clamp(0.8 + 0.25 * n, 0.8, 1.05));
      if (e.starting && !was.starting) spool = g.play('a320-start', { vol: 0.55, rate: k, to: g.outer });
      if (!e.starting && was.starting) spool?.fade(e.running ? 1.2 : 0.4);
      if (!e.running && was.running) spool = g.play('a320-shutdown', { vol: 0.35 + 0.5 * n, rate: k, to: g.outer });
      return true;
    };
    return { out, update(e, dt, reverse, cockpit) {
      const isReal = real(e, reverse, cockpit);
      const noise = isReal ? 0 : 1;              // the recordings replace the noise bands; the exact N1 tones stay, quieter
      const tone = isReal ? (cockpit ? 0.45 : 0.8) : 1;
      startT = e.starting ? startT + dt : 0;
      const n = Math.max(e.n, Math.min(0.19, startT * 0.008));
      const lit = e.running ? 1 : 0.35;          // windmilling: no jet roar
      const hi = clamp((n - 0.72) / 0.2);
      set(rumble.f, 90 + 260 * n, 0.25);
      set(rumble.g, noise * (lit * (0.8 * Math.min(1, n * 2.5) * (0.45 + 0.55 * n)) + 0.3 * reverse * n), 0.2);
      set(roar.f, 220 + 900 * n ** 1.5 - 150 * reverse, 0.25);
      set(roar.g, noise * (lit * 0.55 * n ** 1.8 + 0.4 * reverse * n), 0.2);
      set(fanAir.f, Math.max(60, 3000 * n * k), 0.25);
      set(fanAir.g, noise * 0.35 * Math.min(1, n * 4) * (1 - 0.4 * n), 0.25);
      set(t1.frequency, Math.max(20, 3000 * n * k), 0.25);           // fan blade pass (36 blades, N1)
      set(g1.gain, tone * 0.05 * Math.min(1, n * 4) * (1 - 0.5 * n), 0.25);
      const core = n < 0.19 ? 6000 * n : 1140 + 1900 * (n - 0.19);   // N2 rises first, then slowly
      set(t2.frequency, Math.max(20, core * k), 0.3);
      set(t3.frequency, Math.max(20, core * 1.51 * k), 0.3);
      set(g2.gain, tone * Math.min(1, n * 6) * (e.starting ? 0.14 : 0.028), 0.3);
      set(buzz.frequency, Math.max(5, 83 * n * k), 0.25);
      set(gb.gain, tone * lit * 0.13 * hi, 0.25);
      return isReal;
    } };
  };

  const buildA320 = () => {
    const out = gain(1);
    const fans = [buildFan(0), buildFan(1)];
    fans.forEach((x) => x.out.connect(out));
    return { out, update(a, cockpit, dt) {
      const off = { n: 0 };
      return fans.map((x, i) => x.update(a.engines[i] || off, dt, unit(a.reverse), cockpit)).every(Boolean);
    } };
  };

  const builders = { c172: buildC172, a320: buildA320 };
  const built = {};
  g.useEngine = (type) => {
    if (g.engineType === type) return built[type];
    if (g.engineType) built[g.engineType].out.disconnect();
    built[type] = built[type] || builders[type]();
    built[type].out.connect(engineOut);
    g.engineType = type;
    return built[type];
  };

  // ---- looping warnings: source created on the rising edge, stopped on the falling edge
  g.setWarning = (name, on) => {
    const w = g.warn[name];
    if (on && !w) {
      const def = WARNINGS[name];
      const rec = bank?.get(def.sample);
      if (!rec) g.warnBuf[name] = g.warnBuf[name] || makeBuffer(ctx, def.dur, def.fn);
      const src = ctx.createBufferSource();
      src.buffer = rec ? rec.buffer : g.warnBuf[name];
      src.loop = true;
      src.loopStart = rec ? PAD : def.loopStart || 0;
      src.loopEnd = rec ? PAD + SPEC[def.sample][0] : def.dur;
      const v = gain(0, rec && def.lp ? filt('lowpass', def.lp, 0.5, warnBus) : warnBus);
      v.gain.setTargetAtTime(rec ? def.sampleVol : def.vol, ctx.currentTime, 0.004);
      src.connect(v);
      src.start(0, rec ? PAD : 0);
      src.onended = () => v.disconnect();
      g.warn[name] = { src, v };
    } else if (!on && w) {
      w.v.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
      w.src.stop(ctx.currentTime + 0.1);
      delete g.warn[name];
    }
  };

  // ---- one-shot building blocks
  const shot = (src, t, dur, vol, attack, to, filter) => {
    const v = ctx.createGain();
    v.gain.setValueAtTime(0, t);
    v.gain.linearRampToValueAtTime(vol, t + attack);
    v.gain.exponentialRampToValueAtTime(vol * 0.001, t + dur);
    if (filter) { src.connect(filter); filter.connect(v); } else src.connect(v);
    v.connect(to);
    src.stop(t + dur + 0.02);
    g.shots.add(src);
    src.onended = () => { g.shots.delete(src); v.disconnect(); };
  };
  g.tone = (f, at, dur, vol, { type = 'sine', to = fx, end = f, attack = 0.004 } = {}) => {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (end !== f) o.frequency.exponentialRampToValueAtTime(end, t + dur);
    o.start(t);
    shot(o, t, dur, vol, attack, to);
  };
  g.burst = (at, dur, vol, type, f, { q = 0.7, end = f, buf = whiteBuf, to = fx, attack = 0.003 } = {}) => {
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const b = filt(type, f, q);
    b.frequency.setValueAtTime(f, t);
    if (end !== f) b.frequency.exponentialRampToValueAtTime(end, t + dur);
    s.start(t, Math.random() * buf.duration);
    shot(s, t, dur, vol, Math.min(attack, dur * 0.5), to, b);
  };
  return g;
}

// ---------------------------------------------------------------- one-shot events

const chime = (g, f, at, vol) => {
  g.tone(f, at, 1.1, vol);
  g.tone(f * 2, at, 0.6, vol * 0.35);
  g.tone(f * 3.01, at, 0.25, vol * 0.12);
};

const EVENTS = {
  touchdown(g, value) {
    const h = clamp(Math.abs(num(value, 150)) / 700, 0.08, 1);
    const jet = g.engineType === 'a320';
    const thump = jet ? 'a320-touch' : 'c172-touch';
    if (g.play(thump, { vol: (jet ? 0.7 : 1) * (0.12 + 0.75 * h), rate: 1.05 - 0.15 * h })) {
      const second = 0.09 + Math.random() * 0.07;
      const paved = !/grass|water/.test(g.surface);
      const chirp = (at, k) => paved && g.play('tyre-chirp', { at, vol: k * (0.08 + 0.3 * h), rate: (jet ? 1.05 : 1.35) + 0.1 * Math.random() });
      chirp(0, 1);
      chirp(second, 0.7);
      g.play(thump, { at: second, vol: (jet ? 0.7 : 1) * (0.08 + 0.45 * h), rate: 1.1 });
      g.tone(85, 0.02, 0.22 + 0.2 * h, 0.5 * h, { end: 38 });          // weight: the previews have little below 50 Hz
      if (h > 0.5) g.play('a320-gear-door', { at: 0.05, vol: 0.6 * h, rate: 1.3 });
      return;
    }
    const hit = (at, k) => {
      g.burst(at, 0.16 + 0.22 * h, k * (0.35 + 0.5 * h), 'bandpass', 1500, { q: 5, end: 900, attack: 0.012 });
      g.tone(980, at, 0.12 + 0.15 * h, k * 0.05 * (1 + h), { type: 'sawtooth', end: 700, attack: 0.015 });
      g.tone(85, at + 0.02, 0.22 + 0.2 * h, k * (0.18 + 0.7 * h), { end: 38 });
      g.burst(at + 0.02, 0.25 + 0.4 * h, k * (0.2 + 0.9 * h), 'lowpass', 180, { buf: g.brownBuf });
    };
    hit(0, 1);
    hit(0.09 + Math.random() * 0.07, 0.7);       // the second main wheel
    if (h > 0.5) for (let i = 0; i < 6; i++) g.burst(0.06 + Math.random() * 0.4, 0.05, 0.4 * h, 'bandpass', 700 + 1800 * Math.random(), { q: 4 });
  },
  crash(g) {
    if (g.play('crash', { vol: 1 })) {
      g.play('crash', { at: 0.35, vol: 0.5, rate: 0.7 });
      g.burst(0, 1.6, 1.1, 'lowpass', 200, { buf: g.brownBuf });
      g.tone(75, 0, 1.1, 0.7, { end: 22 });
      return;
    }
    g.burst(0, 2.6, 1.1, 'lowpass', 2600, { end: 140 });
    g.burst(0, 1.6, 1.4, 'lowpass', 200, { buf: g.brownBuf });
    g.tone(75, 0, 1.1, 0.9, { end: 22 });
    for (let i = 0; i < 22; i++) {
      const at = 0.12 + 2.6 * Math.random() ** 1.6;
      const f = 500 + 3500 * Math.random();
      g.burst(at, 0.06 + 0.2 * Math.random(), 0.7 * (1 - at / 3.2), 'bandpass', f, { q: 6 });
      if (i % 3 === 0) g.tone(f, at, 0.3, 0.05, { type: 'triangle', end: f * 0.93 });
    }
  },
  thunder(g, value) {
    const d = clamp(Math.abs(num(value, 3000)), 0, 15000);
    const at = d / 343;
    const k = 1 / (1 + d / 2500);
    const to = g.live;                           // silent in pause
    // Far thunder arrives late, soft and without its high tones.
    if (g.play(d < 2500 ? 'thunder-near' : 'thunder-far', { at, vol: (d < 2500 ? 1.5 : 1.0) * k, rate: 0.94 + 0.12 * Math.random(), to, lp: clamp(9e6 / (d + 600), 350, 14000) })) return;
    if (d < 2500) {
      g.burst(at, 0.5, 0.9 * k, 'bandpass', 2200, { q: 0.4, end: 300, to });
      g.burst(at + 0.07, 0.35, 0.7 * k, 'highpass', 900, { to });
    }
    let t = at;
    for (let i = 0; i < 7; i++) {
      g.burst(t, 1.6 + 2.2 * Math.random(), (1.3 * k) * (1 - i * 0.1), 'lowpass', mix(70, 320, k) * (0.7 + 0.6 * Math.random()),
        { buf: g.brownBuf, to, attack: 0.05 + 0.3 * (1 - k) });
      t += 0.25 + 0.6 * Math.random();
    }
  },
  click(g) {
    if (g.play(`click-${1 + Math.floor(Math.random() * 3)}`, { vol: 0.4, rate: 0.95 + 0.1 * Math.random() })) return;
    g.burst(0, 0.018, 0.5, 'bandpass', 2600, { q: 1.5 });
    g.tone(240, 0.002, 0.03, 0.14);
    g.burst(0.035, 0.012, 0.22, 'bandpass', 3400, { q: 1.5 });
  },
  flapDetent(g) {
    if (g.play('flap-lever', { vol: 0.5 })) return;
    g.burst(0, 0.03, 0.6, 'bandpass', 1300, { q: 1.5 });
    g.tone(150, 0, 0.07, 0.28, { end: 90 });
    g.burst(0.06, 0.025, 0.4, 'bandpass', 1900, { q: 1.5 });
  },
  gearLocked(g) {
    if (g.play('a320-gear-lock', { vol: 0.65 })) { g.tone(70, 0, 0.25, 0.35, { end: 42 }); return; }
    g.tone(70, 0, 0.25, 0.6, { end: 42 });
    g.burst(0, 0.12, 0.7, 'lowpass', 420, { end: 150 });
    g.burst(0.015, 0.05, 0.3, 'bandpass', 1100, { q: 3 });
  },
  radio(g) {
    if (g.play('radio-static', { vol: 0.8, dur: 0.17 })) return;
    g.burst(0, 0.02, 0.35, 'highpass', 1800);
    g.burst(0.02, 0.15, 0.45, 'bandpass', 1900, { q: 0.9, attack: 0.01 });
  },
  chime(g) { if (!g.play('chime', { vol: 0.14 })) chime(g, 660, 0, 0.24); },
  /** The single chime. value = the text of a banner of the game: then only a sound that the real aircraft makes for it. */
  caution(g, text) {
    if (typeof text !== 'string') return chime(g, 830, 0, 0.26);
    const jet = g.engineType === 'a320', q = situationOf(g);
    if (jet && /^T\.O CONFIG/.test(text)) { q.left = q.config = 4; return; }
    if (jet && /^WINDSHEAR/.test(text)) return g.voice?.('Windshear. Windshear. Windshear.');
    if (/^(TCAS|TRAFFIC|PULL UP|TERRAIN|TOO LOW)/.test(text) || (jet && /^(ENG \d|SMOKE|HYD|F\/CTL|L\/G|CABIN PRESSURE)/.test(text))) return;   // the voice or alerts() sounds
    EVENTS.fail(g);                                      // a message of the game, not of the aircraft
  },
  success(g) { g.tone(523, 0, 0.35, 0.16, { attack: 0.015 }); g.tone(784, 0.14, 0.6, 0.16, { attack: 0.015 }); },
  fail(g) { g.tone(330, 0, 0.35, 0.18, { attack: 0.015 }); g.tone(233, 0.17, 0.6, 0.18, { attack: 0.015 }); },
  beep(g) { g.tone(1000, 0, 0.3, 0.42); },
  /** The knob of the radio goes to another frequency: detents, then the noise of the new channel. */
  tune(g) {
    for (const at of [0, 0.09, 0.17, 0.3, 0.38]) g.play(`click-${1 + Math.floor(Math.random() * 3)}`, { at, vol: 0.2, rate: 1.5 + 0.2 * Math.random() }) || g.burst(at, 0.012, 0.25, 'bandpass', 3200, { q: 1.5 });
    if (!g.play('radio-static', { at: 0.44, vol: 0.8, dur: 0.17 })) g.burst(0.44, 0.15, 0.45, 'bandpass', 1900, { q: 0.9, attack: 0.01 });
  },
  fuelSelector(g) {
    if (!g.play('flap-lever', { vol: 0.42, rate: 0.72 })) g.burst(0, 0.05, 0.6, 'bandpass', 800, { q: 1.5 });
    g.tone(120, 0.01, 0.08, 0.2, { end: 70 });
  },
  /** The hand crank between the seats (A320): three turns, then the locks let go. */
  gearCrank(g) {
    for (let i = 0; i < 24; i++) { const at = i * 0.115 + Math.floor(i / 8) * 0.2; g.play('click-3', { at, vol: 0.3, rate: 0.55 + 0.12 * Math.random(), to: g.live }) || g.burst(at, 0.02, 0.35, 'bandpass', 1300, { q: 2, to: g.live }); }
    g.play('a320-gear-lock', { at: 3.25, vol: 0.45, rate: 0.8, to: g.live }); g.tone(75, 3.25, 0.3, 0.4, { end: 38, to: g.live });
  },
  /** Something lets go in flight: the door of the Cessna, or the pressure of the jet (then the air goes out). */
  crashSmall(g) {
    const to = g.live;
    if (g.engineType === 'a320') {
      g.burst(0, 0.9, 2.2, 'lowpass', 240, { buf: g.brownBuf, to, attack: 0.002 }); g.burst(0, 0.3, 1.1, 'bandpass', 900, { q: 0.4, end: 260, to, attack: 0.001 }); g.tone(72, 0, 0.7, 0.8, { end: 24, to });
      situationOf(g).rush = 1; return;
    }
    g.burst(0, 0.07, 1.5, 'bandpass', 950, { q: 0.8, end: 400, to, attack: 0.001 }); g.tone(135, 0, 0.16, 0.8, { end: 55, to, attack: 0.001 }); g.burst(0.11, 0.05, 0.8, 'bandpass', 700, { q: 1, to });
  },
  /** The fuse plugs of hot wheels melt: the air goes out of one tyre after the other. A hiss, not a bang. */
  'tyre-hiss'(g, v) {
    const { at, vol, lp } = far(g, v, 60), to = g.live;
    for (let i = 0; i < 3; i++) { const t = at + i * (1.4 + Math.random()); g.burst(t, 0.09, 0.3 * vol, 'lowpass', 500, { to }); g.burst(t, 13 - 2 * i, 0.15 * vol, 'bandpass', Math.min(lp, 3400), { q: 0.5, end: Math.min(lp, 1500), to, attack: 0.06 }); }
  },
  // ---- accidents. value: { dist (m), delay (s), vol }. The sound comes later than the picture, softer and duller with the distance.
  'boom-far'(g, v) {
    const { at, vol, lp } = far(g, v, 900);
    if (!g.play('boom-far', { at, vol: 1.25 * vol, to: g.live, lp })) g.burst(at, 4.5, 1.6 * vol, 'lowpass', 160, { buf: g.brownBuf, to: g.live, attack: 0.04 });
    g.play('thunder-far', { at: at + 0.12, vol: 0.75 * vol, rate: 0.85, to: g.live, lp });   // the roll from the hills; the first recording is only deep bass
  },
  'boom-near'(g, v) {
    const { at, vol, lp } = far(g, v, 420), to = g.live;
    if (!g.play('boom-near', { at, vol: 1.5 * vol, to, lp })) { g.burst(at, 0.4, 1.2 * vol, 'lowpass', 3500, { end: 200, to }); g.burst(at, 3, 1.5 * vol, 'lowpass', 220, { buf: g.brownBuf, to }); }
    g.play('boom-far', { at: at + 0.08, vol: 0.9 * vol, rate: 1.15, to, lp }); g.tone(62, at, 1.4, 0.8 * vol, { end: 20, to });
  },
  'metal-crash'(g, v) {
    const { at, vol, lp } = far(g, v, 160), to = g.live;
    if (g.play('metal-crash-2', { at, vol: 1.1 * vol, rate: 0.72, to, lp })) { g.play('metal-crash', { at: at + 0.18, vol: 0.9 * vol, rate: 0.8, to, lp }); g.play('crash', { at, vol: 0.7 * vol, rate: 0.85, to, lp }); g.tone(58, at, 0.7, 0.7 * vol, { end: 26, to }); return; }
    g.burst(at, 1.6, 1.1 * vol, 'lowpass', 1800, { end: 160, to }); for (let i = 0; i < 12; i++) g.burst(at + 0.1 + 1.6 * Math.random(), 0.08 + 0.15 * Math.random(), 0.5 * vol, 'bandpass', 500 + 3000 * Math.random(), { q: 6, to });
  },
  'scrape-hit'(g, v) {
    const { at, vol, lp } = far(g, v, 120), to = g.live;
    if (!g.play('metal-crash-2', { at, vol: 0.8 * vol, rate: 0.6, to, lp })) g.burst(at, 0.7, 0.8 * vol, 'bandpass', 900, { q: 2, end: 400, to });
    g.burst(at, 0.45, 0.7 * vol, 'lowpass', 170, { buf: g.brownBuf, to });
  },
  'tyre-burst'(g, v) {
    const { at, vol } = far(g, v, 170), to = g.live;                    // a crack, the pressure, then the air and the rubber on the rim
    g.burst(at, 0.05, 1.3 * vol, 'highpass', 700, { to, attack: 0.0008 }); g.burst(at, 0.22, 1.5 * vol, 'lowpass', 420, { buf: g.brownBuf, to, attack: 0.001 }); g.tone(95, at, 0.2, 0.9 * vol, { end: 34, to, attack: 0.001 });
    g.burst(at + 0.03, 0.8, 0.35 * vol, 'bandpass', 3800, { q: 0.6, end: 900, to }); for (let i = 0; i < 16; i++) g.burst(at + 0.12 + i * 0.075, 0.05, 0.42 * vol * (1 - i / 18), 'lowpass', 300 + 200 * Math.random(), { to });
  },
  splash(g, v) {
    const { at, vol, lp } = far(g, v, 180), to = g.live;
    g.burst(at, 0.35, 1.3 * vol, 'lowpass', 260, { buf: g.brownBuf, to }); g.burst(at, 3.2, 0.9 * vol, 'lowpass', Math.min(lp, 5200), { end: 380, to, attack: 0.05 }); g.burst(at + 0.25, 3.6, 0.35 * vol, 'highpass', 1500, { end: 3200, to, attack: 0.3 });
    for (let i = 0; i < 9; i++) g.burst(at + 0.4 + 2.4 * Math.random(), 0.2, 0.25 * vol, 'bandpass', 500 + 900 * Math.random(), { q: 2, to });
  },
};
/** Level, delay and top frequency at a distance; ref = the distance where the level is one half. Inside the aircraft everything is duller. */
function far(g, v, ref) { const d = clamp(num(v?.dist), 0, 40000); return { at: clamp(num(v?.delay), 0, 60), vol: clamp(num(v?.vol, 1), 0, 2) * ref / (ref + d), lp: Math.min(g.inside ? 2600 : 16000, clamp(6e6 / (d + 350), 260, 16000)) }; }

// name: [file, level near it, reference distance (m), top frequency outside]. A level of 0 is silent; the caller repeats the call in every frame.
const LOOPS = { fire: ['fire', 1.0, 55, 9000], scrape: ['scrape', 1.25, 60, 12000], siren: ['siren', 0.8, 150, 7000], water: [null, 0.5, 60, 1400], foam: [null, 0.35, 45, 5200] };

// The cabin. volume 0..1; loop: go on until { stop: true }.
const CABIN = {
  'belt-chime': (g, vol, to) => g.play('chime', { vol: 0.13 * vol, to }) || chime(g, 587, 0, 0.1 * vol),
  'call-chime': (g, vol, to) => g.play('chime', { vol: 0.12 * vol, rate: 1.123, to }) || chime(g, 659, 0, 0.1 * vol),
  'crew-call': (g, vol, to, at = 0) => g.play('call-chime', { at, vol: 0.27 * vol, to }) || (chime(g, 659, at, 0.22 * vol), chime(g, 523, at + 0.55, 0.22 * vol)),
  'emergency-call': (g, vol, to) => { for (let i = 0; i < 3; i++) CABIN['crew-call'](g, vol, to, i * 1.15); },
  'lav-flush': (g, vol, to) => g.play('lav-flush', { vol: 0.42 * vol, to }) || g.burst(0, 2.4, 0.5 * vol, 'bandpass', 2600, { end: 700, to, attack: 0.1 }),
  'lav-door': (g, vol, to) => g.play('lav-door', { vol: 1.2 * vol, to }) || g.burst(0, 0.16, 2.6 * vol, 'lowpass', 1400, { to }),
  'belts-click': (g, vol, to) => { for (let i = 0; i < 14; i++) { const at = 1.9 * Math.random() ** 1.4; g.play(`belt-${1 + (i & 1)}`, { at, vol: (0.18 + 0.3 * Math.random()) * vol, rate: 0.9 + 0.3 * Math.random(), to }) || g.burst(at, 0.02, 0.3 * vol, 'bandpass', 2400 + 1500 * Math.random(), { q: 3, to }); } },
  'mask-drop': (g, vol, to) => { g.burst(0, 0.05, 0.7 * vol, 'lowpass', 900, { to }); for (let i = 0; i < 16; i++) { const at = 0.05 + 0.9 * Math.random(); g.play('mask-click', { at, vol: (0.2 + 0.35 * Math.random()) * vol, rate: 0.9 + 0.5 * Math.random(), to }) || g.burst(at, 0.04, 0.3 * vol, 'bandpass', 1600, { q: 2, to }); } g.burst(0.1, 1.2, 0.1 * vol, 'highpass', 3000, { to, attack: 0.1 }); },
  'slide-inflate': (g, vol, to) => g.play('slide-inflate', { vol: 0.65 * vol, rate: 1.25, to }) || g.burst(0, 5, 0.7 * vol, 'highpass', 1800, { to, attack: 0.2 }),
  'bins-open': (g, vol, to) => { for (let i = 0; i < 7; i++) { const at = 2.2 * Math.random(); g.play('lav-door', { at, vol: (0.3 + 0.5 * Math.random()) * vol, rate: 1.25 + 0.4 * Math.random(), to }) || g.burst(at, 0.06, 0.4 * vol, 'bandpass', 900, { q: 2, to }); } },
};
const CABIN_LOOPS = { murmur: ['cabin-murmur', 0.5], panic: ['cabin-panic', 1], run: ['cabin-run', 1.4], cart: ['cabin-cart', 0.55], 'evac-horn': [null, 0.32] };


// ---------------------------------------------------------------- the aircraft and its crew (a.s = the session of main.js)

const situationOf = (g) => (g.sit ??= { seen: new Map(), left: 0, config: 0, hush: 0, rush: 0, ap: 0, dual: 0, breath: 0 });
// A voice or a horn says these; or the real aircraft has no sensor for them (a fire in the engine of a C172, a hard landing).
const NO_CHIME = /^(TCAS|PULL UP|STALL|ENGINE (FIRE|FAILURE)|HARD LANDING|TAIL STRIKE|A\.FLOOR)/;
const STAYS = /^(OVERSPEED|L\/G GEAR NOT DOWN)/;           // MASTER WARN does not stop these

/** Red on the ECAM = the repetitive chime, until a pilot presses MASTER WARN (8 s). Amber = one chime. Returns true while the repetitive sound is on. */
function alerts(g, q, s, jet, dt) {
  const ac = s.ac, first = !q.on; q.on = true; q.left -= dt; q.config -= dt;
  // Between 80 kt and 1,500 ft (2 minutes at most) the A320 keeps quiet about everything but the engines.
  q.hush = ac.onGround ? (ac.ias > 80 ? 120 : 0) : ac.ra > 1500 ? 0 : q.hush - dt;
  let red = q.config > 0, stays = false, ding = false;
  for (const [k, v] of q.seen) q.seen.set(k, v - dt);
  for (const { level, text } of (ac.powered && s._warn?.list) || []) {
    if (level === 'memo' || NO_CHIME.test(text) || (!jet && text === 'OVERSPEED')) continue;   // a C172 has no overspeed warning
    const news = !(q.seen.get(text) > 0);
    if (level === 'warning') { red = true; stays ||= STAYS.test(text); if (news) q.left = 8; }
    else if (news) { if (jet && q.hush > 0 && !/^ENG/.test(text)) continue; ding = true; }
    q.seen.set(text, 3);
  }
  if (ding && !first && !red) EVENTS[jet ? 'caution' : 'beep'](g);
  return stays || (red && q.left > 0);
}

function situation(g, a, dt, jet, cockpit, ias) {
  const s = a.s, ac = s.ac, y = ac.sys, q = situationOf(g), { set } = g, chance = (n) => Math.random() < n * dt;
  a.masterWarn = alerts(g, q, s, jet, dt); a.overspeed = false; g.altFt = ac.altFt;
  // the autopilot goes off: for any reason
  if (q.apOn && !s.ap.on && !ac.crashed) q.ap = 1.6; q.apOn = s.ap.on; q.ap -= dt; a.apDisconnect ||= q.ap > 0;
  // two side-sticks at once, and the red button
  const other = !!ac.copilot; q.dual -= dt;
  if (q.other && !other) g.voice?.('Priority left.');
  else if (other && q.dual <= 0 && Math.hypot(ac.ctl.pitch, ac.ctl.roll) > 0.12) { g.voice?.('Dual input.'); q.dual = 4; }
  q.other = other;
  // levers that only move a cable or a valve
  const sel = y.fuelSel + y.fuelShutoff; if (!jet && q.sel && q.sel !== sel) EVENTS.fuelSelector(g); q.sel = sel;
  if (jet && y.gravityGear && q.crank === false) EVENTS.gearCrank(g); q.crank = !!y.gravityGear; a.gravity = jet && y.gravityGear;

  // C172: the door is open against the airflow, and an engine that does not fire on every stroke
  const prop = ac.engines[0].running ? num(ac.engines[0].rpm) / 2700 : 0, door = jet || !cockpit ? 0 : unit(ac.door) * Math.min(1.7, (ias / 95) ** 2 + 0.2 * prop * prop);
  g.lay('doorAir', 'air', g.duck, 3.2 * door, 1.2); g.lay('doorHiss', 'air-hiss', g.duck, 1.7 * door, 1.25);
  if (door > 0.05 && chance(4 + 9 * door)) g.burst(0, 0.03 + 0.04 * Math.random(), Math.min(1, 0.3 + door) * (0.5 + 0.9 * Math.random()), 'bandpass', 450 + 900 * Math.random(), { q: 3, to: g.duck });   // it beats against its latch
  const rough = !jet && prop ? unit(ac.engines[0].rough) : 0;
  if (rough) {
    const p = g.useEngine('c172').out.gain, t = g.ctx.currentTime, miss = (n, deep, len) => { for (let k = n * dt; Math.random() < k; k--) { const at = t + dt * Math.random(); p.setTargetAtTime(1 - deep * rough, at, 0.003); p.setTargetAtTime(1, at + len * (0.6 + 0.8 * Math.random()), 0.005); } };
    miss(26 * rough * prop, 0.8, 0.014); miss(1.8 * rough, 0.6, 0.16);
    if (chance(0.7 * rough)) { g.burst(0, 0.12, 2.4 * rough, 'lowpass', 650, { buf: g.brownBuf, to: g.duck, attack: 0.001 }); g.tone(105, 0, 0.1, 0.9 * rough, { end: 48, to: g.duck }); }   // it fires in the exhaust
  }
  g.extra = { low: 0.9 * door, shake: 0.35 * rough + 0.5 * door };

  // A320: the pressure goes out, the crew breathes through masks, the fans cool hot brakes
  q.rush = Math.max(s.flags.cabin && q.rush > 0 ? 0.3 : 0, q.rush * Math.exp(-dt / 4) - 0.002 * dt); const rush = jet ? q.rush * (cockpit ? 1 : 0.3) : 0;
  g.lay('rushAir', 'air', g.duck, 3.4 * rush, 1.3, 0.05); g.lay('rushHiss', 'air-hiss', g.duck, 2.6 * rush, 1.1, 0.05); g.extra.low += 0.8 * rush;
  if (jet && cockpit && y.masks && (q.breath -= dt) <= 0) { q.breath = 3.4 + 0.5 * Math.random(); g.burst(0, 1.5, 0.3, 'bandpass', 2600, { q: 1.2, end: 3300, attack: 0.5, to: g.live }); g.burst(1.45, 1.9, 0.26, 'bandpass', 750, { q: 0.9, end: 480, attack: 0.25, to: g.live }); g.burst(1.42, 0.05, 0.2, 'bandpass', 1500, { q: 2, to: g.live }); }
  const heat = jet && ac.onGround && ac.powered && ac.brakeT ? Math.max(...ac.brakeT) : 0; q.fan = heat > (q.fan ? 150 : 300);
  if (jet) { g.lay('brkFan', 'gyro', g.outer, q.fan ? (cockpit ? 2.6 : 0.8) : 0, 1.35, 1.2); g.lay('brkFanAir', 'air-hiss', g.outer, q.fan ? (cockpit ? 1.6 : 0.4) : 0, 0.9, 1.2); }
}

// ---------------------------------------------------------------- continuous sounds

// [loudness, low-pass Hz at rest, rolling hiss]
const SURFACES = {
  runway: [1, 70, 0.02], taxiway: [1.1, 75, 0.02], apron: [0.9, 65, 0.02],
  grass: [1.6, 110, 0.12], water: [1.3, 160, 0.5],
};

function updateGraph(g, input, dt) {
  const { set } = g;
  g.inside = input.view !== 'external';
  const a = { ...input };
  const type = a.type === 'a320' ? 'a320' : 'c172';
  const jet = type === 'a320';
  const cockpit = a.view !== 'external';
  a.engines = (Array.isArray(a.engines) ? a.engines : []).map((e) => ({ n: clamp(num(e?.n), 0, 1.1), running: !!e?.running, starting: !!e?.starting }));
  if (!a.engines.length) a.engines.push({ n: 0, running: false, starting: false });

  set(g.live.gain, 1, 0.03);
  const ias = clamp(num(a.ias), 0, 500);
  g.useEngine(type); g.extra = { low: 0, shake: 0 };
  if (a.s) situation(g, a, dt, jet, cockpit, ias);
  const prev = g.prev;
  g.surface = a.surface;
  // Recorded cabins are already muffled by the real cabin: only the synth needs the hard low-pass inside.
  if (g.useEngine(type).update(a, cockpit, dt)) {
    set(g.engineLp, cockpit ? (jet ? 5000 : 7000) : 15000);
    set(g.engineVol, 1);
  } else {
    set(g.engineLp, cockpit ? (jet ? 1500 : 1700) : 11000);
    set(g.engineVol, cockpit ? (jet ? 0.6 : 1) : (jet ? 1 : 1.4));
  }
  set(g.outerLp, cockpit ? 900 : 15000);
  set(g.tyreLp, cockpit ? (jet ? 1300 : 3000) : 12000);
  set(g.outer.gain, cockpit ? 0.3 : 0.9);
  // The APU runs when the caller says so (optional a.apu, 0..1); without it, during engine start on the ground.
  const apu = jet ? unit(a.apu ?? (a.onGround !== false && a.engines.some((e) => e.starting) ? 1 : 0)) : 0;
  g.lay('apu', 'a320-apu', g.outer, 0.8 * apu, 0.9 + 0.35 * apu, 0.8);

  const q = Math.min(2.2, (ias / (jet ? 300 : 130)) ** 2);
  const inside = cockpit ? 1 : 0.35;
  const spoil = unit(a.spoilers);
  const buffet = unit(a.buffet);
  let synth = g.lay('air', 'air', g.duck, (cockpit ? 0.06 : 0.12) + (jet ? 1.7 : 1.25) * q * inside * (1 + 0.8 * spoil), 0.75 + (0.35 * ias) / (jet ? 300 : 130)) ? 0 : 1;
  g.lay('hiss', 'air-hiss', g.duck, synth ? 0 : (cockpit ? 0.02 : 0.07) + (jet ? 0.55 : 0.4) * q * inside * (1 + 0.5 * spoil), 0.8 + (0.4 * ias) / (jet ? 300 : 130));
  set(g.wind.f, 260 + ias * (jet ? 2.6 : 4));
  set(g.wind.g, synth * 0.2 * q * inside * (1 + 0.5 * spoil));
  set(g.windLow.g, synth * 0.35 * q * inside * (1 + 1.4 * spoil) + g.extra.low);

  const gs = a.onGround === false ? 0 : Math.abs(num(a.groundSpeed));
  const roll = Math.min(1, gs / 45);
  const [loud, base, hiss] = SURFACES[a.surface] || SURFACES.runway;
  set(g.ground.f, base + gs * 3.2);
  const soft = a.surface === 'grass';
  const rumble = Math.min(1.45, loud * roll ** 0.7) * (cockpit ? 1 : 0.6);
  const rollRate = 0.6 + 0.6 * roll;
  synth = g.lay('roll', 'roll-asphalt', g.tyres, soft ? 0 : 1.4 * rumble, rollRate) ? 0 : 1;
  synth = g.lay('rollGrass', 'roll-grass', g.tyres, soft ? 1.5 * rumble : 0, rollRate) ? synth : 1;
  set(g.ground.g, Math.max(synth, 0.25) * 0.62 * rumble);   // a little synth low end stays: the tyre recordings are thin there
  set(g.scrub.g, (synth || a.surface === 'water' ? 1 : 0) * hiss * roll);
  set(g.shake.g, Math.min(1.2, 0.95 * buffet + g.extra.shake), 0.1);

  // Discs squeal as the wheels slow down, and only a little at high speed.
  const br = clamp((unit(a.brakes) - 0.25) / 0.75);
  const squeal = clamp((gs - 0.6) / 2) * (gs < 12 ? 1 : clamp(1 - (gs - 12) / 30, 0.15, 1));
  synth = g.lay('brake', 'brake', g.tyres, 0.4 * br * squeal * (cockpit ? 0.6 : 1.2), 0.85 + 0.3 * clamp(gs / 30), 0.1) ? 0 : 1;
  set(g.brake, synth * 0.06 * br * squeal * (cockpit ? 0.7 : 1.2), 0.1);

  const rain = unit(a.rain);
  const drive = 1 + Math.min(1, ias / 150) * 0.6;
  synth = g.lay('rain', 'rain', g.duck, 1.3 * rain * inside * drive, 0.95 + 0.1 * (drive - 1), 0.3) ? 0 : 1;
  set(g.rainTicks, synth * 0.4 * rain * inside * drive, 0.3);
  set(g.rainHiss.g, synth * 0.07 * rain * rain * inside * drive, 0.3);

  const powered = apu > 0 || a.engines.some((e) => e.running || e.starting);
  synth = g.lay('vent', 'air-hiss', g.duck, powered && cockpit && jet ? 0.3 : 0, 0.7, 0.5) ? 0 : 1;
  synth = g.lay('gyro', 'gyro', g.duck, powered && cockpit && !jet ? 0.12 : 0, 1, 0.8) || jet ? synth : 1;
  set(g.system.f, jet ? 1000 : 700);
  set(g.system.g, synth && powered && cockpit ? (jet ? 0.07 : 0.015) : 0, 0.5);

  g.flaps.f.forEach((f, i) => set(f, (jet ? [255, 640] : [165, 495])[i]));
  const flapJet = g.lay('flapJet', 'a320-flaps', g.duck, a.flapsMoving && jet ? 0.6 * inside : 0);
  const flapProp = g.lay('flapProp', 'c172-flaps', g.duck, a.flapsMoving && !jet ? 0.5 * inside : 0);
  synth = (jet ? flapJet : flapProp) ? 0 : 1;
  set(g.flaps.g, synth && a.flapsMoving ? (jet ? 0.05 : 0.07) : 0, 0.08);
  if (prev.flapsMoving && !a.flapsMoving) g.play(jet ? 'a320-gear-lock' : 'click-3', { vol: jet ? 0.08 : 0.15, rate: jet ? 1.6 : 0.7 });

  // Landing gear in the airstream. Without the optional a.gearPos (0..1) its position is inferred from its movements.
  if (a.onGround !== false) g.gearDown = 1;
  else if (g.gearDown === undefined) g.gearDown = 0;
  if (prev.gearMoving && !a.gearMoving && prev.onGround === false) g.gearDown = 1 - g.gearDown;
  const gearOut = jet ? clamp(num(a.gearPos, a.gearMoving ? 0.7 : g.gearDown)) : 0;
  synth = g.lay('gearWind', 'a320-gear-wind', g.duck, gearOut * Math.min(1.8, (ias / 180) ** 2) * inside * 1.1, 0.85 + 0.2 * Math.min(1, ias / 200), 0.4) ? 0 : 1;
  // The hydraulic pump works while the gear moves; not when it falls by its own weight.
  synth = g.lay('gearPump', 'a320-flaps', g.duck, a.gearMoving && jet && !a.gravity ? 0.9 * inside : 0, 1.25, 0.12) || !jet ? synth : 1;
  set(g.gear.g, a.gearMoving && synth && !a.gravity ? 0.09 : 0, 0.12);
  if (a.gearMoving && !prev.gearMoving) g.play('a320-gear-door', { vol: 0.55 });

  set(g.warnBus.gain, cockpit ? 1 : 0.3);
  g.setWarning('stallC172', !!a.stall && !jet);
  g.setWarning('stallA320', !!a.stall && jet);
  g.setWarning('crc', (!!a.masterWarn || !!a.overspeed) && jet);     // an A320 overspeed is a repetitive chime; a C172 has no such warning
  g.setWarning('beepC172', !!a.masterWarn && !jet);
  g.setWarning('cavalry', !!a.apDisconnect && jet);
  g.setWarning('apOffC172', !!a.apDisconnect && !jet);
  set(g.underWarn.gain, cockpit && Object.keys(g.warn).length ? 0.56 : 1, 0.12);
  g.prev = { engines: a.engines, flapsMoving: !!a.flapsMoving, gearMoving: !!a.gearMoving, onGround: a.onGround };
}

// ---------------------------------------------------------------- speech

const ROLES = {
  gpws: { rate: 1.15, pitch: 0.85, vol: 1, priority: 2, names: ['Daniel', 'Microsoft David', 'Microsoft Mark', 'Alex', 'Google UK English Male'] },
  atc: { rate: 1.1, pitch: 1, vol: 0.85, priority: 0, names: ['Alex', 'Aaron', 'Tom', 'Evan', 'Microsoft Guy', 'Microsoft Mark', 'Samantha', 'Google US English'] },
  instructor: { rate: 1, pitch: 1, vol: 0.9, priority: 0, names: ['Ava', 'Allison', 'Samantha', 'Microsoft Aria', 'Microsoft Zira', 'Karen', 'Moira', 'Google UK English Female'] },
  crew: { rate: 1.05, pitch: 0.95, vol: 0.9, priority: 1, names: ['Oliver', 'Arthur', 'Rishi', 'Microsoft Ryan', 'Microsoft George', 'Daniel', 'Google UK English Male'] },
};
// macOS joke voices are tagged en-US; never pick them.
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Fred|Good News|Hysterical|Jester|Junior|Kathy|Organ|Pipe Organ|Princess|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/i;
const STALE = 8;

// Units on the radio: small steps, so that two controllers with one voice are still two people.
const UNIT_PITCH = [1, 0.93, 1.08, 0.89, 1.04, 0.96, 1.11];
const UNIT_RATE = [1.1, 1.15, 1.05, 1.12, 1.02, 1.17, 1.08];
const ROBOT = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/;   // old speech engine of macOS: only if there is nothing else

function createSpeech({ volume, blocked, duck, radio, tune, weak }) {
  const synth = globalThis.speechSynthesis;
  const usable = !!synth && typeof globalThis.SpeechSynthesisUtterance === 'function';
  let enabled = true;
  let paused = false;
  let pausedAt = 0;
  let cur = null;
  let queue = [];
  let chosen = {};
  const recent = new Map();       // text -> time it was last said
  try { synth?.addEventListener?.('voiceschanged', () => { chosen = {}; }); } catch { /* no voice list */ }

  const units = new Map();        // unit -> its number, in the order of the first call: the same person until stopAll
  let tuned = null;

  const voices = () => synth.getVoices().filter((v) => /^en/i.test(v.lang) && !NOVELTY.test(v.name));
  /** Each unit is another controller. The first one has the usual voice. */
  function controller(name) {
    if (!units.has(name)) units.set(name, units.size);
    const i = units.get(name), base = voiceFor('atc');
    if (!chosen.pool && base) {
      const taken = ['gpws', 'instructor', 'crew'].map(voiceFor), rest = voices().filter((v) => v !== base && !taken.includes(v)), good = rest.filter((v) => !ROBOT.test(v.name));
      chosen.pool = [base, ...(good.length > 1 ? good : rest).sort((a, b) => b.localService - a.localService)];
    }
    return { voice: chosen.pool?.[i % chosen.pool.length] || null, pitch: UNIT_PITCH[i % 7], rate: UNIT_RATE[i % 7] };
  }

  function voiceFor(role) {
    if (chosen[role]) return chosen[role];
    const english = voices();
    if (!english.length) return null;                    // list not ready: engine default
    let v;
    for (const n of ROLES[role].names) if ((v = english.find((x) => x.name.startsWith(n)))) break;
    // Local voices first: network voices lag and can stop after 15 s.
    v = v || english.find((x) => x.localService) || english[0];
    return (chosen[role] = v);
  }

  function finish(item) {
    if (cur !== item) return;
    cur = null;
    clearTimeout(item.timer);
    if (item.priority < 2) recent.set(item.text, now());
    pump();
    if (!cur) duck(false);
  }

  function cut(requeue) {
    if (!cur) return;
    const item = cur;
    cur = null;                                          // late onend/onerror is ignored
    clearTimeout(item.timer);
    try { synth.cancel(); } catch { /* ignore */ }
    if (requeue) queue.unshift(item);
    duck(false);
  }

  function speak(item) {
    if (cur !== item) return;
    try {
      const role = ROLES[item.voice];
      // Lower case stops some engines from spelling short capital words.
      const u = new SpeechSynthesisUtterance(item.voice === 'gpws' ? item.text.toLowerCase() : item.text);
      const who = item.voice === 'atc' && item.unit ? controller(item.unit) : { voice: voiceFor(item.voice), pitch: role.pitch, rate: role.rate };
      const v = who.voice;
      if (v) u.voice = v;
      u.lang = v ? v.lang : 'en-US';
      u.rate = who.rate;
      u.pitch = who.pitch;
      u.volume = clamp(volume() * 1.2 * role.vol * (1 - 0.35 * item.weak));
      u.onend = u.onerror = () => finish(item);
      item.utterance = u;                                // keeps it alive; Chrome loses onend otherwise
      // Some engines never report the end. Do not let that block the queue.
      item.timer = setTimeout(() => {
        if (cur !== item) return;
        try { synth.cancel(); } catch { /* ignore */ }
        finish(item);
      }, 6000 + item.text.length * 130);
      duck(true, item);
      synth.speak(u);
    } catch { finish(item); }
  }

  function pump() {
    if (cur || paused) return;
    const t = now();
    queue = queue.filter((i) => t - i.t <= STALE || (i.priority > 0 && i.voice !== 'crew'));
    const item = queue.shift();
    if (!item) return;
    cur = item;
    recent.set(item.text, t);
    let lead = 40;                                       // gap that browsers need after cancel()
    if (item.unit && tuned && item.unit !== tuned) { tune(); lead = 640; }
    else if (item.voice === 'atc') { radio(); lead = 190; }
    tuned = item.unit || tuned;
    item.timer = setTimeout(() => speak(item), lead);
  }

  function clear() { queue = []; cut(false); }

  return {
    clear,
    reset() { clear(); units.clear(); tuned = null; },
    /** opts: { voice, priority, interrupt, unit: name of the station on the frequency, range: its distance in nm }. */
    say(text, opts) {
      text = String(text ?? '').trim();
      if (!text || !usable || !enabled || blocked()) return;
      const o = opts || {};
      const voice = Object.hasOwn(ROLES, o.voice) ? o.voice : 'instructor';
      const priority = clamp(Math.round(num(o.priority, ROLES[voice].priority)), 0, 2);
      const t = now();
      if (cur?.text === text || queue.some((i) => i.text === text) || t - (recent.get(text) ?? -9) < 1.5) return;
      if (recent.size > 60) for (const [k, at] of recent) if (t - at > 2) recent.delete(k);

      const item = { text, voice, priority, t, unit: o.unit, weak: voice === 'atc' ? weak(num(o.range)) : 0 };
      const cuts = cur && (priority === 2 || (o.interrupt && priority >= cur.priority));
      // A warning over a radio call or a lesson: say that message again after the warning.
      if (cuts) cut(priority === 2 && cur.priority < 2 && !o.interrupt);
      // 2 and "interrupt" go first; 1 goes in front of all 0s but keeps the order among 1s.
      const at = priority === 2 || o.interrupt ? 0 : queue.findIndex((i) => i.priority < priority);
      queue.splice(at < 0 ? queue.length : at, 0, item);
      pump();
    },
    setEnabled(on) { enabled = !!on; if (!enabled) clear(); },
    setPaused(on) {
      if (on === paused) return;
      paused = on;
      // Chrome's own pause() can lose the utterance, so cut it and say it again from the start.
      if (on) { pausedAt = now(); cut(true); return; }
      const gap = now() - pausedAt;
      queue.forEach((i) => { i.t += gap; });
      pump();
    },
  };
}

// ---------------------------------------------------------------- public API

export function createAudio(testContext, bank = testContext ? null : createBank()) {
  let g = null;
  let failed = false;
  let muted = false;
  let volume = 0.8;
  let paused = false;
  let ducked = false;
  let lastUpdate = -1;
  let jetAsked = false;
  // Download the first flight's sounds early; decoding waits for the AudioContext, the A320 set for its first use.
  if (!testContext) { bank.fetch('shared'); bank.fetch('c172'); }

  const applyMaster = () => g?.set(g.master.gain, muted ? 0 : volume * volume, 0.03);
  const applyDuck = () => g?.set(g.duck.gain, ducked ? DUCKED : BED, ducked ? 0.08 : 0.35);
  const applyPause = () => g?.set(g.world.gain, paused ? 0 : 1, 0.06);
  // While the context is suspended its clock stands still: queued sounds would all fire on resume.
  const ready = () => g && (testContext || g.ctx.state === 'running');

  function open(ctx) {
    g = buildGraph(ctx, bank); g.voice = (text) => speech.say(text, { voice: 'gpws', priority: 1 });
    if (!testContext) { bank.load(ctx, 'shared'); bank.load(ctx, 'c172').then(() => bank.load(ctx, 'accident')); }
    applyMaster();
    applyDuck();
    applyPause();
  }
  if (testContext) open(testContext);

  function event(name, value) {
    if (!ready() || !Object.hasOwn(EVENTS, name)) return;
    try { EVENTS[name](g, value); } catch (e) { console.warn('audio event', name, e); }
  }

  /** A sound that goes on: level 0..1, dist in metres. Call it again in every frame; level 0 = off. */
  const chains = {};
  function chain(name, top) {
    if (chains[name]?.g === g) return chains[name]; const lp = g.filt('lowpass', top, 0.5, g.live), out = g.gain(1, lp); return (chains[name] = { g, lp: lp.frequency, out, synth: null });
  }
  function noise(c, name) {                                    // no recording: water that slaps, foam that hisses, and the fallback of the others
    if (c.synth) return c.synth; const { ctx } = g, v = g.gain(0, c.out), s = ctx.createBufferSource(), f = g.filt(name === 'water' ? 'lowpass' : 'bandpass', { water: 480, foam: 2600, scrape: 1300, siren: 900 }[name] || 500, name === 'scrape' ? 1.6 : 0.6), am = g.gain(name === 'water' ? 0.55 : 1, v);
    s.buffer = name === 'water' || name === 'fire' ? g.brownBuf : g.whiteBuf; s.loop = true; s.connect(f); f.connect(am); s.start(); if (name === 'water') for (const [hz, d] of [[0.31, 0.3], [0.83, 0.15]]) { const o = ctx.createOscillator(); o.frequency.value = hz; o.connect(g.gain(d, am.gain)); o.start(); }
    return (c.synth = v.gain);
  }
  function loop(name, level, { dist = 0, rate = 1 } = {}) {
    const L = LOOPS[name]; if (!ready() || !L) return; const on = unit(level), c0 = chains[name]; if (!on && c0?.g !== g) return;
    if (!testContext) bank.load(g.ctx, 'accident'); const c = chain(name, L[3]), d = clamp(num(dist), 0, 1e5), v = on * L[1] * L[2] / (L[2] + d); g.set(c.lp, Math.min(g.inside ? 1800 : L[3], 9e5 / (d + 60)), 0.1);
    if (!L[0] || !g.lay('acc-' + name, L[0], c.out, v, clamp(num(rate, 1), 0.4, 2), 0.12)) g.set(noise(c, name), v * 0.8, 0.12); else if (c.synth) g.set(c.synth, 0, 0.2);
  }
  /** Sounds of the cabin (names: CABIN and CABIN_LOOPS). opts: { volume 0..1, loop, stop }. */
  function cabin(name, { volume: k = 1, loop: on = false, stop = false } = {}) {
    if (!ready()) return; if (!testContext) bank.load(g.ctx, 'cabin'); const vol = unit(k), L = CABIN_LOOPS[name];
    try {
      if (!L) { if (!stop && Object.hasOwn(CABIN, name)) CABIN[name](g, vol, g.live); return; }
      if (name === 'evac-horn') {                               // the EVAC command horn: a hard, broken tone
        const c = chain(name, 6000); if (!c.synth) { const sr = g.ctx.sampleRate, b = g.ctx.createBuffer(1, Math.round(sr * 0.96), sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) { const t = i / sr, p = pulse(t % 0.32, 0.2); let x = 0; for (let h = 1; h <= 9; h += 2) x += Math.sin(TAU * 740 * h * t) / h + 0.6 * Math.sin(TAU * 930 * h * t) / h; d[i] = 0.45 * p * x; } const s = g.ctx.createBufferSource(), v = g.gain(0, c.out); s.buffer = b; s.loop = true; s.connect(v); s.start(); c.synth = v.gain; }
        g.set(c.synth, stop ? 0 : L[1] * vol, 0.02); if (!on && !stop) c.synth.setTargetAtTime(0, g.ctx.currentTime + 1.9, 0.02); return;
      }
      if (on || stop) { if (!stop || g.cab?.[name]) { (g.cab ??= {})[name] = true; const c = chain('cab-' + name, 9000); if (!g.lay('cab-' + name, L[0], c.out, stop ? 0 : L[1] * vol, 1, 0.25)) g.set(noise(c, name), stop ? 0 : 0.12 * vol, 0.25); } }
      else g.play(L[0], { vol: L[1] * vol, to: g.live, dur: SPEC[L[0]][0] * 0.8 });
    } catch (e) { console.warn('cabin sound', name, e); }
  }

  const speech = createSpeech({
    volume: () => volume,
    blocked: () => muted || volume === 0,
    duck(on, item) {
      if (g && ducked && !on && g.onAir) event('radio');       // squelch tail
      ducked = on;
      applyDuck();
      if (!g) return; const k = item?.weak || 0; g.onAir = on && item.voice === 'atc'; g.lay('radio', 'radio-static', g.live, g.onAir ? 0.12 + 0.3 * k : 0, 1, 0.03);
      if (g.onAir && ready()) for (let i = 0; i < 16 * k; i++) g.burst(Math.random() * item.text.length * 0.065, 0.02 + 0.05 * Math.random(), 0.5 * k * Math.random(), 'bandpass', 1400 + 1500 * Math.random(), { q: 0.8, to: g.live });   // a weak signal breaks up
    },
    radio: () => event('radio'),
    tune: () => event('tune'),
    // 0 = clear, 1 = hardly readable. A station below the horizon (1.23 x the roots of both heights in feet) is weak.
    weak: (nm) => clamp(0.6 * clamp(nm / 70) + 1.5 * clamp(nm / (1.23 * (Math.sqrt(Math.max(0, num(g?.altFt))) + 8)) - 0.7)),
  });

  return {
    resume() {
      if (testContext || failed) return;
      try {
        if (!g) open(new (globalThis.AudioContext || globalThis.webkitAudioContext)());
        if (g.ctx.state !== 'running') g.ctx.resume().catch(() => {});
      } catch (e) {
        failed = true;
        g = null;
        console.warn('Audio is not available:', e.message);
      }
    },
    setMuted(on) { muted = !!on; applyMaster(); if (muted) speech.clear(); },
    setVolume(v) { volume = clamp(num(v, volume)); applyMaster(); },
    setPaused(on) { paused = !!on; applyPause(); g?.shots.forEach((s) => s.hold?.(paused)); speech.setPaused(paused); },
    update(a, dt) {
      if (!ready()) return;
      const t = g.ctx.currentTime;
      if (lastUpdate >= 0 && t - lastUpdate < 0.025) return;   // 40 Hz is enough; the params glide
      const step = lastUpdate < 0 ? num(dt) : t - lastUpdate;
      lastUpdate = t;
      if (!testContext && a?.type === 'a320' && !jetAsked) { jetAsked = true; bank.load(g.ctx, 'a320').then(() => bank.load(g.ctx, 'cabin')); }
      updateGraph(g, a || {}, clamp(step, 0, 0.25));
    },
    event, loop, cabin,
    say: speech.say,
    setSpeech: speech.setEnabled,
    stopAll() {
      speech.reset();
      if (!g) return;
      g.set(g.live.gain, 0, 0.015);                            // the next update() opens it again
      for (const n in LOOPS) loop(n, 0); for (const n in CABIN_LOOPS) cabin(n, { stop: true });
      Object.keys(g.warn).forEach((n) => g.setWarning(n, false));
      const t = g.ctx.currentTime;                             // short ramp, then the one-shot bus opens again
      g.fx.gain.setTargetAtTime(0, t, 0.015);
      g.fx.gain.setValueAtTime(1, t + 0.12);
      g.shots.forEach((s) => { try { s.stop(t + 0.11); } catch { /* already ended */ } });
      g.shots.clear();
      g.prev = { engines: [] };
      g.gearDown = g.sit = undefined;
    },
  };
}
