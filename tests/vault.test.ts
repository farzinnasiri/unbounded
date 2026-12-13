import { expect, it } from 'vitest'
import { synthesize } from '../src/core/atlas'
import { ContactCues } from '../src/core/feedback'
import { preferences } from '../src/core/config'
import { length, v3 } from '../src/core/math'
import { DT, Simulation, interpolate, neutral } from '../src/core/sim'
import { swingOver } from '../src/core/vault'
import { World } from '../src/core/world'
import { ChaseCamera } from '../src/render/camera'
import { Rig } from '../src/render/rig'

// Reren Floes. The submerged heel is steep, with a round cap just below
// the reach of a swimmer's outstretched hand.
const place = {
  x: -194.70873122838728,
  y: 53.733312561714406,
  z: 83.8708275982969,
  yaw: 2.0324208044410614,
}
const w = new World(synthesize(19195))
const x = Math.sin(place.yaw),
  z = -Math.cos(place.yaw)

it('finds the actual ice lip, plants one palm and clears it on a single kick', () => {
  const s = new Simulation(w, place, 0.5),
    r = new Rig(),
    c = new ChaseCamera()
  const q = r.head.clone()
  expect(s.p.immersion).toBeGreaterThan(0.67)
  const cues = new ContactCues(),
    grips: number[] = []
  let pushes = 0,
    contacts = 0
  for (let t = 1; t <= 130; t++) {
    s.step({ ...neutral(0.72), drive: 0.66, jump: t <= 8 })
    cues.update(s, (tone, _power, tick) => {
      if (tone === 'chime' || tone === 'edge' || tone === 'crush') grips.push(tick)
    })
    const p = s.p
    if (length(s.forces.jump) > 0) pushes++
    if (t === 1) {
      expect(p.vault).toBeGreaterThan(0.4)
      expect(p.palmY).toEqual(w.height(p.palmX, p.palmZ))
      expect(p.palmY - w.sea).toBeGreaterThan(0.75)
      expect(interpolate(s.previous, p, 0.3, s.frame).palmX).toBe(p.palmX)
    }
    c.update(w, p, preferences, DT, 0.46)
    if (t >= 12 && t <= 20)
      for (const traveler of ['sirocco', 'ibis', 'kite'] as const) {
        r.pose(w, p, s.wind, s.n, s.tick * DT, c.lens, traveler)
        const hand = r.limbs[1].hand3
        r.worldPoint(q, p, hand.x, hand.y, hand.z)
        if (Math.hypot(q.x - p.palmX, q.y - p.palmY, q.z - p.palmZ) < 0.075) contacts++
        r.worldPoint(q, p, r.head.x, r.head.y, r.head.z)
        expect(q.y - w.height(q.x, q.z)).toBeGreaterThan(0.2)
      }
    expect(p.y).toBeGreaterThanOrEqual(w.height(p.x, p.z) - 0.00001)
  }
  expect(grips.filter((t) => t < 40)).toEqual([13])
  expect(pushes).toBe(1)
  expect(contacts).toBeGreaterThanOrEqual(23)
  expect(w.height(s.p.x, s.p.z)).toBeGreaterThan(w.sea + 0.1)
  expect(s.p.vault).toBe(0)
})

it('offers a vault only while steering into a reachable lip and verifies it again on the tap', () => {
  const s = new Simulation(w, place, 0.5)
  const move = { ...neutral(0.72), drive: 0.66 }
  for (let i = 0; i < 6; i++) s.step(move)
  expect(s.vaultReady).toBe(true)
  expect(s.p.vault).toBe(0)
  expect(length(s.forces.jump)).toBe(0)
  s.step({ ...move, brake: true })
  expect(s.vaultReady).toBe(false)
  for (let i = 0; i < 5; i++) s.step(move)
  expect(s.vaultReady).toBe(true)
  s.p.yaw += Math.PI
  s.step({ ...move, jump: true })
  expect(s.vaultReady).toBe(false)
  expect(s.p.vault).toBe(0)
  s.place(place)
  for (let i = 0; i < 6; i++) s.step(move)
  expect(s.vaultReady).toBe(true)
  s.step({ ...move, jump: true })
  expect(s.vaultReady).toBe(false)
  expect(s.p.vault).toBeGreaterThan(0)
})

it('allows a short approach window at several swimming speeds', () => {
  const start = { ...place, x: place.x - 4 * x, z: place.z - 4 * z, y: w.sea - 1.08 }
  for (const [speed, trigger] of [
    [3, 81],
    [6, 59],
    [9, 44],
    [12, 37],
  ]) {
    const s = new Simulation(w, start, 0.5)
    s.place(start, v3(x * speed, 0, z * speed))
    let grips = 0
    for (let i = 0; i < 240; i++) {
      s.step({ ...neutral(0.59), drive: 0.9, jump: i >= trigger && i < trigger + 32 })
      if (s.p.vault > s.previous.vault) grips++
    }
    expect(grips).toBe(1)
    expect(w.height(s.p.x, s.p.z)).toBeGreaterThan(w.sea + 0.09)
  }
})

it('turns the rise into forward motion without adding another impulse of work', () => {
  const p = new Simulation(w, place, 0.5).p
  p.vault = 0.28
  p.palmX = p.x
  p.palmY = p.y + 0.33
  p.palmZ = p.z - 0.6
  const v = v3(1.7, 7, -1.9),
    energy = length(v)
  for (let i = 0; i < 30; i++) swingOver(p, v, v3())
  expect(length(v)).toBeCloseTo(energy, 10)
  expect(v.x).toBe(1.7)
  expect(v.z).toBeLessThan(-3.8)
  expect(v.y).toBeLessThan(6.6)
})

it('needs a reachable seat, pressure into the bank and a new jump', () => {
  const open = { ...place, x: place.x - 4 * x, z: place.z - 4 * z }
  for (const [at, drive, jump] of [
    [open, 1, true],
    [place, 0, true],
    [place, 1, false],
    [{ ...place, yaw: place.yaw + Math.PI }, 1, true],
  ] as const) {
    const s = new Simulation(w, at, 0.5)
    s.step({ ...neutral(), drive, jump })
    expect(s.p.vault).toBe(0)
  }
})
