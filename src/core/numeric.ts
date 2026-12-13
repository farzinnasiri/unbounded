// The rock solver is sensitive to small changes in the approach angle.
// JS runtimes can legally round transcendental functions differently.
// Keep the field and the tick on the same sequence of binary64 operations.
// These approximations cover the game's finite ranges, not arbitrary libm inputs.
const halfPi = Math.PI / 2
const quarterPi = Math.PI / 4

// Reduce by a multiple of pi/2. Splitting the constant keeps the high
// product exact far beyond the distances at which we can render a ridge.
// Both series use |r| <= pi/4, through r^17 and r^16 respectively.
function wave(x: number, phase: number) {
  const turn = Math.round(x / halfPi)
  const r = x - turn * 1.5707963267341256 - turn * 6.077100506506192e-11
  const square = -r * r
  const quadrant = (turn + phase) & 3
  let value: number
  if (quadrant & 1) {
    value = 1 / 20922789888000
    value = 1 / 87178291200 + square * value
    value = 1 / 479001600 + square * value
    value = 1 / 3628800 + square * value
    value = 1 / 40320 + square * value
    value = 1 / 720 + square * value
    value = 1 / 24 + square * value
    value = 1 + square * (0.5 + square * value)
  } else {
    value = 1 / 355687428096000
    value = 1 / 1307674368000 + square * value
    value = 1 / 6227020800 + square * value
    value = 1 / 39916800 + square * value
    value = 1 / 362880 + square * value
    value = 1 / 5040 + square * value
    value = 1 / 120 + square * value
    value = r + r * square * (1 / 6 + square * value)
  }
  return quadrant & 2 ? -value : value
}
export const sin = (x: number) => wave(x, 0)
export const cos = (x: number) => wave(x, 1)
export const hypot = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z)

// Exponentiation can take different libm paths even for small integer
// powers. Fixed multiplication order keeps a grazing hit on a quartic
// pier identical in JavaScriptCore, V8 and Hermes.
export const cube = (v: number) => v * v * v
export function fourth(v: number) {
  const square = v * v
  return square * square
}

// The odd series shared by atan (alternating) and atanh. Reductions
// at the two call sites keep |t| below 0.2.
function odd(t: number, square: number) {
  let a = 1 / 23
  for (let k = 21; k >= 3; k -= 2) a = 1 / k + square * a
  return t + t * square * a
}

export function atan2(y: number, x: number) {
  if (y === 0) {
    const behind = x < 0 || Object.is(x, -0)
    return behind ? (Object.is(y, -0) ? -Math.PI : Math.PI) : y
  }
  const a = Math.abs(x),
    b = Math.abs(y)
  let t = a < b ? a / b : b / a
  // Subtract the nearest multiple of pi/8 with tangent addition.
  let offset = 0
  if (t > 0.6681786379192989) {
    t = (t - 1) / (t + 1)
    offset = quarterPi
  } else if (t > 0.198912367379658) {
    const c = 0.41421356237309503
    t = (t - c) / (1 + t * c)
    offset = quarterPi / 2
  }
  let angle = offset + odd(t, -t * t)
  if (a < b) angle = halfPi - angle
  if (x < 0) angle = Math.PI - angle
  return y < 0 ? -angle : angle
}

// Thermals and smoothing use exp of nonpositive arguments. Values
// below exp(-80) have no observable influence on these fields.
export function exp(x: number) {
  if (x < -80) return 0
  const k = Math.round(x / Math.LN2)
  const r = x - k * 0.6931471803691238 - k * 1.9082149292705877e-10
  // Evaluate the series to r^13 on [-ln(2)/2, ln(2)/2].
  let p = 1
  for (let n = 13; n > 0; n--) p = 1 + (p * r) / n
  return p * 2 ** k
}

export function tanh(x: number) {
  const t = exp(-2 * Math.abs(x))
  return Math.sign(x) * ((1 - t) / (1 + t))
}

// Used only for the gravity/relief ratio and the analogue drive curve.
export function positivePower(x: number, power: number) {
  if (x === 0 || x === 1) return x
  if (!(x > 0 && x < Infinity)) return NaN
  let k = 0
  while (x < Math.SQRT1_2) {
    x *= 2
    k--
  }
  while (x > Math.SQRT2) {
    x *= 0.5
    k++
  }
  const t = (x - 1) / (x + 1)
  return exp(power * (k * Math.LN2 + 2 * odd(t, t * t)))
}
