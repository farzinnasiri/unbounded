import { sin, cos, hypot, atan2, exp, tanh, positivePower } from './numeric'
import {
  add,
  angle,
  approach,
  clamp,
  dot,
  length,
  mix,
  scale,
  set,
  smooth,
  unit,
  v3,
  type V3,
} from './math'
import { findLedge, vault, swingOver } from './vault'
import { releaseCharge, recoverCharge } from './charge'
import { immersed, liquidLevel, swim, plane, planing, rideBank } from './fluid'
import { edgeResponse, surface } from './surface'
import { Trace } from './trace'
import type { Environment, Launch } from './world'

import { DT } from './time'
export { HZ, DT } from './time'
import { gaitLength, faceGap, wallFold, strideSpeed } from './stance'
export { STRIDE_LENGTH } from './stance'

// Coordinates are metres, seconds, Y up. Yaw 0 looks along -Z. Positive steering turns right.
export type Input = {
  steer: number
  drive: number
  tune: number
  brake: boolean
  jump?: boolean
  burst?: boolean
}
export const neutral = (tune = 0.4): Input => ({
  steer: 0,
  drive: 0,
  tune,
  brake: false,
  jump: false,
  burst: false,
})
export type Pose = {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  yaw: number
  roll: number
  pitch: number
  spread: number
  gait: number
  run: number
  skate: number
  stride: number
  flutter: number
  airborneBlend: number
  // Expose the forces felt by the traveler to camera, ink, sound and haptics.
  clearance: number
  flare: number
  trim: number
  load: number
  lateral: number
  carveLoad: number
  brace: number
  immersion: number
  surge: number
  reserve: number
  burst: number
  planing: number
  wallX: number
  wallZ: number
  plant: number
  bracing: number
  guard: number
  yieldX: number
  yieldZ: number
  takeoff: number
  vault: number
  palmX: number
  palmY: number
  palmZ: number
  cloth: number
  touchdown: number
  pace: number
  legRoom: number
  skimStance: number
  wetness: number
  settled: number
  landing: number
  airTime: number
  // Jump edge, recovery and grace intervals live in the recorded state.
  pressed: number
  grace: number
  buffer: number
  kick: number
  grounded: boolean
  tune: number
  turn: number
}
function pose(spawn: Launch, tune: number): Pose {
  return {
    ...spawn,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    pressed: 0,
    grace: 0,
    buffer: 0,
    kick: 0,
    tune,
    turn: 0,
    roll: 0,
    pitch: 0,
    spread: 0,
    gait: 0,
    run: 0,
    skate: 0,
    stride: 0,
    flutter: 0,
    airborneBlend: 0,
    clearance: 0,
    flare: 0,
    trim: 0,
    load: 1,
    lateral: 0,
    carveLoad: 0,
    brace: 0,
    immersion: 0,
    surge: 0,
    reserve: 1,
    burst: 0,
    planing: 0,
    wallX: 0,
    wallZ: 0,
    plant: 0,
    bracing: 0,
    guard: 0,
    yieldX: 0,
    yieldZ: 0,
    takeoff: 0,
    vault: 0,
    palmX: 0,
    palmY: 0,
    palmZ: 0,
    cloth: 0,
    touchdown: 0,
    pace: 0,
    legRoom: 0,
    skimStance: 0,
    wetness: 0,
    settled: 0,
    landing: 0,
    airTime: 0,
  }
}
export const speed = (p: Pose) => Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz)
export function interpolate(a: Pose, b: Pose, t: number, out: Pose) {
  for (const key of poseKeys) out[key] = mix(a[key], b[key], t)
  out.yaw = a.yaw + angle(b.yaw - a.yaw) * t
  out.grounded = b.grounded
  // A new grip attaches to a point on the world. Interpolating it
  // from the previous shelf would move the hand across the map.
  if (b.vault > a.vault) {
    out.palmX = b.palmX
    out.palmY = b.palmY
    out.palmZ = b.palmZ
  }
  return out
}
const poseKeys = [
  'x',
  'y',
  'z',
  'vx',
  'vy',
  'vz',
  'roll',
  'pitch',
  'spread',
  'gait',
  'run',
  'skate',
  'stride',
  'flutter',
  'airborneBlend',
  'clearance',
  'flare',
  'trim',
  'load',
  'lateral',
  'carveLoad',
  'brace',
  'immersion',
  'surge',
  'reserve',
  'burst',
  'planing',
  'wallX',
  'wallZ',
  'plant',
  'bracing',
  'guard',
  'yieldX',
  'yieldZ',
  'takeoff',
  'vault',
  'palmX',
  'palmY',
  'palmZ',
  'cloth',
  'touchdown',
  'pace',
  'legRoom',
  'skimStance',
  'wetness',
  'settled',
  'landing',
  'airTime',
  'pressed',
  'grace',
  'buffer',
  'kick',
  'tune',
  'turn',
] as const
const finite = (p: Pose) =>
  poseKeys.every((k) => Number.isFinite(p[k])) && Number.isFinite(p.yaw) && speed(p) < 350

// Rotate the air-relative velocity toward a banked lift normal. Exact rotation
// prevents the kinetic energy gain of explicit Euler applied to a normal force.
export function aerodynamics(
  world: Environment,
  p: Pose,
  wind: V3,
  v: V3,
  pitchInput: number,
  lift: V3,
  drag: V3,
  airFraction = 1,
) {
  const s = world.spec
  const x = v.x - wind.x,
    y = v.y - wind.y,
    z = v.z - wind.z
  const air = Math.sqrt(x * x + y * y + z * z)
  const horizontal = Math.sqrt(x * x + z * z)
  set(lift, 0, 0, 0)
  set(drag, 0, 0, 0)
  if (air < 1e-6 || s.density === 0 || airFraction <= 0) return
  // Pushing both wrists forward turns the leading edge through
  // neutral. The back of the sail catches the relative wind until the
  // path has pitched down with it. At a dive angle the load reverses
  // again. No airflow, no authority to pitch over.
  const inverted = smooth(0.9, 1.14, pitchInput)
  const angleOfAttack = clamp(
    0.78 - 0.795 * pitchInput - (0.63 * y) / air,
    0.065 - 0.296 * inverted,
    1.35,
  )
  // Catching the air broadside trades circulation for pressure drag.
  // High dynamic pressure bends the hem back and reduces projected area.
  // As the flight path turns steeply upward the flexible surface unloads.
  // Limit line tension by feathering the wing, without adding thrust.
  const feather = angleOfAttack < 0 ? 1 : 1 - 0.84 * smooth(0.2, 0.72, y / air)
  const cl = s.lift * angleOfAttack * (1 - 0.6 * p.flare) * feather
  // A committed dive turns the folded mantle edge-on to the flow.
  // As pressure builds, pull the wrists in. Otherwise even the small
  // residual incidence on a wide sail would level a fast dive. Rolling
  // extends the outside arm again, retaining some turning authority.
  const pressure = airFraction * s.density * air * air
  const tuck = smooth(0.66, 1.14, pitchInput) * smooth(1760, 6950, pressure)
  const projected = p.spread * (1 - tuck * (0.824 - 0.12 * Math.abs(p.roll)))
  // Effective half-area per unit mass for a 65 kg traveler. Body drag remains when tucked.
  const loading = airFraction * s.density * 0.021 * projected
  const accel = loading * Math.abs(cl) * air * air
  const tension = 28 + 9 * p.burst
  const delivered = Math.min(3.2 * air, tension, accel)
  if (horizontal > 1e-6 && accel > 0) {
    const phi = (DT * delivered) / air
    // The pair of hands changes incidence. The difference between
    // them still loads the outside panel on the commanded turn.
    const cs = (cl < 0 ? -1 : 1) * cos(p.roll),
      sn = sin(p.roll)
    const nx = (((-x * y) / air) * cs - z * sn) / horizontal
    const ny = (horizontal / air) * cs
    const nz = (((-z * y) / air) * cs + x * sn) / horizontal
    const sa = air * sin(phi),
      ca = cos(phi) - 1
    set(lift, (ca * x + sa * nx) / DT, (ca * y + sa * ny) / DT, (ca * z + sa * nz) / DT)
    add(v, lift, DT)
  }
  const canopy = (2.8 * p.flare) / (1 + (air / 19) ** 2)
  // Above the tension limit the cloth feathers. Induced drag counts
  // the lift actually delivered, not a fictional unbounded wing load.
  const effective = accel > delivered ? cl * (delivered / accel) : cl
  const k =
    s.drag *
    (airFraction * s.density * 0.00083 + loading * (0.022 + 0.077 * effective * effective + canopy))
  const f = (-k * air) / (1 + DT * k * air)
  set(drag, (v.x - wind.x) * f, (v.y - wind.y) * f, (v.z - wind.z) * f)
  add(v, drag, DT)
}

export class Simulation {
  readonly trace = new Trace()
  readonly surface = surface()
  readonly sea: number
  readonly p: Pose
  readonly previous: Pose
  readonly frame: Pose
  readonly wind = v3()
  readonly n = v3(0, 1, 0)
  readonly forces = {
    gravity: v3(),
    lift: v3(),
    drag: v3(),
    contact: v3(),
    drive: v3(),
    friction: v3(),
    carve: v3(),
    jump: v3(),
    buoyancy: v3(),
    resistance: v3(),
    stroke: v3(),
    release: v3(),
    plane: v3(),
  }
  private readonly current = v3()
  private readonly v = v3()
  private readonly d = v3()
  private readonly next = v3()
  private readonly anchor: Launch
  private readonly launch: Launch
  private readonly initialTune: number
  tick = 0
  vaultReady = false
  impactTick = -1000
  impactSpeed = 0
  readonly impactPosition = v3()
  recoveries = 0
  distance = 0
  constructor(
    readonly world: Environment,
    start: Launch,
    tune = 0.42,
  ) {
    this.launch = { ...start }
    this.anchor = { ...start }
    this.initialTune = tune
    this.sea = liquidLevel(world.spec)
    this.p = pose(start, tune)
    this.previous = { ...this.p }
    this.frame = { ...this.p }
    this.place(start)
    Object.assign(this.frame, this.p)
  }
  fromStart() {
    return new Simulation(this.world, this.launch, this.initialTune)
  }
  private sample() {
    const { x, y, z } = this.p
    this.world.normal(x, z, this.n, y)
    if (this.world.surfaceAt) this.world.surfaceAt(x, z, this.n, this.surface, y)
    else this.surface.grip = this.world.grip(x, z, this.n)
    this.world.windAt(x, y + 0.9, z, this.wind)
  }
  place(location: Launch, velocity = v3()) {
    const arch = this.world.arches?.column(location.x, location.z, location.y + 0.94)
    const base = this.world.height(location.x, location.z)
    const y = arch && Math.max(location.y, base) + 1.88 > arch.bottom ? Math.max(base, arch.top) : base
    const initial = pose(location, this.initialTune)
    initial.y = Math.max(location.y, y)
    initial.grounded = initial.y <= y + 0.0001 && velocity.y <= 0
    initial.clearance = initial.y - y
    initial.load = +initial.grounded
    initial.legRoom = smooth(0.08, 0.68, initial.clearance)
    initial.immersion = immersed(this.sea, initial.y)
    if (!initial.grounded && initial.immersion > 0.5) {
      initial.airborneBlend = 1
      initial.spread = 0.59
    }
    initial.pace = length(velocity)
    initial.vx = velocity.x
    initial.vy = velocity.y
    initial.vz = velocity.z
    if (!finite(initial)) throw new Error('Invalid pose')
    this.vaultReady = false
    this.impactTick = -1000
    this.impactSpeed = 0
    set(this.impactPosition, 0, 0, 0)
    this.trace.clear()
    Object.assign(this.p, initial)
    Object.assign(this.previous, initial)
    this.sample()
  }
  recover() {
    this.place(this.anchor)
    this.recoveries++
  }
  restart() {
    this.place(this.launch)
    Object.assign(this.anchor, this.launch)
    this.tick = 0
    this.distance = 0
    this.recoveries = 0
    for (const f of Object.values(this.forces)) set(f, 0, 0, 0)
  }

  step(input: Input, sensitivity = 1) {
    const p = this.p,
      f = this.forces,
      w = this.world,
      s = w.spec,
      n = this.n,
      v = this.v
    if (!finite(p)) this.recover()
    Object.assign(this.previous, p)
    this.tick++
    const steering = clamp((input.steer || 0) * sensitivity, -1, 1)
    const drive = clamp(input.drive || 0, -1, 1)
    p.tune = approach(p.tune, clamp(Number.isFinite(input.tune) ? input.tune : this.initialTune), 12, DT)
    p.turn = approach(p.turn, steering, 10, DT)
    set(v, p.vx, p.vy, p.vz)
    set(f.gravity, 0, -s.gravity, 0)
    const field = w.recurrence
    const initialWell = field?.potential(p.x, p.y, p.z, f.gravity) ?? 0
    set(f.contact, 0, 0, 0)
    set(f.drive, 0, 0, 0)
    set(f.jump, 0, 0, 0)
    set(f.buoyancy, 0, 0, 0)
    set(f.stroke, 0, 0, 0)
    set(f.resistance, 0, 0, 0)
    const depth = this.sea - p.y
    let wet = immersed(this.sea, p.y)
    set(f.carve, 0, 0, 0)
    set(f.friction, 0, 0, 0)
    this.sample()
    set(f.plane, 0, 0, 0)
    // The hem samples the water just below the surface even while
    // the collar is in the wind. A submerged torso uses full drag.
    let skim = 0,
      catchSurface = 0
    // Prepare a leading foot for a shallow entry. Evaluate the same
    // speed and incidence against the current as the eventual contact.
    // The projected catch moves the body only. Water applies no impulse
    // until the boots actually enter it.
    const arrival = -depth / Math.max(1.7, -v.y)
    if (
      this.sea > 0 &&
      !p.grounded &&
      depth < 0.98 &&
      (depth > 0 || (v.y < -0.4 && arrival < 0.315 && p.clearance + depth > 0.065))
    ) {
      w.windAt(p.x, this.sea - 1.2, p.z, this.current)
      skim = planing(depth, p.tune, input.brake, v, this.current, s.specificGravity)
      wet *= 1 - 0.85 * skim
      if (depth < 0.058 && v.y < -0.4)
        catchSurface =
          planing(0.06, p.tune, input.brake, v, this.current, s.specificGravity) *
          smooth(0.315, 0.006, arrival) *
          0.85
    }

    // A leg impulse needs purchase. A short grace interval permits a tap
    // just off a lip. It is consumed on takeoff, so holding the button or
    // tapping in flight cannot add energy. Buffer landings in tick time.
    p.buffer = input.jump && !p.pressed ? 0.125 : Math.max(0, p.buffer - DT)
    p.pressed = input.jump ? 1 : 0
    p.kick = Math.max(0, p.kick - DT)
    p.plant = Math.max(0, p.plant - DT)
    p.vault = Math.max(0, p.vault - DT)
    p.grace = p.grounded ? 0.09 : Math.max(0, p.grace - DT)
    // A swimmer against a steep shore can plant both soles and kick
    // away. Near the waterline an upward stroke alone can hold the
    // swimmer against the face indefinitely. Require solid contact,
    // even during the jump grace period.
    const pushOff = p.plant > 0 && !p.grounded
    const bankKick = wet >= 0.28 && p.clearance < 0.035 && n.y < 0.72
    // At most 20 Hz for the prompt. Never let a cached hold decide
    // the jump. A fast rider can move a full arm's length in 50 ms.
    const preview = !p.pressed && !p.buffer && this.tick % 6 === 0
    const seat = (p.buffer > 0 || preview) && findLedge(w, this.sea, p, wet, drive, input.brake, skim)
    if (preview || p.pressed || input.brake || drive <= 0.23) this.vaultReady = preview && !!seat
    if (seat && p.buffer > 0) {
      vault(w, p, v, seat, f.jump)
      skim = 0
    } else if (skim > 0.6 && p.buffer > 0 && !p.kick && p.planing > 0.27) {
      // The leading foot can push off only under real planing load.
      const spring = (4.7 + 1.9 * skim) / DT
      set(f.jump, 0, spring, 0)
      add(v, f.jump, DT)
      p.kick = 0.45
      p.buffer = p.plant = p.grace = 0
      skim = 0
    } else if ((wet < 0.28 || bankKick) && p.buffer > 0 && p.grace > 0 && !input.brake && !p.kick) {
      if (pushOff && !bankKick) {
        // A wall plant stores the real contact normal for a few ticks.
        // Tangential speed survives the push. Releasing the button is
        // required before a second plant can do work.
        const impulse = (5.9 + 1.8 * smooth(4, 26, length(v))) / DT
        set(f.jump, p.wallX * impulse, 6.4 / DT, p.wallZ * impulse)
      } else if (bankKick) {
        const impulse = mix(6.6, 4.6, wet) / DT
        set(f.jump, n.x * impulse, n.y * impulse, n.z * impulse)
      } else {
        // Push off towards the leading foot. The same limited work becomes
        // either a standing broad jump or a pop normal to a fast edge.
        const speed = length(v)
        const reach = 1 - smooth(2, 15, speed)
        const tissue = smooth(0.15, 1.45, s.density * s.lift)
        const spring = 6.8 + 2.45 * tissue
        const step = reach * (2.1 + 6.3 * tissue + 1.1 * Math.max(0, drive))
        const onFace = p.grounded || (p.clearance < 0.18 && n.y < 0.5)
        const weight = onFace ? 0.73 : 0
        const footing = onFace ? smooth(0.35, 0.84, n.y) : 1
        set(
          f.jump,
          (sin(p.yaw) * step * footing + n.x * spring * weight) / DT,
          (spring * mix(1, n.y, weight * footing)) / DT,
          (-cos(p.yaw) * step * footing + n.z * spring * weight) / DT,
        )
      }
      add(v, f.jump, DT)
      p.kick = 0.45
      p.buffer = p.grace = p.plant = 0
      p.grounded = false
    }
    if (p.kick === 0.45) p.takeoff = strideSpeed(this.previous, n)
    p.planing = approach(p.planing, skim, skim > p.planing ? 21 : 13, DT)
    p.skimStance = approach(p.skimStance, Math.max(skim, catchSurface), 14, DT)
    // A convex lip cannot pull the rider into its back face. Resolve
    // separation using the incoming trajectory before steering the edge.
    if (p.grounded && (dot(v, n) > 0.25 || n.y < 0.42)) p.grounded = false
    const sp = length(v)
    const airspeed = hypot(v.x - this.wind.x, v.y - this.wind.y, v.z - this.wind.z)
    const tissue = smooth(0.15, 1.45, s.density * s.lift)
    const opening = p.grounded ? smooth(1.7, 7.8, sp) * smooth(2, 7, airspeed) : 1 - 0.77 * skim
    const catching = !p.grounded && wet < 0.26 && (input.jump || p.kick > 0)
    // A held jump catches the air. Once clear, a deliberate forward
    // stick can close the leading edge and commit to the dive.
    const diveThrough = smooth(0.38, 0.91, p.airTime) * smooth(0.22, 0.94, drive)
    const area =
      (catching ? mix(1, 0.045 + 0.955 * p.tune, diveThrough) : 0.045 + 0.955 * p.tune) * tissue
    const flare = !p.grounded && input.brake
    p.flare = approach(p.flare, flare ? tissue : 0, flare ? 8 : 12, DT)
    const catchAir = mix(
      input.brake ? (p.grounded ? 0 : tissue) : opening * area,
      input.brake ? 0.98 : 0.31 + 0.43 * p.tune,
      wet,
    )
    p.spread = approach(p.spread, catchAir, catching ? 10 : p.grounded || flare ? 7 : 4.7, DT)
    const edge = p.tune * (1 - 0.82 * tissue)
    const bank = p.grounded
      ? (0.36 + 0.41 * edge) * smooth(0.2, 9, sp) * p.turn
      : 1.12 * p.turn * (1 - 0.46 * p.flare)
    p.roll = approach(p.roll, bank, p.grounded ? 7.2 : 4.7, DT)
    const flightCommand =
      p.grounded || flare
        ? 0
        : (catching ? mix(-0.29 + Math.min(0, drive) * 0.68, drive, diveThrough) : drive) *
          smooth(0.32, 1.24, p.airTime)
    const command = mix(flightCommand, input.jump ? -1 : 1 - 2 * p.tune, wet)
    p.trim = approach(p.trim, command, 11, DT)
    const pitchInput = p.trim * (1 + 0.16 * smooth(0.48, 1, p.trim))
    // Each blade pushes against the ice while the other recovers.
    // Drive limits the work available. Free glides and descents get no
    // motor impulse even while the last visible stride is settling.
    const skating =
      p.grounded && !input.brake && this.surface.ice > 0.001
        ? this.surface.ice *
          (1 - wet) *
          smooth(0.14, 0.66, drive) *
          smooth(2.4, 6.6, sp) *
          smooth(0.64, 0.94, n.y) *
          (1 - 0.9 * smooth(0.12, 0.73, Math.abs(p.turn)))
        : 0
    p.skate = approach(p.skate, skating, skating > p.skate ? 7 : 10, DT)
    if (p.skate > 0.0001) p.stride += DT * (5.34 - 1.42 * smooth(10, 27, sp))
    const braking = input.brake || drive < -0.06
    if (p.grounded) {
      // A hard edge redirects a glide. A skidding turn rotates the body
      // before the velocity catches up. Steering never sets the speed.
      const response = edgeResponse(this.surface, edge, sp)
      const turnRate = mix(2.85, (0.54 + 1.01 * edge) * (0.77 + 0.23 * response), smooth(0, 18, sp))
      p.yaw = angle(p.yaw + DT * p.turn * turnRate)
      const bearing = atan2(v.x, -v.z)
      const free = drive <= 0.01 && Math.abs(steering) < 0.01 && !input.brake
      // On a steep bank total speed can be high while the horizontal
      // bearing is undefined. Never whip the camera through a half-turn.
      // When the climb runs out the boots start sliding backwards. Let
      // gravity carry them down the fall line even if a thumb is still
      // pushing up. Steering keeps priority over passive alignment.
      const slipping = smooth(0.9, 0.64, n.y) * smooth(0.12, 0.68, -v.y / (sp || 1))
      const align = free
        ? smooth(1.35, 5, hypot(v.x, v.z))
        : slipping * smooth(0.28, 2.1, sp) * (1 - smooth(0.12, 0.68, Math.abs(p.turn)))
      if (align) {
        p.yaw = angle(p.yaw + DT * align * clamp(2.35 * angle(bearing - p.yaw), -1.32, 1.32))
      }
      const delta = angle(p.yaw - bearing)
      if (sp > 1e-5) {
        const maxTurn = DT * response * (1.15 + edge * 2 + 2 * smooth(10, 0, sp))
        const authority = free ? 0.13 : 1 - slipping * smooth(0.65, 2.12, Math.abs(delta))
        const carve =
          clamp(delta * (2.5 + edge * 12) * DT * response * response, -maxTurn, maxTurn) * authority
        // Rotate the velocity in the tangent plane. Rebuilding it from
        // a horizontal angle is singular at a wall and can reverse vy.
        const theta = carve * smooth(0.24, 0.72, n.y)
        const ca = cos(theta),
          sa = sin(theta)
        const q = (1 - ca) * dot(n, v)
        const dir = set(
          this.d,
          v.x * ca + (v.y * n.z - v.z * n.y) * sa + n.x * q,
          v.y * ca + (v.z * n.x - v.x * n.z) * sa + n.y * q,
          v.z * ca + (v.x * n.y - v.y * n.x) * sa + n.z * q,
        )
        // Resist an abrupt edge set past the intended bearing on banks.
        if (
          Math.abs(delta) < 0.012 &&
          n.y < 0.85 &&
          Math.abs(angle(atan2(dir.x, -dir.z) - p.yaw)) > Math.abs(delta)
        )
          set(dir, v.x, v.y, v.z)
        set(f.carve, (dir.x - v.x) / DT, (dir.y - v.y) / DT, (dir.z - v.z) / DT)
        set(v, dir.x, dir.y, dir.z)
      }
      const d = set(this.d, sin(p.yaw), 0, -cos(p.yaw))
      d.y = -(d.x * n.x + d.z * n.z) / n.y
      unit(d)
      // Short gestures walk. Full pushes can sustain a run up a bank.
      const throttle = Math.max(0, drive)
      const target = 3.1 * throttle + 23.1 * positivePower(throttle, 2.62)
      // Walk against static resistance at light thumb pressure. The extra
      // push fades before gliding speed and is zero on release.
      const traction =
        throttle > 0 && sp < 8
          ? Math.min(4.5, this.surface.grip * s.gravity * (1 + edge * 1.35)) *
            smooth(0.015, 0.14, throttle) *
            smooth(8, 3, sp)
          : 0
      // A boot can push along a bank, but loses purchase when its
      // direction points up a wall. Keep the existing velocity intact so
      // a fast approach still carries the traveler over a steep lip.
      const purchase =
        smooth(0.4, 0.72, n.y) *
        (1 - smooth(0.39, 0.83, d.y)) *
        (1 - slipping * smooth(0.52, 2.01, Math.abs(delta)))
      const power = input.brake
        ? 0
        : Math.min(
            11.8 * throttle * (1 - 0.52 * p.skate * cos(2 * p.stride)) + traction,
            Math.max(0, (target - dot(v, d)) * 5 + traction),
          )
      add(f.drive, d, power * purchase * (1 - wet))
      add(v, f.drive, DT)
    } else {
      // Velocity leads the camera and scout in flight, with a small wind
      // correction. Only aerodynamic forces can turn an unsupported body.
      const ax = v.x - this.wind.x * p.spread * 0.78,
        az = v.z - this.wind.z * p.spread * 0.78
      const confidence = smooth(1.25, 4, hypot(ax, az))
      const yawRate = clamp(6 * angle(atan2(ax, -az) - p.yaw), -2.05, 2.05)
      p.yaw = angle(p.yaw + DT * mix(confidence * yawRate, 1.98 * p.turn, wet))
    }

    if (p.vault > 0 && !braking) swingOver(p, v, f.contact)
    releaseCharge(p, v, n, wet, tissue, skim, !!input.burst && !input.brake, f.release)
    // Strang split for ballistic motion. Ground impulses are tangent
    // projections. Normal reaction vanishes on a convex lip or at takeoff.
    let beforeX = v.x,
      beforeY = v.y,
      beforeZ = v.z
    // A cliff can supply a normal reaction without a foothold. Keep
    // gravity tangent to the face, allow the sail to work, and do not
    // apply boot propulsion, static friction or a walking animation.
    const wall = !p.grounded && p.clearance < 0.00001 && n.y < 0.46 && dot(v, n) <= 0.012
    if (!p.grounded && !wall) add(v, f.gravity, DT * 0.5)
    aerodynamics(w, p, this.wind, v, pitchInput, f.lift, f.drag, (1 - wet) * (1 - 0.94 * skim))
    if (skim) plane(s, depth, skim, p.turn, p.tune, this.current, v, f.plane)
    if (wet)
      swim(
        s,
        wet,
        p.yaw,
        p.tune,
        drive,
        input.brake,
        !!input.jump,
        this.wind,
        v,
        f.buoyancy,
        f.stroke,
        f.resistance,
        p.flutter,
      )
    let support = false
    if (p.grounded || wall) {
      const aeroN = dot(v, n) / DT
      add(v, n, -dot(v, n))
      const here = w.height(p.x, p.z, p.y)
      // A centered second difference cancels the grade. A one-sided
      // sample minus a smoothed normal can amplify tiny differences by
      // 1/dt² and cause a false takeoff, particularly on a sharp shelf.
      const window = clamp(0.65 / Math.max(1, hypot(v.x, v.z)), DT, 0.08)
      const ahead = w.height(p.x + window * v.x, p.z + window * v.z, p.y)
      const behind = w.height(p.x - window * v.x, p.z - window * v.z, p.y)
      // A neighbouring storey is not curvature. Looking past a sharp
      // edge should leave contact intact until the feet actually reach
      // it. Otherwise each tick falls into the roof and rolls back.
      const discontinuity =
        field && Math.max(Math.abs(ahead - here), Math.abs(behind - here)) > length(v) * window + 0.024
      const curve = discontinuity ? 0 : ((ahead + behind - 2 * here) * n.y) / (window * window)
      // The soles can follow a couple of millimetres of relative motion.
      // Wait for a separation spanning that compliance before releasing
      // contact. This suppresses alternating sub-millimetre hops when
      // aerodynamic lift almost exactly unloads a foot. Friction must
      // fall to zero with the load, even inside this transition.
      const load = -dot(f.gravity, n) + curve - aeroN
      const separation = -0.5 * load * 0.08 ** 2
      const reaction = Math.max(0, load)
      if (separation <= 0.002 && !(wet > 0.52 && load < -0.01)) {
        support = true
        const grip = this.surface.grip
        const brake = (input.brake ? 1 : Math.max(0, -drive)) * smooth(0.48, 0.79, n.y)
        const drag =
          grip * reaction * (1 + edge * 1.35) +
          this.surface.plough *
            sp *
            sp *
            clamp(reaction / s.gravity) *
            (0.66 + Math.abs(p.turn) + 0.48 * edge) +
          brake * (16 + sp * 0.36) * (1 - 0.29 * this.surface.ice + 0.1 * this.surface.powder) +
          Math.abs(p.turn) * edge * 0.026 * sp
        const friction = Math.min(length(v) / DT, drag)
        if (friction > 0) {
          add(f.friction, v, -friction / length(v))
          add(v, f.friction, DT)
        }
        // Static contact can hold a resting foot on a modest incline;
        // it cannot dissipate momentum until the traveler has stopped.
        const still = length(v) < 1e-5 && drive <= 0.01
        if (
          still &&
          n.y > 0.57 &&
          (braking ||
            Math.sqrt(Math.max(0, dot(f.gravity, f.gravity) - dot(f.gravity, n) ** 2)) <
              s.gravity * Math.max(0.2, grip))
        ) {
          set(v, 0, 0, 0)
          set(f.contact, -f.gravity.x, -f.gravity.y, -f.gravity.z)
        } else if (!this.slide(reaction, initialWell)) {
          // A loaded edge can lose its support at a sharp lip. Projection
          // and friction have already changed the incident velocity.
          // Start free motion at that tangent, or half a discarded normal
          // impulse still moves the body upwards without doing work.
          beforeX = v.x
          beforeY = v.y
          beforeZ = v.z
          support = false
          add(v, f.gravity, DT * 0.5)
        }
      } else {
        add(v, n, aeroN * DT)
        add(v, f.gravity, DT * 0.5)
      }
    }
    p.clearance = 0
    if (!support) {
      add(v, f.gravity, DT * 0.5)
      // The aerodynamic rotation is centered between two half gravity
      // kicks. The same midpoint must be used for displacement, or lift
      // contributes an erroneous half-tick of vertical work.
      p.x += (beforeX + v.x) * DT * 0.5
      p.y += (beforeY + v.y) * DT * 0.5
      p.z += (beforeZ + v.z) * DT * 0.5
      const freeY = p.y
      let freeWell = 0
      if (field && s.polarity) {
        // The kicks used the gradient at the start. Correct their work
        // to the exact difference in potential, including step boundaries.
        const prev = this.previous
        freeWell = field.potential(p.x, p.y, p.z)
        const work =
          f.gravity.x * (p.x - prev.x) +
          f.gravity.z * (p.z - prev.z) +
          (f.gravity.y + s.gravity) * (p.y - prev.y)
        const kinetic = dot(v, v)
        if (kinetic > 1e-14)
          scale(v, Math.sqrt(Math.max(0, 1 + (2 * (initialWell - freeWell - work)) / kinetic)))
      }
      let ground = w.height(p.x, p.z, p.y)
      // Find the actual first crossing on a hard landing. Lifting a body
      // to the end of a penetrated step lets a cliff carry it upwards.
      if (this.previous.clearance > 0.001 && p.y < ground - 0.017) {
        const a = this.previous
        let lo = 0,
          hi = 1
        for (let i = 0; i < 7; i++) {
          const t = (lo + hi) * 0.5
          if (w.height(mix(a.x, p.x, t), mix(a.z, p.z, t), mix(a.y, p.y, t)) >= mix(a.y, p.y, t)) hi = t
          else lo = t
        }
        p.x = mix(a.x, p.x, hi)
        p.z = mix(a.z, p.z, hi)
        p.y = mix(a.y, p.y, hi)
        ground = w.height(p.x, p.z, p.y)
      }
      p.clearance = Math.max(0, p.y - ground)
      if (p.y <= ground) {
        const normal = w.normal(p.x, p.z, this.next, p.y)
        const inward = Math.min(0, dot(v, normal))
        const bounce = 0.23 * smooth(0.61, 0.22, normal.y) * smooth(2.5, 8, -inward)
        add(f.contact, normal, (-inward * (1 + bounce)) / DT)
        add(v, normal, -inward * (1 + bounce))
        if (!braking && skim > 0 && bounce === 0)
          rideBank(v, normal, inward, p.planing, p.tune, depth, f.contact)
        // Do not turn a penetration correction into potential energy.
        const v2 = dot(v, v)
        if (v2 > 0) {
          const cost = s.gravity * (ground - freeY) + (field?.potential(p.x, ground, p.z) ?? 0) - freeWell
          scale(v, Math.sqrt(Math.max(0, 1 - (2 * Math.max(0, cost)) / v2)))
        }
        p.y = ground
        if ((!p.grounded && -inward > 0.86 && p.airTime > 0.065) || (-inward > 3.5 && normal.y < 0.7)) {
          this.impactTick = this.tick
          this.impactSpeed = -inward
          set(this.impactPosition, p.x, ground, p.z)
        }
        support = bounce < 0.02 && normal.y > 0.44
        if (!support && -inward > 0.001) {
          p.grace = 0.11
          if (normal.y < 0.54) this.plant(normal)
        }
      }
    }
    if (w.arches?.contains(p.x, p.y, p.z, 1.88)) support = this.hitArch(support)
    if (support && wall && n.y < 0.44) {
      this.plant(n)
      support = false
    }
    p.grounded = support
    if (support) p.plant = 0
    // A wall push may be taken on the first contact tick. Loading the
    // hand and foot takes longer, including when that push is immediate.
    p.bracing = approach(p.bracing, smooth(0, 0.098, p.plant), p.plant > 0 ? 14 : 11, DT)
    // The force boundary is instantaneous. Let the cloth drain and the
    // camera and sound settle a fraction later as they cross it.
    // A cliff can stop the traveler in a tick. The torso takes some
    // of that load before the sprint settles or a swimmer treads water.
    p.pace = approach(p.pace, length(v), 16, DT)
    p.immersion = approach(p.immersion, immersed(this.sea, p.y), 17, DT)
    // Remember a breach until the mantle drains. Merely passing over
    // a channel high above the water cannot start a swimming gesture.
    p.wetness = Math.max(p.immersion, p.wetness - DT * (0.28 + Math.min(airspeed, 56) * 0.003))
    p.airTime = support ? 0 : p.airTime + DT
    p.vx = v.x
    p.vy = v.y
    p.vz = v.z
    if (!finite(p)) {
      this.recover()
      return
    }
    const vertical = support ? v.y : mix(beforeY, v.y, 0.5)
    p.pitch = approach(p.pitch, atan2(vertical, Math.max(2, hypot(v.x, v.z))), 9, DT)
    // Integrate cloth phase. Multiplying elapsed time by the current
    // wind speed would turn a late gust into a discontinuous frame jump.
    const gust = 2.76 + Math.min(airspeed, 36) * 0.192
    const tempo =
      3.12 + Math.min(airspeed, 14) * 0.124 + 1.07 * Math.max(0.0, drive) + 0.62 * (input.jump ? 1 : 0)
    p.flutter += DT * mix(gust, tempo, p.immersion)
    // A one-centimetre break in support isn't a jump. Conversely, stay
    // in the flying pose until real contact after a long descent.
    const release = smooth(0.025, 0.22, p.clearance) * smooth(0.042, 0.19, p.airTime)
    const flight = support ? 0 : Math.max(p.airborneBlend, release)
    p.airborneBlend = approach(p.airborneBlend, flight, support ? 13 : 10, DT)
    // A boot starts to lead before the collision tick. Preserve this
    // asymmetry while weight transfers, even when the ground snaps from
    // several centimetres away to contact in a single substep.
    const closing = support ? 0 : -(v.x * n.x + v.y * n.y + v.z * n.z)
    const ready = smooth(0.14, 0.41, p.airTime) * smooth(0.9, 3.8, closing)
    const strideOut =
      ready *
      smooth(0.356, 0.104, (p.clearance * n.y) / Math.max(1.7, closing)) *
      (1 - p.immersion) *
      (1 - p.planing) *
      smooth(0.58, 0.93, n.y)
    p.touchdown = approach(p.touchdown, strideOut, strideOut > p.touchdown ? 22 : support ? 7 : 14, DT)
    // A boot travelling at 45 m/s can clear an entire facet in a
    // display frame. Read a landing ahead of the feet, so neither the
    // tuck nor its release depends on one abrupt change of normal.
    // A swimmer can meet a rising reef head-first even at a walking
    // pace. Start raising the chin before the stroke strikes the bed.
    const rushed = Math.max(smooth(8, 24, sp), p.immersion * smooth(0.82, 3.4, closing))
    // A lip can throw a skater a few hand spans clear without leaving
    // time for a complete jump pose. Keep skimming over such ripples.
    const shortHop = (1 - smooth(0, 0.13, p.kick)) * smooth(17, 44, sp)
    let room = smooth(0, 0.48 + 0.67 * shortHop, p.clearance)
    let intercept = 0
    if (rushed > 0 && p.clearance < 11 + 0.37 * sp && (support || p.airTime > 0.015)) {
      // An edge can hit a bank while both boots are planted. Look
      // along the current tangent before it lifts into a jump.
      const t = support ? 0.102 : 0.137
      const x = p.x + t * v.x
      const z = p.z + t * v.z
      const arc = p.y + t * (v.y - 0.5 * t * s.gravity)
      let gap = arc - w.height(x, z, p.y)
      // A forward probe can end inside a pier. Its top is deliberately
      // excluded from the walkable bed, but a leading foot will strike it.
      if (w.arches?.contains(x, arc, z, 0.72)) gap = Math.min(gap, -0.75)
      if (closing > 5 && n.y > 0.3 && !support) {
        const along = (p.clearance * n.y) / closing
        room = Math.min(room, 1 - rushed * smooth(0.135, 0.059, along))
      }
      room = Math.min(room, 1 - rushed * smooth(0.49, -0.09, gap))
      // If the bank rises to chest height, lead with the shoulder
      // before contact. A level landing only needs the boots.
      intercept =
        rushed *
        smooth(0.29, 1.64, -gap + Math.min(0, v.y * t)) *
        smooth(-0.84, -0.23, p.pitch) *
        (support ? smooth(0.09, 0.55, -gap / Math.max(0.35, sp * t)) : 1)
    }
    p.legRoom = support ? 0 : approach(p.legRoom, room, room < p.legRoom ? 19 : 14, DT)
    const sinceContact = (this.tick - this.impactTick) * DT
    // A rapid second hit cannot undo the compression from the first.
    const impact =
      sinceContact < 1
        ? smooth(0.9, 10.5, this.impactSpeed) * sinceContact * 12.5 * exp(1 - sinceContact * 12.5)
        : 0
    p.landing = Math.max(impact, p.landing > 1e-5 ? p.landing * exp(-12 * DT) : 0)
    const force = support ? f.carve : skim > 0.14 ? f.plane : f.lift
    const rightX = cos(p.yaw),
      rightZ = sin(p.yaw)
    const lateral = (rightX * force.x + rightZ * force.z) / s.gravity
    const pressure =
      (support ? length(f.contact) : length(f.lift) + length(f.plane) + 0.46 * length(f.resistance)) /
      s.gravity
    p.lateral = approach(p.lateral, clamp(lateral, -2.5, 2.5), 10, DT)
    // Drop into a sustained cut only when the edge can support the
    // lean. The feet transfer weight before the body settles into it.
    // The same filtered load drives the trailing boot and its spray.
    const bite = support
      ? smooth(0.61, 2.05, Math.abs(p.lateral)) *
        smooth(9, 20, sp) *
        smooth(0.77, 0.988, n.y) *
        smooth(0.36, 0.97, pressure) *
        clamp(p.roll * 2.35, -1, 1)
      : 0
    // The feet tuck against a steep face. Let both legs unfold over
    // several ticks when the surface suddenly drops out from under them.
    const tuck = smooth(1, 0.41, n.y) * smooth(1.13, 0.14, p.clearance)
    // A wing takes a short time to refurl after a sharp lip. Sample
    // the same two shoulder clearances even on ticks with no rendering.
    const cave = w.arches?.gap(p.x, p.y + 1.63, p.z, this.d) ?? Infinity
    const face = wallFold(p, n, faceGap(w, p, n))
    const cover = Math.max(face, intercept, smooth(1.47 + clamp(0.06 * sp, 0, 2.1), 0.38, cave))
    // Yield to a pier as a body, not a compass needle. At high speed
    // adjacent faces may have opposing normals only a tick apart.
    const give = smooth(0.98 + Math.min(1.47, sp * 0.026), 0.27, cave)
    const bankPressure = face * (1 - give)
    const ahead = (intercept * (1 - face) * (1 - give)) / Math.max(1, sp)
    p.yieldX = approach(p.yieldX, give * this.d.x + bankPressure * n.x - v.x * ahead, 24, DT)
    p.yieldZ = approach(p.yieldZ, give * this.d.z + bankPressure * n.z - v.z * ahead, 24, DT)
    const foldRate = intercept > face && cave > 2 ? 12 : 32
    p.guard = approach(p.guard, cover, cover > p.guard ? foldRate : 9, DT)
    p.brace = approach(p.brace, tuck, tuck > p.brace ? 33 : 9, DT)
    p.carveLoad = approach(p.carveLoad, bite, support ? 7.7 : 12, DT)
    p.load = approach(p.load, clamp(pressure, 0, 3.5), 12, DT)
    p.surge = approach(p.surge, clamp((length(v) - sp) / (s.gravity * DT), -2.5, 1.5), 7, DT)
    const breeze = (this.wind.x - v.x) * rightX + (this.wind.z - v.z) * rightZ
    const drag = tanh(0.055 * breeze - 0.53 * p.roll - 0.3 * p.lateral)
    p.cloth = approach(p.cloth, drag, 5.2, DT)
    const stride = length(v) * DT
    // A boot can push through dry rock or powder. The stride lengthens
    // before the runner drops into a two-foot slide. Phase is distance
    // based in contact, shared by heel stamps, sound and the illustration.
    const running =
      support && !braking
        ? (this.surface.stone + this.surface.powder * 0.79) *
          (1 - wet) *
          smooth(0.03, 0.41, drive) *
          smooth(2.15, 4.7, sp) *
          smooth(13.45, 10.5, sp) *
          smooth(0.55, 0.86, n.y)
        : 0
    p.run = approach(p.run, running, running > p.run ? 16 : 12, DT)
    // Let gestures finish across a few ticks when movement takes over.
    // The animation weight never gates steering or a new impulse.
    const still = support && sp < 0.39 && Math.abs(drive) < 0.09 && !input.burst && !input.jump
    p.settled = clamp(p.settled + (still ? 1.18 : -6.5) * DT)
    if (support) p.gait += Math.min(0.19, stride * ((2 * Math.PI) / gaitLength(p.run)))
    if (!input.burst) recoverCharge(p, this.wind, sp, tissue)
    this.distance += hypot(p.x - this.previous.x, p.y - this.previous.y, p.z - this.previous.z)
    this.trace.waterline(this.sea, this.previous, p, this.tick)
    this.trace.write(w, p, this.wind, this.tick, this.distance, n, this.surface)
    if (support && n.y > 0.86 && this.tick % 60 === 0) {
      this.anchor.x = p.x
      this.anchor.y = p.y
      this.anchor.z = p.z
      this.anchor.yaw = p.yaw
    }
  }

  private plant(n: V3) {
    const horizontal = hypot(n.x, n.z)
    if (horizontal < 0.5 || n.y < -0.12) return
    this.p.wallX = n.x / horizontal
    this.p.wallZ = n.z / horizontal
    this.p.plant = this.p.grace = 0.143
  }

  // A path through an opening can touch the stone above the head
  // without touching the ground. Clip at the earliest safe fraction,
  // then remove the incoming component. On foot this impulse is also
  // tangent to the floor, so a low ceiling cannot force the boots under it.
  private hitArch(supported: boolean) {
    const { world: w, p, v, previous: a } = this
    const field = w.arches!
    let lo = 0,
      hi = 1
    for (let i = 0; i < 11; i++) {
      const t = (lo + hi) * 0.5
      if (field.contains(mix(a.x, p.x, t), mix(a.y, p.y, t), mix(a.z, p.z, t), 1.88)) hi = t
      else lo = t
    }
    const y = mix(a.y, p.y, hi)
    const c = field.column(mix(a.x, p.x, hi), mix(a.z, p.z, hi), y + 0.94)!
    const impactY = clamp(c.center, y, y + 1.88)
    const normal = c.normal(impactY, this.next)
    const foot = normal.y > 0.45
    const ceiling = normal.y < -0.12
    if (supported && !foot) {
      add(normal, this.n, -dot(normal, this.n))
      unit(normal)
    }
    const incoming = Math.min(0, dot(v, normal))
    const reflect = foot ? 0 : 0.23 * smooth(1.7, 8, -incoming)
    const impulse = -incoming * (1 + reflect)
    add(v, normal, impulse)
    add(this.forces.contact, normal, impulse / DT)
    const before = p.y
    const potential = w.recurrence?.potential(p.x, p.y, p.z) ?? 0
    p.x = mix(a.x, p.x, lo)
    p.z = mix(a.z, p.z, lo)
    p.y = mix(a.y, p.y, lo)
    const h = w.height(p.x, p.z, p.y)
    if (h > p.y + 1e-5 || field.contains(p.x, Math.max(h, p.y), p.z, 1.88)) {
      p.x = a.x
      p.y = a.y
      p.z = a.z
      p.clearance = a.clearance
    } else {
      p.y = Math.max(h, p.y)
      p.clearance = p.y - h
    }
    if (!foot && supported && a.grounded && p.clearance <= 0.001) {
      this.followPier(DT * (1 - lo))
    }
    const speed2 = dot(v, v)
    const cost =
      w.spec.gravity * (p.y - before) + (w.recurrence?.potential(p.x, p.y, p.z) ?? 0) - potential
    if (cost > 0 && speed2 > 0) scale(v, Math.sqrt(Math.max(0, 1 - (2 * cost) / speed2)))
    if (incoming < -0.89) {
      this.impactTick = this.tick
      this.impactSpeed = -incoming
      set(this.impactPosition, p.x, impactY, p.z)
    }
    if (!supported && ceiling) p.grace = p.plant = 0
    else if (!foot && !ceiling) this.plant(normal)
    else if (foot) p.grace = 0.09
    return (supported || foot) && p.clearance <= 0.001
  }

  // A persistent push against a pier hits it at fraction zero every
  // tick. Spend the remaining time sliding along the contact, otherwise
  // the skater freezes in place while accumulating tangential speed.
  private followPier(time: number) {
    const { p, world: w, v } = this
    const field = w.arches!
    const distance = length(v) * time
    if (distance < 1e-8) return
    let x = p.x + v.x * time,
      z = p.z + v.z * time
    for (let i = 0; i < 4; i++) {
      const y = w.height(x, z, p.y)
      if (Math.abs(y - p.y) > distance + 0.001) break
      const c = field.column(x, z, y + 0.94)
      if (!c || y >= c.top - 1e-6 || y + 1.88 <= c.bottom + 1e-6) {
        p.x = x
        p.y = y
        p.z = z
        p.clearance = 0
        return
      }
      // A section seam may turn into the tangent. Clip to the new
      // plane too and leave a sub-millimetre separation for rounding.
      const normal = c.normal(clamp(c.center, y, y + 1.88), this.next)
      add(normal, this.n, -dot(normal, this.n))
      unit(normal)
      const inward = Math.min(0, dot(normal, v))
      add(this.forces.contact, normal, -inward / DT)
      add(v, normal, -inward)
      const overlap = normal.x * (p.x - x) + normal.z * (p.z - z) + normal.y * (p.y - y)
      const offset = Math.max(0, overlap) + Math.min(0.0001, distance * 0.02)
      x += normal.x * offset
      z += normal.z * offset
    }
    // Both planes have closed around the boot. No unspent velocity
    // should survive a fully blocked step.
    add(this.forces.contact, v, -1 / DT)
    set(v, 0, 0, 0)
  }

  private slide(reaction: number, initialWell: number) {
    const { p, world: w, v, n } = this
    const g = w.spec.gravity
    const v2 = dot(v, v)
    // Midpoint tangent motion. Balance actual height change against kinetic
    // energy rather than integrating a guessed slope through a curved cell.
    const gravity = this.forces.gravity
    const normalPull = dot(gravity, n)
    const gx = gravity.x - normalPull * n.x,
      gz = gravity.z - normalPull * n.z
    const x = p.x + (v.x + gx * DT * 0.5) * DT,
      z = p.z + (v.z + gz * DT * 0.5) * DT
    const y = w.height(x, z, p.y)
    // Leaving the edge of a hanging deck is free flight. Do not
    // exchange the entire height of the deck for speed in one step.
    if (p.y - y > Math.sqrt(v2) * DT + 0.023) return false
    const remaining = v2 + 2 * (g * (p.y - y) + initialWell - (w.recurrence?.potential(x, y, z) ?? 0))
    if (remaining <= 0) {
      set(v, 0, 0, 0)
      return true
    }
    const newNormal = w.normal(x, z, this.next, y)
    const outward = dot(v, newNormal)
    const bend = dot(n, newNormal)
    // Refuse to bend around a crest if the free trajectory would clear
    // the surface. Stepping onto a hard corner instead dissipates speed.
    const gap = (p.y + v.y * DT + gravity.y * DT * DT * 0.5 - y) * newNormal.y
    if (outward > 0.44 && gap > 0.0015) return false
    if (bend < 0.966 && outward < -3.4 && newNormal.y < 0.74) {
      this.impactTick = this.tick
      this.impactSpeed = -outward
      set(this.impactPosition, p.x, p.y, p.z)
      add(this.forces.contact, newNormal, -outward / DT)
      add(v, newNormal, -outward)
      // At a hard edge stay on the incident side and carry only the
      // tangential component into the next step.
      const away = dot(v, n)
      if (away < 0) add(v, n, -away)
      return true
    }
    v.x += gx * DT
    v.y += (w.recurrence ? gravity.y - normalPull * n.y : g * (n.y * n.y - 1)) * DT
    v.z += gz * DT
    // Parallel transport from one support plane to the next by the
    // shortest rotation. A traverse across a bank no longer reshapes vy
    // from a noisy near-vertical height derivative.
    if (bend > -0.75) {
      const along = -dot(v, newNormal) / (1 + bend)
      add(v, n, along)
      add(v, newNormal, along)
    } else add(v, newNormal, -dot(v, newNormal))
    scale(unit(v), Math.sqrt(remaining))
    add(this.forces.contact, n, reaction)
    p.x = x
    p.y = y
    p.z = z
    return true
  }
}

// No wall clock reads in the simulation. The caller records any lost time.
export class Clock {
  remainder = 0
  dropped = 0
  advance(seconds: number, step: () => void) {
    const elapsed = Math.max(0, seconds)
    this.dropped += Math.max(0, elapsed - 0.1)
    this.remainder += Math.min(elapsed, 0.1)
    let ticks = 0
    while (this.remainder + 1e-10 >= DT) {
      this.remainder -= DT
      step()
      ticks++
    }
    if (this.remainder < 0) this.remainder = 0
    return ticks
  }
  get alpha() {
    return this.remainder / DT
  }
}
