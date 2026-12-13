import type { Ink } from './ink'
import { brimRadius, type Rig } from './rig'
import type { Attire } from '../core/config'
import { clamp, mix, smooth } from '../core/math'

const dark = 0x20182a,
  ink = 0x141628,
  dusk = 0x32304a,
  stone = 0x52415a
const leather = 0x533036,
  hide = 0x824536,
  shine = 0xb36a43
const gold = 0xffc767,
  white = 0xffdd9a,
  red = 0xe42f1c,
  ash = 0x7d1125,
  hot = 0xff5824,
  garnet = 0xa51523
const skin = 0xcc7143,
  deep = 0x89332c,
  amber = 0xee9853

// Use local axes of the two joints to cut a garment. These folds follow
// the bones around a bend without changing the width of the whole figure.
export function leg(b: Ink, r: Rig, k: number, style: Attire, near: boolean) {
  const l = r.limbs[k],
    a = l.hip,
    c = l.knee,
    f = l.ankle
  const side = k ? 1 : -1
  const kite = style === 'kite',
    runner = style === 'sirocco'
  const color = near ? dusk : 0x282035,
    light = near ? stone : 0x403047
  const dx = c.x - a.x,
    dy = c.y - a.y
  let d = 1 / Math.max(0.085, Math.hypot(dx, dy))
  const ux = -dy * d,
    uy = dx * d
  const w = (kite ? 0.081 : runner ? 0.151 : 0.169) * (1 - 0.15 * r.glide)
  const x = a.x,
    y = a.y,
    xx = c.x,
    yy = c.y
  b.layer(a, c)
  b.line(x, y + 0.031, x + dx * 0.38 + side * w * 0.28, y + dy * 0.43, xx, yy, 0.092, w, w * 0.69, ink)
  b.quad(
    color,
    x - w * 0.58 * ux,
    y - w * 0.58 * uy,
    x + w * 0.63 * ux,
    y + w * 0.63 * uy,
    xx + w * 0.84 * ux,
    yy + w * 0.84 * uy,
    xx - w * 0.89 * ux,
    yy - w * 0.89 * uy,
  )
  const kx = x + dx * 0.51 + w * 0.85 * ux,
    ky = y + dy * 0.51 + w * 0.85 * uy
  b.quad(
    light,
    x + w * 0.68 * ux,
    y + w * 0.68 * uy,
    kx,
    ky,
    xx + w * 0.93 * ux,
    yy + w * 0.93 * uy,
    xx - w * 0.35 * ux,
    yy - w * 0.35 * uy,
  )
  b.quad(
    color,
    x + w * 0.73 * ux,
    y + w * 0.73 * uy,
    kx + w * 0.21 * ux,
    ky + w * 0.21 * uy,
    xx + w * 0.44 * ux,
    yy + w * 0.44 * uy,
  )
  b.quad(
    dark,
    x - w * 0.76 * ux,
    y - w * 0.76 * uy,
    x + w * 0.06 * ux,
    y + w * 0.06 * uy,
    xx - w * 0.28 * ux,
    yy - w * 0.28 * uy,
    x + dx * 0.41 - w * 0.92 * ux,
    y + dy * 0.41 - w * 0.92 * uy,
  )
  b.leaf(
    x + 0.027 * ux,
    y + 0.027 * uy,
    x + dx * 0.61 + w * 0.35 * ux,
    y + dy * 0.61 + w * 0.35 * uy,
    x + dx * 0.34 + w * 0.63 * ux,
    y + dy * 0.34 + w * 0.63 * uy,
    xx - 0.039 * ux,
    yy - 0.039 * uy,
    light,
    4,
  )
  // Bloused trousers close in a dark asymmetric pleat over the knee.
  const length = kite ? 0.066 : runner ? 0.116 : 0.17
  b.quad(
    ink,
    xx - w * 0.9 * ux,
    yy - w * 0.9 * uy,
    xx + w * 0.84 * ux,
    yy + w * 0.84 * uy,
    xx + 0.055 * ux + uy * length,
    yy + 0.055 * uy - ux * length,
    xx - 0.06 * ux + uy * length,
    yy - 0.06 * uy - ux * length,
  )
  b.leaf(
    xx - w * ux,
    yy - w * uy,
    xx - 0.015,
    yy - 0.031,
    xx + 0.01,
    yy + 0.072,
    xx + w * ux,
    yy + w * uy,
    dark,
    5,
  )
  b.quad(
    color,
    xx - w * 0.83 * ux,
    yy - w * 0.83 * uy,
    xx + 0.07 * ux,
    yy + 0.07 * uy,
    xx + uy * length,
    yy - ux * length,
  )
  const sx = f.x - xx,
    sy = f.y + 0.084 - yy
  d = 1 / Math.max(0.07, Math.hypot(sx, sy))
  const vx = -sy * d,
    vy = sx * d
  const ax = f.x,
    ay = f.y + 0.047
  const lx = xx + sx * 0.067,
    ly = yy + sy * 0.067
  b.layer(c, f)
  b.oval(xx, yy, 0.066, 0.081, ink, 7)
  b.line(
    lx,
    ly,
    xx + sx * 0.39 + side * 0.021,
    yy + sy * 0.39,
    ax,
    ay,
    0.073,
    0.06,
    0.045,
    kite ? dark : leather,
  )
  b.quad(
    kite ? 0x483039 : hide,
    lx + 0.065 * vx,
    ly + 0.065 * vy,
    ax + 0.043 * vx,
    ay + 0.043 * vy,
    ax - 0.025 * vx,
    ay - 0.025 * vy,
    lx - 0.021 * vx,
    ly - 0.021 * vy,
  )
  b.quad(
    kite ? leather : shine,
    lx + 0.047 * vx,
    ly + 0.047 * vy,
    lx + 0.066 * vx,
    ly + 0.066 * vy,
    ax + 0.019 * vx,
    ay + 0.019 * vy,
  )
  // An uneven diagonal wrap, broken at the shin.
  for (let i = 0; i < 3; i++) {
    const t = 0.28 + i * 0.19
    const px = xx + sx * t,
      py = yy + sy * t
    const half = 0.076 - 0.01 * i
    const o = (i === 1 ? -1 : 1) * 0.063
    b.quad(
      runner ? 0xc38b60 : kite ? 0x613133 : 0x3c222d,
      px - half * vx,
      py - half * vy,
      px + half * vx + o * vy,
      py + half * vy - o * vx,
      px + half * vx + (o + 0.018) * vy,
      py + half * vy - (o + 0.018) * vx,
      px - half * vx + 0.026 * vy,
      py - half * vy - 0.026 * vx,
    )
  }
  const along = clamp((l.toe.x - f.x) * 4.7 + side * 0.12, -1, 1)
  const ex = mix(ax + along * 0.163, l.toe.x, r.glide),
    ey = mix(f.y - 0.026, l.toe.y, r.glide)
  const dir = along >= 0 ? 1 : -1
  b.layer(f, l.toe)
  b.oval(ax, f.y + 0.018, 0.052, 0.054, 0x331f2a, 7)
  b.quad(
    dark,
    ax - dir * 0.052,
    f.y + 0.023,
    ax + dir * 0.049,
    ay + 0.012,
    ex + dir * 0.026,
    ey - 0.003,
    ax - dir * 0.039,
    ey - 0.01,
  )
  b.line(
    ax - dir * 0.038,
    ey,
    ax + along * 0.056,
    ey + 0.004,
    ex + dir * 0.02,
    ey + 0.003,
    0.014,
    0.026,
    0.008,
    ink,
    5,
  )
  b.leaf(
    ax - 0.02 * dir,
    ay,
    ax + 0.062 * dir,
    ay + 0.019,
    ax + 0.044 * dir,
    ey - 0.03,
    ex + dir * 0.017,
    ey,
    leather,
    5,
  )
  b.quad(
    hide,
    ax - dir * 0.047,
    ay + 0.003,
    ax + 0.033 * dir,
    ay + 0.024,
    ax + dir * 0.041,
    ay + 0.004,
    ax - dir * 0.05,
    ay - 0.024,
  )
}

export function tunic(b: Ink, r: Rig, style: Attire) {
  const x = r.hip.x,
    y = r.hip.y,
    a = r.neck.x,
    z = r.neck.y
  const l = r.limbs[0].shoulder,
    h = r.limbs[1].shoulder
  const ivory = style === 'sirocco'
  const w = 0.155 * (1 - 0.18 * Math.abs(r.side))
  const shadow = ivory ? 0x914033 : dark,
    base = ivory ? 0xe1a568 : dusk
  const light = ivory ? 0xffeca9 : 0x55435b
  b.layer(r.hip, r.neck)
  b.line(x, y - 0.097, (x + a) * 0.5, (y + z) * 0.5, a, z, 0.144, 0.146, 0.122, shadow)
  b.quad(shadow, x - w, y - 0.056, x + w, y - 0.052, h.x, h.y + 0.04, l.x, l.y + 0.04)
  b.quad(base, x - w * 0.62, y - 0.052, x + w, y - 0.052, a + 0.131, z, a - 0.063, z)
  b.quad(light, a - 0.168, z, a + 0.182, z - 0.052, x - 0.035, y + 0.073, x - w, y - 0.056)
  b.quad(shadow, a + 0.166, z - 0.05, x - w, y - 0.01, x + w, y + 0.056)
  b.quad(
    ivory ? 0x31192a : 0x8e2228,
    x - w - 0.01,
    y + 0.092,
    x + w,
    y + 0.065,
    x + w + 0.01,
    y - 0.027,
    x - w,
    y - 0.005,
  )
  b.quad(ivory ? leather : garnet, x - w, y + 0.07, x + w, y + 0.066, x + 0.048, y + 0.019)
  b.quad(ink, x - w - 0.012, y - 0.009, x + w, y + 0.014, x + w + 0.045, y - 0.105, x - 0.03, y - 0.08)
  b.quad(base, x + w * 0.46, y - 0.005, x + w, y - 0.018, x + w + 0.032, y - 0.18)
}

export function arm(b: Ink, r: Rig, k: number, style: Attire) {
  const { shoulder: a, elbow: c, hand: f } = r.limbs[k]
  const runner = style === 'sirocco',
    kite = style === 'kite'
  const side = k ? 1 : -1
  const sleeve = runner ? 0xffde9d : ink
  const cloth = runner ? 0xb26743 : kite ? garnet : dusk
  const base = runner ? skin : kite ? leather : 0xb55b38
  const edge = kite ? hide : amber
  b.layer(a, c)
  b.line(
    a.x,
    a.y,
    a.x + 0.5 * (c.x - a.x),
    a.y + 0.46 * (c.y - a.y),
    c.x,
    c.y,
    0.073,
    0.083,
    0.061,
    runner ? deep : sleeve,
  )
  b.line(
    a.x,
    a.y,
    a.x + 0.6 * (c.x - a.x),
    a.y + 0.58 * (c.y - a.y),
    c.x,
    c.y,
    0.052,
    0.066,
    0.049,
    runner ? base : cloth,
  )
  const t = runner ? 0.36 : kite ? 0.88 : 1.061,
    xx = mix(a.x, c.x, t),
    yy = mix(a.y, c.y, t)
  const d = 1 / Math.max(0.01, Math.hypot(c.x - a.x, c.y - a.y)),
    u = -(c.y - a.y) * d,
    v = (c.x - a.x) * d
  b.quad(
    sleeve,
    a.x - u * 0.104,
    a.y - v * 0.104,
    a.x + u * 0.098,
    a.y + v * 0.098,
    xx + 0.104 * u,
    yy + 0.104 * v,
    xx - u * 0.109,
    yy - v * 0.109,
  )
  b.quad(
    cloth,
    a.x - 0.03 * u,
    a.y - 0.03 * v,
    xx + 0.1 * u,
    yy + 0.1 * v,
    xx - 0.119 * u,
    yy - 0.119 * v,
  )
  b.quad(
    runner ? white : stone,
    xx - u * 0.11,
    yy - v * 0.11,
    xx + 0.096 * u,
    yy + 0.096 * v,
    xx + 0.1 * u - 0.038 * v,
    yy + 0.1 * v + 0.038 * u,
  )
  if (style === 'ibis') {
    // The long black sleeve flares past the elbow and falls below the
    // reaching arm. Pull it taut when the sail is open.
    const hem = 0.137 + 0.043 * (1 - r.glide)
    const cuff = mix(c.x, f.x, 0.29),
      cuffY = mix(c.y, f.y, 0.29)
    const drag = 0.081 + 0.069 * r.glide
    const px = cuff + hem * u * side + 0.041 * r.wind,
      py = cuffY + hem * v * side - drag
    b.quad(
      ink,
      a.x + u * 0.092 * side,
      a.y + v * 0.092 * side,
      px,
      py,
      cuff - u * 0.072 * side,
      cuffY - v * 0.072 * side,
      c.x - u * 0.044 * side,
      c.y - v * 0.044 * side,
    )
    b.quad(
      dusk,
      a.x + u * 0.059 * side,
      a.y + v * 0.059 * side,
      px,
      py,
      cuff + 0.024 * u * side,
      cuffY + 0.024 * v * side,
    )
    b.quad(
      0x574055,
      c.x + 0.076 * u * side,
      c.y + 0.076 * v * side,
      px,
      py,
      cuff + 0.06 * u * side,
      cuffY + 0.06 * v * side,
    )
  }
  b.layer(c, f)
  b.oval(c.x, c.y, 0.055, 0.057, runner ? deep : cloth, 7)
  const wx = mix(c.x, f.x, 0.83),
    wy = mix(c.y, f.y, 0.83)
  b.line(c.x, c.y, wx + 0.007 * side, wy, wx, wy, 0.058, 0.045, 0.028, kite ? dark : deep)
  b.line(c.x + 0.011, c.y, wx + 0.018, wy, wx, wy, 0.047, 0.039, 0.024, base)
  b.leaf(c.x + 0.04, c.y, c.x + 0.061, c.y - 0.038, wx + 0.011, wy + 0.03, wx, wy, edge, 4)
  b.line(
    wx,
    wy,
    (wx + f.x) * 0.5,
    (wy + f.y) * 0.5,
    f.x,
    f.y,
    0.032,
    0.039,
    0.024,
    kite ? leather : skin,
    4,
  )
  b.line(
    f.x,
    f.y,
    f.x + 0.031 * side,
    f.y - 0.023,
    f.x + 0.023 * side,
    f.y - 0.055,
    0.02,
    0.014,
    0.004,
    kite ? dark : deep,
    4,
  )
  b.line(
    f.x,
    f.y,
    f.x - 0.011 * side,
    f.y - 0.024,
    f.x + 0.003 * side,
    f.y - 0.043,
    0.018,
    0.013,
    0.003,
    base,
    3,
  )
  b.line(
    wx - 0.031 * u,
    wy - 0.031 * v,
    wx,
    wy - 0.008,
    wx + 0.034 * u,
    wy + 0.034 * v,
    0.007,
    0.012,
    0.007,
    gold,
    3,
  )
}

// The front panel passes around the throat and over a shoulder. The
// three shapes are tailored individually. Its inside edge stays visible
// from the side as a warm lining beneath the darker mantle.
export function wrap(b: Ink, r: Rig, style: Attire) {
  const x = r.neck.x,
    y = r.neck.y
  const kite = style === 'kite',
    runner = style === 'sirocco'
  const facing = smooth(0.38, -0.55, r.view)
  const side = runner ? -1 : 1
  const chest = r.hip
  const length = (1 - r.fold * 0.61) * facing
  b.layer(r.neck, r.hip)
  // Under the throat, a triangular gusset caps the sleeve on each side.
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1
    const a = r.limbs[i].shoulder,
      c = r.limbs[i].elbow
    const u = a.x + 0.134 * s * (1 - 0.38 * Math.abs(r.side)),
      v = a.y + 0.021
    b.quad(
      s > 0 ? garnet : red,
      x,
      y + 0.027,
      a.x,
      y - 0.024 * r.lean * s,
      u,
      v,
      mix(c.x, u, 0.8),
      v - 0.069,
    )
    b.leaf(x, y + 0.017, a.x, a.y + 0.081, a.x, a.y - 0.053, u, v - 0.03, s > 0 ? red : hot, 6)
  }
  // With the sail furled the chest carries a broad uninterrupted wrap.
  const spar = side * (0.29 - 0.108 * Math.abs(r.side))
  const depth = kite ? 0.98 : runner ? 0.815 : 1.298
  const clothX =
    mix(x, chest.x, facing) + (0.31 * side + 0.09 * r.wind + 0.055 * Math.sin(0.82 * r.phase)) * length
  const clothY = y - 0.08 - length * depth
  const cornerX = x + spar * (0.83 + 0.41 * length)
  const cornerY = y - 0.078 - (kite ? 0.69 : 0.36) * length
  const startX = x - spar,
    startY = y - 0.081
  b.quad(garnet, startX, startY, x + spar, y - 0.052, cornerX, cornerY, clothX, clothY)
  b.leaf(
    startX,
    startY,
    x + 0.17 * side,
    y - 0.11 - length * 0.53,
    mix(startX, clothX, 0.45) - 0.21 * side * length,
    y - 0.19 - length * 0.17,
    clothX,
    clothY,
    red,
    10,
  )
  b.quad(red, startX, startY, x + spar, y - 0.047, cornerX, cornerY, clothX, clothY)
  b.quad(0xba1721, startX, startY, x + spar, y - 0.079, mix(x, cornerX, 0.72), y - 0.09 - 0.248 * length)
  b.quad(
    0xf34421,
    x + spar * 0.75,
    y - 0.101,
    mix(x, clothX, 0.35),
    y - 0.11 - 0.43 * length,
    clothX,
    clothY,
  )
  if (kite) {
    const l = x - 0.352 - 0.119 * length,
      z = y - 0.1 - 0.808 * length
    b.leaf(
      startX,
      startY,
      l - 0.16 * length,
      y - 0.41 * length,
      l + 0.053,
      y - 0.373 * length,
      l,
      z,
      ash,
      7,
    )
    b.quad(garnet, startX, startY, x + 0.199, y - 0.16, l, z)
    b.quad(red, x + 0.25, y - 0.095, l, z, clothX, clothY)
    b.leaf(l, z, l + 0.31, y - 0.545 * length, x - 0.245, y - 0.817 * length, clothX, clothY, 0xff882f, 8)
    b.leaf(l, z, l + 0.134, z + 0.143 * length, x - 0.38, z - 0.13 * length, clothX, clothY, 0xffc465, 8)
    b.line(
      l,
      z + 0.069 * length,
      x - 0.158,
      y - 0.233 * length,
      x + 0.169,
      y - 0.05,
      0.003,
      0.008,
      0.001,
      white,
      8,
    )
  } else {
    const radius = (runner ? 0.122 : 0.108) * length
    const cx = x + 0.018 * side * length,
      cy = y - 0.081 - 0.201 * length
    b.start()
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI * (runner ? 2 : 1.141) - (runner ? 0.19 : 0.133),
        cx0 = Math.cos(a),
        cy0 = Math.sin(a)
      const w = (runner ? 0.19 : 0.115) * Math.sin((i / 22) * Math.PI)
      b.dot(cx + cx0 * radius, cy - cy0 * radius, gold)
      b.dot(cx + cx0 * radius * (1 - w), cy - cy0 * radius * (1 - w), gold)
      b.join()
    }
    if (runner)
      for (let j = 0; j < 3; j++)
        b.oval(
          cx - (0.118 + 0.042 * j) * length,
          cy - (0.113 + 0.046 * j) * length,
          (0.022 - j * 0.005) * length,
          (0.021 - j * 0.005) * length,
          gold,
          5,
        )
  }
}

export function collar(b: Ink, r: Rig, style: Attire) {
  const a = r.neck,
    x = a.x,
    y = a.y,
    lean = r.lean * 0.076
  const right = style === 'sirocco' ? 0.257 : 0.203
  b.layer(a)
  b.quad(
    ash,
    x - 0.219,
    y + 0.041 + lean,
    x + 0.183,
    y + 0.068 - lean,
    x + 0.214,
    y - 0.075 - lean,
    x - 0.073,
    y - 0.159,
  )
  b.quad(
    red,
    x - 0.243,
    y + 0.094 + lean,
    x + 0.051,
    y + 0.046,
    x + 0.145,
    y - 0.131 - lean,
    x - 0.151,
    y - 0.061,
  )
  b.quad(
    garnet,
    x - 0.164,
    y - 0.044 + lean,
    x + 0.228,
    y + 0.092 - lean,
    x + right,
    y - 0.032 - lean,
    x - 0.066,
    y - 0.107,
  )
  b.quad(hot, x - 0.243, y + 0.094 + lean, x - 0.066, y + 0.061, x + 0.066, y - 0.014)
  b.quad(red, x - 0.154, y - 0.025 + lean, x + 0.223, y + 0.073 - lean, x + 0.091, y - 0.022 - lean)
  b.quad(0x711326, x - 0.145, y + 0.021 + lean, x + 0.062, y + 0.014, x + 0.164, y + 0.065 - lean)
  b.leaf(
    x - 0.257,
    y - 0.084 + lean,
    x - 0.125,
    y + 0.026,
    x - 0.149,
    y - 0.126,
    x + 0.095,
    y - 0.052,
    red,
    5,
  )
  if (style === 'sirocco') {
    b.quad(ash, x + 0.139, y + 0.03 - lean, x + 0.277, y - 0.011 - lean, x + 0.18, y - 0.099 - lean)
    b.oval(x + 0.189, y - 0.009 - lean, 0.035, 0.038, hot, 5)
  }
}

function face(b: Ink, r: Rig, hidden: boolean) {
  const h = r.brow,
    x = h.x,
    y = h.y
  const front = smooth(0.41, -0.48, r.faceView)
  const turn = -r.faceSide,
    t = turn * 0.081
  const color = hidden ? 0x9b4832 : skin
  b.layer(h)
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
  b.oval(x - 0.094 * r.faceView + 0.054 * r.faceSide, y - 0.024, 0.023, 0.032, deep, 5)
}

function hat(b: Ink, r: Rig) {
  const c = r.brow,
    x = c.x,
    y = c.y + 0.087
  const slope =
    0.068 * r.lean + 0.057 * r.faceSide + 0.011 * Math.sin(0.63 * r.phase) + 0.047 * r.glance + 0.029
  const rise = r.brim
  const radius = brimRadius
  const peak = Math.max(0, rise)
  const cy = r.pin.y
  // A small dark nape and windblown locks keep the rear silhouette
  // separate from the brim and the high collar.
  b.layer(c)
  const back = smooth(-0.52, 0.47, r.faceView)
  const nape = x + 0.058 * r.faceSide
  b.oval(nape, c.y + 0.045, 0.105, 0.033 + 0.118 * back, ink, 9)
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
  const ear = x - 0.086 * r.faceView + 0.052 * r.faceSide
  const glint = smooth(0.36, -0.35, r.faceView)
  b.oval(ear, c.y - 0.026, 0.019 * glint, 0.031 * glint, skin, 7)
  b.halo(ear - 0.003, c.y - 0.065, 0.017 * glint, 0.006 * glint, gold)
  // Two continuously curved edges with a black underside visible below.
  b.start()
  for (let i = 0; i <= 28; i++) {
    const u = i / 14 - 1,
      h = Math.sqrt(Math.max(0, 1 - u * u))
    const y0 = y - u * slope
    const x0 = x + u * radius
    b.dot(x0, y0 - h * Math.abs(rise), 0x241322)
    b.dot(x0, y0 + h * Math.abs(rise), 0x411927)
    b.join()
  }
  b.start()
  for (let i = 0; i <= 32; i++) {
    const u = i / 16 - 1,
      h = Math.sqrt(Math.max(0, 1 - u * u))
    const x0 = x + u * radius,
      y0 = y - u * slope
    const hi = y0 + Math.max(Math.abs(rise) * h, (1 - Math.abs(u)) * (cy - y))
    const lo = y0 - rise * h
    b.dot(x0, hi, i < 16 ? 0xff5425 : 0xb31720)
    b.dot(x0, Math.min(lo, hi) - 0.003, i < 11 ? red : i < 17 ? 0xd92318 : 0x971525)
    b.join()
  }
  const reveal = smooth(0, 0.084, rise)
  b.quad(
    hot,
    x - radius * reveal,
    y + slope * reveal,
    x,
    mix(y, cy, reveal),
    x - 0.064 * reveal,
    y + (0.082 - peak * 0.49) * reveal,
  )
  b.quad(
    0xf94023,
    x,
    mix(y, cy, reveal),
    x - 0.236 * reveal,
    y + (slope * 0.56 - peak * 0.78) * reveal,
    x - 0.142 * reveal,
    y + (slope * 0.34 - peak * 0.9) * reveal,
  )
  // A folded paper edge, with the rim light falling off on the right.
  b.start()
  for (let i = 0; i <= 32; i++) {
    const u = i / 16 - 1,
      h = Math.sqrt(1 - u * u)
    const rim = y - u * slope - Math.abs(rise) * h
    b.dot(x + u * radius, rim - 0.007 * h, i < 8 ? 0xeb642f : 0x471321)
    b.dot(x + u * radius, rim + 0.006 * h, i < 14 ? 0xff9842 : 0x921624)
    b.join()
  }
  b.oval(x, cy, 0.024, 0.021, hide, 8)
  b.oval(x - 0.004, cy + 0.006, 0.015, 0.013, gold, 6)
  b.oval(x - 0.008, cy + 0.011, 0.006, 0.007, white, 5)
}

function hair(b: Ink, r: Rig) {
  const h = r.brow,
    x = h.x,
    y = h.y
  const side = -r.faceSide,
    front = smooth(0.25, -0.61, r.faceView)
  const wave = 0.018 * Math.sin(r.phase) + 0.038 * r.wind
  b.layer(h)
  b.oval(x - side * 0.038, y + 0.113 * front, 0.119, 0.133 - front * 0.078, ink, 9)
  b.quad(ink, x - 0.101, y + 0.056, x + 0.122, y + 0.037, x + 0.044, y + 0.126, x - 0.049, y + 0.153)
  for (let i = 0; i < 8; i++) {
    const k = i / 7,
      x0 = x - 0.087 + 0.19 * k,
      a = y + 0.096 + 0.03 * Math.sin(i * 3.48)
    const dx = -0.107 * (1 - k) + 0.046 * k + wave
    b.leaf(
      x0,
      y + 0.045,
      x0 + dx * 0.33,
      a + 0.126,
      x0 + dx * 0.45,
      a + 0.012,
      x0 + dx,
      a + 0.026 + 0.033 * Math.sin(r.phase + i),
      i % 3 ? ink : dusk,
      5,
    )
    b.leaf(
      x0,
      y + 0.074,
      x0 + dx * 0.32,
      a + 0.097,
      x0 + dx * 0.24,
      a + 0.042,
      x0 + dx * 0.8,
      a + 0.06,
      i % 2 ? dusk : 0x263552,
      4,
    )
  }
  for (let i = 0; i < 4; i++) {
    const a = x - 0.058 + 0.048 * i + side * 0.012,
      top = y + 0.116 + 0.035 * Math.sin(i * 2.04 + 1.3)
    const wind = wave * (1.4 - i * 0.2)
    b.leaf(
      a,
      y + 0.081,
      a + 0.114,
      top + 0.11,
      a - 0.105,
      top + 0.047,
      a - 0.091 + wind,
      top + 0.008,
      i % 2 ? ink : 0x242743,
      6,
    )
    b.line(
      a - 0.01,
      y + 0.092,
      a - 0.02,
      top + 0.099,
      a - 0.127 + wind,
      top + 0.012,
      0.004,
      0.012,
      0.001,
      ink,
      6,
    )
  }
  b.line(
    x - 0.04,
    y + 0.067,
    x - 0.081,
    y + 0.021,
    x - 0.126 + wave,
    y + 0.027,
    0.021,
    0.022,
    0.001,
    ink,
    6,
  )
  const part = x + 0.016 * side
  b.leaf(
    part,
    y + 0.085,
    part - 0.146,
    y + 0.209,
    part - 0.104,
    y + 0.024,
    part - 0.225 + wave,
    y + 0.065,
    ink,
    7,
  )
  b.line(
    x - 0.025,
    y + 0.111,
    x - 0.158,
    y + 0.206,
    x - 0.192 + wave,
    y + 0.036,
    0.002,
    0.009,
    0.001,
    stone,
    6,
  )
  b.line(
    x - 0.064,
    y + 0.089,
    x - 0.123,
    y + 0.138,
    x - 0.172 + wave,
    y + 0.003,
    0.016,
    0.018,
    0.001,
    ink,
    7,
  )
  b.oval(x + 0.094 - 0.059 * r.faceSide, y - 0.035, 0.022, 0.027, skin, 6)
  b.halo(x + 0.097 - 0.059 * r.faceSide, y - 0.072, 0.022, 0.008, gold)
}

function hood(b: Ink, r: Rig) {
  const h = r.brow,
    x = h.x,
    y = h.y - 0.002
  const dir = 1 - 2 * smooth(-0.86, -0.18, r.faceView)
  const tip = x - 0.344 * dir + 0.15 * r.wind
  const z = y + 0.3 + 0.036 * Math.cos(r.phase * 0.66) - 0.053 * r.rush
  const face = smooth(0.37, -0.46, r.faceView)
  b.layer(h)
  b.quad(ash, x - 0.159, y + 0.054, x + 0.122, y + 0.112, x + 0.165, y - 0.072, x + 0.016, y - 0.205)
  b.quad(red, x - 0.159, y + 0.054, x - 0.059, y + 0.173, tip, z, x - 0.118, y - 0.11)
  b.quad(hot, tip, z, x + 0.096, y + 0.17, x + 0.152, y + 0.041, x - 0.035, y + 0.042)
  b.quad(garnet, x - 0.159, y + 0.054, tip, z, x + 0.072, y + 0.125, x - 0.054, y - 0.064)
  b.quad(0xc0231c, x - 0.141, y + 0.048, x + 0.107, y + 0.108, x + 0.062, y - 0.153, x - 0.104, y - 0.124)
  b.quad(hot, tip, z, x + 0.096, y + 0.17, x - 0.071, y + 0.128)
  const a = x - 0.116 * r.faceSide,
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
  if (style === 'kite') return hood(b, r)
  face(b, r, style === 'ibis')
  if (style === 'ibis') hat(b, r)
  else hair(b, r)
}
