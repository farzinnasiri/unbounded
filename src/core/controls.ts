import { angle, clamp, PI } from './math'
import { DT, neutral } from './sim'

export function pads(w: number, h: number, bottom = 0) {
  const radius = Math.min(78, Math.max(49, w * 0.158), h * 0.168)
  const dx = radius + Math.max(17, Math.min(w * 0.061, 52))
  const y = h - radius - Math.max(bottom + 22, h * 0.072)
  return { x: dx, ringX: w - dx, y, radius, brake: Math.max(23, radius * 0.404) }
}
type Pads = ReturnType<typeof pads>
export const sweep = PI * 0.75
export type TouchCue = 'move' | 'tune' | 'brake' | 'detent'
type Gesture = 'brake' | 'rim' | 'slide'
function axis(amount: number, dead: number) {
  const x = clamp((Math.abs(amount) - dead) / (1 - dead))
  return Math.sign(amount) * x * (0.79 + 0.21 * x)
}

export class Controls {
  readonly input = neutral()
  readonly keys = new Set<string>()
  private move = -1
  private dial = -1
  private mode: Gesture | null = null
  private theta = NaN
  private lastY = 0
  private notch = 0
  private stickX = 0
  private stickY = 0
  private ox = 0
  private oy = 0
  private pad = pads(390, 844)
  changed: () => void = () => {}
  touch: (cue: TouchCue) => void = () => {}
  private get steer() {
    const k = this.keys
    return clamp(
      this.stickX + +(k.has('KeyD') || k.has('ArrowRight')) - +(k.has('KeyA') || k.has('ArrowLeft')),
      -1,
      1,
    )
  }
  private get drive() {
    const k = this.keys
    return clamp(
      this.stickY + +(k.has('KeyW') || k.has('ArrowUp')) - +(k.has('KeyS') || k.has('ArrowDown')),
      -1,
      1,
    )
  }
  get visual() {
    const x = this.steer,
      y = this.drive,
      move = this.move !== -1
    return {
      x,
      y,
      tune: this.input.tune,
      braking: this.mode === 'brake' || this.keys.has('Space'),
      active: move || !!(x || y),
      dial: this.dial !== -1 || this.keys.has('KeyE') || this.keys.has('KeyQ'),
      ox: move ? this.ox : this.pad.x,
      oy: move ? this.oy : this.pad.y,
    }
  }
  resize(pad: Pads) {
    this.cancel()
    this.pad = pad
  }
  reset(tune: number) {
    this.input.tune = tune
    this.cancel()
  }
  cancel() {
    this.move = this.dial = -1
    this.stickX = this.stickY = 0
    this.keys.clear()
    this.mode = null
    Object.assign(this.input, neutral(this.input.tune))
    this.changed()
  }
  down(id: number, x: number, y: number) {
    const p = this.pad
    const left = x < (p.x + p.ringX) * 0.5
    if (left && this.move === -1) {
      this.move = id
      const d = Math.hypot(x - p.x, y - p.y) / p.radius
      const fixed = d <= 1.4 && d > 0.36
      this.ox = fixed ? p.x : x
      this.oy = fixed ? p.y : y
      this.touch('move')
      this.drag(id, x, y)
      return
    }
    if (left || this.dial !== -1) return
    this.dial = id
    this.lastY = y
    const u = x - p.ringX,
      v = p.y - y,
      d = Math.hypot(u, v)
    this.theta = Math.atan2(u, v)
    // Pick exactly one role for the whole gesture. Going over the brass
    // centre while turning the rim must never collapse or brake the wing.
    if (d <= p.brake) this.mode = 'brake'
    else if (d <= p.radius * 1.28 && Math.abs(this.theta) <= sweep + 0.12) {
      this.mode = 'rim'
      this.input.tune = clamp(0.5 + this.theta / (2 * sweep))
    } else this.mode = 'slide'
    this.notch = Math.round(6 * this.input.tune)
    this.touch(this.mode === 'brake' ? 'brake' : 'tune')
    this.changed()
  }
  private rotate(by: number) {
    const next = clamp(this.input.tune + by)
    if (next === this.input.tune) return
    this.input.tune = next
    // Hysteresis keeps one detent at an edge even with a trembling thumb.
    if (Math.abs(6 * next - this.notch) > 0.63) {
      this.notch = Math.round(6 * next)
      this.touch('detent')
    }
    this.changed()
  }
  drag(id: number, x: number, y: number) {
    const p = this.pad
    if (id === this.move) {
      // Independent axes preserve forward pressure through a hard turn.
      this.stickX = axis((x - this.ox) / p.radius, 0.108)
      this.stickY = axis((this.oy - y) / p.radius, 0.088)
      this.changed()
    } else if (id === this.dial) {
      if (this.mode === 'slide') {
        this.rotate((this.lastY - y) / (2.22 * p.radius))
        this.lastY = y
      }
      if (this.mode === 'rim') {
        const u = x - p.ringX,
          v = p.y - y
        const a = Math.hypot(u, v) > p.brake * 1.18 ? Math.atan2(u, v) : NaN
        // Integrate the short arc across the atan2 seam. Crossing through
        // the centre breaks contact with the rim, so re-grab without a snap.
        if (Number.isFinite(a + this.theta)) this.rotate(angle(a - this.theta) / (2 * sweep))
        this.theta = a
      }
    }
  }
  release(id: number) {
    if (id === this.move) {
      this.move = -1
      this.stickX = this.stickY = 0
    }
    if (id === this.dial) {
      this.dial = -1
      this.mode = null
    }
    this.changed()
  }
  wheel(delta: number) {
    this.rotate(delta)
  }
  read() {
    const k = this.keys,
      i = this.input
    i.steer = this.steer
    i.drive = this.drive
    i.brake = this.mode === 'brake' || k.has('Space')
    if (k.has('KeyE') || k.has('KeyQ')) this.wheel((+k.has('KeyE') - +k.has('KeyQ')) * DT * 0.68)
    return i
  }
}
