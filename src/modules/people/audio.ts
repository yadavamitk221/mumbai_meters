// Street voices, all synthesised: a crowd murmur that swells with the number of people close by, a vendor's call
// now and then, a startled shout when someone jumps clear of the taxi, wings when the pigeons go up.
// Nothing here may throw: audio is optional, and stays silent until the shared AudioContext has been resumed.
import type { GameContext } from '../../core/types';

export class PeopleAudio {
  private ac: AudioContext | null = null;
  private out: GainNode | null = null;
  private murmur: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private ready = false;
  private dead = false;
  private callT = 6;
  private shoutT = 0;
  private seed = 7;

  constructor(private ctx: GameContext) {}

  private rnd(): number { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0; return (this.seed >>> 0) / 4294967296; }

  private init(): boolean {
    if (this.ready) return true;
    if (this.dead) return false;
    try {
      const ac = this.ctx.listener.context as AudioContext;
      if (!ac || ac.state !== 'running') return false;
      this.ac = ac;
      const out = ac.createGain();
      out.gain.value = 0.9;
      out.connect(this.ctx.listener.getInput());
      this.out = out;
      // four seconds of soft noise, shared by everything
      const len = Math.floor(ac.sampleRate * 4);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = this.rnd() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
      }
      this.noise = buf;
      // murmur: the noise through a few vowel-ish bands, each swelling at a speech-like rate of its own
      const src = ac.createBufferSource();
      src.buffer = buf; src.loop = true;
      const mg = ac.createGain();
      mg.gain.value = 0;
      mg.connect(out);
      this.murmur = mg;
      const bands: [number, number, number, number][] = [[320, 1.1, 0.9, 2.7], [560, 1.6, 0.8, 3.9], [940, 2.0, 0.55, 4.6], [1500, 2.4, 0.3, 3.3], [2400, 2.8, 0.14, 5.3]];
      for (const [f, q, g, rate] of bands) {
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
        const vg = ac.createGain();
        vg.gain.value = g * 0.55;
        const lfo = ac.createOscillator();
        lfo.frequency.value = rate * (0.85 + this.rnd() * 0.3);
        const depth = ac.createGain();
        depth.gain.value = g * 0.45;
        lfo.connect(depth); depth.connect(vg.gain);
        src.connect(bp); bp.connect(vg); vg.connect(mg);
        lfo.start();
      }
      src.start();
      this.ready = true;
      return true;
    } catch (err) {
      this.dead = true;
      console.warn('[people] audio unavailable', err);
      return false;
    }
  }

  /** gain and left/right balance for a sound at (x, z), heard from the camera */
  private place(x: number, z: number, level: number): { g: number; pan: number } {
    const cam = this.ctx.camera;
    const dx = x - cam.position.x, dz = z - cam.position.z;
    const d = Math.hypot(dx, dz);
    const e = cam.matrixWorld.elements; // camera right vector = first column
    const pan = d > 0.5 ? Math.max(-1, Math.min(1, (dx * e[0] + dz * e[2]) / d)) : 0;
    return { g: level / (1 + (d / 9) * (d / 9)), pan: pan * 0.7 };
  }

  /** a voiced syllable string: pitch contour in Hz, two formants, syllable envelope */
  private voice(x: number, z: number, level: number, f0: number[], dur: number, formants: [number, number], syllables: number): void {
    if (!this.init()) return;
    try {
      const ac = this.ac!, t0 = ac.currentTime + 0.02;
      const { g, pan } = this.place(x, z, level);
      if (g < 0.004) return;
      const osc = ac.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0[0], t0);
      for (let i = 1; i < f0.length; i++) osc.frequency.linearRampToValueAtTime(f0[i], t0 + (dur * i) / (f0.length - 1));
      const env = ac.createGain();
      env.gain.setValueAtTime(0, t0);
      const sl = dur / syllables;
      for (let s = 0; s < syllables; s++) {
        const a = t0 + s * sl;
        env.gain.linearRampToValueAtTime(g, a + Math.min(0.04, sl * 0.2));
        env.gain.setValueAtTime(g * 0.85, a + sl * 0.7);
        env.gain.linearRampToValueAtTime(s === syllables - 1 ? 0 : g * 0.12, a + sl * 0.98);
      }
      const mix = ac.createGain();
      mix.gain.value = 1;
      for (let k = 0; k < 2; k++) {
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = formants[k]; bp.Q.value = k ? 9 : 6;
        const fg = ac.createGain();
        fg.gain.value = k ? 0.6 : 1;
        osc.connect(bp); bp.connect(fg); fg.connect(mix);
      }
      // a little breath so it is not a bare buzz
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 3200;
      mix.connect(lp); lp.connect(env);
      let tail: AudioNode = env;
      if (typeof ac.createStereoPanner === 'function') { const p = ac.createStereoPanner(); p.pan.value = pan; env.connect(p); tail = p; }
      tail.connect(this.out!);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
      osc.onended = () => { try { tail.disconnect(); } catch { /* already gone */ } };
    } catch { /* never let sound break the game */ }
  }

  /** someone jumping clear of the taxi */
  shout(x: number, z: number): void {
    if (this.shoutT > 0) return;
    this.shoutT = 0.45;
    const base = 190 + this.rnd() * 150;
    if (this.rnd() < 0.5) this.voice(x, z, 0.5, [base, base * 1.45, base * 1.2], 0.3, [720, 1150], 1); // "ey!"
    else this.voice(x, z, 0.5, [base * 1.1, base * 1.5, base * 1.05, base * 0.9], 0.48, [640, 1350], 2); // "a-re!"
  }

  /** a hawker crying his wares */
  vendorCall(x: number, z: number): void {
    const base = 150 + this.rnd() * 70;
    const n = 2 + Math.floor(this.rnd() * 3);
    const c = [base, base * 1.25, base * 1.18, base * 1.32, base * 0.95];
    this.voice(x, z, 0.32, c, 0.32 * n + 0.25, this.rnd() < 0.5 ? [700, 1200] : [480, 1700], n);
  }

  /** pigeons taking off */
  flutter(x: number, z: number): void {
    if (!this.init()) return;
    try {
      const ac = this.ac!, t0 = ac.currentTime + 0.01;
      const { g, pan } = this.place(x, z, 0.8);
      if (g < 0.004) return;
      const src = ac.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.7;
      const trem = ac.createGain();
      trem.gain.value = 0.5;
      const lfo = ac.createOscillator();
      lfo.type = 'square'; lfo.frequency.setValueAtTime(21, t0); lfo.frequency.linearRampToValueAtTime(13, t0 + 1.6);
      const ld = ac.createGain();
      ld.gain.value = 0.5;
      lfo.connect(ld); ld.connect(trem.gain);
      const env = ac.createGain();
      env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(g, t0 + 0.08); env.gain.exponentialRampToValueAtTime(Math.max(0.0005, g * 0.02), t0 + 1.8);
      src.connect(bp); bp.connect(trem); trem.connect(env);
      let tail: AudioNode = env;
      if (typeof ac.createStereoPanner === 'function') { const p = ac.createStereoPanner(); p.pan.value = pan; env.connect(p); tail = p; }
      tail.connect(this.out!);
      src.start(t0, this.rnd() * 2); src.stop(t0 + 1.9); lfo.start(t0); lfo.stop(t0 + 1.9);
      src.onended = () => { try { tail.disconnect(); } catch { /* already gone */ } };
    } catch { /* ignore */ }
  }

  /**
   * @param near people within ~20 m of the camera
   * @param vendors x, z pairs of attended stalls
   */
  update(dt: number, near: number, vendors: number[], hour: number): void {
    if (this.shoutT > 0) this.shoutT -= dt;
    if (!this.init()) return;
    try {
      const ac = this.ac!;
      const target = Math.min(0.16, near * 0.0055);
      this.murmur!.gain.setTargetAtTime(target, ac.currentTime, 0.6);
      this.callT -= dt;
      if (this.callT <= 0) {
        this.callT = 5 + this.rnd() * 9;
        if (hour > 7 && hour < 22.5) {
          // the nearest stall within earshot calls out
          const cam = this.ctx.camera.position;
          let best = 40 * 40, bi = -1;
          for (let i = 0; i < vendors.length; i += 2) {
            const d = (vendors[i] - cam.x) * (vendors[i] - cam.x) + (vendors[i + 1] - cam.z) * (vendors[i + 1] - cam.z);
            if (d < best) { best = d; bi = i; }
          }
          if (bi >= 0) this.vendorCall(vendors[bi], vendors[bi + 1]);
        }
      }
    } catch { /* ignore */ }
  }

  state(): { ready: boolean; dead: boolean } { return { ready: this.ready, dead: this.dead }; }
}
