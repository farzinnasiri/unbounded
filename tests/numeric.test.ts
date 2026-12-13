import { it, expect } from 'vitest'
import { sin, cos, atan2, exp, tanh, hypot, positivePower } from '../src/core/numeric'
import { angle, random, TAU } from '../src/core/math'

it('resolves all quadrants, signed axes and the short turn at the yaw boundary', () => {
  for (const x of [0, -0, 1, -1, 2, -2]) {
    for (const y of [0, -0, 1, -1, 2, -2]) {
      if (x === 0 || y === 0) expect(atan2(y, x)).toBe(Math.atan2(y, x))
      else expect(Math.abs(atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-15)
    }
  }
  expect(angle(TAU - 0.01)).toBeCloseTo(-0.01, 13)
  expect(angle(-TAU + 0.01)).toBeCloseTo(0.01, 13)
  expect(angle(Math.PI)).toBe(Math.PI)
  expect(angle(-Math.PI)).toBe(-Math.PI)
})

it('keeps the fixed evaluation of the equations within double precision at game scales', () => {
  const next = random(40)
  let worst = 0
  const compare = (a: number, b: number) => {
    worst = Math.max(worst, Math.abs(a - b) / Math.max(1, Math.abs(b)))
  }
  for (let i = 0; i < 20000; i++) {
    const theta = (next() - 0.5) * 1400000,
      x = next() * 360 - 180,
      y = next() * 360 - 180,
      z = next() * 360 - 180
    compare(sin(theta), Math.sin(theta))
    compare(cos(theta), Math.cos(theta))
    compare(atan2(y, x), Math.atan2(y, x))
    compare(hypot(x, y, z), Math.hypot(x, y, z))
    const heat = -80 * next(),
      drive = next(),
      g = 9.81 / (1 + next() * 25),
      power = 0.29 - 0.18 * next()
    compare(exp(heat), Math.exp(heat))
    compare(tanh(x), Math.tanh(x))
    compare(positivePower(drive, 2.62), drive ** 2.62)
    compare(positivePower(g, power), g ** power)
  }
  expect(worst).toBeLessThan(2e-15)
  expect(positivePower(0, 2.62)).toBe(0)
  expect(positivePower(1, 2.62)).toBe(1)
  expect(exp(-Infinity)).toBe(0)
})
