import type { Ink } from './ink'
import type { Rig } from './rig'
import type { Attire } from '../core/config'
import { clamp, mix, smooth } from '../core/math'

const dark = 0x20182a,
  ink = 0x141628,
  dusk = 0x32304a,
  stone = 0x52415a
const leather = 0x533036,
  hide = 0x824536
const gold = 0xffc767,
  white = 0xffdd9a,
  red = 0xe42f1c,
  ash = 0x7d1125,
  hot = 0xff5824,
  garnet = 0xa51523
const skin = 0xcc7143,
  deep = 0x89332c,
  amber = 0xee9853

export function fingers(b: Ink, r: Rig, k: number, style: Attire) {
  const { elbow: c, hand: f } = r.limbs[k]
  const runner = style === 'sirocco',
    kite = style === 'kite'
  const side = k ? 1 : -1
  b.layer(c, f, 0.021)
  const wx = mix(c.x, f.x, 0.83),
    wy = mix(c.y, f.y, 0.83)
  const palmX = f.x - wx,
    palmY = f.y - wy
  const size = 1 / Math.max(0.028, Math.hypot(palmX, palmY))
  const reach = runner ? 1.062 : kite ? 0.81 : 0.935
  const tx = -palmY * size * reach,
    ty = palmX * size * reach
  const fx = f.x + ty * 0.042,
    fy = f.y - tx * 0.042
  b.line(
    wx,
    wy,
    (wx + f.x) * 0.5,
    (wy + f.y) * 0.5,
    fx,
    fy,
    0.037,
    0.044,
    0.023,
    kite ? leather : deep,
    5,
  )
  b.leaf(
    wx - 0.03 * tx,
    wy - 0.03 * ty,
    f.x + 0.091 * tx,
    f.y + 0.091 * ty,
    f.x - 0.058 * tx,
    f.y - 0.058 * ty,
    fx,
    fy,
    kite ? hide : skin,
    5,
  )
  // Thumb and grouped fingertips follow the wrist. At a reach the
  // palm opens without fingers always pointing down the screen.
  const finger = runner ? 0.058 : 0.046
  for (let i = 0; i < 3; i++) {
    const shift = (i - 1) * 0.018
    const l = finger - Math.abs(i - 1) * 0.014
    b.line(
      fx + shift * tx - ty * 0.023,
      fy + shift * ty + tx * 0.023,
      fx + shift * tx + ty * 0.026,
      fy + shift * ty - tx * 0.026,
      fx + 1.65 * shift * tx + l * ty,
      fy + 1.65 * shift * ty - l * tx,
      0.012,
      0.011,
      0.003,
      kite ? leather : i === 1 ? amber : skin,
      3,
    )
  }
  const curl = side * (0.059 + 0.017 * r.fast)
  b.line(
    wx,
    wy,
    f.x + tx * curl,
    f.y + ty * curl,
    f.x + tx * curl + ty * 0.019,
    f.y + ty * curl - tx * 0.019,
    0.019,
    0.013,
    0.004,
    kite ? hide : skin,
    5,
  )
}

// A wrapped neck and a diagonal length of cloth are anchored to
// both shoulders. Only Kite has a full poncho at the front. Let the
// side seam turn continuously past the arm even when seen in profile.
const folds = Array.from({ length: 25 }, (_, i) => {
  const u = i / 12 - 1
  return {
    u,
    arch: Math.cos(1.95 * u),
    across: Math.sin(1.95 * u),
    pleat: Math.sin(8.7 * u + 0.53),
    turn: Math.cos(6.6 * u),
  }
})
export function wrap(b: Ink, r: Rig, style: Attire) {
  const kite = +(style === 'kite')
  const runner = +(style === 'sirocco')
  const ibis = 1 - runner - kite
  const neck = r.chest
  const waist = r.pelvis
  const span = (1 - 0.79 * r.fold) * (1 - 0.68 * r.glide) * (1 - 0.26 * r.fast)
  const dx = (waist.x - neck.x) / 0.584
  const dy = (waist.y - neck.y) / 0.584
  const dz = (waist.z - neck.z) / 0.584
  const twist = (r.limbs[1].shoulder3.z - r.limbs[0].shoulder3.z) * 0.5
  const bank = (r.limbs[1].shoulder3.y - r.limbs[0].shoulder3.y) * 0.5
  const pulse = Math.sin(r.phase * 0.78)
  const loose = 0.5 + 0.34 * r.gust + 0.16 * r.fast
  b.start()
  for (let j = 0; j <= 12; j++) {
    const t = j / 12,
      silk = t * t,
      h = Math.sin(t * Math.PI)
    for (const { u, arch, across, pleat, turn } of folds) {
      // Sashes taper as they cross the chest. Let the shirt or dark
      // waist show between folds, and leave the hands free.
      const diagonal = runner * (0.395 - 0.204 * u) + ibis * (0.47 - 0.315 * u)
      const hem = 0.091 + span * (diagonal + kite * (0.73 + 0.13 * turn - 0.163 * u))
      const length = t * hem
      const roll = (0.013 + 0.016 * loose) * (pleat * h + (turn + pulse) * silk)
      const breadth =
        0.24 + 0.053 * runner + 0.04 * kite + 0.068 * h - 0.166 * (1 - kite) * t + 0.312 * kite * t
      const side =
        across * breadth +
        t * (0.095 * runner - 0.119 * ibis) +
        span * silk * (0.111 * r.wind - 0.095 * (1 - kite))
      const z = (0.177 + 0.164 * kite * t) * arch + roll + (1 - kite) * t * (0.161 - 0.106 * arch)
      const point = r.project(
        r.front,
        neck.x + side + dx * length,
        neck.y +
          dy * length -
          0.006 +
          across * bank * (1 - silk) -
          dz * z -
          0.108 * (1 - silk) * Math.abs(u) ** 2,
        neck.z +
          dz * length +
          dy * z +
          across * twist * (1 - t) +
          r.rush * silk * 0.12 +
          0.044 * h * pleat,
      )
      b.dot(point.x, point.y, 0, u + 4, t, point.z)
    }
    b.join(folds.length)
  }
}

// The neckline is a loop of rolled silk. Its pleats keep the same
// orientation to the ribs as the camera turns through either profile.
const neckband = Array.from({ length: 29 }, (_, k) => {
  const a = (k * Math.PI) / 14
  return { x: Math.cos(a), z: Math.sin(a), bias: Math.cos(2 * a + 0.71), gather: Math.sin(4 * a - 0.83) }
})
const cowl = [0x531926, 0x761828, 0xb31d23, 0xcb2422, 0x73142b, 0x971525, 0xd0281f, 0xf05226]
export function collar(b: Ink, r: Rig, style: Attire) {
  const neck = r.chest
  const runner = +(style === 'sirocco')
  const kite = +(style === 'kite')
  const slope = (neck.z - r.pelvis.z) / 0.584
  const rise = (neck.y - r.pelvis.y) / 0.584
  const lean = 0.63 * r.lean
  const flutter = Math.sin(r.phase * 0.63)
  b.layer(r.neck)
  b.start()
  for (let j = 0; j < cowl.length; j++) {
    const t = j / (cowl.length - 1)
    for (const { x, z, bias, gather } of neckband) {
      const curl = (0.018 * bias + 0.013 * gather + 0.017 * x * runner) * (0.74 + 0.26 * flutter)
      const w = 0.203 + 0.035 * runner - 0.033 * kite - 0.067 * t + 0.012 * Math.sin(6 * t) + 0.87 * curl
      const along = -0.114 + 0.178 * t - x * 0.049 + 0.021 * bias + (0.012 * flutter + 0.024 * t) * gather
      const q = r.project(
        r.front,
        neck.x + x * w + 0.017 * x * (1 - t),
        neck.y + along * rise - z * slope * w - x * w * lean,
        neck.z + z * w * rise * 1.058 + along * slope,
      )
      b.dot(q.x, q.y, cowl[j], 0, -1, q.z)
    }
    b.join(neckband.length)
  }
  if (runner) {
    const q = r.project(r.front, neck.x + 0.211, neck.y - 0.061 - 0.187 * lean, neck.z - 0.137)
    b.layer(q, undefined, 0.026)
    b.oval(q.x, q.y, 0.063, 0.054, ash, 7)
    b.leaf(q.x - 0.067, q.y, q.x, q.y + 0.112, q.x + 0.052, q.y - 0.024, q.x + 0.114, q.y + 0.013, red, 5)
    b.oval(q.x, q.y, 0.024, 0.023, gold, 6)
  }
}

function face(b: Ink, r: Rig, hidden: boolean) {
  const h = r.brow,
    x = h.x,
    y = h.y
  const front = smooth(0.48, -0.55, r.faceView)
  const turn = r.faceSide,
    t = turn * 0.081
  const color = hidden ? 0xb45433 : skin
  b.layer(h, undefined, 0.123)
  b.oval(x, y + 0.002, 0.112, 0.127, 0x51202b, 10)
  b.quad(
    color,
    x - 0.104,
    y + 0.08,
    x + 0.101,
    y + 0.052,
    x + 0.067 + t * 0.6,
    y - 0.108,
    x - 0.048 + t * 0.45,
    y - 0.111,
  )
  const nose = x + t * 1.52
  b.quad(
    color,
    x + t * 0.42,
    y + 0.082,
    nose,
    y - 0.003,
    nose + t * 0.1,
    y - 0.032,
    x + t * 0.47,
    y - 0.064,
  )
  b.quad(hidden ? 0xcb7344 : amber, x + t * 0.41, y - 0.055, nose, y - 0.027, x + 0.061 * t, y - 0.059)
  b.quad(
    hidden ? dark : deep,
    x + t * 0.38,
    y - 0.049,
    x + t * 0.93 - 0.047 * front,
    y - 0.075,
    x + t * 0.67 + 0.018 * front,
    y - 0.074,
  )
  const width = front * 0.085
  if (hidden) {
    // Orange light reflected from the mantle reaches the underside of
    // the chin. Leave only a fine sliver of light under the hat shadow.
    const cheek = x + t * 0.7
    b.quad(
      0xd4844f,
      cheek - 0.058 * front,
      y - 0.055,
      nose,
      y - 0.032,
      cheek + 0.086 * front,
      y - 0.021,
      cheek + 0.026 * front,
      y - 0.096,
    )
    b.quad(
      0x65302f,
      x + t * 0.5 - width,
      y + 0.058,
      x + t * 0.5 + width,
      y + 0.075,
      x + t * 0.63 + 0.075 * front,
      y - 0.017,
      x + t * 0.58 - width,
      y - 0.032,
    )
    b.leaf(
      cheek - 0.049 * front,
      y - 0.066,
      cheek,
      y - 0.081,
      cheek + 0.012 * front,
      y - 0.064,
      cheek + 0.032 * front,
      y - 0.06,
      0x331627,
      4,
    )
    for (let i = -1; i <= 1; i += 2) {
      const px = x + t + 0.045 * i * front
      const w = 0.026 * front * (1 - 0.65 * Math.max(0, i * turn))
      b.leaf(
        px - w,
        y - 0.005,
        px - 0.003 * front,
        y - 0.016,
        px + 0.011 * front,
        y - 0.001,
        px + w,
        y + 0.001,
        ink,
        4,
      )
    }
  } else {
    // A single lit cheek, bridge of the nose and two independent brows.
    b.quad(
      amber,
      nose - 0.006 * front,
      y - 0.031,
      nose + 0.019 * front,
      y - 0.041,
      nose + 0.064 * front,
      y - 0.014,
    )
    b.quad(
      deep,
      nose - 0.003 * front,
      y + 0.021,
      nose - 0.017 * front,
      y - 0.035,
      nose + 0.006 * front,
      y - 0.041,
    )
    b.leaf(
      nose - 0.037 * front,
      y - 0.069,
      nose - 0.012 * front,
      y - 0.078,
      nose + 0.015 * front,
      y - 0.061,
      nose + 0.035 * front,
      y - 0.062,
      leather,
      4,
    )
    for (let k = -1; k <= 1; k += 2) {
      const lid = 1 - r.blink
      const px = x + t + 0.047 * k * (1 - 0.45 * Math.abs(turn)),
        w = front * 0.022 * (1 - 0.47 * Math.max(0, k * turn))
      b.leaf(
        px - 1.42 * w * k,
        y + 0.016,
        px - 0.19 * w * k,
        y + 0.042,
        px + 0.6 * w * k,
        y + 0.014,
        px + 1.97 * w * k,
        y + 0.033 + 0.009 * k,
        dark,
        5,
      )
      b.leaf(px - w, y, px, y + 0.011 * lid, px, y - 0.011 * lid, px + w, y + 0.007, white, 4)
      b.oval(px - 0.006 * front, y + 0.003, 0.0075 * front, 0.009 * front * lid, ink, 5)
      b.line(px - w, y + 0.003, px, y + 0.014 * lid, px + 1.15 * w, y + 0.009, 0, 0.005, 0.002, dark, 3)
    }
  }
  b.oval(x - 0.094 * r.faceView - 0.054 * r.faceSide, y - 0.024, 0.023, 0.032, deep, 5)
}

const brim = Array.from({ length: 41 }, (_, i) => {
  const phi = (2 * Math.PI * i) / 40
  const x = Math.cos(phi),
    z = Math.sin(phi)
  const tip = Math.max(0, -0.85 * x - 0.52 * z) ** 4
  const sweep = 0.396 + 0.131 * tip + 0.021 * z
  return { x: x * sweep, z: z * sweep, tip, grain: Math.sin(3 * phi + 0.22) }
})
function hat(b: Ink, r: Rig) {
  const c = r.brow,
    x = c.x
  // A small dark nape and windblown locks keep the rear silhouette
  // separate from the brim and the high collar.
  b.layer(c, undefined, 0.162)
  const back = smooth(-0.12, 0.63, r.faceView)
  const nape = x - 0.058 * r.faceSide
  b.oval(nape, c.y + 0.058, 0.099, 0.036 + 0.115 * back, ink, 9)
  for (let i = 0; i < 5; i++) {
    const d = i * 0.035 - 0.071 + 0.068 * r.faceSide
    const z = c.y + 0.044 - 0.164 * back + 0.021 * Math.sin(2.7 * i)
    b.leaf(
      x + d,
      c.y + 0.04,
      x + d - 0.069,
      c.y + 0.031,
      x + d + 0.031,
      c.y - 0.127 * back,
      x + d - 0.029 + 0.082 * r.wind,
      z,
      i % 2 ? ink : dark,
      4,
    )
  }
  const ear = x - 0.086 * r.faceView - 0.052 * r.faceSide
  const glint = smooth(0.36, -0.35, r.faceView) * smooth(0.51, -0.23, r.faceSide)
  b.oval(ear, c.y - 0.026, 0.019 * glint, 0.031 * glint, skin, 7)
  b.halo(ear - 0.003, c.y - 0.065, 0.017 * glint, 0.006 * glint, gold)
}

// The brim is a swept oval cut longer on the wearer's left. Both the
// dark underside and the leading point rotate with the head, not the lens.
function brimAndPin(b: Ink, r: Rig) {
  const center = r.head
  const air = r.action.dive
  const slope = 0.136 + 0.023 * Math.sin(0.71 * r.phase) + 0.33 * r.lean + 0.16 * r.glance
  const sn = Math.sin(r.glance),
    cs = Math.cos(r.glance)
  const hatPitch = clamp(Math.atan2(r.chest.z - r.head.z, r.head.y - r.chest.y), 0, 2.38)
  const tilt = mix(0.045 + 0.31 * hatPitch, hatPitch, 0.64 * air + 0.37 * r.action.swim)
  const cp = Math.cos(tilt),
    sp = Math.sin(tilt)
  const roll = Math.cos(slope),
    lean = Math.sin(slope)
  b.layer(r.brow)
  b.start()
  for (let j = 0; j <= 4; j++) {
    // The thin ink lip separates a bright cone from its underside.
    const radius = j === 0 || j === 4 ? 0 : j === 3 ? 0.79 : 1
    for (const cut of brim) {
      const along = cut.x * radius,
        aft = cut.z * radius
      const top = j === 0 ? 0.078 : j === 4 ? 0.209 : j === 3 ? 0.123 : j === 1 ? 0.071 : 0.086
      const h = top - radius * (0.054 * cut.tip + 0.012 * cut.grain)
      const right = along * roll + h * lean
      const rise = h * roll - along * lean
      const forward = aft * cp - rise * sp
      const q = r.project(
        r.front,
        center.x + right * cs - forward * sn,
        center.y + rise * cp + aft * sp,
        center.z + right * sn + forward * cs,
      )
      const shade = cut.x < -0.185 ? 0xf04322 : cut.z < 0 ? 0xaa191f : 0xd8271b
      const tint =
        j < 2 ? 0x321321 : j === 2 ? (cut.x < -0.042 ? 0xfe8128 : 0x771526) : j === 4 ? 0xf54122 : shade
      b.dot(q.x, q.y, tint, 0, -1, q.z)
      if (j === 4) r.pin.copy(q)
    }
    b.join(brim.length)
  }
  b.layer(r.pin, undefined, 0.011)
  b.oval(r.pin.x, r.pin.y, 0.027, 0.026, hide, 8)
  b.oval(r.pin.x - 0.003, r.pin.y + 0.008, 0.018, 0.016, gold, 6)
}

function hair(b: Ink, r: Rig) {
  const h = r.brow,
    x = h.x,
    y = h.y
  const side = r.faceSide
  const front = smooth(0.27, -0.68, r.faceView)
  // Three locks bend from a part on the same temple in every view.
  // The main lock blows back over the raised shoulder.
  const wind = 0.017 * Math.sin(r.phase * 0.68) + 0.038 * r.wind
  const dir = 0.89 * r.faceView - 0.72 * side
  const comb = x + 0.038 * dir - 0.017 * side
  const tail = x + 0.224 * dir + wind - 0.055 * side * r.fast
  b.layer(h, undefined, 0.151)
  b.oval(x - side * 0.043, y + 0.095 * front, 0.121, 0.128 - front * 0.064, ink, 13)
  b.leaf(
    x - 0.072,
    y + 0.037,
    x - 0.042,
    y + 0.172,
    x + 0.158,
    y + 0.102,
    x + 0.19 * dir,
    y + 0.15 + wind,
    ink,
    8,
  )
  b.oval(x - 0.024 * side, y + 0.096, 0.135, 0.085, ink, 11)
  b.leaf(
    x - 0.083 * dir,
    y + 0.035,
    x - 0.208 * dir,
    y + 0.232,
    x - 0.066 * dir,
    y + 0.061,
    x - 0.174 * dir + 0.5 * wind,
    y + 0.109,
    ink,
    8,
  )
  b.leaf(
    comb - 0.071,
    y + 0.052,
    comb + 0.008,
    y + 0.277,
    comb + 0.045,
    y + 0.024,
    tail,
    y + 0.076 + wind,
    ink,
    9,
  )
  b.leaf(
    comb,
    y + 0.066,
    comb + 0.111 * dir,
    y + 0.151,
    comb + 0.021 * dir,
    y - 0.009,
    tail + 0.031 * dir,
    y + 0.035 + 1.6 * wind,
    ink,
    7,
  )
  b.leaf(
    x + 0.09 * dir,
    y + 0.068,
    x + 0.012,
    y + 0.256,
    x - 0.078 * dir,
    y + 0.071,
    x - 0.097 * dir,
    y + 0.082,
    0x26314a,
    8,
  )
  b.leaf(x - 0.071 * dir, y + 0.119, comb, y + 0.268, comb, y + 0.165, tail, y + 0.099 + wind, dusk, 7)
  for (let i = 0; i < 4; i++) {
    const length = dir * (0.14 - 0.013 * i) + 0.029 * wind
    const px = x - 0.079 + i * 0.046,
      py = y + 0.135 + 0.046 * Math.sin(2.14 * i + 0.11)
    b.leaf(
      px,
      y + 0.061,
      px + 0.012 * dir,
      py + 0.112,
      px - 0.044 * dir,
      py + 0.051,
      px + length,
      py + wind * 1.14,
      ink,
      7,
    )
    b.line(
      px,
      y + 0.139,
      px + length,
      py + 0.086,
      px + length * 1.28,
      py - 0.011,
      0.002,
      0.008,
      0.001,
      i === 2 ? stone : ink,
      7,
    )
  }
  b.line(
    x - 0.091 * dir,
    y + 0.102,
    comb,
    y + 0.256,
    tail + 0.026 * dir,
    y + 0.052 + wind,
    0.001,
    0.007,
    0.002,
    ink,
    8,
  )
  b.line(
    comb - 0.023 * dir,
    y + 0.097,
    comb + 0.044 * dir,
    y + 0.007,
    comb + 0.128 * dir + wind,
    y + 0.018 + wind,
    0.02,
    0.014,
    0.001,
    ink,
    6,
  )
  b.line(
    x + 0.052 * dir,
    y + 0.117,
    comb + 0.066 * dir,
    y + 0.154,
    tail + 0.025 * dir,
    y + 0.065 + wind,
    0.003,
    0.009,
    0.001,
    stone,
    7,
  )
  const ear = x - 0.108 * r.faceView - 0.069 * side
  const seen = smooth(0.46, -0.31, side)
  b.oval(ear, y - 0.034, 0.024 * seen, 0.029 * seen, skin, 6)
  b.halo(ear + 0.006 * r.wind, y - 0.077, 0.026 * seen, 0.009 * seen, gold)
}

function hood(b: Ink, r: Rig) {
  const h = r.brow,
    x = h.x,
    y = h.y - 0.002
  const dir = clamp(-r.faceView + 0.94 * r.faceSide, -1, 1)
  const tip = x - 0.306 * dir + 0.084 * r.wind
  const z = y + 0.265 + 0.036 * Math.cos(r.phase * 0.66) - 0.053 * r.rush
  const face = smooth(0.53, -0.47, r.faceView)
  b.layer(h, undefined, 0.146)
  b.quad(ash, x - 0.159, y + 0.054, x + 0.122, y + 0.112, x + 0.165, y - 0.072, x + 0.016, y - 0.205)
  b.quad(red, x - 0.159, y + 0.054, x - 0.059, y + 0.173, tip, z, x - 0.118, y - 0.11)
  b.quad(hot, tip, z, x + 0.096, y + 0.17, x + 0.152, y + 0.041, x - 0.035, y + 0.042)
  b.quad(garnet, x - 0.159, y + 0.054, tip, z, x + 0.072, y + 0.125, x - 0.054, y - 0.064)
  b.quad(0xc0231c, x - 0.141, y + 0.048, x + 0.107, y + 0.108, x + 0.062, y - 0.153, x - 0.104, y - 0.124)
  b.quad(hot, tip, z, x + 0.096, y + 0.17, x - 0.071, y + 0.128)
  const a = x + 0.093 * r.faceSide,
    w = 0.127 * face
  b.quad(
    gold,
    a - w,
    y + 0.067 * face,
    a + w,
    y + 0.117 * face,
    a + w * 0.81,
    y - 0.093 * face,
    a - 0.026 * face,
    y - 0.17 * face,
  )
  b.quad(
    ink,
    a - 0.89 * w,
    y + 0.054 * face,
    a + 0.9 * w,
    y + 0.1 * face,
    a + 0.75 * w,
    y - 0.072 * face,
    a - 0.025 * face,
    y - 0.142 * face,
  )
  for (const sign of [-1, 1]) {
    const px = a + sign * 0.044 * face,
      size = face * (sign > 0 ? 0.012 : 0.019)
    b.quad(
      white,
      px - size,
      y + 0.005,
      px,
      y + 0.005 + size * 1.73,
      px + size,
      y + 0.005,
      px,
      y + 0.005 - size * 1.73,
    )
  }
  const haloX = tip - 0.072 * dir,
    haloY = z + 0.003 + 0.031 * Math.sin(1.45 * r.phase)
  b.oval(haloX, haloY, 0.064, 0.029, 0xa84c1b, 12)
  b.oval(haloX, haloY, 0.05, 0.017, white, 12)
}
// Draw the neck along the projected joint, including the cloth inside
// Kite's hood. A dark cut and a warm edge keep the silhouette connected
// against both the sunlit salt and iron-red rock.
function nape(b: Ink, r: Rig, style: Attire) {
  const a = r.neck,
    h = r.brow
  const dx = h.x - a.x,
    dy = h.y - a.y
  const k = 1 / Math.max(0.06, Math.hypot(dx, dy))
  const u = dy * k,
    v = -dx * k
  const cloth = style === 'kite'
  const w = cloth ? 0.116 : 0.087
  const t = cloth ? 0.094 : 0.071
  const shadow = cloth ? ash : style === 'ibis' ? ink : 0x401927
  b.layer(a, h)
  b.quad(
    shadow,
    a.x - u * w,
    a.y - v * w,
    h.x - u * t,
    h.y - v * t,
    h.x + u * t,
    h.y + v * t,
    a.x + u * w,
    a.y + v * w,
  )
  b.quad(
    cloth ? garnet : style === 'ibis' ? 0x52202c : deep,
    a.x - 0.54 * u * w,
    a.y - 0.54 * v * w,
    h.x + 0.21 * u * t,
    h.y + 0.21 * v * t,
    h.x + u * t,
    h.y + v * t,
    a.x + u * w,
    a.y + v * w,
  )
  b.quad(
    cloth ? hot : style === 'ibis' ? hide : amber,
    a.x + 0.38 * u * w,
    a.y + 0.38 * v * w,
    h.x + u * t,
    h.y + v * t,
    a.x + u * w,
    a.y + v * w,
  )
}

export function portrait(b: Ink, r: Rig, style: Attire) {
  nape(b, r, style)
  const head = b.strokeIndex()
  if (style === 'kite') hood(b, r)
  else {
    face(b, r, style === 'ibis')
    if (style === 'ibis') hat(b, r)
    else hair(b, r)
  }
  b.turn(head, r.brow, r.headTilt)
  if (style === 'ibis') brimAndPin(b, r)
}
