const CSS = `
.mm * { box-sizing: border-box; }
.mm { position: absolute; inset: 0; color: #f6f1e4; font-family: "Segoe UI", system-ui, -apple-system, Roboto, "Noto Sans", sans-serif; text-shadow: 0 1px 2px #000a; }
.mm-hidden { display: none !important; }
.mm-panel { background: linear-gradient(#15161aee, #0c0d10ee); border: 1px solid #f4c20d55; border-radius: 10px; box-shadow: 0 6px 24px #0008; }
.mm-meter { position: absolute; right: 16px; top: 16px; padding: 10px 14px 12px; min-width: 190px; }
.mm-meter h4 { margin: 0 0 4px; font-size: 10px; letter-spacing: 0.22em; color: #f4c20d; font-weight: 700; display: flex; justify-content: space-between; }
.mm-flag { color: #7ddc7a; } .mm-flag.hired { color: #ff6a5a; }
.mm-fare { font: 700 34px/1 "DSEG7 Classic", "Courier New", ui-monospace, monospace; color: #ff5b3a; letter-spacing: 0.04em; text-shadow: 0 0 12px #ff3b1a88; }
.mm-sub { display: flex; justify-content: space-between; gap: 12px; font-size: 11px; opacity: 0.85; margin-top: 6px; font-variant-numeric: tabular-nums; }
.mm-top { position: absolute; left: 50%; top: 14px; transform: translateX(-50%); text-align: center; pointer-events: none; }
.mm-road { font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.9; }
.mm-goal { margin-top: 6px; padding: 8px 16px; display: inline-flex; gap: 14px; align-items: center; font-size: 15px; }
.mm-goal b { color: #f4c20d; }
.mm-timer { font: 700 20px/1 ui-monospace, monospace; font-variant-numeric: tabular-nums; }
.mm-timer.low { color: #ff6a5a; animation: mm-blink 0.6s steps(2) infinite; }
@keyframes mm-blink { 50% { opacity: 0.35; } }
.mm-arrow { width: 34px; height: 34px; transition: transform 0.12s linear; filter: drop-shadow(0 1px 2px #000); }
.mm-speed { position: absolute; right: 18px; bottom: 18px; text-align: right; }
.mm-speed .v { font: 800 52px/0.9 ui-monospace, "Courier New", monospace; font-variant-numeric: tabular-nums; }
.mm-speed .u { font-size: 12px; letter-spacing: 0.2em; opacity: 0.8; }
.mm-stats { position: absolute; left: 16px; top: 16px; padding: 8px 12px; font-size: 12px; line-height: 1.55; font-variant-numeric: tabular-nums; }
.mm-stats b { color: #f4c20d; font-size: 16px; }
.mm-map { position: absolute; left: 16px; bottom: 16px; width: 190px; height: 190px; border-radius: 50%; overflow: hidden; border: 2px solid #f4c20daa; box-shadow: 0 6px 24px #0009; background: #1c2b36; }
.mm-map canvas { width: 100%; height: 100%; display: block; }
.mm-toast { position: absolute; left: 50%; bottom: 22%; transform: translateX(-50%); max-width: min(560px, 86vw); padding: 10px 18px; font-size: 17px; text-align: center; opacity: 0; transition: opacity 0.35s; }
.mm-toast.on { opacity: 1; }
.mm-toast small { display: block; font-size: 11px; letter-spacing: 0.18em; color: #f4c20d; margin-bottom: 2px; text-transform: uppercase; }
.mm-credit { position: absolute; right: 8px; bottom: 2px; font-size: 9px; opacity: 0.55; }
.mm-overlay { position: absolute; inset: 0; display: grid; place-items: center; background: radial-gradient(ellipse at center, #0006, #000c); pointer-events: auto; text-align: center; padding: 20px; }
.mm-card { padding: 26px 34px 24px; max-width: 560px; }
.mm-card h1 { margin: 0; font-size: clamp(34px, 7vw, 58px); letter-spacing: 0.04em; line-height: 1; color: #f4c20d; text-shadow: 0 3px 0 #000, 0 0 30px #f4c20d55; }
.mm-card h1 span { color: #f6f1e4; }
.mm-card p { margin: 10px 0 0; font-size: 15px; line-height: 1.5; opacity: 0.92; }
.mm-keys { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; text-align: left; margin: 16px auto 0; font-size: 13px; width: fit-content; }
.mm-keys kbd { background: #2a2b31; border: 1px solid #555; border-bottom-width: 2px; border-radius: 4px; padding: 1px 6px; font: 600 12px ui-monospace, monospace; text-shadow: none; }
.mm-btn { margin-top: 18px; pointer-events: auto; cursor: pointer; background: #f4c20d; color: #111; border: 0; border-radius: 8px; padding: 12px 28px; font-size: 17px; font-weight: 800; letter-spacing: 0.08em; text-shadow: none; box-shadow: 0 4px 0 #8a6d00; }
.mm-btn:active { transform: translateY(2px); box-shadow: 0 2px 0 #8a6d00; }
.mm-btn.alt { background: #2a2b31; color: #f6f1e4; box-shadow: 0 4px 0 #111; font-size: 13px; padding: 9px 14px; margin: 8px 4px 0; }
.mm-btn.alt.on { outline: 2px solid #f4c20d; }
.mm-touch { position: absolute; inset: 0; pointer-events: none; }
.mm-tb { position: absolute; pointer-events: auto; width: 76px; height: 76px; border-radius: 50%; background: #15161a99; border: 2px solid #f4c20d88; color: #f6f1e4; font-size: 26px; display: grid; place-items: center; touch-action: none; -webkit-tap-highlight-color: transparent; }
.mm-tb.on { background: #f4c20dcc; color: #111; }
.mm-touchhint { display: none; }
@media (pointer: coarse) { .mm-keys { display: none; } .mm-touchhint { display: block; } }
/* portrait phone */
@media (max-width: 560px) {
  .mm-stats { left: 8px; top: 8px; padding: 5px 8px; font-size: 10px; line-height: 1.4; } .mm-stats b { font-size: 13px; } .mm-stats .c { display: none; }
  .mm-meter { right: 8px; top: 8px; min-width: 0; padding: 5px 8px; } .mm-meter h4 { font-size: 8px; gap: 10px; } .mm-fare { font-size: 22px; }
  .mm-sub { font-size: 9px; margin-top: 2px; } .mm-sub span:last-child { display: none; }
  .mm-top { left: 8px; right: 8px; top: 64px; transform: none; } .mm-road { display: none; }
  .mm-goal { margin-top: 0; display: flex; padding: 6px 10px; font-size: 12px; gap: 8px; }
  .mm-goal .t { flex: 1; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mm-arrow { width: 24px; height: 24px; flex: none; } .mm-timer { font-size: 15px; }
  .mm-map { left: auto; right: 8px; top: 112px; bottom: auto; width: 104px; height: 104px; }
  .mm-speed { left: 12px; right: auto; top: 112px; bottom: auto; text-align: left; } .mm-speed .v { font-size: 32px; }
  .mm-toast { bottom: 268px; font-size: 14px; padding: 8px 12px; }
  .mm-credit { right: auto; left: 8px; }
  .mm-card { padding: 20px 18px; } .mm-card p { font-size: 13px; }
}
/* landscape phone */
@media (max-height: 500px) and (min-width: 561px) {
  .mm-stats { left: 8px; top: 8px; padding: 5px 8px; font-size: 10px; line-height: 1.4; } .mm-stats b { font-size: 13px; }
  .mm-meter { right: 8px; top: 8px; min-width: 0; padding: 5px 9px; } .mm-meter h4 { gap: 10px; } .mm-fare { font-size: 22px; } .mm-sub { display: none; }
  .mm-top { top: 8px; } .mm-road { display: none; } .mm-goal { margin-top: 0; font-size: 12px; padding: 5px 10px; gap: 8px; }
  .mm-arrow { width: 24px; height: 24px; } .mm-timer { font-size: 15px; }
  .mm-map { left: 8px; top: 76px; bottom: auto; width: 100px; height: 100px; }
  .mm-speed { right: 50%; transform: translateX(50%); bottom: 4px; text-align: center; white-space: nowrap; }
  .mm-speed .v { font-size: 26px; display: inline; } .mm-speed .u { display: inline; margin-left: 5px; font-size: 10px; }
  .mm-toast { bottom: auto; top: 52px; font-size: 13px; padding: 6px 12px; }
  .mm-card { padding: 14px 22px; } .mm-card h1 { font-size: 30px; } .mm-card p { font-size: 12px; margin-top: 6px; } .mm-btn { margin-top: 10px; padding: 9px 22px; }
}
`;

export const rupees = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');

export interface Hud {
  root: HTMLElement;
  mapCanvas: HTMLCanvasElement;
  setSpeed(kmh: number): void;
  setRoad(name: string): void;
  setMeter(fare: number, km: number, hired: boolean): void;
  setStats(earned: number, rides: number, rating: number, clock: string): void;
  setGoal(text: string | null, seconds?: number, arrowDeg?: number): void;
  toast(text: string, who?: string, ms?: number): void;
  overlay(html: string | null): HTMLElement | null;
  update(dt: number): void;
}

export function createHud(parent: HTMLElement): Hud {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.className = 'mm';
  root.innerHTML = `
    <div class="mm-stats mm-panel"><div>EARNED <b class="e">₹0</b></div><div><span class="r">0 rides</span> · <span class="s">★★★★★</span></div><div class="c">16:30</div></div>
    <div class="mm-top"><div class="mm-road"></div>
      <div class="mm-goal mm-panel mm-hidden"><svg class="mm-arrow" viewBox="-12 -12 24 24"><path d="M0-10 L8 8 L0 3 L-8 8 Z" fill="#f4c20d" stroke="#000" stroke-width="1"/></svg><span class="t"></span><span class="mm-timer"></span></div></div>
    <div class="mm-meter mm-panel"><h4><span>METER</span><span class="mm-flag">FOR HIRE</span></h4><div class="mm-fare">₹ 0</div><div class="mm-sub"><span class="km">0.0 km</span><span>Kaali-Peeli · MH 01</span></div></div>
    <div class="mm-speed"><div class="v">0</div><div class="u">KM/H</div></div>
    <div class="mm-map"><canvas width="380" height="380"></canvas></div>
    <div class="mm-toast mm-panel"></div>
    <div class="mm-credit">Map data © OpenStreetMap contributors</div>`;
  parent.appendChild(root);
  const q = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const speedEl = q('.mm-speed .v'), roadEl = q('.mm-road'), fareEl = q('.mm-fare'), kmEl = q('.mm-sub .km'), flagEl = q('.mm-flag');
  const eEl = q('.mm-stats .e'), rEl = q('.mm-stats .r'), sEl = q('.mm-stats .s'), cEl = q('.mm-stats .c');
  const goalEl = q('.mm-goal'), goalText = q('.mm-goal .t'), timerEl = q('.mm-timer'), arrowEl = q('.mm-arrow'), toastEl = q('.mm-toast');
  let toastT = 0, overlayEl: HTMLElement | null = null;
  const cache: Record<string, string> = {};
  const set = (el: HTMLElement, key: string, v: string) => { if (cache[key] !== v) { cache[key] = v; el.textContent = v; } };
  const num = { fare: NaN, km: NaN, earned: NaN, rides: NaN, stars: NaN };
  let shownHired: boolean | null = null, shownSpeed = NaN;

  return {
    root,
    mapCanvas: q<HTMLCanvasElement>('.mm-map canvas'),
    setSpeed(kmh) { const v = Math.round(Math.abs(kmh)); if (v !== shownSpeed) { shownSpeed = v; set(speedEl, 'sp', String(v)); } },
    setRoad(name) { set(roadEl, 'rd', name); },
    // called every frame: compare the numbers and only build strings (number formatting is slow) when one has changed
    setMeter(fare, km, hired) {
      const f = Math.round(fare), k = Math.round(km * 10);
      if (f !== num.fare) { num.fare = f; set(fareEl, 'fare', '₹ ' + f); }
      if (k !== num.km) { num.km = k; set(kmEl, 'km', km.toFixed(1) + ' km'); }
      if (hired !== shownHired) { shownHired = hired; set(flagEl, 'flag', hired ? 'HIRED' : 'FOR HIRE'); flagEl.classList.toggle('hired', hired); }
    },
    setStats(earned, rides, rating, clock) {
      const e = Math.round(earned), full = Math.round(rating);
      if (e !== num.earned) { num.earned = e; set(eEl, 'e', rupees(e)); }
      if (rides !== num.rides) { num.rides = rides; set(rEl, 'r', rides + (rides === 1 ? ' ride' : ' rides')); }
      if (full !== num.stars) { num.stars = full; set(sEl, 's', '★'.repeat(full) + '☆'.repeat(5 - full)); }
      set(cEl, 'c', clock);
    },
    setGoal(text, seconds, arrowDeg) {
      goalEl.classList.toggle('mm-hidden', !text);
      if (!text) return;
      if (cache.goal !== text) { cache.goal = text; goalText.innerHTML = text; }
      if (seconds === undefined) set(timerEl, 'tm', '');
      else {
        const s = Math.max(0, Math.ceil(seconds));
        set(timerEl, 'tm', Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'));
        timerEl.classList.toggle('low', s <= 15);
      }
      arrowEl.style.display = arrowDeg === undefined ? 'none' : '';
      if (arrowDeg !== undefined) arrowEl.style.transform = `rotate(${arrowDeg.toFixed(0)}deg)`;
    },
    toast(text, who, ms = 3800) {
      toastEl.innerHTML = (who ? `<small>${who}</small>` : '') + text;
      toastEl.classList.add('on');
      toastT = ms / 1000;
    },
    overlay(html) {
      overlayEl?.remove(); overlayEl = null;
      if (html === null) return null;
      overlayEl = document.createElement('div');
      overlayEl.className = 'mm-overlay';
      overlayEl.innerHTML = `<div class="mm-card mm-panel">${html}</div>`;
      root.appendChild(overlayEl);
      return overlayEl;
    },
    update(dt) {
      if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.classList.remove('on'); }
    },
  };
}

/** On-screen driving buttons for phones and tablets. Writes into ctx.input.touch. */
export function createTouchControls(root: HTMLElement, touch: { throttle: number; brake: number; steer: number; handbrake: boolean; horn: boolean }, onCamera: () => void, onPause: () => void, onRecover: () => void) {
  const wrap = document.createElement('div');
  wrap.className = 'mm-touch';
  const mk = (label: string, css: string, down: () => void, up: () => void) => {
    const b = document.createElement('div');
    b.className = 'mm-tb';
    b.textContent = label;
    b.style.cssText = css;
    const on = (e: Event) => { e.preventDefault(); b.classList.add('on'); down(); };
    const off = (e: Event) => { e.preventDefault(); b.classList.remove('on'); up(); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
    wrap.appendChild(b);
  };
  let l = 0, r = 0;
  const steer = () => { touch.steer = r - l; };
  mk('◀', 'left:16px;bottom:24px', () => { l = 1; steer(); }, () => { l = 0; steer(); });
  mk('▶', 'left:104px;bottom:24px', () => { r = 1; steer(); }, () => { r = 0; steer(); });
  mk('▲', 'right:16px;bottom:96px', () => { touch.throttle = 1; }, () => { touch.throttle = 0; });
  mk('▼', 'right:104px;bottom:24px', () => { touch.brake = 1; }, () => { touch.brake = 0; });
  mk('📯', 'right:16px;bottom:184px;width:60px;height:60px;font-size:22px', () => { touch.horn = true; }, () => { touch.horn = false; });
  mk('🎥', 'left:16px;bottom:112px;width:52px;height:52px;font-size:18px', onCamera, () => {});
  mk('⏸', 'left:76px;bottom:112px;width:52px;height:52px;font-size:18px', onPause, () => {});
  mk('↺', 'left:136px;bottom:112px;width:52px;height:52px;font-size:20px', onRecover, () => {});
  root.appendChild(wrap);
}
