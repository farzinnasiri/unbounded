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
  // Two long points, with the strained edge lifting in an arc between
  // them. Cut at column boundaries so the tips stay sharp at distance.
  const lobe = Math.min(1, Math.max(0, (a * 18 - 5) / 7))
  const outer = clamp((a * 18 - 12) / 6)
  const scallop = Math.sqrt(Math.max(0, 4 * lobe * (1 - lobe)))
  return {
    u,
    a,
    a2,
    blade,
    curl,
    wrap: smooth(0.5, 1, a),
    center: 1 - smooth(0.05, 0.82, a),
    tension: 1 - smooth(0.16, 0.55, a),
    ibis: 1.073 + 0.506 * blade - 0.316 * u - 0.149 * a2,
    sirocco: 1.042 + 0.264 * blade + 0.078 * curl - 0.153 * u - 0.138 * a2,
    kite: 0.767 + 0.133 * curl + 0.183 * a2 + 0.017 * u,
    toe: Math.sin(a * Math.PI),
    fan: Math.sin(2 * a * Math.PI),
    edge: Math.cos(u * Math.PI * 1.6),
    wing: smooth(0.38, 1, a),
    x: Math.sin(u * 1.17),
    dist: Math.cos(u * 1.17),
    // Distinct silhouettes on the trailing edge.
    ibisWing: 0.607 - 0.447 * Math.pow(a, 1.56) + 0.039 * Math.sin(6.91 * u - 0.8),
    siroccoWing:
      0.64 +
      0.212 * Math.min(1, (a * 18) / 5) +
      0.118 * blade -
      0.201 * lobe -
      0.247 * scallop -
      0.511 * Math.sqrt(outer) -
      0.056 * u,
    kiteWing: 0.47 + 0.153 * Math.sin(1.63 * Math.PI * a - 0.78) - 0.077 * a2 + 0.076 * u,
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
  private readonly streamer = new Float32Array(33 * 4)
  private readonly wave = new Float32Array(bands + 1)
  private readonly curl = new Float32Array(bands + 1)
  // Arm contact and the water-skimming grip are curves along the span.
  // Solve the 37 control points once, then use them down all 21 rows.
  private readonly seam = Array.from({ length: bands + 1 }, () => ({
    armX: 0,
    armY: 0,
    armZ: 0,
    pin: 0,
    edge: 0,
    gripX: 0,
    gripY: 0,
    gripZ: 0,
    drop: 0,
    slope: 0,
  }))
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
    const act = r.action
    const swim = act.swim
    const soaked = p.wetness * (1 - swim) * (1 - 0.88 * wing)
    const ibis = 1 - kite - runner
    const hang =
      (r.jump * (0.029 + 0.032 * kite + 0.118 * r.unwind) +
        act.fall * (0.53 - 0.43 * wing) -
        act.recovery * 0.37 -
        act.push * 0.21 -
        act.emerge * 0.29 +
        act.tuck * 0.035 -
        p.surge * 0.055) *
      (1 - swim)
    const hold = clamp(wing * 1.28)
    const fasten = smooth(0.25, 0.79, wing) * (1 - swim) * (1 - act.dive)
    const release = smooth(0.064, 0.46, wing)
    const race = act.race * (1 - r.wall)
    const sweep = act.sweepWing
    const cup = act.cup
    const bank = r.lean * (0.35 + 0.66 * wing)
    const sn = Math.sin(bank),
      cs = Math.cos(bank)
    const breeze = r.wind
    // Release the loose corner on the downwind side. Most of the
    // momentum stays behind the traveler when the edge changes.
    const draw =
      -0.035 -
      r.jump * (0.17 + 0.18 * runner + 0.11 * ibis) * (1 - 0.67 * r.unwind) -
      race * (0.21 * runner + 0.148 * ibis) -
      0.215 * runner -
      0.063 * ibis +
      (0.37 + 0.17 * speed) * breeze +
      0.114 * Math.sin(0.63 * t0) +
      0.064 * act.run * Math.sin(p.gait - 1.04) -
      0.196 * p.carveLoad
    const train = (0.14 + 0.58 * active + 0.153 * r.gust) * (1 - 0.68 * r.wall)
    const feedback = 0.058 * Math.sin(t0 * 1.16) + 0.112 * Math.sin(t0 * 0.63 + 1.12)
    const foil = mix(1.44, r.span, wing)
    const line = neck.y
    const bend = Math.max(0, r.pelvis.z - neck.z)
    const backLength = Math.max(0.001, Math.hypot(bend, neck.y - r.pelvis.y))
    const backY = bend / backLength,
      backZ = (neck.y - r.pelvis.y) / backLength
    const shoulderRise = 0.085 * smooth(0.317, 0.561, bend)
    const a = 1 - 0.86 * active
    for (let i = 0; i <= bands; i++) {
      const { u, a: e, a2, center, toe, blade } = cut[i]
      const seam = this.seam[i]
      if (fasten > 0) {
        const limb = r.limbs[+(u > 0)]
        const lateral = e * foil
        const a = limb.shoulder3
        const b = limb.elbow3
        const c = limb.hand3
        const wrist = clamp((lateral - 0.202) / (0.688 + 0.086 * kite))
        const inner = clamp(lateral / 0.202)
        const draw = Math.min(1, 2 * wrist)
        const extend = Math.max(0, 2 * wrist - 1)
        const pin = fasten * (1 - smooth(0.93 + 0.144 * kite, 1.53, lateral))
        const rootY = mix(neck.y + 0.011, a.y, inner)
        const rootZ = mix(neck.z, a.z, inner)
        const centre = mix(mix(rootY, b.y, draw), c.y, extend)
        const aft = mix(mix(rootZ, b.z, draw), c.z, extend)
        const crown = mix(0.033, 0.018 - 0.116 * runner + 0.033 * kite, inner)
        const pointX = mix(mix(mix(neck.x, a.x, inner), b.x, draw), c.x, extend)
        const edge = 1 - smooth(0.78, 1.08, lateral)
        seam.armX = pointX
        seam.armY = centre + crown + (0.016 + 0.072 * runner - 0.031 * kite) * extend
        seam.armZ = aft + 0.102 + 0.148 * center
        seam.pin = pin
        seam.edge = edge
      }
      if (p.skimStance > 0) {
        const side = u < 0 ? -1 : 1
        const hand = r.limbs[u < 0 ? 0 : 1].hand3
        const grip = clamp(e * 1.35)
        const curl = clamp((e - 0.74) / 0.26)
        const low = smooth(-0.32, 0.68, side * (p.turn - 0.237))
        const pinch = runner * low
        const above = neck.y + 0.016
        const fx =
          neck.x +
          side * (1.213 - 0.18 * runner - 0.401 * kite - 0.391 * pinch) * e * cs -
          0.096 * runner * e
        const fy =
          above -
          0.073 * e -
          0.24 * u * sn +
          curl * (0.115 + 0.086 * ibis - 0.266 * pinch) -
          0.39 * pinch * e
        const fz = neck.z + 0.073 + (0.102 + 0.315 * runner + 0.179 * kite) * e
        const held = 1 - clamp(0.51 * runner + 0.48 * pinch + 0.95 * kite)
        const seamX = mix(fx, mix(neck.x, hand.x, grip) + side * curl * 0.518, held)
        const seamY = mix(
          fy,
          mix(above, hand.y + 0.046, grip) + 0.02 * toe + curl * (0.071 + 0.049 * ibis + 0.13 * feedback),
          held,
        )
        const seamZ = mix(fz, mix(neck.z + 0.074, hand.z + 0.026, grip) + 0.094 * curl, held)
        const span = 0.651 - 0.42 * e - 0.175 * a2 + 0.042 * blade
        const delta =
          ibis * (0.034 * toe + 0.055 * u) +
          runner * (0.19 * blade - 0.13 * toe - 0.099 * pinch) -
          kite * (0.135 + 0.157 * u)
        const drop = span + delta
        seam.gripX = seamX
        seam.gripY = seamY
        seam.gripZ = seamZ
        seam.drop = drop
        seam.slope = 0.589 + 0.225 * runner + 0.103 * blade - 0.399 * e + 0.009 * pinch
      }
      this.wave[i] = Math.sin(5.1 * u + 1.09 * t0)
      this.curl[i] = Math.sin(6.6 * u - 0.83 * t0)
    }
    const elbow = r.limbs[0].elbow3
    const reachLeft = (1 - 0.65 * speed) * (1 - 0.54 * r.wall)
    const skim = p.skimStance * (1 - r.wall)
    const air = (1 - swim) * r.glide
    const tension = air * smooth(0.3, 0.88, wing) * (1 - act.dive)
    const low = 0.132 + 0.038 * kite - Math.min(1, p.clearance)
    const floor = 0.105 - Math.min(1.2, p.clearance)
    b.start()
    for (let j = 0; j <= rows; j++) {
      const { t, t2, h, drag, swing } = hems[j]
      const crest = Math.sin(5.11 * t - 1.77 * t0),
        lower = Math.cos(5.81 * t - 1.58 * t0)
      const fall = smooth(0.0, 0.48, t)
      const width =
        0.245 +
        r.jump * (0.079 + 0.144 * ibis - 0.159 * kite) * t +
        0.144 * fall +
        0.224 * kite * t +
        0.076 * runner * h +
        0.091 * h -
        0.03 * t +
        0.261 * active * t +
        billow * t
      const taper = 1 - (0.098 + 0.023 * kite) * t - (0.078 + 0.012 * runner) * t2
      const side = swing * (draw + feedback + 0.14 * crest * (0.39 + r.gust)) - 0.086 * h
      const stride = 0.09 * t * act.run * Math.sin(p.gait - 3.2 * t)
      const pinWeight = 1 - smooth(0, 0.62, t)
      const gather = smooth(0.05, 0.83, t)
      const drape = ibis * gather * reachLeft
      const slash = runner * (1 - 0.54 * act.tuck)

      const unfold = wing * mix(release, 1, smooth(0.02, 0.74, t))

      for (let i = 0; i <= bands; i++) {
        const seam = this.seam[i]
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
          0.119 * blade * t2 * runner +
          hang * drag -
          0.075 * runner * t +
          stride
        const dz =
          0.076 +
          0.089 * dist +
          t * (0.054 + 0.11 * dist + 0.156 * active) +
          train * drag * length * (1 - 0.41 * e) +
          0.097 * h +
          0.042 * edge * t +
          flare * t +
          race * drag * (0.27 + 0.216 * runner - 0.115 * kite) -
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
          rise * (0.336 + feedback * 0.34 - 0.271 * kite - 0.27 * runner) +
          0.08 * p.flare +
          (0.41 + 0.072 * ibis) * cup * rise +
          0.16 * cup * toe -
          0.214 * sweep * tip -
          (0.055 - 0.134 * ibis - 0.197 * runner) * toe * (1 - t) -
          t * hem * (1.065 + 0.182 * runner + 0.23 * ibis) * (1 - 0.78 * act.dive) +
          0.052 * h +
          waveY * (0.37 + 0.54 * p.flare) +
          0.101 * tip * crest * t * (0.65 + 0.54 * runner + 0.28 * kite) +
          0.073 * runner * pattern.fan * drag -
          0.024 * wave * t
        const wz =
          0.086 +
          (0.18 + 0.65 * sweep - 0.43 * cup) * tip +
          0.059 * toe +
          t * (0.52 + 0.244 * toe + 0.06 * kite + 0.103 * runner) -
          0.32 * tip * t +
          0.21 * h +
          0.074 * wave * t +
          (0.18 * p.flare + 0.18 * cup + 0.24 * sweep) * t +
          0.42 * act.dive * t
        // Each person carries the same fabric differently. Ibis
        // gathers it on the left forearm. Sirocco slings a diagonal
        // from the shoulder to the opposite hip. Kite wears it whole.
        const hemX =
          dx * (1 - 0.219 * ibis - 0.146 * runner) -
          ibis * (0.14 * fall + 0.079 * t) +
          drape * 0.49 * (elbow.x - neck.x + 0.28) +
          slash * (0.117 - 0.195 * fall - 0.027 * t)
        const hemY =
          dy * (1 - 0.133 * runner - 0.219 * runner * speed) +
          (ibis * 0.148 + 0.126 * slash + race * 0.168 * ibis) * u * t +
          race * t * (0.116 + 0.066 * runner - 0.173 * e) +
          kite * (0.192 * u - 0.046) * t2
        const xx = mix(hemX, wx, unfold),
          yy = mix(hemY, wy, unfold)
        let tx = neck.x + xx * cs + yy * sn * 0.32
        let ty = Math.max(low, line + yy * (0.85 + 0.15 * cs) - xx * sn * (1 - 0.48 * drag * (1 - hold)))
        let tz = neck.z + mix(dz, wz, unfold) + (1 - wing) * a * (neck.z - r.pelvis.z) * -t
        // The loose mantle wraps past the sleeve, especially the
        // hooded poncho. Avoid a disconnected bib in profile.
        tz -= (1 - wing) * (1 - swim) * pattern.wrap * (0.064 + 0.211 * kite) * (1 - 0.77 * active) * fall
        // The wet train is a narrow trailing fin. It follows the
        // spine down on entry and streams below the feet on a breach.
        if (swim > 0) {
          const s = 0.65 * drag + 0.56 * t
          tx = mix(
            tx,
            neck.x +
              u * (0.179 + 0.12 * h + 0.102 * act.sweep) +
              0.177 * breeze * drag +
              0.106 * t * wave +
              (0.12 * kite + 0.23 * runner - 0.34 * ibis) * t2,
            swim,
          )
          ty = mix(
            ty,
            neck.y +
              0.057 +
              0.092 * h +
              s * (r.pelvis.y - neck.y) +
              (0.21 * wave - 0.083 * e + 0.069 * crest) * t2 +
              0.061 * dist,
            swim,
          )
          tz = mix(tz, neck.z + 0.048 + s * (r.pelvis.z - neck.z) + (0.136 + 0.167 * blade) * t, swim)
        }
        const center = pattern.center
        ty += air * center * (0.105 + 0.147 * t)
        tz += air * center * (0.18 + 0.175 * t)
        if (act.dive > 0) {
          // Collapse into a tapered pennant parallel to the slipstream.
          // Its camber stays on the dorsal side of the chest through
          // a head-first dive, even past horizontal.
          const down = (r.pelvis.y - neck.y) / 0.584
          const aft = (r.pelvis.z - neck.z) / 0.584
          // Gather into the opposite hand from the one doing the
          // reach. Ibis leaves a single long blade, Sirocco doubles
          // the scalloped panel, and Kite tucks the pointed corners.
          const shape = 0.53 + 0.49 * runner + 0.29 * kite + (0.32 * runner - 0.43 * ibis) * u
          const point = 0.28 * ibis * blade + 0.43 * kite * (1 - e) + 0.21 * runner * pattern.siroccoWing
          const length = (shape + point + 0.055 * toe - 0.093 * e) * t
          const swell = (0.158 + 0.108 * h + 0.039 * wave * t + 0.035 * drag) * (1 - 0.58 * a2)
          const width =
            0.228 + (0.121 + 0.17 * kite) * h + (0.139 * ibis + 0.062 * runner - 0.082 * kite) * t
          const gather = t * (0.222 * runner - 0.259 * ibis - 0.14 * blade + 0.164 * breeze * t)
          tx = mix(tx, neck.x + u * width * cs + gather - sn * length * 0.234, act.dive)
          ty = mix(ty, neck.y + down * length + aft * swell - sn * u * width, act.dive)
          tz = mix(tz, neck.z + aft * length - down * swell + 0.093 * t, act.dive)
        }
        // Sew the leading edge to the back of the arms. The loaded
        // curve passes from the shoulder to the elbow, finally the hand.
        // Leave the bare arms above the cloth, and the hooded one's
        // fingers clear of the short hem. Farther out the tips fly free.
        if (fasten > 0) {
          const pin = seam.pin * pinWeight
          tx = mix(tx, seam.armX, seam.edge * pin * 0.88)
          ty = mix(ty, seam.armY - (0.79 - 0.19 * kite) * t, pin)
          tz = mix(tz, seam.armZ + 0.96 * t, pin)
        }
        // Air pressure tensions the centre panel between the wearer's
        // shoulder blades. The cloth can curl beyond that panel, but a
        // returning fold cannot double the crest back on itself.
        const panel = tension * pattern.tension
        if (panel > 0) {
          // The waist clears beneath the centre. Fabric hangs on
          // Sirocco's uneven outer points and overlaps across Ibis.
          const point = Math.max(0, 1 - Math.abs(18 * e - 5) / 5)
          const chord =
            0.748 -
            0.135 * runner -
            0.18 * kite +
            0.063 * blade -
            0.167 * a2 +
            runner * (0.406 * point - 0.265 * u) +
            ibis * (0.068 * edge - 0.123 * u)
          const drop = t * chord + 0.079 * runner - 0.041 * wave * drag - 0.087 * runner * toe * (1 - t)
          // Follow the bent spine under the shoulder span, especially
          // when Sirocco folds forward on a loaded wing.
          const aft = 0.207 + 0.386 * t + 0.069 * h + 0.057 * waveY + bend * smooth(-0.21, 0.433, t)
          ty = mix(ty, neck.y + shoulderRise * (1 - t) - cs * drop - sn * wx, panel)
          tz = mix(tz, neck.z + aft, panel)
          // Project out of the spine's tangent plane as the rider
          // goes prone. In a fast pullout the open sail would otherwise
          // cut through the back between the shoulder blades.
          const clearance = (ty - neck.y) * backY + (tz - neck.z) * backZ
          const pad = panel * (1 - smooth(0.62, 0.95, t)) * Math.max(0, 0.179 - clearance)
          ty += pad * backY
          tz += pad * backZ
        }
        if (p.skimStance > 0) {
          // Follow the actual wrist on a held edge. The two free
          // corners stream away from the hands, while the seam at
          // the shoulders stays at the same depth as the collar.
          const hemX =
            seam.gripX -
            (0.184 + 0.14 * runner + 0.07 * kite) * u * t +
            0.102 * breeze * t -
            0.052 * blade * t +
            0.046 * wave * t
          const hemY =
            seam.gripY -
            t * (seam.drop + 0.039 * wave + 0.066 * toe * ibis) +
            0.057 * h +
            0.051 * wave * t -
            0.057 * t * e
          const hemZ = seam.gripZ + seam.slope * t + 0.082 * h + 0.047 * wave * t + 0.08 * runner
          tx = mix(tx, hemX, skim)
          ty = mix(ty, hemY, skim)
          tz = mix(tz, hemZ, skim)
        }
        // A wet hem hangs for a beat on the low-arm side.
        ty -= act.emerge * t * (0.25 + 0.17 * u) + soaked * 0.138 * t * t
        tz -= act.emerge * t * 0.19
        ty = Math.max(floor, ty)
        if (r.nearRock) {
          r.slide(this.point.set(tx, ty, tz), 0.079 + t * 0.046)
          tx = this.point.x
          ty = this.point.y
          tz = this.point.z
        }
        const o = r.project(this.point, tx, ty, tz)
        b.dot(o.x, o.y, 0, u, t, o.z)
        if ((i === 0 || i === bands) && j === 1) r.worldPoint(this.tips[i ? 1 : 0], p, tx, ty, tz)
      }
      b.join(bands + 1)
    }
  }

  ribbon(b: Ink, r: Rig, style: Attire, second: boolean) {
    b.layer(r.brow)
    const top = style === 'ibis',
      kite = style === 'kite'
    const q = r.phase + (second ? 1.57 : 0)
    const dir = second ? 1 : -1
    const base = top ? r.head : r.chest
    const swim = r.action.swim
    const stream = clamp(0.67 * r.rush + 0.21 * r.gust + 0.39 * r.glide)
    const flick = 1 - 0.63 * swim - 0.46 * r.action.dive
    const loft = kite ? r.glide * (1 - r.action.dive) * (1 - swim) : 0
    const side =
      (0.32 + 0.35 * stream) * r.wind +
      dir * (top ? 0.69 + 0.81 * stream : kite ? 0.37 + loft * 0.28 : 0.65 + 1.18 * stream) * flick -
      loft * (second ? 1.21 : 0.304)
    const reach = 0.34 + stream * (kite ? 1.57 : 1.08)
    const wave = 0.059 + 0.069 * stream
    const drop = (top ? 0.63 : kite ? 1.25 : 0.91) * (1 - 0.914 * stream)
    const follow = Math.sin(q * 0.44) * 0.229
    // Both edges grow from a pin in the traveler's frame. Changing the
    // viewing side never flips a pennant or swaps the two tails.
    b.start()
    for (let j = 0; j <= 32; j++) {
      const t = j / 32
      const curl = Math.sin(6.7 * t - 0.69 * q)
      const wavelet = Math.cos(9.3 * t - 0.86 * q)
      const arc = Math.sin(Math.PI * t)
      const dx =
        (top ? 0 : kite ? dir * 0.037 : 0.18) +
        t * (side + follow + 0.133 * curl) +
        arc * dir * (0.17 - 0.21 * stream)
      const dy =
        (top ? 0.19 : kite ? -0.116 : 0.009) +
        (top ? 0.245 : kite ? -0.14 : 0.31) * arc * (0.56 + stream) * flick +
        (top ? 0.36 : kite ? -0.14 : 0.357) * stream * t * flick -
        (drop + loft * (second ? 0.59 : 0.755)) * t +
        t * (wave * (curl * 0.54 + wavelet) + 0.123 * r.action.fall) +
        0.092 * t * Math.sin(q * 0.35 - 6.1 * t) +
        0.091 * stream * Math.sin(t * 8.6 - 0.43 * q) * t
      const dz = (top ? 0 : 0.19) + reach * t + 0.16 * arc * curl - 0.42 * r.action.dive * t
      const tail = this.point.set(
        base.x + dx,
        base.y + dy + t * (0.83 * r.action.dive + swim * (r.pelvis.y - r.chest.y) * 1.96),
        base.z + dz,
      )
      if (r.nearRock) r.slide(tail, 0.092)
      const o = r.project(tail, tail.x, tail.y, tail.z)
      // The hat crown is a painted ellipse on the head. Match its
      // exact pin in projection and ease into the free length.
      const pin = top ? 1 - smooth(0, 0.28, t) : 0
      const x = mix(o.x, r.pin.x, pin * (1 - 3.4 * t))
      const y = mix(o.y, r.pin.y, pin * (1 - 3.4 * t))
      const width =
        (0.014 + 0.034 * arc + 0.014 * t) *
        (kite ? 1.18 + loft * 0.29 : top ? 1.047 : 0.76) *
        (0.28 + 0.72 * Math.abs(wavelet)) *
        smooth(1, 0.88, t)
      const points = this.streamer
      points[4 * j] = x
      points[4 * j + 1] = y
      points[4 * j + 2] = mix(o.z, r.pin.z + 0.012, pin)
      points[4 * j + 3] = width * (kite ? 0.87 : 0.78)
    }
    // A ribbon drawn along a fixed screen diagonal disappears entirely
    // when it runs parallel to that diagonal. Brush across the projected
    // tangent using the same continuous, wind-driven centre line.
    const v = this.streamer
    for (let j = 0; j <= 128; j += 4) {
      const prev = Math.max(0, j - 4)
      const next = Math.min(128, j + 4)
      const dx = v[next] - v[prev],
        dy = v[next + 1] - v[prev + 1]
      const w = v[j + 3] / Math.max(0.013, Math.sqrt(dx * dx + dy * dy))
      const x = v[j],
        y = v[j + 1],
        depth = v[j + 2]
      b.dot(x + dy * w, y - dx * w, back, 0, -1, depth)
      b.dot(x - dy * w, y + dx * w, kite ? 0xff5424 : front, 0, -1, depth)
      b.join()
    }
  }
}
