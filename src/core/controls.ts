import { clamp, PI } from './math'
import { DT, neutral, type Pose } from './sim'

export type Medium = 'foot' | 'air' | 'skim' | 'swim'

// Change the legend when the available action changes. Overlap the
// thresholds across the meniscus and ignore short bumps in the ground.
export function mediumAt(p: Pose, wing: number, last: Medium): Medium {
  if (p.immersion > (last === 'swim' ? 0.18 : 0.57)) return 'swim'
  if (p.planing > (last === 'skim' ? 0.28 : 0.63) && !p.kick) return 'skim'
  if (
    wing > 0.32 &&
    !p.grounded &&
    p.clearance > 0.26 &&
    (last === 'air' || (p.airTime > 0.23 && p.clearance > 0.94))
  )
    return 'air'
  return 'foot'
}

export function pads(w: number, h: number, bottom = 0) {
  const radius = Math.min(78, Math.max(49, w * 0.158), h * 0.168)
  const dx = radius + Math.max(17, Math.min(w * 0.061, 52))
  const y = h - radius - Math.max(bottom + 22, h * 0.072)
  const button = clamp(radius * 0.516, 25, 36)
  const slider = w - Math.min(56, 16 + button * 0.86)
  const action = slider - button - 40
  const gap = button + 7
  const center = y - 6
  return {
    x: dx,
    y,
    radius,
    slider,
    center,
    action,
    jump: center - gap,
    burst: center - gap * 3,
    brake: center + gap,
    button,
    rail: button * 3.27,
    width: w,
    height: h,
  }
}
type Pads = ReturnType<typeof pads>
export type TouchCue = 'move' | 'tune' | 'brake' | 'detent' | 'jump' | 'burst'
function axis(amount: number, dead: number) {
  const x = clamp((Math.abs(amount) - dead) / (1 - dead))
  return Math.sign(amount) * x * (0.79 + 0.21 * x)
}

export class Controls {
  readonly input = neutral()
  readonly keys = new Set<string>()
  private move = -1
  private slider = -1
  private stop = -1
  private jump = -1
  private burst = -1
  private soaring = false
  private tap = false
  private eye = -1
  private eyeX = 0
  private eyeY = 0
  private lastY = 0
  private pressX = 0
  private railTap: number | null = null
  private notch = 0
  private stickX = 0
  private stickY = 0
  private ox = 0
  private oy = 0
  private pad = pads(390, 844)
  changed: () => void = () => {}
  touch: (cue: TouchCue) => void = () => {}
  look: (yaw: number, pitch: number, held: boolean) => void = () => {}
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
  private get bursting() {
    return this.soaring || this.burst !== -1 || this.keys.has('KeyF')
  }
  private get braking() {
    const k = this.keys
    return this.stop !== -1 || k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyB')
  }
  get visual() {
    const x = this.steer,
      y = this.drive,
      move = this.move !== -1
    return {
      x,
      y,
      tune: this.input.tune,
      braking: this.braking,
      bursting: this.bursting,
      jumping: this.jump !== -1 || this.keys.has('Space'),
      active: move || !!(x || y),
      tuning: this.slider !== -1 || this.keys.has('KeyE') || this.keys.has('KeyQ'),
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
    if (this.eye !== -1) this.look(0, 0, false)
    this.move = this.slider = this.jump = this.burst = this.stop = this.eye = -1
    this.stickX = this.stickY = 0
    this.keys.clear()
    this.tap = this.soaring = false
    this.railTap = null
    Object.assign(this.input, neutral(this.input.tune))
    this.changed()
  }
  key(code: string, pressed: boolean) {
    if (pressed) {
      if (this.keys.has(code)) return
      this.keys.add(code)
      if (code === 'Space') this.requestJump()
      else if (code === 'KeyF') this.touch('burst')
      else
        this.touch(
          code === 'KeyQ' || code === 'KeyE'
            ? 'tune'
            : code === 'KeyB' || code.startsWith('Shift')
              ? 'brake'
              : 'move',
        )
    } else this.keys.delete(code)
    this.changed()
  }
  private requestJump() {
    // A quick tap can start and end between two simulation ticks.
    this.tap = true
    this.touch('jump')
  }
  down(id: number, x: number, y: number) {
    const p = this.pad
    // Claim a finger once. The only chord is a deliberate upward
    // stroke from Jump into Surge. The reverse never forces a jump.
    if (x < Math.min(p.width * 0.49, p.x + p.radius * 1.72) && y > p.y - p.radius * 1.8) {
      if (this.move !== -1) return
      this.move = id
      const d = Math.hypot(x - p.x, y - p.y) / p.radius
      const fixed = d <= 1.4 && d > 0.36
      this.ox = fixed ? p.x : x
      this.oy = fixed ? p.y : y
      this.touch('move')
      this.drag(id, x, y)
      return
    }
    const inColumn = x >= p.slider - 31 && Math.abs(y - p.center) <= p.rail * 0.5 + 34
    const above = y < p.center
    if (inColumn) {
      if (this.slider !== -1) return
      this.slider = id
      this.lastY = y
      this.pressX = x
      // A touch on the handle grabs it immediately. On the track, a
      // tap selects the indicated level or a drag adjusts it relatively.
      const level = 0.5 + (p.center - y) / p.rail
      this.railTap = Math.abs(level - this.input.tune) * p.rail > 13 ? clamp(level) : null
      this.notch = Math.round(6 * this.input.tune)
      this.touch('tune')
    } else if (y < (p.burst + p.jump) / 2 && Math.hypot(x - p.action, y - p.burst) < p.button + 9) {
      if (this.burst !== -1) return
      this.burst = id
      this.touch('burst')
    } else if (Math.hypot(x - p.action, y - (above ? p.jump : p.brake)) < p.button + 9) {
      if (above) {
        if (this.jump !== -1) return
        this.jump = id
        this.requestJump()
      } else {
        if (this.stop !== -1) return
        this.stop = id
        this.touch('brake')
      }
    } else if (this.eye === -1) {
      this.eye = id
      this.eyeX = x
      this.eyeY = y
      this.look(0, 0, true)
      return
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
    } else if (id === this.jump) {
      // A thumb can push off and then unfold into a charged climb while
      // the other thumb steers. Slide back onto Jump to stop spending.
      const distance = Math.hypot(x - p.action, y - p.burst)
      const held = distance < p.button * (this.soaring ? 1.48 : 0.94)
      if (held !== this.soaring) {
        this.soaring = held
        if (held && this.burst === -1) this.touch('burst')
        this.changed()
      }
    } else if (id === this.slider) {
      if (this.railTap !== null) {
        if (Math.hypot(x - this.pressX, y - this.lastY) < 5) return
        this.railTap = null
      }
      this.wheel((this.lastY - y) / p.rail)
      this.lastY = y
    } else if (id === this.eye) {
      // Drag the scenery under the finger. Travel is in screen points
      // and angles so a change of pixel density doesn't alter the camera.
      this.look(
        ((this.eyeX - x) * PI) / Math.min(520, p.width),
        ((this.eyeY - y) * 2.98) / Math.min(860, p.height),
        true,
      )
      this.eyeX = x
      this.eyeY = y
    }
  }
  release(id: number, commit = true) {
    if (id === this.move) {
      this.move = -1
      this.stickX = this.stickY = 0
    } else if (id === this.slider) {
      this.slider = -1
      const level = this.railTap
      this.railTap = null
      if (commit && level !== null && level !== this.input.tune) {
        this.wheel(level - this.input.tune)
        return
      }
    } else if (id === this.jump) {
      this.jump = -1
      this.soaring = false
    } else if (id === this.burst) this.burst = -1
    else if (id === this.stop) this.stop = -1
    else if (id === this.eye) {
      this.eye = -1
      this.look(0, 0, false)
      return
    } else return
    this.changed()
  }
  wheel(by: number) {
    const next = clamp(this.input.tune + by)
    if (next === this.input.tune) return
    this.input.tune = next
    if (Math.abs(6 * next - this.notch) > 0.63) {
      this.notch = Math.round(6 * next)
      this.touch('detent')
    }
    this.changed()
  }
  read() {
    const k = this.keys,
      i = this.input
    i.steer = this.steer
    i.drive = this.drive
    i.brake = this.braking
    i.burst = this.bursting
    i.jump = this.tap || this.jump !== -1 || k.has('Space')
    this.tap = false
    if (k.has('KeyE') || k.has('KeyQ')) this.wheel((+k.has('KeyE') - +k.has('KeyQ')) * DT * 0.68)
    return i
  }
}
