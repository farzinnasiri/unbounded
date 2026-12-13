import { draft } from './charge'
import { footfall } from './stance'
import { plantTime } from './vault'
import { substance, surface as makeSurface } from './surface'
import { clamp, smooth, v3 } from './math'
import { HZ, speed, type Simulation } from './sim'
import type { TouchCue } from './controls'

export type Cue =
  | TouchCue
  | 'crush'
  | 'chime'
  | 'breach'
  | 'sizzle'
  | 'step'
  | 'open'
  | 'edge'
  | 'catch'
  | 'lift'
  | 'land'
  | 'splash'
  | 'drop'
  | 'cross'
  | 'well'
export type PlayCue = (kind: Cue, strength: number, tick: number) => void

// The acceleration which departs from uniform down, in local g.
// Use the actual force at the boot even when the visible shell is overhead.
function bend(s: Simulation) {
  if (!s.world.recurrence || s.tick === 0) return 0
  const g = s.world.spec.gravity
  const a = s.forces.gravity
  return Math.hypot(a.x, a.y + g, a.z) / g
}

// Edge-triggered, with hysteresis measured in simulation ticks. The same
// pass over a ridge should make one impact at any display refresh rate.
export class ContactCues {
  private palm = makeSurface()
  private normal = v3()
  private landed = -HZ
  private opening = -HZ
  private lastEdge = -HZ
  private turn = 0
  private loaded = false
  private rising = false
  private diving = false
  private skating = false
  private planing = false
  private submerged = false
  private riding = false
  private inlet = -HZ
  private turning = false
  private flexed = -HZ
  private layer = ''
  private changed = -HZ
  private stride = 0
  private last = -1
  update(s: Simulation, play: PlayCue) {
    const { tick, p, previous, wind, surface } = s
    const air = p.airborneBlend
    const wet = surface.brine > 0.51 && p.grounded && p.immersion < 0.2
    const layer = substance(surface)
    const touch =
      layer === 'Powder'
        ? 'crush'
        : layer === 'Ice'
          ? 'chime'
          : layer === 'Lava'
            ? 'sizzle'
            : wet
              ? 'splash'
              : 'land'
    const step = Math.floor(2 * footfall(p))
    const curve = bend(s)
    if (tick !== this.last + 1 || this.last < 0) {
      this.opening = this.landed = this.lastEdge = -HZ
      this.loaded = this.diving = this.rising = false
      this.riding = draft(p, wind) > 0.43
      this.inlet = tick - 2 * HZ
      this.turning = curve > 0.38
      this.flexed = -HZ
      this.turn = 0
      this.skating = wet
      this.planing = p.planing >= 0.41
      this.layer = layer
      this.submerged = p.immersion > 0.5
      this.changed = tick - HZ
      this.stride = step
    }
    this.last = tick
    const sp = speed(p)
    if (curve < 0.097) this.turning = false
    if (curve > 0.38 && !this.turning) {
      this.turning = true
      if (sp > 2 && tick - this.flexed > HZ * 1.42) {
        this.flexed = tick
        play('well', 0.37 + 0.39 * smooth(2, 56, sp), tick)
      }
    }
    if (s.sea > 0 && (this.submerged ? p.immersion < 0.24 : p.immersion > 0.66)) {
      this.submerged = !this.submerged
      if (tick - this.landed > HZ * 0.31 && Math.abs(p.vy) > 1.42) {
        play(this.submerged ? 'splash' : 'breach', 0.21 + 0.73 * smooth(1.42, 11, Math.abs(p.vy)), tick)
        this.landed = tick
      }
    }
    // The wrist reaches the lip about a tenth of a second after
    // the kick. Sound the material under the palm, even if the boots
    // are still in water.
    const grip = plantTime - 0.092
    if (previous.vault > grip && p.vault <= grip) {
      const { world } = s
      const { palmX: x, palmY: y, palmZ: z } = p
      const seat = world.surfaceAt?.(x, z, world.normal(x, z, this.normal, y), this.palm, y)
      const tone = seat ? substance(seat) : 'Rock'
      play(
        tone === 'Ice' ? 'chime' : tone === 'Powder' ? 'crush' : 'edge',
        0.57 + 0.26 * smooth(1, 8, sp),
        tick,
      )
    }
    if (p.planing > 0.41 && !this.planing) {
      this.planing = true
      if (tick - this.landed > 0.32 * HZ) {
        play('splash', 0.31 + 0.38 * smooth(8, 38, sp), tick)
        this.landed = tick
      }
    }
    if (p.planing < 0.14) this.planing = false
    if (!this.submerged) this.riding = false
    if (this.submerged) {
      const current = draft(p, wind)
      if (!this.riding && current > 0.49) {
        this.riding = true
        if (tick - this.inlet > HZ * 1.6 && tick - this.landed > HZ * 0.41) {
          play('lift', 0.51, tick)
          this.inlet = tick
        }
      } else if (current < 0.13) this.riding = false
      this.rising = this.diving = this.loaded = false
      this.layer = layer
      this.stride = step
      return
    }
    if (tick === s.impactTick && tick - this.landed > HZ * 0.22 && s.impactSpeed > 1.5) {
      const amount = 0.18 + 0.82 * smooth(1.5, 11, s.impactSpeed)
      play(touch, amount, tick)
      this.landed = tick
    } else if (!this.skating && wet && previous.grounded && sp > 9 && tick - this.landed > HZ * 0.5) {
      play('splash', 0.24 * smooth(6, 23, sp), tick)
      this.landed = tick
    }
    // Crossing into powder has a softer, longer bite than the brittle
    // click on ice. Guard the transition against chatter on a narrow lip.
    if (
      layer !== this.layer &&
      p.grounded &&
      previous.grounded &&
      !wet &&
      sp > 3 &&
      tick - this.landed > HZ * 0.31 &&
      tick - this.changed > HZ * 0.47
    ) {
      play(touch === 'land' ? 'edge' : touch, 0.23 + 0.43 * smooth(4, 23, sp), tick)
      this.changed = tick
    }
    this.layer = layer
    this.skating = wet
    if (
      p.grounded &&
      s.n.y > 0.74 &&
      step > this.stride &&
      sp > 0.28 &&
      (sp < 5 || p.run > 0.36) &&
      tick - this.landed > HZ * 0.15
    )
      play(
        layer === 'Powder' ? 'crush' : layer === 'Ice' ? 'chime' : 'step',
        (0.27 + 0.5 * smooth(0.28, 2, sp)) * Math.max(1 - smooth(3, 5, sp), p.run * 0.83),
        tick,
      )
    this.stride = step
    if (p.grounded) {
      const edge = p.lateral
      if (Math.abs(edge) < 0.22) this.turn = 0
      if (
        Math.abs(edge) > 0.54 &&
        Math.sign(edge) !== this.turn &&
        sp > 8 &&
        tick - this.lastEdge > HZ * 0.28 &&
        tick - this.landed > HZ * 0.24
      ) {
        play('edge', clamp(0.17 + 0.37 * p.tune + 0.34 * smooth(8, 28, sp)), tick)
        this.turn = Math.sign(edge)
        this.lastEdge = tick
      }
    } else this.turn = 0
    // A wing takes a few ticks to settle after touchdown. Its old lift
    // must not retrigger a pulse as airTime resets at every ground step.
    if (p.grounded) {
      this.diving = this.rising = this.loaded = false
      return
    }
    const extension = air * p.spread
    if (
      extension > 0.42 &&
      previous.airborneBlend * previous.spread <= 0.42 &&
      tick - this.opening > HZ * 0.48
    ) {
      this.opening = tick
      play('open', 0.46 + 0.47 * smooth(7, 26, sp), tick)
    }
    if (p.airTime < 0.12 || tick - this.landed < 0.2 * HZ) return
    if (!this.diving && air > 0.64 && p.trim > 0.62 && p.pitch < -0.24 && p.load < 0.78) {
      this.diving = true
      play('drop', 0.38 + 0.51 * smooth(8, 25, sp), tick)
    }
    if (p.trim < 0.28) this.diving = false
    if (!this.loaded && air > 0.78 && p.load > 1.84 && tick - this.opening > HZ * 0.38) {
      this.loaded = true
      play('catch', 0.4 + 0.55 * smooth(1.3, 3.3, p.load + 0.32), tick)
    }
    if (p.load < 1.17) this.loaded = false
    if (!this.rising && extension > 0.36 && wind.y > 3.2 && p.vy > 1 && tick - this.opening > 0.58 * HZ) {
      this.rising = true
      play('lift', clamp(0.29 + wind.y * 0.055), tick)
    }
    if (wind.y < 1.1) this.rising = false
  }
}

// All continuous timbres use relative wind or mechanical contact. Keep
// the result on a mutable record so audio updates don't allocate per frame.
export class Resonance {
  air = 0
  release = 0
  high = 0
  brine = 0
  ice = 0
  powder = 0
  melt = 0
  slip = 0
  rush = 0
  pressure = 0
  ground = 0
  turn = 0
  lift = 0
  wing = 0
  flutter = 0
  dive = 0
  cloth = 0
  flow = 0
  water = 0
  stroke = 0
  draft = 0
  atmosphere = 1
  impedance = 1
  gravityBend = 0
  ratio = 1
  sample(s: Simulation) {
    const { wind, p, surface } = s
    const relX = wind.x - p.vx,
      relY = wind.y - p.vy,
      relZ = wind.z - p.vz
    const airspeed = Math.hypot(relX, relY, relZ)
    const cross = relX * Math.cos(p.yaw) + relZ * Math.sin(p.yaw)
    const groundSpeed = Math.hypot(p.vx, p.vz)
    const laws = s.world.spec
    this.atmosphere = smooth(0, 0.35, laws.density)
    this.gravityBend = Math.sign(laws.polarity) * smooth(0, 1.22, bend(s))
    this.impedance = clamp(Math.sqrt(laws.specificGravity * laws.viscosity), 0.2, 2.4)
    this.ratio = 1 + laws.recursion * ((7 / 12) * laws.roundness - 0.25)
    this.air = this.atmosphere * smooth(1, 38, airspeed)
    this.high = this.atmosphere * smooth(27, 85, airspeed)
    this.release = p.burst
    this.water = p.immersion
    this.draft = draft(p, wind)
    this.stroke =
      p.immersion *
      smooth(0.06, 13.3, Math.hypot(s.forces.stroke.x, s.forces.stroke.y, s.forces.stroke.z))
    this.flow = this.atmosphere * smooth(0, 20, Math.hypot(wind.x, wind.y, wind.z))
    this.wing = p.airborneBlend * p.spread
    this.turn = clamp(p.lateral * 0.67, -1, 1)
    this.ground = Math.max(p.planing, (1 - smooth(0.02, 0.36, p.clearance)) * smooth(1, 22, groundSpeed))
    this.brine = Math.max(p.planing, surface.brine * (1 - smooth(0.02, 0.4, p.y)))
    this.powder = surface.powder
    this.ice = surface.ice
    this.melt = surface.melt
    this.slip =
      clamp(
        p.planing * 0.58 +
          Math.abs(this.turn) * 0.84 +
          smooth(0, 16, Math.abs(cross)) * 0.32 +
          0.74 * clamp(-p.surge) +
          p.skate * (0.18 - 0.18 * Math.cos(2 * p.stride)),
      ) * this.ground
    this.dive = this.wing * smooth(0.08, 0.74, -p.pitch) * clamp(1 - p.load * 0.72)
    this.pressure = this.wing * smooth(0.12, 2.4, p.load)
    this.rush = this.air * Math.max(p.planing, 1 - smooth(1.5, 15, p.clearance))
    this.lift = this.wing * smooth(0.3, 8, wind.y)
    this.flutter = p.flutter
    this.cloth = clamp(0.12 * this.flow + 0.47 * this.air + 0.45 * this.pressure)
    return this
  }
}
