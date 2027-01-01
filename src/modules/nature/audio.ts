// Synthesised nature sounds: waves lapping (louder near the coast) and the odd crow. Nothing is created until the
// shared AudioContext is running, and nothing here is allowed to throw.
import type { GameContext } from '../../core/types';
import type { ShoreField } from './sea';

export class NatureAudio {
  private ready = false;
  private failed = false;
  private master: GainNode | null = null;
  private swell: GainNode | null = null;
  private hiss: GainNode | null = null;
  private cawTimer = 4;
  private lcg = 12345;

  constructor(private shore: ShoreField, private crowSpots: [number, number][]) {}

  private rnd() { this.lcg = (Math.imul(this.lcg, 1664525) + 1013904223) | 0; return (this.lcg >>> 0) / 4294967296; }

  private init(ctx: GameContext) {
    const ac = ctx.listener.context;
    const out = ctx.listener.getInput();
    // 6 s of brownish noise, looped
    const len = Math.floor(ac.sampleRate * 6);
    const buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = this.rnd() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12;
    }
    // fade the loop seam
    const f = Math.floor(ac.sampleRate * 0.05);
    for (let i = 0; i < f; i++) { const k = i / f; d[i] *= k; d[len - 1 - i] *= k; }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    this.master = ac.createGain(); this.master.gain.value = 0;
    // low rumble of the swell
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.4;
    this.swell = ac.createGain(); this.swell.gain.value = 0.55;
    // hiss of water running back through the tetrapods
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.6;
    this.hiss = ac.createGain(); this.hiss.gain.value = 0.12;
    src.connect(lp); lp.connect(this.swell); this.swell.connect(this.master);
    src.connect(bp); bp.connect(this.hiss); this.hiss.connect(this.master);
    // slow irregular breathing of the waves
    const lfo = (freq: number, depth: number, target: AudioParam) => { const o = ac.createOscillator(); o.frequency.value = freq; const g = ac.createGain(); g.gain.value = depth; o.connect(g); g.connect(target); o.start(); };
    lfo(0.11, 0.22, this.swell.gain); lfo(0.173, 0.14, this.swell.gain);
    lfo(0.13, 0.07, this.hiss.gain); lfo(0.29, 0.045, this.hiss.gain);
    this.master.connect(out);
    src.start();
    this.ready = true;
  }

  private caw(ctx: GameContext, volume: number, pan: number) {
    const ac = ctx.listener.context, out = ctx.listener.getInput();
    const now = ac.currentTime + 0.02;
    const n = 1 + Math.floor(this.rnd() * 3);
    const f0 = 430 + this.rnd() * 140;
    const panner = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (panner) { panner.pan.value = pan; panner.connect(out); }
    const dest: AudioNode = panner ?? out;
    for (let i = 0; i < n; i++) {
      const t = now + i * (0.3 + this.rnd() * 0.08), dur = 0.2 + this.rnd() * 0.08;
      const osc = ac.createOscillator(); osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0 * 1.12, t); osc.frequency.linearRampToValueAtTime(f0 * 1.2, t + dur * 0.25); osc.frequency.linearRampToValueAtTime(f0 * 0.86, t + dur);
      // the rasp: fast amplitude flutter
      const rasp = ac.createOscillator(); rasp.type = 'square'; rasp.frequency.value = 62 + this.rnd() * 30;
      const raspG = ac.createGain(); raspG.gain.value = 0.45;
      const am = ac.createGain(); am.gain.value = 0.55;
      rasp.connect(raspG); raspG.connect(am.gain);
      const f1 = ac.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 1500 + this.rnd() * 300; f1.Q.value = 2.2;
      const f2 = ac.createBiquadFilter(); f2.type = 'peaking'; f2.frequency.value = 2900; f2.Q.value = 3; f2.gain.value = 8;
      const env = ac.createGain();
      env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(volume, t + 0.025); env.gain.setValueAtTime(volume * 0.9, t + dur * 0.7); env.gain.linearRampToValueAtTime(0, t + dur);
      osc.connect(am); am.connect(f1); f1.connect(f2); f2.connect(env); env.connect(dest);
      osc.start(t); rasp.start(t); osc.stop(t + dur + 0.05); rasp.stop(t + dur + 0.05);
    }
  }

  update(dt: number, ctx: GameContext) {
    if (this.failed) return;
    try {
      const ac = ctx.listener.context;
      if (!ac || ac.state !== 'running') return;
      if (!this.ready) this.init(ctx);
      const cam = ctx.camera.position, env = ctx.env;
      // waves: loudest on the promenade, fading a few streets inland and with height
      const d = this.shore.landDist(cam.x, cam.z);
      const near = Math.exp(-d / 70) / (1 + Math.max(0, cam.y - 6) / 70);
      const target = Math.min(0.5, near * (0.26 + env.wind * 0.12 + env.rain * 0.2));
      if (this.master) this.master.gain.setTargetAtTime(target, ac.currentTime, 0.4);
      // crows: by day, near the ground, more often near their haunts
      this.cawTimer -= dt;
      if (this.cawTimer <= 0) {
        let best = 1e9, bx = 0, bz = 0;
        for (const s of this.crowSpots) { const dd = Math.hypot(s[0] - cam.x, s[1] - cam.z); if (dd < best) { best = dd; bx = s[0]; bz = s[1]; } }
        this.cawTimer = 5 + this.rnd() * 12 + Math.min(20, best / 40);
        if (env.night < 0.5 && cam.y < 90 && env.rain < 0.8) {
          const vol = 0.035 + 0.06 * Math.exp(-best / 150) * (0.5 + this.rnd() * 0.5);
          // rough left / right placement relative to where the camera looks
          const e = ctx.camera.matrixWorld.elements; // column 0 = camera right
          const rx = e[0], rz = e[2], l = Math.hypot(bx - cam.x, bz - cam.z) || 1;
          const pan = Math.max(-0.9, Math.min(0.9, ((bx - cam.x) * rx + (bz - cam.z) * rz) / l + (this.rnd() - 0.5) * 0.6));
          this.caw(ctx, vol, pan);
        }
      }
    } catch (err) {
      this.failed = true;
      console.warn('[nature] audio disabled', err);
    }
  }
}
