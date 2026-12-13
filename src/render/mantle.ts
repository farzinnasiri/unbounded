import { Vector3 } from 'three/webgpu'
import type { Attire } from '../core/config'
import { clamp, mix, smooth } from '../core/math'
import type { Pose } from '../core/sim'
import type { Ink } from './ink'
import type { Rig } from './rig'

const bands = 36,
  rows = 20
// The three hemlines have a different grain and cut. Cache this part of
// the pattern, then pull the live cloth between its shoulder and wrist pins.
const cut = Array.from({ length: bands + 1 }, (_, i) => {
  const u = (i * 2) / bands - 1,
    a = Math.abs(u),
    a2 = u * u
  const blade = Math.max(0, 1 - Math.abs(u + 0.672) * 1.47)
  const curl = 0.5 + 0.5 * Math.cos(4.3 * u - 1.6)
  return {
    u,
    a,
    a2,
    blade,
    curl,
    ibis: 1.073 + 0.506 * blade - 0.316 * u - 0.149 * a2,
    sirocco: 1.042 + 0.264 * blade + 0.078 * curl - 0.153 * u - 0.138 * a2,
    kite: 0.767 + 0.133 * curl + 0.183 * a2 + 0.017 * u,
    toe: Math.sin(a * Math.PI),
    fan: Math.sin(2 * a * Math.PI),
    edge: Math.cos(u * Math.PI * 1.6),
    wing: smooth(0.38, 1, a),
    x: Math.sin(u * 1.17),
    dist: Math.cos(u * 1.17),
    // The span is pinned at the hands. Each pattern has its own edge.
    onHand: smooth(0.176, 0.011, Math.abs(a - 0.401)),
    ibisWing: 0.523 - 0.332 * a2 + 0.053 * Math.sin(6.91 * u - 0.8),
    siroccoWing: 0.593 + 0.169 * Math.sin(3.92 * Math.PI * a + 0.14) - 0.416 * a2 + 0.17 * blade,
    kiteWing: 0.432 + 0.245 * Math.sin(Math.PI * a) - 0.211 * a2,
  }
})
const hems = Array.from({ length: rows + 1 }, (_, j) => {
  const t = j / rows
  return { t, t2: t * t, h: Math.sin(Math.PI * t), drag: Math.pow(t, 1.37), swing: smooth(0.04, 1, t) }
})
const front = 0xef341d,
  back = 0xaa1623
export class Mantle {
  private readonly point = new Vector3()
  private readonly wave = new Float32Array(bands + 1)
  private readonly curl = new Float32Array(bands + 1)
  readonly tips = [new Vector3(), new Vector3()]
  draw(b: Ink, r: Rig, p: Pose, style: Attire) {
    const neck = r.chest,
      t0 = r.phase
    const kite = +(style === 'kite'),
      runner = +(style === 'sirocco')
    const wing = r.fold,
      active = r.rush,
      speed = r.fast
    const billow = 0.14 * r.gust + 0.16 * active + 0.185 * Math.abs(r.wind)
    const hold = clamp(wing * 1.28)
    const fasten = smooth(0.39, 0.92, wing)
    const release = smooth(0.064, 0.46, wing)
    const bank = r.lean * (0.35 + 0.66 * wing)
    const sn = Math.sin(bank),
      cs = Math.cos(bank)
    const breeze = r.wind
    // Release the loose corner on the downwind side. Most of the
    // momentum stays behind the traveler when the edge changes.
    const draw =
      -0.164 - 0.127 * runner + 0.11 * kite + (0.32 + 0.17 * speed) * breeze + 0.152 * Math.sin(0.63 * t0)
    const train = (0.14 + 0.58 * active + 0.153 * r.gust) * (1 - 0.68 * r.wall)
    const feedback = 0.058 * Math.sin(t0 * 1.16) + 0.112 * Math.sin(t0 * 0.63 + 1.12)
    const foil = mix(1.9, r.span * 0.958, wing)
    const line = neck.y
    const a = 1 - 0.86 * active
    for (let i = 0; i <= bands; i++) {
      const { u } = cut[i]
      this.wave[i] = Math.sin(5.1 * u + 1.09 * t0)
      this.curl[i] = Math.sin(6.6 * u - 0.83 * t0)
    }
    b.start()
    for (let j = 0; j <= rows; j++) {
      const { t, t2, h, drag, swing } = hems[j]
      const crest = Math.sin(5.11 * t - 1.77 * t0),
        lower = Math.cos(5.81 * t - 1.58 * t0)
      const fall = smooth(0.0, 0.48, t)
      const width =
        0.245 +
        0.144 * fall +
        0.224 * kite * t +
        0.076 * runner * h +
        0.091 * h -
        0.03 * t +
        0.261 * active * t +
        billow * t
      const taper = 1 - (0.16 + 0.135 * kite) * t - (0.146 + 0.088 * runner) * t2
      const side = swing * (draw + feedback + 0.14 * crest * (0.39 + r.gust)) - 0.086 * h
      for (let i = 0; i <= bands; i++) {
        const { u, a: e, a2, x, dist, wing: tip, edge, toe, blade } = cut[i]
        const length = cut[i][style]
        const wave = this.wave[i] * lower + 0.61 * this.curl[i] * crest
        const flare = wave * (0.032 + billow * 0.133)
        const waveY = (0.075 * wave + 0.082 * crest) * swing
        const ripple = length * (1 + 0.033 * wave * drag)
        // The loose mantle has a curved shoulder seam and a single curled
        // open edge. Near the legs it sweeps across the leading thigh.
        const dx =
          width * x * (1 + 0.075 * kite * drag - 0.38 * (1 - kite) * drag) +
          side * (0.8 + 0.38 * blade) +
          0.073 * wave * drag -
          0.117 * blade * drag +
          0.055 * edge * crest * t +
          0.044 * crest * h
        const dy =
          -(-0.02 + 0.103 * a2 + 0.029 * e) * (1 - t) -
          ripple * t * (0.813 - 0.362 * active - 0.074 * r.gust - 0.136 * speed) +
          waveY * (0.41 + active * 0.92 + r.gust * 0.4) +
          (0.113 + 0.061 * runner) * a2 * t2 +
          0.08 * h * Math.abs(draw) +
          0.082 * edge * drag +
          0.051 * toe * t -
          0.119 * blade * t2 * runner
        const dz =
          0.076 +
          0.089 * dist +
          t * (0.054 + 0.11 * dist + 0.156 * active) +
          train * drag * length * (1 - 0.41 * e) +
          0.097 * h +
          0.042 * edge * t +
          flare * t -
          0.105 * kite * e * (1 - drag)
        // Span grows from the wrists past the hands. The leading edge
        // straightens under load, the leeward panels twist and spill air.
        // Camber follows the physical span. Carrying a tip's full rise
        // down a taper lifts its hem through the middle of the sail.
        const reach = foil * taper
        const rise = smooth(0.38, 1, e * taper)
        const wx = reach * u + 0.27 * drag * breeze + 0.044 * wave * t
        const pattern = cut[i]
        const hem =
          style === 'ibis' ? pattern.ibisWing : style === 'kite' ? pattern.kiteWing : pattern.siroccoWing
        const wy =
          -0.075 +
          rise * (0.167 + feedback * 0.4 + 0.177 * kite - 0.14 * runner) +
          0.08 * p.flare -
          0.09 * toe * (1 - t) -
          t * hem +
          0.052 * h +
          waveY * (0.37 + 0.54 * p.flare) +
          0.101 * tip * crest * t * (0.65 + 0.54 * runner + 0.28 * kite) +
          0.073 * runner * pattern.fan * drag -
          0.024 * wave * t
        const wz =
          0.086 +
          0.18 * tip +
          0.059 * toe +
          t * (0.52 + 0.244 * toe + 0.06 * kite + 0.103 * runner) -
          0.32 * tip * t +
          0.21 * h +
          0.074 * wave * t +
          0.18 * p.flare * t
        const unfold = wing * mix(release, 1, smooth(0.02, 0.74, t))
        const xx = mix(dx, wx, unfold),
          yy = mix(dy, wy, unfold)
        let tx = neck.x + xx * cs + yy * sn * 0.32
        let ty = Math.max(
          0.132 + 0.038 * kite - Math.min(1, p.clearance),
          line + yy * (0.85 + 0.15 * cs) - xx * sn * (1 - 0.48 * drag * (1 - hold)),
        )
        let tz = neck.z + mix(dz, wz, unfold) + (1 - wing) * a * (neck.z - r.pelvis.z) * -t
        const hand = r.limbs[+(u > 0)].hand3
        // Keep a small grip in all three axes. Shift neighbouring panels
        // together so a swimming hand draws the cloth through the water.
        const pinch = cut[i].onHand * fasten * (1 - t2) * (1 - t)
        const axis = u > 0 ? 1 : -1
        tx += (hand.x - neck.x - axis * 0.401 * foil * cs) * pinch
        ty += (hand.y - 0.013 - ty) * pinch * (1 - t)
        tz += (hand.z - neck.z - 0.141) * pinch
        const o = r.project(this.point, tx, ty, tz)
        // Wide screens and the orthogonal gaze use the same physical
        // span. Only a narrow portrait frustum can shorten the outer hem.
        b.dot(o.x, o.y, 0, u, t, o.z)
        if ((i === 0 || i === bands) && j === 1) r.worldPoint(this.tips[i ? 1 : 0], p, tx, ty, tz)
      }
      b.join(bands + 1)
    }
  }

  ribbon(b: Ink, r: Rig, style: Attire, second: boolean) {
    const top = style === 'ibis',
      kite = style === 'kite'
    const anchor = top ? r.pin : r.neck
    const q = r.phase + (second ? 1.27 : 0)
    const drift = second ? 1 : -1
    const rise = top ? 0.027 : 0.04
    const phase = r.rush + 0.32 * r.gust
    const air = r.glide
    const softness = 0.24 + r.gust * 0.17 + 0.31 * r.rush
    const dx =
      r.side * 0.67 * phase +
      0.545 * r.wind +
      drift * ((top ? 1.152 : 0.973) + 0.183 * Math.sin(q * 0.41))
    const extreme = Math.max(0.34, Math.min(1.11, r.visible * 0.94 - Math.abs(r.eye.x)))
    const reach = clamp(
      dx * (1 + 0.23 * r.rush) * (0.65 + 0.39 * r.gust + 0.22 * r.rush),
      -extreme,
      extreme,
    )
    const startX = anchor.x + (top ? 0 : kite ? 0.067 * drift : 0.188 * r.view)
    const startY = anchor.y + (top ? 0.028 : kite ? -0.184 : -0.014)
    const stop = top ? 0.37 : kite ? 1.49 : 1.04
    b.start()
    for (let j = 0; j <= 25; j++) {
      const t = j / 25,
        u = 1 - t,
        arc = Math.sin(3.14159 * t)
      const w = Math.sin(q * 0.68 - 6.1 * t),
        fold = Math.cos(q * 0.91 - 7.9 * t)
      const lift =
        (0.142 + 0.187 * r.rush + 0.024 * air) * arc +
        (0.057 + 0.061 * t) * Math.sin(9 * t - q * 0.84) * arc
      const x = startX + t * reach + drift * (0.12 * w * softness + 0.129 * arc) * t
      const y =
        startY +
        lift * (kite ? 0.26 : 1) -
        stop * t * (1 - 0.57 * phase + 0.22 * air) +
        t * softness * (0.172 * fold + 0.263 * w) +
        rise * arc -
        (second ? 0.07 : 0) * t
      const width =
        (0.011 + 0.041 * arc) *
        (kite ? 1.03 : top ? 0.837 : 0.82) *
        (0.25 + 0.75 * Math.abs(fold)) *
        smooth(1, 0.82, t)
      const tilt = (0.07 + 0.88 * u) * fold * width
      b.dot(x - width * 0.83 - 0.5 * tilt, y - tilt - width * 0.59, back, 0, -1, anchor.z + 0.32 * t)
      b.dot(
        x + width * 0.73 + 0.55 * tilt,
        y + tilt + width * 0.58,
        kite ? 0xff5424 : front,
        0,
        -1,
        anchor.z + 0.32 * t,
      )
      b.join()
    }
  }
}
