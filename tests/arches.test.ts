import { describe, expect, it } from 'vitest'
import { Quaternion } from 'three/webgpu'
import { synthesize } from '../src/core/atlas'
import { World } from '../src/core/world'
import { defaults, preferences, signature } from '../src/core/config'
import { SECTIONS, type Arch } from '../src/core/arches'
import { dot, mix, v3 } from '../src/core/math'
import { Simulation, neutral, speed } from '../src/core/sim'
import { ChaseCamera } from '../src/render/camera'
import { currentSpot, restoreSpot } from '../src/core/journal'

function site(i = -4) {
  const world = new World({ ...defaults.salt, friction: 0, wind: 0, density: 0, convection: 0, drag: 0 })
  const field = world.arches!
  const stone = field.get(i, -4)
  expect(stone.active).toBe(true)
  return { world, field, stone }
}
const position = (a: Arch, through: number, across: number, y: number) => ({
  x: a.x - a.az * through + a.ax * across,
  z: a.z + a.ax * through + a.az * across,
  y,
  yaw: Math.atan2(-a.az, -a.ax),
})

describe('wind-eroded openings', () => {
  it('generates the same cap after replacing the cached bed, with no seams at the cell edges', () => {
    const { world, field, stone } = site()
    const profile = stone.sections.slice()
    field.get(stone.i + 13, stone.j - 13)
    expect(field.get(-4, -4).sections).toEqual(profile)
    const step = field.pitch
    let active = 0
    for (let i = -9; i < 10; i++)
      for (let j = -9; j < 10; j++) {
        const a = field.get(i, j)
        if (!a.active) continue
        active++
        const radius = Math.hypot(a.reach, a.span)
        expect(a.x - i * step).toBeGreaterThan(radius)
        expect(a.z - j * step).toBeGreaterThan(radius)
        expect((i + 1) * step - a.x).toBeGreaterThan(radius)
        expect((j + 1) * step - a.z).toBeGreaterThan(radius)
        expect(a.sections[1] + a.sections[2]).toBeLessThan(0)
        expect(a.sections[SECTIONS * 3 + 1] + a.sections[SECTIONS * 3 + 2]).toBeLessThan(0)
      }
    expect(active).toBeGreaterThan(35)
    expect(new World(signature({ ...world.spec, version: 3 })).arches).toBeUndefined()
  })
  it('agrees with the section rings on the underside and the traversable crown', () => {
    const { field, stone: a, world: w } = site()
    const s = a.sections
    for (let k = 26; k < 54; k++)
      for (const side of [-0.89, -0.4, 0, 0.4, 0.89]) {
        const x = k * a.spacing - a.span
        const r = s[3 * k + 2],
          z = s[3 * k]
        const p = position(a, z + side * r * a.ratio, x, 0)
        const c = field.column(p.x, p.z)!
        const sideHeight = Math.sqrt(1 - side * side) * r
        expect(c.top).toBeCloseTo(s[k * 3 + 1] + sideHeight, 7)
        expect(c.bottom).toBeCloseTo(s[k * 3 + 1] - sideHeight, 7)
        const top = c.top
        expect(c.normal(c.bottom, v3()).y).toBeLessThan(0)
        expect(w.height(p.x, p.z, top + 1)).toBeCloseTo(top, 7)
        expect(w.normal(p.x, p.z, v3(), top).y).toBeGreaterThan(0)
      }
  })
  it('uses the same quartic shoulders for a hard cap, its normals and its collision surface', () => {
    const w = new World(defaults.wind),
      f = w.arches!
    let samples = 0
    for (let i = -6; i <= 6; i++) {
      const a = f.get(i, 0)
      if (!a.active || !a.table) continue
      const k = SECTIONS / 2,
        z = a.sections[3 * k],
        r = a.sections[3 * k + 2],
        center = a.sections[3 * k + 1]
      for (const depth of [-0.9, -0.6, 0, 0.4, 0.87]) {
        const p = position(a, z + depth * r * a.ratio, 0, 0)
        const c = f.column(p.x, p.z)!
        const height = r * Math.sqrt(Math.sqrt(1 - depth ** 4))
        expect(c.top).toBeCloseTo(center + height, 7)
        expect(c.bottom).toBeCloseTo(center - height, 7)
        const n = c.normal(c.top, v3())
        const along = n.z * a.ax - n.x * a.az
        expect(along / n.y).toBeCloseTo(((depth * r) / height) ** 3 / a.ratio, 6)
        const top = c.top
        expect(f.gap(p.x, top, p.z, v3())).toBeCloseTo(0, 7)
        expect(f.contains(p.x, top - 0.0001, p.z)).toBe(true)
        expect(f.contains(p.x, top + 0.0001, p.z)).toBe(false)
        samples++
      }
    }
    expect(samples).toBeGreaterThan(5)
  })
  it('crosses an open channel, lands on its roof, and restores both positions', () => {
    const { world, stone, field } = site()
    const { x, z } = stone
    const c = field.column(x, z)!
    const top = c.top,
      bottom = c.bottom
    const start = position(stone, -24, 0, 0)
    const s = new Simulation(world, start)
    const v = v3(-stone.az * 18, 0, stone.ax * 18)
    s.place(start, v)
    for (let j = 0; j < 320; j++) {
      s.step(neutral())
      expect(s.p.y).toBeLessThan(bottom)
      expect(field.contains(s.p.x, s.p.y, s.p.z, 1.88)).toBe(false)
    }
    expect((s.p.z - z) * stone.ax - (s.p.x - x) * stone.az).toBeGreaterThan(18)
    const under = new Simulation(world, position(stone, 0, 0, 0))
    const below = currentSpot(under)
    s.place(position(stone, 0, 0, top + 3))
    for (let i = 0; i < 110; i++) s.step(neutral())
    expect(s.p.y).toBeGreaterThan(bottom)
    expect(s.p.clearance).toBeLessThan(0.02)
    const over = currentSpot(s)
    restoreSpot(s, below)
    expect(s.p.y).toBeCloseTo(world.height(x, z), 8)
    restoreSpot(under, over)
    expect(under.p.y).toBeCloseTo(world.height(over.x, over.z) + over.altitude, 6)
    expect(under.p.grounded).toBe(true)
    expect(under.p.airborneBlend).toBe(0)
    expect(under.p.spread).toBe(0)
  })
  it('rejects a second jump from a ceiling, even during overlap with the arch volume', () => {
    const { world, field, stone } = site()
    const { x, z } = stone
    const roof = field.column(x, z)!.bottom
    const here = { x, z, y: roof - 2.61, yaw: 0 }
    const s = new Simulation(world, here)
    s.place(here, v3(0, 22, 0))
    for (let i = 0; i < 20 && s.p.vy > 0; i++) s.step(neutral())
    expect(s.p.clearance).toBeGreaterThan(6)
    expect(s.p.vy).toBeLessThan(0)
    expect(s.impactSpeed).toBeGreaterThan(10)
    s.step({ ...neutral(), jump: true })
    expect(s.forces.jump).toEqual(v3())
    expect(s.p.kick).toBe(0)
  })
  it('meets the foot of a vertical pier without stepping onto its crown', () => {
    const w = new World(synthesize(538927))
    // At the end of one unconstrained step the top of the rock is
    // less than a metre up, but the normal is almost horizontal.
    const x = 306.55,
      z = -829.724
    const roof = w.arches!.column(x, z)!
    expect(roof.top).toBeGreaterThan(0.39)
    expect(roof.normal(roof.top, v3()).y).toBeLessThan(0.05)
    expect(w.height(x, z, 0)).toBe(0)
    expect(w.height(x, z, roof.top + 0.1)).toBe(roof.top)
    expect(w.normal(x, z, v3(), 0).y).toBe(1)
    const start = { x: 306.42, y: 0, z: -829.7508, yaw: 1.75 }
    const s = new Simulation(w, start, 0.38)
    s.place(start, v3(15.6, 0, 3.29))
    for (let i = 0; i < 80; i++) {
      s.step({ ...neutral(0.38), drive: 0.8 })
      expect(s.p.y).toBeCloseTo(0, 4)
      expect(w.arches!.contains(s.p.x, s.p.y, s.p.z, 1.88)).toBe(false)
    }
    expect(s.distance).toBeGreaterThan(9)
  })
  it('carries real momentum around a glancing pier instead of building speed in place', () => {
    const w = new World(synthesize(40))
    const start = { x: -166, y: 0, z: -693, yaw: 5.061565198206351 }
    const s = new Simulation(w, start, 0.54)
    const input = { ...neutral(0.6), drive: 1 }
    let hit = false,
      stalled = 0,
      sliding = 0
    for (let i = 0; i < 1800; i++) {
      const before = s.distance
      s.step(input)
      const p = s.p
      hit ||= s.impactTick === s.tick
      if (speed(p) > 2 && s.distance - before < 0.001) stalled++
      if (i > 1200 && i < 1400) sliding += s.distance - before
      expect(w.arches?.contains(p.x, p.y, p.z, 1.879)).toBe(false)
    }
    expect(hit).toBe(true)
    expect(stalled).toBeLessThan(3)
    expect(sliding).toBeGreaterThan(7)
    expect(s.distance).toBeGreaterThan(262)
    expect(s.recoveries).toBe(0)
  })
  it('splits the incident wind over and beneath solid rock and accelerates the throat', () => {
    const a = new World(defaults.salt)
    const b = new World({ ...defaults.salt, undercut: 0 })
    const stone = a.arches!.get(-4, -4)
    const { x, z } = stone
    const c = a.arches!.column(x, z)!
    const high = c.center + 1.8 * c.radius,
      low = c.center - 1.8 * c.radius
    const through = position(stone, -c.width, 0.0, high)
    const extra = (x: number, y: number, z: number) => {
      const v = a.windAt(x, y, z, v3()),
        u = b.windAt(x, y, z, v3())
      return v3(v.x - u.x, v.y - u.y, v.z - u.z)
    }
    expect(dot(extra(x, low, z), a.air)).toBeGreaterThan(0.1)
    expect(extra(through.x, high, through.z).y).toBeGreaterThan(0)
    expect(extra(through.x, low, through.z).y).toBeLessThan(0)
  })
  it('does not add energy, clip a shoulder or lose the camera on a head strike or glancing edge', () => {
    for (const [i, u, sign, kind] of [
      [-4, -0.05538, -1, 0],
      [-1, -0.56, 1, 1],
      [-3, -0.26, 1, 1],
      [-4, 0.36, 1, 1],
      [-3, (81 / 82 - 0.5) * 1.44, -1, 0],
      [-3, (58 / 62 - 0.5) * 1.44, -1, 2],
      [-1, (13 / 62 - 0.5) * 1.44, 1, 1],
    ]) {
      const { field, world: w, stone: a } = site(i)
      const across = u * a.span
      const point = position(a, 0, across, 0)
      const { center, bottom, top } = field.column(point.x, point.z)!
      const head = kind === 1,
        roof = kind === 2
      const pos = position(
        a,
        head || roof ? 0 : -0.48 * sign * a.span,
        across,
        roof ? top + 0.001 : head ? (bottom + w.height(point.x, point.z)) * 0.5 : center + 6.6,
      )
      const f = (head || roof ? 2 : 28) * sign,
        r = roof ? 17 * sign : head ? 3 : 0
      pos.yaw += Math.atan2(-r, f)
      const sim = new Simulation(w, pos)
      sim.place(pos, v3(-a.az * f + a.ax * r, head ? 23 : 0, a.ax * f + a.az * r))
      const shot = new ChaseCamera(),
        q = new Quaternion()
      const energy = () => 0.5 * speed(sim.p) ** 2 + w.spec.gravity * sim.p.y
      let maxGain = 0,
        contacts = 0,
        snap = 0,
        occluded = 0
      for (let frame = 0; frame < 385; frame++) {
        const p = sim.p
        for (let step = 0; step < 2; step++) {
          const e = energy()
          sim.step(neutral())
          if (sim.impactTick === sim.tick) contacts++
          maxGain = Math.max(maxGain, energy() - e)
          expect(field.contains(p.x, p.y, p.z, 1.879)).toBe(false)
        }
        shot.update(w, p, preferences, 1 / 60, 402 / 874)
        const cam = shot.lens
        if (frame) snap = Math.max(snap, q.angleTo(cam.quaternion))
        q.copy(cam.quaternion)
        for (let k = 1; k <= 41; k++) {
          const t = k / 41,
            lens = cam.position
          const x = mix(p.x, lens.x, t),
            z = mix(p.z, lens.z, t),
            y = mix(p.y + 1.02 - 0.185 * p.landing, lens.y, t)
          if (field.contains(x, y, z) || w.height(x, z) > y) occluded++
        }
      }
      expect(contacts, [i, u, sign, kind].join(' / ')).toBeGreaterThan(0)
      expect(maxGain).toBeLessThan(1e-6)
      expect(occluded).toBe(0)
      expect(snap).toBeLessThan(0.089)
    }
  })
})
