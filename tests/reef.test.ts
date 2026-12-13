import { describe, it, expect } from 'vitest'
import { synthesize } from '../src/core/atlas'
import { strokeLoad } from '../src/core/fluid'
import { HZ, neutral, Simulation } from '../src/core/sim'
import { draft, recoverCharge } from '../src/core/charge'
import { ContactCues } from '../src/core/feedback'
import { World } from '../src/core/world'
import { dot, length, v3 } from '../src/core/math'
import { Reef } from '../src/core/reef'

describe('currents and drowned relief', () => {
  const w = new World(synthesize(5))
  const reef = w.reef
  it('scours the jet and accretes in shelter without creating dry ground', () => {
    let fast = 0,
      lee = 0,
      forward = 0,
      back = 0
    for (let x = -410; x < 410; x += 13)
      for (let z = -410; z < 410; z += 13) {
        const strip = reef.channel(x, z)
        const crest = reef.deposit(x, z, 0, 0.03, 0.13, 0.21)
        if (strip > 0.93) {
          fast += crest
          forward++
        }
        if (strip < -0.93) {
          lee += crest
          back++
        }
        if (crest < 0 || crest > w.sea - 1.5) throw Error('A deposit broke the waterline')
      }
    expect(forward).toBeGreaterThan(100)
    expect(back).toBeGreaterThan(100)
    expect(lee / back).toBeGreaterThan((3 * fast) / forward)
    expect(reef.deposit(351, 61, w.sea - 3, 0.6, 0.7, 0.5)).toBe(w.sea - 3)
  })

  it('aligns the current with a contour and carries a counterflow along its back', () => {
    const d = 0.002
    let peak = 0,
      most = 0,
      least = 0
    for (let x = -190; x <= 190; x += 7)
      for (let z = -190; z <= 190; z += 7) {
        const v = v3()
        reef.flow(x, z, 11, 30, 0, 0, v)
        const dx = (reef.channel(x + d, z) - reef.channel(x - d, z)) / (2 * d)
        const dz = (reef.channel(x, z + d) - reef.channel(x, z - d)) / (2 * d)
        peak = Math.max(peak, Math.abs(v.x * dx + v.z * dz))
        most = Math.max(most, dot(v, w.air))
        least = Math.min(least, dot(v, w.air))
      }
    expect(peak).toBeLessThan(1e-7)
    expect(most).toBeGreaterThan(9)
    expect(least).toBeLessThan(-2)
  })

  it('turns the jet up the bank, leaves breakers alone, and needs wind to drive it', () => {
    const flow = (r: Reef, depth: number, altitude: number, slope: number) => {
      const v = v3()
      r.flow(0, 0, depth, altitude, w.air.x * slope, w.air.z * slope, v)
      return v
    }
    const calm = new Reef({ ...w.spec, wind: 0 }, w.sea, w.air)
    expect(length(flow(calm, 12, 15, 0))).toBe(0)
    expect(length(flow(reef, 1.55, 15, 0))).toBe(0)
    expect(length(flow(reef, 8, 0, 0))).toBe(0)
    const uphill = flow(reef, 8, 4, 1)
    expect(uphill.y).toBeGreaterThan(1)
    expect(length(uphill)).toBeLessThan(length(flow(reef, 8, 4, 0)))
    expect(new Reef({ ...w.spec, temperature: -8 }, w.sea, w.air).growth).toBe(0)
    expect(new Reef({ ...w.spec, relief: 0 }, w.sea, w.air).mineral).toBe(0)
  })

  it('pulses the pull and kick without altering the mean thrust per full stroke', () => {
    let min = 2,
      max = 0,
      sum = 0
    for (let i = 0; i < 720; i++) {
      const load = strokeLoad((i * Math.PI) / 360)
      min = Math.min(min, load)
      max = Math.max(max, load)
      sum += load
    }
    expect(min).toBeGreaterThan(0)
    expect(min).toBeLessThan(0.58)
    expect(max).toBeGreaterThan(1.63)
    expect(sum / 720).toBeCloseTo(1, 11)
  })
  it('turns the cloak gold only for travel with the flow, without applying thrust', () => {
    const s = new Simulation(w, w.launch(), 0.5)
    const p = { ...s.p, vx: 12, vz: 0, vy: 0, immersion: 1, reserve: 0 }
    const wind = v3(10, 0, 0)
    const withStream = draft(p, wind)
    expect(withStream).toBe(1)
    expect(draft({ ...p, vx: -12 }, wind)).toBe(0)
    expect(draft({ ...p, immersion: 0.49 }, wind)).toBe(0)
    expect(draft({ ...p, vx: 0 }, wind)).toBe(0)
    const upstream = { ...p, vx: -p.vx }
    for (let i = 0; i < 3 * HZ; i++) {
      recoverCharge(p, wind, 12, 0.87)
      recoverCharge(upstream, wind, 12, 0.87)
    }
    expect(p.reserve).toBeGreaterThan(0.67)
    expect(upstream.reserve).toBeLessThan(0.14)
    expect([p.vx, p.vy, p.vz]).toEqual([12, 0, 0])
  })
  it('signals each inlet once and keeps silent while riding the same bend', () => {
    const s = new Simulation(w, w.launch(), 0.5)
    s.p.reserve = 0
    const cue = new ContactCues(),
      ticks: number[] = []
    for (let i = 0; i < 1200; i++) {
      s.step({ ...neutral(0.49), drive: 0.84 })
      cue.update(s, (kind, _, tick) => {
        if (kind === 'lift') ticks.push(tick)
      })
      if (i === 240) expect(s.p.reserve).toBeGreaterThan(0.28)
    }
    expect(ticks).toHaveLength(2)
    expect(ticks[0]).toBeLessThan(HZ)
    expect(ticks[1]).toBeGreaterThan(6 * HZ)
    expect(s.p.immersion).toBeGreaterThan(0.93)
  })
  it('keeps both sides of mineral cells continuous even across the origin', () => {
    const s = { ...w.spec, temperature: -10 }
    const r = new Reef(s, w.sea, v3(1, 0, 0))
    let jump = 0
    for (let i = -9; i < 10; i++)
      for (let j = -240; j < 240; j++) {
        const a = (i * s.wavelength) / 4.31,
          b = (j * s.wavelength) / 4.31 / 32
        const h = (x: number, z: number) => r.deposit(x, z, 0, 0, 0, 0)
        jump = Math.max(
          jump,
          Math.abs(h(a - 0.0001, b) - h(a + 0.0001, b)),
          Math.abs(h(b, a - 0.0001) - h(b, a + 0.0001)),
        )
      }
    expect(jump).toBeLessThan(0.002)
  })
})
