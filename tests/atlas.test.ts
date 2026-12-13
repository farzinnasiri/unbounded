import { describe, it, expect } from 'vitest'
import { synthesize, chartTitle, region } from '../src/core/atlas'
import { signature, defaults } from '../src/core/config'
import { arrival, currentPage, remember, pageFor, readJournal, VISITS } from '../src/core/journal'
import { World } from '../src/core/world'
import { carry, nextWorld } from '../src/core/crossing'
import { Simulation, neutral, HZ, speed } from '../src/core/sim'
import { v3 } from '../src/core/math'

const spot = { x: 57, z: 23, altitude: 4, vx: 3, vy: 1, vz: 0.5, yaw: 0.61, tune: 0.85 }
describe('discovering and revisiting worlds', () => {
  it('chooses fresh codes without modifying their laws or losing an old mark', () => {
    const book = readJournal(null)
    const known = [19195, 5, 6, 40, 47].map(synthesize)
    const variety = new Set<string>()
    const mark = remember(book, known[1], spot)
    mark.mark = spot
    let repeated = 0
    for (let i = 0; i < 96; i++) {
      const w = nextWorld(book, known, i)
      expect(nextWorld(book, known, i)).toEqual(w)
      expect(w).toEqual(synthesize(w.atlas!))
      expect(known.some((s) => s.atlas === w.atlas)).toBe(false)
      expect(pageFor(book, w)).toBeUndefined()
      variety.add(region(w))
      if (region(currentPage(book).world) === region(w)) repeated++
      remember(book, w, spot)
    }
    expect(variety.size).toBeGreaterThanOrEqual(7)
    expect(repeated).toBeLessThan(8)
    expect(pageFor(book, known[1])?.mark).toEqual(spot)
  })
  it('preserves momentum, slip angle, height above open water and charge across worlds', () => {
    const w = new World(synthesize(5))
    const start = { ...w.launch(), y: w.sea + 21.3 }
    const ride = new Simulation(w, start)
    ride.place(start, v3(-43, -9, 15))
    ride.p.reserve = 0.12
    ride.p.airTime = 3
    ride.p.airborneBlend = 1
    const bearing = (s: Simulation) => s.p.vx * Math.sin(s.p.yaw) - s.p.vz * Math.cos(s.p.yaw)
    for (const spec of [defaults.salt, defaults.wind, synthesize(19195), synthesize(6)]) {
      const world = new World(spec)
      const to = new Simulation(world, world.launch())
      carry(ride, to)
      expect(to.p.reserve).toBe(0.12)
      expect(speed(to.p)).toBeCloseTo(speed(ride.p), 7)
      expect(bearing(to)).toBeCloseTo(bearing(ride), 7)
      expect(to.p.vy).toBe(-9)
      expect(to.p.clearance).toBeCloseTo(21.3, 5)
      expect(to.p).toEqual(to.previous)
      for (let i = 0; i < 3 * HZ; i++) to.step(neutral(to.p.tune))
      expect(to.recoveries).toBe(0)
    }
  })
  it('reproduces complete laws from unsigned codes and preserves them in JSON', () => {
    for (const n of [0, 5, 6, 40, 47, 190, 355, 2156873110, 4294967295]) {
      const s = synthesize(n)
      expect(s).toEqual(signature(JSON.parse(JSON.stringify(s))))
      expect(s).toEqual(synthesize(n))
      expect(s.atlas).toBe(n)
      expect(s.seed).toBe(n)
      expect(chartTitle(s)).toContain(region(s))
    }
    for (const n of [-1, 1.3, 1e12, Infinity, NaN]) {
      expect(() => synthesize(n)).toThrow()
      expect(() => signature({ ...defaults.salt, atlas: n })).toThrow()
    }
  })
  it('opens shared worlds without discarding law edits, marks, or the current stop on invalid links', () => {
    const book = readJournal(null)
    const home = remember(book, { ...synthesize(5), gravity: 4.71 }, spot)
    home.mark = spot
    remember(book, defaults.wind, spot)
    expect(arrival(book, '5', 'kite')).toEqual({ page: home, traveler: 'kite' })
    expect(arrival(book, 'salt', 'sirocco').page.world).toEqual(defaults.salt)
    expect(arrival(book, '734', null).page.world).toEqual(synthesize(734))
    expect(arrival(book, '0', 'constructor').traveler).toEqual(book.options.traveler)
    for (const key of [null, '', '4294967296', '-1', '1e3', '1.5', 'https://invalid/'])
      expect(arrival(book, key, '__proto__')).toEqual({
        page: book.pages.wind,
        traveler: book.options.traveler,
      })
    expect(book.current).toBe('wind')
    expect(book.visits).toHaveLength(1)
    expect(home.mark).toEqual(spot)
  })
  it('mixes air, cold, water and heat without selecting physical rules from the title', () => {
    const modes = new Set()
    let icyWing = false,
      hotWing = false,
      coldSea = false
    for (let i = 0; i < 512; i++) {
      const s = synthesize(i),
        world = new World(s)
      modes.add(region(s))
      icyWing ||= region(s) === 'Ice' && world.wing > 0.8
      hotWing ||= world.wing > 0.8 && s.geothermal > 0.8
      coldSea ||= world.sea > 5 && s.temperature < 0
      const other = new World({ ...s, atlas: undefined, family: s.family === 'salt' ? 'wind' : 'salt' })
      expect(world.bed(53, -719)).toEqual(other.bed(53, -719))
      expect(world.windAt(63, 55, 80, v3())).toEqual(other.windAt(63, 55, 80, v3()))
    }
    expect(modes.size).toBeGreaterThanOrEqual(7)
    expect(icyWing && hotWing && coldSea).toBe(true)
  })
  it('starts on an ice field with space to settle into a glide', () => {
    const w = new World(synthesize(40))
    const sim = new Simulation(w, w.launch(), 0.6)
    let strokes = 0
    for (let tick = 0; tick < 960; tick++) {
      sim.step({ drive: 1, steer: 0, brake: false, tune: 0.6 })
      if (sim.p.skate > 0.65) strokes++
    }
    expect(strokes).toBeGreaterThan(760)
    expect(sim.distance).toBeGreaterThan(155)
  })
  it('leaves the two entry worlds intact when code 0 or a collision with their seed is revisited', () => {
    const book = readJournal(null)
    const page = remember(book, synthesize(0), spot)
    page.mark = spot
    remember(book, synthesize(421), { ...spot, z: 55 })
    remember(book, defaults.wind, { ...spot, z: 85 })
    remember(book, synthesize(0), { ...spot, z: 13 })
    expect(book.visits).toHaveLength(2)
    const copy = readJournal(JSON.stringify(book))
    expect(currentPage(copy).mark).toEqual(spot)
    expect(copy.current).toBe(0)
    expect(copy.pages.salt.world).toEqual(defaults.salt)
    expect(copy.pages.wind.last?.z).toBe(85)
    expect(pageFor(copy, synthesize(421))?.last?.z).toBe(55)
    expect(currentPage(copy).last?.z).toEqual(13)
    expect(remember(copy, { ...synthesize(0), seed: 99 }, spot).mark).toBeUndefined()
  })
  it('retains a bounded recent list and preserves unrelated saves upon damage', () => {
    const book = readJournal(null)
    remember(book, synthesize(999), spot).mark = spot
    for (let i = 0; i < 5 * VISITS; i++) remember(book, synthesize(i), spot)
    expect(book.visits.length).toEqual(VISITS)
    expect(pageFor(book, synthesize(999))?.mark).toEqual(spot)
    book.visits[0].world.temperature = 300
    book.visits[1].last = { ...spot, vx: NaN }
    const saved = readJournal(JSON.stringify(book))
    expect(saved.current).toEqual('salt')
    expect(saved.visits[0].last).toBeUndefined()
    expect(saved.visits).toHaveLength(VISITS - 1)
    expect(pageFor(saved, synthesize(999))?.mark).toEqual(spot)
  })
  it('offers real movement on land, on snow, on ice and in a flooded canyon', () => {
    for (const code of [5, 6, 40, 47, 42, 0, 421, 136, 912345]) {
      const world = new World(synthesize(code))
      const s = new Simulation(world, world.launch(), 0.5)
      if (code === 47) expect(s.surface.powder).toBeGreaterThan(0.6)
      if (code === 40) expect(s.surface.ice).toBeGreaterThan(0.6)
      if (code === 5) expect(s.p.immersion).toBe(1)
      for (let i = 0; i < 12 * HZ; i++)
        s.step({ ...neutral(0.5), drive: 1, steer: 0.13, jump: i > 4 * HZ && i < 5 * HZ })
      expect(s.recoveries).toEqual(0)
      expect(s.distance).toBeGreaterThan(30)
      expect(s.p.y).toBeGreaterThanOrEqual(world.height(s.p.x, s.p.z) - 1e-6)
    }
  })
})
