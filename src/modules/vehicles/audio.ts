// All vehicle sound, synthesised with WebAudio: the taxi's engine, its two-tone horn, tyre squeal, crash thumps, and
// the street chorus of other people's horns. Nothing is created until the AudioContext is running; nothing may throw.
import type * as THREE from 'three';

export interface EngineState {
  /** 0..1 */
  rpm: number;
  /** 0..1 throttle load */
  load: number;
  /** 0..1 tyre slip */
  slip: number;
  /** m/s */
  speed: number;
  horn: boolean;
  /** 0..1 how much traffic is close by */
  traffic: number;
  offroad: boolean;
}

export class VehicleAudio {
  private ac: AudioContext;
  private out: AudioNode;
  private ready = false;
  private failed = false;
  private master!: GainNode;
  // engine
  private osc: OscillatorNode[] = [];
  private engGain!: GainNode;
  private engFilter!: BiquadFilterNode;
  private lfo!: OscillatorNode;
  private lfoGain!: GainNode;
  private exhaust!: GainNode;
  private exhaustFilter!: BiquadFilterNode;
  // horn, squeal, road, bed
  private hornGain!: GainNode;
  private squealGain!: GainNode;
  private squealFilter!: BiquadFilterNode;
  private roadGain!: GainNode;
  private roadFilter!: BiquadFilterNode;
  private bedGain!: GainNode;
  private noise!: AudioBuffer;
  private voices = 0;
  private hornOn = false;
  muted = false;

  constructor(listener: THREE.AudioListener) {
    this.ac = listener.context;
    this.out = listener.getInput();
  }

  private noiseSource(loop = true): AudioBufferSourceNode {
    const s = this.ac.createBufferSource();
    s.buffer = this.noise; s.loop = loop;
    return s;
  }

  private init(): void {
    const ac = this.ac;
    this.master = ac.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.out);
    // shared noise buffer (2 s, white with a slight pink tilt)
    this.noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.6 + w * 0.4; d[i] = w * 0.6 + b * 0.8; }

    // ---- engine: a small four-cylinder. Two detuned saws at the firing frequency, a square an octave down for the
    // lumpy bottom end, through a low-pass that opens with revs and load, plus filtered noise for the exhaust.
    this.engFilter = ac.createBiquadFilter();
    this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 400; this.engFilter.Q.value = 1.2;
    this.engGain = ac.createGain();
    this.engGain.gain.value = 0;
    const types: OscillatorType[] = ['sawtooth', 'sawtooth', 'square', 'triangle'];
    const mix = [0.34, 0.26, 0.3, 0.45];
    for (let i = 0; i < 4; i++) {
      const o = ac.createOscillator();
      o.type = types[i]; o.frequency.value = 30;
      const g = ac.createGain();
      g.gain.value = mix[i];
      o.connect(g).connect(this.engFilter);
      o.start();
      this.osc.push(o);
    }
    // tremolo at half the firing rate gives the uneven idle
    this.lfo = ac.createOscillator();
    this.lfo.frequency.value = 12;
    this.lfoGain = ac.createGain();
    this.lfoGain.gain.value = 0.2;
    const trem = ac.createGain();
    trem.gain.value = 0.8;
    this.lfo.connect(this.lfoGain).connect(trem.gain);
    this.lfo.start();
    const shaper = ac.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.2); }
    shaper.curve = curve;
    this.engFilter.connect(trem).connect(shaper).connect(this.engGain).connect(this.master);
    this.exhaustFilter = ac.createBiquadFilter();
    this.exhaustFilter.type = 'bandpass'; this.exhaustFilter.frequency.value = 180; this.exhaustFilter.Q.value = 0.8;
    this.exhaust = ac.createGain();
    this.exhaust.gain.value = 0;
    const en = this.noiseSource();
    en.connect(this.exhaustFilter).connect(this.exhaust).connect(this.master);
    en.start();

    // ---- horn: the classic cab's two-tone electric horn
    this.hornGain = ac.createGain();
    this.hornGain.gain.value = 0;
    const hf = ac.createBiquadFilter();
    hf.type = 'bandpass'; hf.frequency.value = 1500; hf.Q.value = 0.7;
    for (const [f, det] of [[415, -6], [523, 5], [830, 0]] as [number, number][]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      const g = ac.createGain();
      g.gain.value = f > 800 ? 0.12 : 0.4;
      o.connect(g).connect(hf);
      o.start();
    }
    hf.connect(this.hornGain).connect(this.master);

    // ---- tyre squeal: narrow-band noise
    this.squealFilter = ac.createBiquadFilter();
    this.squealFilter.type = 'bandpass'; this.squealFilter.frequency.value = 1700; this.squealFilter.Q.value = 9;
    this.squealGain = ac.createGain();
    this.squealGain.gain.value = 0;
    const sn = this.noiseSource();
    sn.playbackRate.value = 0.9;
    sn.connect(this.squealFilter).connect(this.squealGain).connect(this.master);
    sn.start();

    // ---- road / wind noise
    this.roadFilter = ac.createBiquadFilter();
    this.roadFilter.type = 'lowpass'; this.roadFilter.frequency.value = 500;
    this.roadGain = ac.createGain();
    this.roadGain.gain.value = 0;
    const rn = this.noiseSource();
    rn.playbackRate.value = 0.7;
    rn.connect(this.roadFilter).connect(this.roadGain).connect(this.master);
    rn.start();

    // ---- distant traffic bed
    const bf = ac.createBiquadFilter();
    bf.type = 'lowpass'; bf.frequency.value = 260;
    this.bedGain = ac.createGain();
    this.bedGain.gain.value = 0;
    const bn = this.noiseSource();
    bn.playbackRate.value = 0.45;
    bn.connect(bf).connect(this.bedGain).connect(this.master);
    bn.start();
    this.ready = true;
  }

  update(dt: number, s: EngineState): void {
    if (this.failed) return;
    try {
      if (!this.ready) {
        if (this.ac.state !== 'running') return;
        this.init();
      }
      const t = this.ac.currentTime, k = 0.05;
      const vol = this.muted ? 0 : 1;
      this.master.gain.setTargetAtTime(0.9 * vol, t, 0.1);
      // firing frequency: ~28 Hz at idle to ~165 Hz flat out
      const f = 28 + s.rpm * 140;
      this.osc[0].frequency.setTargetAtTime(f, t, k);
      this.osc[1].frequency.setTargetAtTime(f * 1.006 + 0.4, t, k);
      this.osc[2].frequency.setTargetAtTime(f * 0.5, t, k);
      this.osc[3].frequency.setTargetAtTime(f * 2, t, k);
      this.lfo.frequency.setTargetAtTime(f * 0.5, t, k);
      this.lfoGain.gain.setTargetAtTime(0.28 - s.rpm * 0.2, t, 0.1);
      this.engFilter.frequency.setTargetAtTime(260 + s.rpm * 1500 + s.load * 1300, t, k);
      this.engGain.gain.setTargetAtTime(0.055 + s.load * 0.075 + s.rpm * 0.035, t, 0.06);
      this.exhaustFilter.frequency.setTargetAtTime(120 + s.rpm * 500, t, k);
      this.exhaust.gain.setTargetAtTime(0.03 + s.load * 0.09, t, 0.08);
      if (s.horn !== this.hornOn) {
        this.hornOn = s.horn;
        this.hornGain.gain.cancelScheduledValues(t);
        this.hornGain.gain.setTargetAtTime(s.horn ? 0.3 : 0, t, s.horn ? 0.008 : 0.03);
      }
      this.squealGain.gain.setTargetAtTime(Math.min(0.22, s.slip * 0.24), t, 0.05);
      this.squealFilter.frequency.setTargetAtTime(1300 + Math.min(1, s.speed / 25) * 900 + s.slip * 300, t, 0.1);
      const sp = Math.min(1, Math.abs(s.speed) / 26);
      this.roadGain.gain.setTargetAtTime(sp * sp * 0.16 + (s.offroad ? sp * 0.12 : 0), t, 0.15);
      this.roadFilter.frequency.setTargetAtTime(300 + sp * 1400, t, 0.15);
      this.bedGain.gain.setTargetAtTime(0.02 + s.traffic * 0.1, t, 0.6);
    } catch (err) {
      this.failed = true;
      console.warn('[vehicles] audio disabled', err);
    }
    void dt;
  }

  /** Impact thump. `impact` in m/s. */
  crash(impact: number): void {
    if (!this.ready || this.failed || this.muted) return;
    try {
      const ac = this.ac, t = ac.currentTime;
      const a = Math.min(1, impact / 14);
      const n = this.noiseSource(false);
      n.playbackRate.value = 0.6 + Math.random() * 0.3;
      const f = ac.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.setValueAtTime(600 + a * 2600, t); f.frequency.exponentialRampToValueAtTime(140, t + 0.35);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.25 + a * 0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28 + a * 0.3);
      n.connect(f).connect(g).connect(this.master);
      n.start(t, Math.random()); n.stop(t + 0.7);
      const o = ac.createOscillator();
      o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.22);
      const og = ac.createGain();
      og.gain.setValueAtTime(0.3 + a * 0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(og).connect(this.master);
      o.start(t); o.stop(t + 0.35);
      if (a > 0.35) {
        // a rattle of glass / trim for the bigger hits
        const r = this.noiseSource(false);
        r.playbackRate.value = 1.8;
        const rf = ac.createBiquadFilter();
        rf.type = 'highpass'; rf.frequency.value = 3200;
        const rg = ac.createGain();
        rg.gain.setValueAtTime(0.0001, t); rg.gain.linearRampToValueAtTime(a * 0.22, t + 0.03); rg.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
        r.connect(rf).connect(rg).connect(this.master);
        r.start(t, Math.random()); r.stop(t + 0.6);
      }
    } catch { /* never throw from audio */ }
  }

  /**
   * Somebody else's horn. `dist` metres from the listener, `pan` -1..1, `cls`: 0 car, 1 bus / truck, 2 two-wheeler.
   * Mumbai drivers rarely honk once: most calls are a short burst of two or three.
   */
  trafficHorn(dist: number, pan: number, cls: number, seed: number): void {
    if (!this.ready || this.failed || this.muted || this.voices >= 7) return;
    try {
      const ac = this.ac, t = ac.currentTime + 0.01;
      const gainAt = 0.5 / (1 + (dist / 22) * (dist / 22));
      if (gainAt < 0.004) return;
      const r1 = (seed * 0.618034) % 1, r2 = (seed * 0.754877) % 1;
      const base = cls === 1 ? 250 + r1 * 70 : cls === 2 ? 640 + r1 * 260 : 390 + r1 * 170;
      const beeps = r2 < 0.35 ? 1 : r2 < 0.8 ? 2 : 3;
      const dur = cls === 1 ? 0.45 + r1 * 0.4 : cls === 2 ? 0.09 + r2 * 0.12 : 0.14 + r2 * 0.3;
      const total = beeps * (dur + 0.07) + 0.1;
      const g = ac.createGain();
      g.gain.value = 0;
      for (let b = 0; b < beeps; b++) {
        const s = t + b * (dur + 0.07);
        g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(gainAt, s + 0.012);
        g.gain.setValueAtTime(gainAt, s + dur); g.gain.linearRampToValueAtTime(0, s + dur + 0.03);
      }
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = Math.max(500, 2000 - dist * 9);
      f.Q.value = 0.6;
      const pn = ac.createStereoPanner();
      pn.pan.value = Math.max(-1, Math.min(1, pan));
      const tones = cls === 1 ? [1, 1.26] : cls === 2 ? [1] : [1, 1.25 + r2 * 0.02];
      const oscs: OscillatorNode[] = [];
      for (const m of tones) {
        const o = ac.createOscillator();
        o.type = cls === 2 ? 'square' : 'sawtooth';
        o.frequency.value = base * m;
        const og = ac.createGain();
        og.gain.value = 0.5 / tones.length;
        o.connect(og).connect(f);
        o.start(t); o.stop(t + total);
        oscs.push(o);
      }
      f.connect(g).connect(pn).connect(this.master);
      this.voices++;
      oscs[0].onended = () => { this.voices--; try { pn.disconnect(); } catch { /* */ } };
    } catch { /* never throw from audio */ }
  }
}
