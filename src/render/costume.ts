import type { Hood } from './hood'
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
  const kite = +(style === 'kite'),
    runner = +(style === 'sirocco'),
    ibis = 1 - runner - kite
  const neck = r.chest,
    waist = r.pelvis
  const span = (1 - 0.8 * r.fold) * (1 - 0.63 * r.glide) * (1 - 0.24 * r.fast)
  const dx = (waist.x - neck.x) / 0.584,
    dy = (waist.y - neck.y) / 0.584,
    dz = (waist.z - neck.z) / 0.584
  const twist = (r.limbs[1].shoulder3.z - r.limbs[0].shoulder3.z) * 0.5
  const bank = (r.limbs[1].shoulder3.y - r.limbs[0].shoulder3.y) * 0.5
  const pulse = Math.sin(r.phase * 0.78)
  const loose = 0.43 + 0.32 * r.gust + 0.14 * r.fast
  b.start()
  for (let j = 0; j <= 12; j++) {
    const t = j / 12,
      silk = t * t,
      h = Math.sin(t * Math.PI),
      shrug = smooth(0.03, 0.41, t)
    for (const { u, arch, across, pleat, turn } of folds) {
      const edge = Math.abs(u)
      // The strap comes off one shoulder and crosses to the opposite hip.
      // Ibis gathers the long end over a sleeve. Sirocco ties it short.
      const diagonal = runner * (0.353 - 0.156 * u) + ibis * (0.594 - 0.201 * u)
      const hem = 0.087 + span * (diagonal + kite * (0.72 + 0.1 * turn - 0.157 * u))
      const length = t * hem
      const roll = (0.009 + 0.015 * loose) * (pleat * h + (turn + pulse) * silk)
      const breadth =
        0.204 +
        0.04 * runner +
        0.034 * kite +
        0.064 * h -
        (0.152 * runner + 0.125 * ibis) * t +
        0.355 * kite * t
      const strap = runner * (0.071 - 0.216 * t) + ibis * (0.029 - 0.343 * t)
      const side =
        across * breadth +
        strap * (0.55 + 0.45 * span) +
        span * silk * (0.123 * r.wind - 0.034 * (1 - kite))
      let z =
        (0.143 + 0.076 * shrug + 0.17 * kite * t) * arch +
        roll +
        (1 - kite) * shrug * (0.168 - 0.156 * arch) -
        0.037 * edge * edge * (1 - t)
      const rib = 1 - smooth(0.063, 0.224 + 0.05 * runner, Math.abs(side))
      z = Math.max(z, (0.066 + 0.147 * rib) * smooth(0.14, 0.02, Math.abs(0.168 - length) - 0.12))
      const px = neck.x + side + dx * length
      let py =
        neck.y +
        dy * length +
        0.018 +
        across * bank * (1 - silk) -
        dz * z -
        0.104 * (1 - silk) * edge * edge
      let pz =
        neck.z +
        dz * length +
        dy * z +
        across * twist * (1 - t) +
        r.rush * silk * 0.053 +
        0.029 * h * pleat
      if (kite) {
        // A running wrist carries the cloth up and forward, trailing off
        // towards each corner. Keep the centre above the advancing knee.
        const arm = r.limbs[+(u > 0)]
        const lift = smooth(0.02, 0.31, Math.abs(across)) * smooth(1, 0.55, edge) * smooth(0, 0.27, t)
        const wrist = arm.hand3
        const reach = clamp(neck.z - wrist.z - 0.079, 0, 0.49) * span * lift
        py += reach * 0.18
        pz -= reach * 0.89
        const knee = arm.knee3
        const gap = smooth(0.36, 0.03, Math.abs(px - knee.x)) * smooth(0.32, 0.08, Math.abs(py - knee.y))
        pz -= Math.max(0, pz - knee.z + 0.152) * gap * span
      }
      const point = r.project(r.front, px, py, pz)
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
// A section through the two crossed folds. Their lower edge tucks back
// against the chest and the inside returns to ink beneath the chin.
const cowl = [
  [-0.083, 0.113, 0.063, 0x621525],
  [-0.05, 0.17, 0.139, 0x801224],
  [-0.043, 0.187, 0.153, 0xdb2b20],
  [-0.026, 0.172, 0.158, 0xfc4722],
  [0.008, 0.166, 0.134, 0xa01421],
  [0.023, 0.177, 0.14, 0x731226],
  [0.055, 0.172, 0.143, 0xe2351d],
  [0.072, 0.163, 0.136, 0xff6826],
  [0.051, 0.098, 0.067, 0x670e21],
] as const
export function collar(b: Ink, r: Rig, style: Attire) {
  const neck = r.chest
  const runner = +(style === 'sirocco'),
    kite = +(style === 'kite')
  const slope = (neck.z - r.pelvis.z) / 0.584
  const rise = (neck.y - r.pelvis.y) / 0.584
  const lean = 0.57 * r.lean
  const flutter = Math.sin(r.phase * 0.63)
  b.start()
  for (let j = 0; j < cowl.length; j++) {
    const [height, width, depth, pigment] = cowl[j]
    const t = j / 8
    for (const { x, z, bias, gather } of neckband) {
      const curl = (0.009 * bias + 0.011 * gather + 0.012 * x * runner) * (0.73 + 0.27 * flutter)
      const w = width + 0.021 * runner - 0.031 * kite + 0.64 * curl
      const along =
        height +
        x * (runner - 0.5) * t * 0.085 +
        0.01 * bias +
        (0.006 * flutter + 0.009 * t) * gather +
        z * 0.038
      const q = r.project(
        r.front,
        neck.x + x * w,
        neck.y + along * rise - z * slope * depth - x * w * lean,
        neck.z + z * depth * rise + along * slope,
      )
      b.dot(q.x, q.y, pigment, 0, -0.52, q.z)
    }
    b.join(neckband.length)
  }
  if (runner) {
    const s = r.limbs[1].shoulder3
    const q = r.project(r.front, s.x - 0.05, s.y + 0.012 - slope * 0.166, s.z - 0.166 * rise)
    b.layer(q, undefined, 0.021)
    b.oval(q.x, q.y, 0.048, 0.045, ash, 7)
    b.leaf(
      q.x - 0.044,
      q.y,
      q.x + 0.012,
      r.neck.y + 0.078,
      q.x + 0.041,
      q.y - 0.022,
      q.x + 0.083 * r.view,
      q.y + 0.057,
      red,
      5,
    )
    b.oval(q.x, q.y, 0.016, 0.018, gold, 6)
  }
}

// The jaw, nose and eyelids turn at different rates. Carry a tapered
// eyelid through profile, then hide it behind the temple. Strokes keep
// their slots in the brush, even when they collapse on the far cheek.
function face(b: Ink, r: Rig, hidden: boolean) {
  const h = r.brow,
    x = h.x,
    y = h.y
  const side = clamp(r.faceSide, -1, 1)
  const front = smooth(0.55, -0.13, r.faceView)
  const turn = side * front
  const width = Math.abs(turn)
  const jaw = x + 0.029 * turn
  const chin = x + 0.056 * turn
  const fire = hidden ? 0xcc7042 : 0xec884a
  const base = hidden ? 0x95402e : 0xc96035
  const shadow = hidden ? 0x421f2a : 0x89302a
  b.layer(h, undefined, 0.072)
  b.oval(x - 0.014 * side, y + 0.024, 0.106, 0.106, shadow, 12)
  b.quad(
    shadow,
    x - 0.105,
    y + 0.013,
    x + 0.105,
    y + 0.013,
    jaw + 0.072,
    y - 0.086,
    jaw - 0.072,
    y - 0.086,
  )
  b.quad(
    shadow,
    jaw - 0.072,
    y - 0.086,
    jaw + 0.072,
    y - 0.086,
    chin + 0.023,
    y - 0.13,
    chin - 0.021,
    y - 0.131,
  )
  b.quad(base, x - 0.089, y + 0.075, x + 0.088, y + 0.067, jaw + 0.069, y - 0.077, jaw - 0.064, y - 0.082)
  b.quad(
    base,
    jaw - 0.064,
    y - 0.082,
    jaw + 0.069,
    y - 0.077,
    chin + 0.018,
    y - 0.12,
    chin - 0.019,
    y - 0.126,
  )
  // Cadmium cheek and a reflected slice of warm light across the jaw.
  const light = x + 0.069 * turn
  const cheek = light - 0.014 * front - 0.011 * turn
  b.quad(
    fire,
    light - 0.069 * front - 0.042 * turn,
    y - 0.019,
    light + 0.076 * front - 0.047 * turn,
    y - 0.012,
    cheek + 0.043 * front,
    y - 0.075,
    cheek,
    y - 0.082,
  )
  b.quad(
    hidden ? 0xae512a : 0xda6b37,
    cheek - 0.021 * front,
    y - 0.067,
    cheek + 0.048 * front,
    y - 0.061,
    chin + 0.015 * front,
    y - 0.108,
    chin - 0.018 * front,
    y - 0.122,
  )
  b.quad(
    hidden ? 0x3c1b2b : 0xae4a31,
    x - 0.082,
    y + 0.065,
    x + 0.085,
    y + 0.055,
    light + 0.078 * front - 0.044 * turn,
    y - 0.008,
    light - 0.083 * front - 0.053 * turn,
    y - 0.024,
  )
  const bridge = x + 0.081 * turn
  const nose = x + 0.112 * turn
  const smile = (1 - r.action.dive) * (1 - r.action.race) * (1 - r.action.swim)
  const warm = hidden ? 0xd28348 : 0xffaf63
  b.quad(
    shadow,
    bridge - 0.003 * front,
    y + 0.015,
    nose + 0.008 * front,
    y - 0.042,
    nose - 0.015 * front - 0.027 * turn,
    y - 0.049,
  )
  b.quad(
    fire,
    bridge,
    y + 0.015,
    bridge + 0.007 * front,
    y + 0.007,
    nose + 0.009 * front,
    y - 0.037,
    nose - 0.007 * front,
    y - 0.04,
  )
  b.line(
    bridge + 0.002 * front,
    y + 0.008,
    bridge + 0.008 * front,
    y - 0.024,
    nose + 0.007 * front,
    y - 0.036,
    0.001 * front,
    0.0032 * front,
    0,
    warm,
    4,
  )
  const lip = x + 0.063 * turn
  const a = lip - 0.034 * front - 0.005 * turn
  const d = lip + 0.034 * front - 0.005 * turn
  const half = front * (0.003 + 0.007 * smile)
  b.line(
    a,
    y - 0.069,
    lip,
    y - 0.078,
    d,
    y - 0.071 + half,
    0,
    front * 0.0036,
    front * 0.0016,
    0x431825,
    6,
  )
  b.leaf(
    lip - 0.018 * front,
    y - 0.081,
    lip,
    y - 0.079,
    lip,
    y - 0.091,
    lip + 0.015 * front,
    y - 0.079,
    warm,
    4,
  )
  for (let k = -1; k <= 1; k += 2) {
    const far = smooth(-0.32, 0.72, r.faceView + 0.65 * k * side)
    const open = (1 - far) * front
    const px = x + 0.076 * turn + 0.044 * k * (1 - 0.46 * width)
    const w = 0.026 * open * (1 - 0.42 * Math.max(0, k * turn))
    const y0 = y + 0.007 + 0.0018 * k
    if (hidden) {
      // A sliver of reflected light shows through the cool hat shadow.
      b.leaf(
        px - 1.6 * w * k,
        y0 - 0.003,
        px,
        y0 + 0.017,
        px,
        y0 - 0.012,
        px + 1.4 * w * k,
        y0 + 0.006,
        0x371826,
        5,
      )
      b.line(
        px - 0.72 * w * k,
        y0 - 0.005,
        px,
        y0 - 0.006,
        px + 0.7 * w * k,
        y0 + 0.002,
        0,
        0.0017 * open * (1 - r.blink),
        0,
        0xffb565,
        4,
      )
    } else {
      const look = (1 - r.blink) * open
      const arch = look * (0.008 + 0.003 * smile)
      const brow = y0 + 0.016 + 0.006 * k * smile - 0.005 * r.action.race
      b.leaf(
        px - 1.36 * w * k,
        brow - 0.005,
        px + 0.3 * w * k,
        brow + 0.034,
        px + 0.22 * w * k,
        brow + 0.004,
        px + 1.57 * w * k,
        brow + 0.011,
        ink,
        6,
      )
      b.leaf(
        px - w * k,
        y0,
        px,
        y0 + arch * 1.35,
        px,
        y0 - arch * 1.6,
        px + 1.13 * w * k,
        y0 + 0.007,
        white,
        5,
      )
      b.oval(px - 0.003 * k * open + 0.004 * turn, y0 + 0.002, 0.008 * open, 0.009 * look, ink, 6)
      b.line(
        px - 0.98 * w * k,
        y0,
        px,
        y0 + arch,
        px + 1.35 * w * k,
        y0 + 0.007,
        0,
        0.0045 * open,
        0.001 * open,
        dark,
        5,
      )
      b.line(
        px - 0.27 * w * k,
        y0 - 0.009,
        px + 0.6 * w * k,
        y0 - 0.011,
        px + w * k,
        y0 - 0.002,
        0,
        0.0016 * open,
        0,
        shadow,
        4,
      )
    }
  }
}

function ear(b: Ink, r: Rig, hidden: boolean) {
  const h = r.brow
  const v = r.faceView,
    s = r.faceSide
  const x = h.x - 0.092 * v - 0.043 * s
  const y = h.y - 0.022
  const near = smooth(0.25, -0.21, s) * smooth(0.85, 0.21, v)
  b.layer(h, undefined, 0.139)
  b.oval(x, y, 0.021 * near, 0.031 * near, hidden ? hide : skin, 7)
  b.leaf(
    x + 0.011 * near,
    y - 0.011,
    x + 0.016 * near,
    y + 0.04,
    x - 0.004 * near,
    y + 0.009,
    x - 0.012 * near,
    y + 0.008,
    amber,
    5,
  )
  b.oval(x - 0.002, y - 0.019, 0.007 * near, 0.006 * near, gold, 5)
  b.halo(x + 0.006 * r.wind, y - 0.041, (hidden ? 0.015 : 0.012) * near, 0.004 * near, gold)
}

function hat(b: Ink, r: Rig) {
  const h = r.brow
  const back = smooth(-0.56, 0.31, r.faceView)
  const side = r.faceSide
  const x = h.x - 0.028 * side - 0.021 * r.faceView
  const y = h.y
  b.layer(h, undefined, 0.109)
  b.oval(x, y + 0.049 - 0.037 * back, 0.083 + 0.021 * back, 0.005 + 0.103 * back, ink, 11)
  const w = 0.093 + 0.023 * back
  const tip = y + 0.049 - 0.161 * back
  b.leaf(
    x - w,
    y + 0.037,
    x + 0.046,
    y + 0.093,
    x + 0.094,
    y - 0.109 * back,
    x + (0.115 * back - 0.012) * r.faceView + 0.082 * r.wind * back,
    tip + 0.038,
    ink,
    7,
  )
  for (let k = 0; k < 4; k++) {
    const u = k / 3 - 0.5
    const base = x + 0.113 * u
    const drift = (0.029 + 0.052 * r.wind - 0.047 * side) * back
    b.leaf(
      base,
      y + 0.059,
      base + 0.061,
      y - 0.006,
      base - 0.055,
      y - 0.069 * back,
      base + drift + u * 0.039,
      tip + 0.016 * Math.sin(k * 4.9),
      k === 2 ? dark : ink,
      5,
    )
  }
  ear(b, r, true)
}

const brim = Array.from({ length: 41 }, (_, i) => {
  const phi = (2 * Math.PI * i) / 40
  const x = Math.cos(phi),
    z = Math.sin(phi)
  const tip = Math.max(0, -0.85 * x - 0.52 * z) ** 4
  const sweep = 0.396 + 0.131 * tip + 0.021 * z
  return { x: x * sweep, z: z * sweep, tip, grain: Math.sin(3 * phi + 0.22) }
})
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
    side = clamp(r.faceSide, -1, 1)
  const back = smooth(-0.8, 0.52, r.faceView)
  const x = h.x - 0.034 * side
  const y = h.y
  const nape = y + 0.074 - 0.041 * back
  const wind = 0.013 * Math.sin(r.phase * 0.85) + 0.03 * r.wind
  const comb = 0.666 * r.faceView - 0.62 * side + 0.59 * wind
  const line = x - 0.061 * comb
  const length = 0.214 + 0.033 * r.fast
  const end = x + length * comb + 0.44 * wind
  const tip = y + 0.102 + 0.8 * wind + 0.037 * r.fast
  const arch = y + 0.14 + 0.59 * wind
  b.layer(h, undefined, 0.108)
  // Close undercut. Reveal the warm nape under three long windblown
  // locks. Their part and earring stay on the same side of the skull.
  b.oval(x, nape, 0.101 + 0.005 * back, 0.026 + 0.077 * back, ink, 13)
  // Shaved nape, visibly distinct from the loose mass above.
  const taper = back * 0.094
  b.leaf(
    x - taper,
    y + 0.052,
    x - 0.11,
    y - 0.055 * back,
    x + 0.052,
    y + 0.05,
    x + 0.86 * taper,
    y - 0.013 * back,
    0x382334,
    7,
  )
  b.leaf(
    x - taper,
    y + 0.036,
    x + 0.024,
    y - 0.076 * back,
    x + 0.023,
    y - 0.117 * back,
    x + 0.79 * taper,
    y + 0.007,
    0x312132,
    8,
  )
  for (let i = 0; i < 5; i++) {
    const u = i * 0.017 - 0.046
    b.line(
      x + u - 0.052 * back,
      y + 0.022,
      x + u,
      y - 0.022 * back,
      x + u + 0.042 * back,
      y - 0.052 * back + 0.011 * i,
      0,
      0.002 * back,
      0,
      0x5a3038,
      4,
    )
  }
  b.leaf(
    x - 0.097,
    y + 0.043,
    line - 0.044,
    arch + 0.073,
    x + 0.018,
    y + 0.007,
    x + 0.099,
    y + 0.066,
    ink,
    10,
  )
  b.oval(x - 0.014 * side, y + 0.091, 0.105, 0.055, ink, 12)
  b.leaf(
    line - 0.023 * comb,
    y + 0.049,
    line + 0.046 * comb,
    arch + 0.119,
    x + 0.031 * comb,
    y + 0.011,
    end,
    tip,
    ink,
    10,
  )
  b.leaf(
    line,
    y + 0.059,
    x + 0.018 * comb,
    arch + 0.044,
    x + 0.091 * comb,
    y + 0.004,
    end - 0.008 * comb,
    tip - 0.054,
    ink,
    9,
  )
  b.line(
    line - 0.059 * comb,
    y + 0.058,
    line - 0.127 * comb,
    y + 0.161,
    x + 0.043 * comb,
    y + 0.173 + wind,
    0.001,
    0.025,
    0,
    ink,
    9,
  )
  b.leaf(
    x - 0.051 * comb,
    y + 0.067,
    line - 0.124 * comb,
    y + 0.107,
    x - 0.08 * comb,
    arch,
    x - 0.139 * comb,
    y + 0.075,
    ink,
    6,
  )
  // Loose S curves. The gaps between them stay open at chase scale.
  b.line(
    x + 0.061 * comb,
    y + 0.071,
    end + 0.007 * comb,
    tip - 0.103,
    end + 0.032 * comb,
    tip - 0.05,
    0.024,
    0.009,
    0,
    ink,
    8,
  )
  b.line(
    x - 0.04 * comb,
    arch - 0.018,
    x + 0.07 * comb,
    arch + 0.108,
    end - 0.015 * comb,
    tip + 0.046,
    0.005,
    0.012,
    0.001,
    ink,
    8,
  )
  b.line(
    x + 0.01 * comb,
    y + 0.111,
    end - 0.042 * comb,
    arch + 0.095,
    end + 0.026 * comb,
    tip,
    0.01,
    0.007,
    0,
    ink,
    10,
  )
  b.line(
    end - 0.067 * comb,
    tip + 0.029,
    end + 0.009 * comb,
    tip + 0.098,
    end + 0.042 * comb,
    tip + 0.053,
    0.012,
    0.005,
    0,
    ink,
    9,
  )
  b.line(
    line + 0.052 * comb,
    y + 0.092,
    line + 0.079 * comb,
    y + 0.217,
    line - 0.111 * comb,
    arch + 0.014,
    0.013,
    0.008,
    0,
    ink,
    8,
  )
  b.line(
    x + 0.019 * comb,
    y + 0.081,
    end + 0.082 * comb,
    tip + 0.066,
    end + 0.019 * comb,
    tip - 0.061,
    0.011,
    0.008,
    0,
    ink,
    9,
  )
  b.line(
    x + 0.094 * comb,
    y + 0.096,
    end + 0.054 * comb,
    tip - 0.113,
    end - 0.015 * comb,
    tip - 0.134,
    0.013,
    0.009,
    0,
    ink,
    9,
  )
  b.line(
    line + 0.025 * comb,
    y + 0.116,
    line - 0.105 * comb,
    arch + 0.096,
    line - 0.091 * comb,
    y + 0.088,
    0.008,
    0.006,
    0,
    ink,
    8,
  )
  b.line(
    x + 0.067 * comb,
    y + 0.058,
    end - 0.05 * comb,
    tip - 0.065,
    end - 0.013 * comb,
    tip - 0.102,
    0.012,
    0.009,
    0,
    ink,
    7,
  )
  b.leaf(
    line,
    y + 0.085,
    x + 0.016 * comb,
    arch + 0.051,
    x + 0.026 * comb,
    y + 0.111,
    end - 0.014 * comb,
    tip + 0.004,
    0x242239,
    9,
  )
  b.leaf(
    line + 0.052 * comb,
    y + 0.101,
    x + 0.099 * comb,
    arch + 0.018,
    x + 0.063 * comb,
    y + 0.082,
    end,
    tip - 0.018,
    dusk,
    8,
  )
  b.line(
    line + 0.058 * comb,
    arch - 0.027,
    x + 0.063 * comb,
    arch + 0.041,
    end - 0.031 * comb,
    tip + 0.023,
    0,
    0.005,
    0,
    stone,
    8,
  )
  b.line(
    line - 0.011 * comb,
    y + 0.067,
    line - 0.078 * comb,
    y + 0.162,
    line + 0.081 * comb,
    arch + 0.026,
    0,
    0.007,
    0,
    dusk,
    7,
  )
  b.line(
    x + 0.044 * comb,
    y + 0.094,
    end - 0.058 * comb,
    tip - 0.017,
    end + 0.018 * comb,
    tip + 0.019,
    0.001,
    0.005,
    0,
    stone,
    7,
  )
  ear(b, r, false)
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

export function portrait(b: Ink, r: Rig, style: Attire, hood: Hood) {
  nape(b, r, style)
  const head = b.strokeIndex()
  if (style === 'kite') return hood.draw(b, r)
  face(b, r, style === 'ibis')
  if (style === 'ibis') hat(b, r)
  else hair(b, r)
  b.turn(head, r.brow, r.headTilt)
  if (style === 'ibis') brimAndPin(b, r)
}
