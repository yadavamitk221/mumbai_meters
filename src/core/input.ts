/** Unified driving input from keyboard, touch controls and gamepad. Read it, do not write it (except touch UI code). */
export class Input {
  /** 0..1 */
  throttle = 0;
  /** 0..1 (also reverse when nearly stopped) */
  brake = 0;
  /** -1 (full left) .. +1 (full right) */
  steer = 0;
  handbrake = false;
  horn = false;

  /** values injected by on-screen touch controls */
  touch = { throttle: 0, brake: 0, steer: 0, handbrake: false, horn: false };

  private down = new Set<string>();
  private pressedThisFrame = new Set<string>();
  private pending = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code); this.pending.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    target.addEventListener('blur', () => this.down.clear());
  }

  /** True while a key is held. Uses KeyboardEvent.code, e.g. 'KeyW', 'Space', 'ArrowLeft'. */
  isDown(code: string): boolean { return this.down.has(code); }

  /** True only on the frame the key went down. */
  justPressed(code: string): boolean { return this.pressedThisFrame.has(code); }

  /** Test hook: hold or release a key programmatically. */
  setKey(code: string, held: boolean): void {
    if (held) { if (!this.down.has(code)) this.pending.add(code); this.down.add(code); } else this.down.delete(code);
  }

  /** Drop every held key and touch control (tab hidden, focus lost). */
  releaseAll(): void {
    this.down.clear();
    const t = this.touch;
    t.throttle = t.brake = t.steer = 0; t.handbrake = t.horn = false;
  }

  /** Called by core at the start of every frame. */
  update(): void {
    this.pressedThisFrame = this.pending;
    this.pending = new Set();
    const d = this.down;
    let throttle = d.has('KeyW') || d.has('ArrowUp') ? 1 : 0;
    let brake = d.has('KeyS') || d.has('ArrowDown') ? 1 : 0;
    let steer = (d.has('KeyD') || d.has('ArrowRight') ? 1 : 0) - (d.has('KeyA') || d.has('ArrowLeft') ? 1 : 0);
    let handbrake = d.has('Space');
    let horn = d.has('KeyH') || d.has('KeyE');

    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      if (Math.abs(p.axes[0]) > 0.12) steer = p.axes[0];
      throttle = Math.max(throttle, p.buttons[7]?.value ?? 0);
      brake = Math.max(brake, p.buttons[6]?.value ?? 0);
      handbrake = handbrake || !!p.buttons[0]?.pressed;
      horn = horn || !!p.buttons[2]?.pressed;
      break;
    }
    const t = this.touch;
    this.throttle = Math.max(throttle, t.throttle);
    this.brake = Math.max(brake, t.brake);
    this.steer = Math.abs(t.steer) > Math.abs(steer) ? t.steer : steer;
    this.handbrake = handbrake || t.handbrake;
    this.horn = horn || t.horn;
  }
}
