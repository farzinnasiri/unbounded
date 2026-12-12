import { clamp, PI } from './math'
import { DT, neutral } from './sim'

export function pads(w: number, h: number, bottom = 0) {
  const radius = Math.min(56, Math.max(37, w * 0.112), h * 0.125)
  const dx = radius + Math.max(21, Math.min(w * 0.068, 56))
  const y = h - radius - Math.max(bottom + 16, h * 0.057)
  return { x: dx, ringX: w - dx, y, radius }
}
type Pads = ReturnType<typeof pads>
export const sweep = PI * 0.75

export class Controls {
  readonly input = neutral()
  readonly keys = new Set<string>()
  private move = -1
  private dial = -1
  private brake = false
  private stickX = 0
  private stickY = 0
  private ox = 0
  private oy = 0
  private pad = pads(390, 844)
  changed: () => void = () => {}
  get visual() {
    return {
      x: this.stickX,
      y: this.stickY,
      tune: this.input.tune,
      braking: this.brake,
      active: this.move !== -1,
      dial: this.dial !== -1,
      ox: this.ox,
      oy: this.oy,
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
    this.brake = false
    Object.assign(this.input, neutral(this.input.tune))
    this.changed()
  }
  down(id: number, x: number, y: number) {
    const p = this.pad
    if (x < (p.x + p.ringX) * 0.5 && this.move === -1) {
      this.move = id
      const fixed = Math.hypot(x - p.x, y - p.y) < p.radius * 1.52
      this.ox = fixed ? p.x : x
      this.oy = fixed ? p.y : y
    } else if (
      x >= (p.x + p.ringX) * 0.5 &&
      this.dial === -1 &&
      Math.hypot(x - p.ringX, y - p.y) < p.radius * 1.8
    ) {
      this.dial = id
    } else return
    this.drag(id, x, y)
  }
  drag(id: number, x: number, y: number) {
    const p = this.pad
    if (id === this.move) {
      const sx = (x - this.ox) / (p.radius * 0.82),
        sy = (this.oy - y) / (p.radius * 0.82)
      const d = Math.hypot(sx, sy)
      const amp = clamp((d - 0.08) / 0.92) / (d || 1)
      this.stickX = sx * amp
      this.stickY = sy * amp
    } else if (id === this.dial) {
      const u = x - p.ringX,
        v = p.y - y
      this.brake = Math.hypot(u, v) < p.radius * 0.38
      const a = Math.atan2(u, v)
      if (!this.brake && Math.abs(a) <= sweep) this.input.tune = 0.5 + a / (2 * sweep)
    } else return
    this.changed()
  }
  release(id: number) {
    if (id === this.move) {
      this.move = -1
      this.stickX = this.stickY = 0
    }
    if (id === this.dial) {
      this.dial = -1
      this.brake = false
    }
    this.changed()
  }
  wheel(delta: number) {
    this.input.tune = clamp(this.input.tune + delta)
    this.changed()
  }
  read() {
    const k = this.keys,
      i = this.input
    i.steer = clamp(
      this.stickX + +(k.has('KeyD') || k.has('ArrowRight')) - +(k.has('KeyA') || k.has('ArrowLeft')),
      -1,
      1,
    )
    i.drive = clamp(
      this.stickY + +(k.has('KeyW') || k.has('ArrowUp')) - +(k.has('KeyS') || k.has('ArrowDown')),
      -1,
      1,
    )
    i.brake = this.brake || k.has('Space')
    if (k.has('KeyE') || k.has('KeyQ')) this.wheel((+k.has('KeyE') - +k.has('KeyQ')) * DT * 0.68)
    return i
  }
}
