import { describe, expect, it } from 'vitest'
import { ContactCues, Resonance, type Cue } from '../src/core/feedback'
import { makeVoices } from '../src/core/voices'
import { synthesize } from '../src/core/atlas'
import { World } from '../src/core/world'
import { Simulation, neutral, HZ } from '../src/core/sim'
import { defaults } from '../src/core/config'
import { v3 } from '../src/core/math'

describe('sound and haptic drivers', () => {
  it('bends the hem tone with local gravity even without an atmosphere', () => {
    for (const [code, sign] of [
      [3489661085, 1],
      [3271682946, -1],
    ]) {
      const world = new World(synthesize(code)),
        sim = new Simulation(world, world.launch(), 0.5)
      const res = new Resonance(),
        cues = new ContactCues(),
        ticks: number[] = []
      let peak = 0
      for (let t = 0; t < 960; t++) {
        sim.step({ ...neutral(0.5), drive: 1, burst: true })
        cues.update(sim, (cue, _, tick) => {
          if (cue === 'well') ticks.push(tick)
        })
        res.sample(sim)
        peak = Math.max(peak, res.gravityBend * sign)
      }
      expect(peak).toBeGreaterThan(0.8)
      expect(ticks).toHaveLength(1)
      if (!world.spec.density) {
        expect(world.wing).toBe(0)
        expect(world.sea).toBe(0)
        expect(res.air + res.flow + res.high).toBe(0)
        expect(sim.forces.lift).toEqual(v3())
        expect(sim.forces.drag).toEqual(v3())
        expect(sim.p.clearance).toBeGreaterThan(50)
      } else {
        expect(res.air).toBeGreaterThan(0.8)
      }
    }
  })
  it('generates repeatable, finite one-shot voices with silent boundaries', () => {
    const a = makeVoices(),
      b = makeVoices()
    let bytes = 0
    for (const name of Object.keys(a) as (keyof typeof a)[]) {
      const v = a[name]
      expect(v.every(Number.isFinite)).toBe(true)
      expect(Math.abs(v[0]) + Math.abs(v[v.length - 1])).toBe(0)
      expect(v.every((x, i) => x === b[name][i])).toBe(true)
      expect(v.some((x) => x > 0.034)).toBe(true)
      bytes += v.byteLength
    }
    expect(bytes).toBeLessThan(800000)
  })
  it('strikes once for a landing, scales it by normal velocity and ignores shallow breaks in contact', () => {
    const fall = (height: number, horizontal: number) => {
      const w = new World({ ...defaults.salt, relief: 0, density: 0 })
      const s = new Simulation(w, w.launch())
      s.place({ x: 0, z: 0, y: height, yaw: 0 }, v3(0, 0, -horizontal))
      const seen: number[] = []
      const cues = new ContactCues()
      function event(kind: Cue, a: number) {
        if (kind === 'splash') seen.push(a)
      }
      for (let i = 0; i < 2 * HZ; i++) {
        s.step(neutral())
        cues.update(s, event)
      }
      return seen
    }
    expect(fall(0.018, 22)).toEqual([])
    expect(fall(3, 0)).toHaveLength(1)
    expect(fall(3, 0)).toEqual(fall(3, 14))
    expect(fall(4, 0)[0]).toBeGreaterThan(fall(0.6, 0)[0])
  })
  it('separates the wing opening, dive and pullout, leaving the motion unchanged', () => {
    const w = new World(defaults.wind),
      spawn = w.launch(),
      s = new Simulation(w, spawn, 0.79),
      reference = new Simulation(w, spawn, 0.79)
    const f = new Resonance(),
      cues = new ContactCues(),
      seen: Cue[] = []
    const event = (v: Cue) => seen.push(v)
    const i = neutral(0.79)
    let dive = 0,
      pressure = 0
    for (let n = 0; n < 6 * HZ; n++) {
      i.drive = n < 3 * HZ ? 1 : -0.28
      s.step(i)
      reference.step(i)
      cues.update(s, event)
      f.sample(s)
      dive = Math.max(dive, f.dive)
      if (n >= 3 * HZ) pressure = Math.max(pressure, f.pressure)
    }
    expect(dive).toBeGreaterThan(0.1)
    expect(pressure).toBeGreaterThan(0.42)
    expect(seen.filter((x) => ['open', 'drop', 'catch'].includes(x))).toEqual(['open', 'drop', 'catch'])
    expect(f.ground).toBe(0)
    expect(s.p).toEqual(reference.p)
  })
  it('suppresses leftover wing cues on a high-speed landing in a thermal', () => {
    const world = new World({ ...defaults.wind, seed: 1957 }),
      sim = new Simulation(world, world.launch(), 0.79)
    const input = { ...neutral(0.79), drive: 1 }
    const cues = new ContactCues()
    const hits: Cue[] = []
    for (let i = 0; i < 10 * HZ; i++) {
      sim.step(input)
      cues.update(sim, (cue) => {
        hits.push(cue)
        if (['drop', 'lift', 'catch', 'open'].includes(cue)) expect(sim.p.grounded).toBe(false)
      })
    }
    expect(hits).toContain('land')
    expect(hits.filter((x) => x === 'lift').length).toBeLessThan(3)
  })
  it('makes a single edge bite during a sustained carve and distinguishes brine from rock', () => {
    const w = new World({ ...defaults.salt, relief: 0 }),
      s = new Simulation(w, w.launch())
    s.place({ x: 0, y: 0, z: 0, yaw: 0 }, v3(0, 0, -26))
    const f = new Resonance(),
      events: Cue[] = [],
      cues = new ContactCues()
    const i = { ...neutral(0.92), steer: 0.96 }
    for (let n = 0; n < HZ; n++) {
      s.step(i)
      cues.update(s, (c) => events.push(c))
    }
    f.sample(s)
    expect(events.filter((c) => c === 'edge')).toHaveLength(1)
    expect(f.slip).toBeGreaterThan(0.48)
    expect(f.brine).toBe(1)
    s.p.y = 3
    expect(f.sample(s).brine).toBe(0)
  })
})
