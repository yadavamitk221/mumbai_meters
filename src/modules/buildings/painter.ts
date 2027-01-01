// Canvas painter for facade tiles. Every primitive is drawn three times: colour, and two data canvases
// (glass / glow / height, and tint / roughness), so one description gives albedo, masks and relief.
// Coordinates are METRES inside the tile, x to the right, y UP from the bottom of the floor.

export interface Mat {
  /** css colour */
  c: string;
  /** 1 = surface takes the building's paint colour (draw it in light grey), 0 = keeps its own colour */
  t?: number;
  /** 1 = window glass (shiny, lights up at night) */
  g?: number;
  /** 1 = self-lit at night (signs) */
  e?: number;
  /** relief height 0..1, wall plane = 0.5 */
  h?: number;
  /** roughness */
  r?: number;
}

type Ctx = CanvasRenderingContext2D;
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

export class Painter {
  readonly S: number;
  readonly cols = 8;
  readonly rows: number;
  readonly cc: Ctx; readonly cd: Ctx; readonly ce: Ctx;
  W = 1; H = 1;
  rnd: () => number;
  private all: Ctx[];
  private ox = 0; private oy = 0;

  constructor(S: number, count: number, rnd: () => number) {
    this.S = S; this.rnd = rnd;
    this.rows = Math.ceil(count / this.cols);
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = S * this.cols; c.height = S * this.rows;
      return c.getContext('2d', { willReadFrequently: true })!;
    };
    this.cc = mk(); this.cd = mk(); this.ce = mk();
    this.all = [this.cc, this.cd, this.ce];
  }

  begin(i: number, W: number, H: number) {
    this.W = W; this.H = H;
    this.ox = (i % this.cols) * this.S; this.oy = Math.floor(i / this.cols) * this.S;
    for (const c of this.all) {
      c.save();
      c.beginPath(); c.rect(this.ox, this.oy, this.S, this.S); c.clip();
      c.setTransform(this.S / W, 0, 0, -this.S / H, this.ox, this.oy + this.S);
    }
  }

  end() { for (const c of this.all) c.restore(); }

  private set(m: Mat) {
    const g = Math.round((m.g ?? 0) * 255), e = Math.round((m.e ?? 0) * 255), h = Math.round((m.h ?? 0.5) * 255);
    const t = Math.round((m.t ?? 0) * 255), r = Math.round((m.r ?? 0.85) * 255);
    this.cc.fillStyle = this.cc.strokeStyle = m.c;
    this.cd.fillStyle = this.cd.strokeStyle = `rgb(${g},${e},${h})`;
    this.ce.fillStyle = this.ce.strokeStyle = `rgb(${t},${r},0)`;
  }

  rect(x: number, y: number, w: number, h: number, m: Mat) {
    this.set(m);
    for (const c of this.all) c.fillRect(x, y, w, h);
  }

  path(build: (c: Ctx) => void, m: Mat) {
    this.set(m);
    for (const c of this.all) { c.beginPath(); build(c); c.fill(); }
  }

  stroke(build: (c: Ctx) => void, width: number, m: Mat) {
    this.set(m);
    for (const c of this.all) { c.lineWidth = width; c.beginPath(); build(c); c.stroke(); }
  }

  /** run fn with all canvases clipped to a path */
  clip(build: (c: Ctx) => void, fn: () => void) {
    for (const c of this.all) { c.save(); c.beginPath(); build(c); c.clip(); }
    fn();
    for (const c of this.all) c.restore();
  }

  // ---------------------------------------------------------------- colour-only effects

  /** vertical gradient over a rect (y = bottom): colour at the bottom, colour at the top */
  gradV(x: number, y: number, w: number, h: number, bottom: string, top: string) {
    const g = this.cc.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, bottom); g.addColorStop(1, top);
    this.cc.fillStyle = g; this.cc.fillRect(x, y, w, h);
  }

  gradH(x: number, y: number, w: number, h: number, left: string, right: string) {
    const g = this.cc.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, left); g.addColorStop(1, right);
    this.cc.fillStyle = g; this.cc.fillRect(x, y, w, h);
  }

  tone(x: number, y: number, w: number, h: number, rgba: string) { this.cc.fillStyle = rgba; this.cc.fillRect(x, y, w, h); }

  /** soft shadow cast downwards from a ledge line at height y */
  shadowBelow(x0: number, x1: number, y: number, len: number, a: number) {
    this.gradV(x0, y - len, x1 - x0, len, 'rgba(0,0,0,0)', `rgba(0,0,0,${a})`);
  }

  /** soft shadow to the right of a vertical edge at x */
  shadowRight(x: number, y0: number, y1: number, len: number, a: number) {
    this.gradH(x, y0, len, y1 - y0, `rgba(0,0,0,${a})`, 'rgba(0,0,0,0)');
  }

  speckle(x: number, y: number, w: number, h: number, count: number, alpha: number, size: number) {
    const c = this.cc, r = this.rnd;
    for (let i = 0; i < count; i++) {
      const v = r() < 0.55 ? 0 : 255;
      c.fillStyle = `rgba(${v},${v},${v},${alpha * (0.4 + r() * 0.6)})`;
      const s = size * (0.4 + r());
      c.fillRect(x + r() * w, y + r() * h, s * (0.6 + r()), s * (0.6 + r()));
    }
  }

  /** soft round blotch, wrapped so the tile still repeats */
  blotch(x: number, y: number, rad: number, rgb: string, a: number) {
    const c = this.cc;
    for (let ix = -1; ix <= 1; ix++)
      for (let iy = -1; iy <= 1; iy++) {
        const px = x + ix * this.W, py = y + iy * this.H;
        if (px + rad < 0 || px - rad > this.W || py + rad < 0 || py - rad > this.H) continue;
        const g = c.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
        c.fillStyle = g; c.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      }
  }

  /** dark water streaks running down from a line */
  drips(x0: number, x1: number, yTop: number, len: number, count: number, alpha: number, rgb = '18,16,12') {
    const r = this.rnd;
    for (let i = 0; i < count; i++) {
      const x = x0 + r() * (x1 - x0), w = 0.015 + r() * 0.05, l = len * (0.35 + r() * 0.65);
      const g = this.cc.createLinearGradient(0, yTop, 0, yTop - l);
      g.addColorStop(0, `rgba(${rgb},${alpha * (0.5 + r() * 0.5)})`); g.addColorStop(1, `rgba(${rgb},0)`);
      this.cc.fillStyle = g; this.cc.fillRect(x - w / 2, yTop - l, w, l);
    }
  }

  /** text with its baseline at (x, y); size in metres */
  text(str: string, x: number, y: number, size: number, font: string, color: string, align: CanvasTextAlign = 'center', maxW = 0) {
    const c = this.cc;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    const px = this.ox + (x / this.W) * this.S, py = this.oy + this.S - (y / this.H) * this.S;
    c.font = `${font.replace('$', String(Math.max(4, (size / this.H) * this.S)))}`;
    c.fillStyle = color; c.textAlign = align; c.textBaseline = 'alphabetic';
    if (maxW > 0) c.fillText(str, px, py, (maxW / this.W) * this.S); else c.fillText(str, px, py);
    c.restore();
  }

  /** reads the finished atlas back as two RGBA layer stacks (top row of each layer first) */
  extract(count: number): { a: Uint8Array; b: Uint8Array } {
    const S = this.S, n = S * S * 4;
    const A = new Uint8Array(count * n), B = new Uint8Array(count * n);
    const cw = S * this.cols, ch = S * this.rows;
    const col = this.cc.getImageData(0, 0, cw, ch).data, d1 = this.cd.getImageData(0, 0, cw, ch).data, d2 = this.ce.getImageData(0, 0, cw, ch).data;
    if (LITTLE_ENDIAN) {
      // whole pixels at a time (this loop is the single most expensive step of loading the buildings)
      const c32 = new Uint32Array(col.buffer, col.byteOffset, col.length >> 2), e32 = new Uint32Array(d1.buffer, d1.byteOffset, d1.length >> 2), f32 = new Uint32Array(d2.buffer, d2.byteOffset, d2.length >> 2);
      const A32 = new Uint32Array(A.buffer), B32 = new Uint32Array(B.buffer);
      for (let i = 0; i < count; i++) {
        const ox = (i % this.cols) * S, oy = Math.floor(i / this.cols) * S;
        for (let y = 0; y < S; y++) {
          let src = (oy + y) * cw + ox, dst = (i * S + y) * S;
          for (let x = 0; x < S; x++, src++, dst++) {
            const f = f32[src];
            A32[dst] = (c32[src] & 0x00ffffff) | ((f & 0xff) << 24);
            B32[dst] = (e32[src] & 0x00ffffff) | ((f & 0xff00) << 16);
          }
        }
      }
      return { a: A, b: B };
    }
    for (let i = 0; i < count; i++) {
      const ox = (i % this.cols) * S, oy = Math.floor(i / this.cols) * S;
      for (let y = 0; y < S; y++) {
        let src = ((oy + y) * cw + ox) * 4, dst = i * n + y * S * 4;
        for (let x = 0; x < S; x++, src += 4, dst += 4) {
          A[dst] = col[src]; A[dst + 1] = col[src + 1]; A[dst + 2] = col[src + 2]; A[dst + 3] = d2[src];
          B[dst] = d1[src]; B[dst + 1] = d1[src + 1]; B[dst + 2] = d1[src + 2]; B[dst + 3] = d2[src + 1];
        }
      }
    }
    return { a: A, b: B };
  }
}
