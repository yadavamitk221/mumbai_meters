// Synthesised ambience: rain hiss and patter, a low city hum, and thunder. No audio files.
// Everything is created on the shared AudioContext, which the browser keeps suspended (= silent) until the first
// user gesture. Any failure here just turns the sound off.
import type * as THREE from 'three';

export interface Ambience {
  /** @param rain 0..1  @param night 0..1  @param speed player speed m/s (wind noise masks the hum) */
  update(dt: number, rain: number, night: number): void;
  /** schedule a thunder clap `delay` seconds from now; `closeness` 0 (far rumble) .. 1 (overhead crack) */
  thunder(delay: number, closeness: number): void;
  dispose(): void;
}

const SILENT: Ambience = { update() {}, thunder() {}, dispose() {} };

export function createAmbience(listener: THREE.AudioListener, rng: () => number): Ambience {
  try {
    const ac = listener.context as AudioContext;
    if (!ac || typeof ac.createBufferSource !== 'function') return SILENT;
    const out = ac.createGain();
    out.gain.value = 1;
    out.connect(listener.getInput());

    // two seconds-long noise beds: white (rain) and brown (rumble, hum)
    const len = Math.floor(ac.sampleRate * 3);
    const white = ac.createBuffer(2, len, ac.sampleRate);
    const brown = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const w = white.getChannelData(ch), b = brown.getChannelData(ch);
      let acc = 0;
      for (let i = 0; i < len; i++) {
        const v = Math.random() * 2 - 1;
        w[i] = v;
        acc = (acc + 0.02 * v) / 1.02;
        b[i] = acc * 3.5;
      }
      // cross-fade the tail into the head so the loop has no click
      const fade = Math.floor(ac.sampleRate * 0.05);
      for (let i = 0; i < fade; i++) { const k = i / fade; b[len - fade + i] = b[len - fade + i] * (1 - k) + b[i] * k; }
    }
    const loop = (buf: AudioBuffer, rate = 1) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; return s; };
    const sources: AudioBufferSourceNode[] = [];

    // ---- rain: bright hiss + mid "roar" on hard surfaces + slow low patter
    const rainGain = ac.createGain(); rainGain.gain.value = 0; rainGain.connect(out);
    const hissSrc = loop(white);
    const hissHP = ac.createBiquadFilter(); hissHP.type = 'highpass'; hissHP.frequency.value = 1800;
    const hissLP = ac.createBiquadFilter(); hissLP.type = 'lowpass'; hissLP.frequency.value = 9500;
    const hissG = ac.createGain(); hissG.gain.value = 0.16;
    hissSrc.connect(hissHP).connect(hissLP).connect(hissG).connect(rainGain);
    const roarSrc = loop(white, 0.83);
    const roarBP = ac.createBiquadFilter(); roarBP.type = 'bandpass'; roarBP.frequency.value = 620; roarBP.Q.value = 0.45;
    const roarG = ac.createGain(); roarG.gain.value = 0.22;
    roarSrc.connect(roarBP).connect(roarG).connect(rainGain);
    const patSrc = loop(brown, 1.7);
    const patBP = ac.createBiquadFilter(); patBP.type = 'bandpass'; patBP.frequency.value = 240; patBP.Q.value = 0.7;
    const patG = ac.createGain(); patG.gain.value = 0.35;
    patSrc.connect(patBP).connect(patG).connect(rainGain);
    sources.push(hissSrc, roarSrc, patSrc);

    // ---- city hum: very low rumble of a big city + a faint mid wash of distant traffic
    const humGain = ac.createGain(); humGain.gain.value = 0; humGain.connect(out);
    const humSrc = loop(brown, 0.6);
    const humLP = ac.createBiquadFilter(); humLP.type = 'lowpass'; humLP.frequency.value = 130;
    const humG = ac.createGain(); humG.gain.value = 0.9;
    humSrc.connect(humLP).connect(humG).connect(humGain);
    const washSrc = loop(white, 0.5);
    const washBP = ac.createBiquadFilter(); washBP.type = 'bandpass'; washBP.frequency.value = 420; washBP.Q.value = 0.35;
    const washG = ac.createGain(); washG.gain.value = 0.035;
    washSrc.connect(washBP).connect(washG).connect(humGain);
    sources.push(humSrc, washSrc);
    for (const s of sources) s.start();

    let phase = rng() * 10;
    let disposed = false;
    return {
      update(dt, rain, night) {
        if (disposed || ac.state !== 'running') return;
        phase += dt;
        const t = ac.currentTime;
        const r = Math.min(1, Math.max(0, rain));
        // gusts make the rain swell and fade a little
        const gust = 1 + 0.12 * Math.sin(phase * 0.43) + 0.07 * Math.sin(phase * 1.31 + 1.7);
        rainGain.gain.setTargetAtTime(Math.pow(r, 0.8) * 0.5 * gust, t, 0.25);
        hissLP.frequency.setTargetAtTime(5500 + 4500 * r, t, 0.5);
        // the city is quieter at night, and rain drowns it out
        const hum = (0.055 - 0.02 * night) * (1 - 0.4 * r) * (1 + 0.15 * Math.sin(phase * 0.21));
        humGain.gain.setTargetAtTime(hum, t, 0.6);
      },
      thunder(delay, closeness) {
        if (disposed || ac.state !== 'running') return;
        try {
          const t0 = ac.currentTime + Math.max(0, delay);
          const dur = 3.5 + 3 * rng();
          const src = ac.createBufferSource();
          src.buffer = brown;
          src.loop = true; // the noise buffer can be shorter than the roll; stop() below ends it
          src.playbackRate.value = 0.55 + 0.5 * rng();
          const lp = ac.createBiquadFilter(); lp.type = 'lowpass';
          lp.frequency.setValueAtTime(220 + 900 * closeness, t0);
          lp.frequency.exponentialRampToValueAtTime(70, t0 + dur);
          const g = ac.createGain();
          const peak = 0.55 + 0.9 * closeness;
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.exponentialRampToValueAtTime(peak, t0 + 0.04 + 0.12 * (1 - closeness));
          // a few rolling after-rumbles
          let tt = t0 + 0.25, level = peak;
          const rolls = 2 + Math.floor(rng() * 3);
          for (let i = 0; i < rolls; i++) {
            level *= 0.45 + 0.25 * rng();
            g.gain.exponentialRampToValueAtTime(Math.max(0.001, level * 0.5), tt);
            tt += 0.25 + 0.5 * rng();
            g.gain.exponentialRampToValueAtTime(Math.max(0.001, level), tt);
            tt += 0.2 + 0.4 * rng();
          }
          g.gain.exponentialRampToValueAtTime(0.0001, Math.max(tt + 0.5, t0 + dur));
          src.connect(lp).connect(g).connect(out);
          src.start(t0, rng() * 1.5);
          src.stop(Math.max(tt + 0.6, t0 + dur) + 0.1);
          src.onended = () => { try { src.disconnect(); lp.disconnect(); g.disconnect(); } catch { /* already gone */ } };
        } catch { /* audio is optional */ }
      },
      dispose() {
        disposed = true;
        try { for (const s of sources) s.stop(); out.disconnect(); } catch { /* ignore */ }
      },
    };
  } catch {
    return SILENT;
  }
}
