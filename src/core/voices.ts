import { random, TAU } from './math'

// A few milliseconds of a vibrating membrane, a ringing brass rim and the
// attack of a breaking crest. These impulses are synthesized once. Long
// sounds are filtered procedurally by the audio thread, never decoded files.
export const sampleRate = 24000
export function makeVoices() {
  const noise = random(182745)
  function wave(seconds: number, sample: (t: number, n: number, low: number, body: number) => number) {
    const data = new Float32Array(Math.round(sampleRate * seconds))
    let low = 0,
      body = 0
    for (let i = 0; i < data.length; i++) {
      const n = 2 * noise() - 1
      low += 0.058 * (n - low)
      body += 0.35 * (n - body)
      data[i] = sample(i / sampleRate, n, low, body) * Math.min(1, i / 41, (data.length - 1 - i) / 120)
    }
    return data
  }
  // Integrate an exponentially falling pitch, starting at f+fall.
  const drop = (t: number, f: number, fall: number, k: number) =>
    Math.sin(TAU * (f * t + (fall * (1 - Math.exp(-t * k))) / k))
  const bell = (t: number, hz: number, decay: number) => Math.sin(TAU * hz * t) * Math.exp(-t * decay)
  return {
    noise: wave(3.21, (_, n) => n),
    tap: wave(
      0.094,
      (t, n, _l, b) =>
        0.34 * drop(t, 147, 250, 57) * Math.exp(-t * 54) + (0.15 * b + 0.08 * n) * Math.exp(-t * 190),
    ),
    step: wave(
      0.21,
      (t, n, low, b) =>
        0.27 * drop(t, 79, 91, 36) * Math.exp(-t * 26) +
        ((b - low) * 0.39 + 0.11 * n) * Math.exp(-t * 34) * (0.73 + 0.24 * Math.cos(234 * t)) +
        0.23 * low * Math.exp(-t * 13),
    ),
    brass: wave(
      0.36,
      (t, n) =>
        0.19 * bell(t, 784, 16) +
        0.16 * bell(t, 1571, 32) +
        0.09 * bell(t, 2270, 48) +
        0.09 * n * Math.exp(-t * 122),
    ),
    catch: wave(0.56, (t, _n, low, b) => {
      const fold = Math.exp(-22 * Math.abs(t - 0.084))
      return (
        low * 1.1 * (0.67 * Math.exp(-t * 10) + 0.47 * fold) +
        0.27 * (b - low) * fold +
        0.31 * drop(t, 89, 102, 19) * Math.exp(-t * 14) +
        0.13 * drop(t, 151, 72, 16) * fold
      )
    }),
    grit: wave(
      0.42,
      (t, n, low, b) =>
        (0.49 * b + 0.21 * low + 0.13 * n) *
        (0.64 + 0.3 * Math.cos(t * 57) + 0.14 * Math.sin(t * 297)) *
        Math.min(1, t * 38) *
        Math.exp(-t * 11),
    ),
    land: wave(
      0.6,
      (t, n, low, b) =>
        0.54 * drop(t, 55, 114, 31) * Math.exp(-12 * t) +
        0.19 * drop(t, 111, 59, 25) * Math.exp(-16 * t) +
        (0.59 * low + 0.35 * b + 0.07 * n) * Math.exp(-22 * t),
    ),
    splash: wave(
      0.64,
      (t, n, low, b) =>
        0.38 * drop(t, 72, 123, 27) * Math.exp(-t * 15) +
        (0.87 * low + 0.29 * b + 0.13 * n) * Math.exp(-t * 7) * (0.7 + 0.24 * Math.cos(t * 51)) +
        0.063 * drop(t, 859, -547, 6) * Math.exp(-t * 13),
    ),
    lift: wave(
      1.48,
      (t, _n, low) =>
        Math.min(1, t * 7) *
        (0.108 * bell(t, 293.665, 2.9) +
          0.09 * bell(t, 440, 3.8) +
          0.071 * bell(t, 587.33, 4.7) +
          0.21 * low * Math.exp(-4 * t)),
    ),
  }
}
export type Waves = ReturnType<typeof makeVoices>
