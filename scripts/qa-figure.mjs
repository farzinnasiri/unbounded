import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

// Frame the same simulation pose from a sequence of cameras. Crop the
// actual game pixels in the same event as presentation, before swap.
// Each row holds one traveler, from behind through the front and back.
export async function inspectFigures({ page, api, defaults, output }) {
  const count = Number(process.env.QA_ANGLES ?? 8)
  const tilt = Number(process.env.QA_TILT ?? 0.1)
  const selected = (process.env.QA_PHASES ?? 'rest,carve,jump,sail,dive,swim').split(',')
  assert.ok(Number.isInteger(count) && count >= 2 && count <= 48)
  const water = { ...defaults.salt, tide: 26, temperature: 13, wind: 0, relief: 24, undercut: 0 }
  const phases = {
    rest: [defaults.salt, 2.24, [[94, {}]]],
    survey: [defaults.salt, 2.24, [[343, {}]]],
    portrait: [defaults.salt, 0.883, [[94, {}]]],
    carve: [
      defaults.salt,
      2.85,
      [
        [255, { drive: 1, tune: 0.9 }],
        [96, { drive: 0.64, tune: 0.83, steer: -0.87 }],
      ],
    ],
    attack: [defaults.salt, 2.85, [[167, { burst: true, drive: 1 }]]],
    stride: [
      { ...defaults.salt, temperature: 23, precipitation: 0, salinity: 0, tide: 0 },
      2.68,
      [[117, { drive: 0.44 }]],
    ],
    pullout: [
      defaults.wind,
      5.34,
      [
        [590, { drive: 1, tune: 0.78 }],
        [120, { drive: -0.82, tune: 1 }],
      ],
    ],
    jet: [defaults.wind, 5.34, [[242, { jump: true, burst: true, tune: 0.74 }]]],
    jump: [
      defaults.salt,
      2.94,
      [
        [167, { drive: 1 }],
        [42, { jump: true }],
      ],
    ],
    sail: [defaults.wind, 5.2, [[172, { jump: true, tune: 0.9 }]]],
    dive: [defaults.wind, 2.96, [[470, { jump: true, drive: 1, tune: 0.79 }]]],
    skim: [{ ...water, density: 0, convection: 0 }, 3.69, [[160, { tune: 0.55, steer: 0.35 }]]],
    bank: [{ ...water, density: 0, convection: 0 }, 3.86, [[160, { tune: 0.81, steer: -0.91 }]]],
    plane: [{ ...water, density: 0, convection: 0 }, 3.73, [[160, { tune: 0.55, steer: 0 }]]],
    swim: [water, 2.98, [[130, { drive: 1, tune: 0.45 }]]],
    breach: [water, 3.16, [[39, { drive: 0.7, tune: 0.52, jump: true }]]],
    apex: [
      water,
      3.16,
      [
        [43, { drive: 0.6, tune: 0.51, jump: true }],
        [65, { tune: 0.51 }],
      ],
    ],
  }
  await api('pause')
  await api('options', { quality: 'ultra', resolution: 1, adaptive: false })
  for (const name of selected) {
    const [spec, span, steps] = phases[name]
    await api('load', spec)
    await api('reset')
    if (name === 'breach' || name === 'apex')
      await api('place', { x: 0, y: 24, z: 0, yaw: 0 }, { x: 0, y: 10, z: -4 })
    if (name === 'swim') await api('place', { x: 0, y: 18, z: 0, yaw: 0 }, { x: 0, y: 0, z: -8 })
    if (['skim', 'plane', 'bank'].includes(name))
      await api('place', { x: 0, y: water.tide + 0.17, z: 0, yaw: 0 }, { x: 0, y: -2, z: -30 })
    for (const [ticks, input] of steps) await api('advance', ticks, input)
    const { pose, recoveries } = await api('state')
    if (name === 'swim') assert.ok(pose.immersion > 0.8)
    if (['skim', 'plane', 'bank'].includes(name)) assert.ok(pose.planing > 0.9)
    if (name === 'breach' || name === 'apex') assert.ok(pose.y > water.tide && pose.vy > 0)
    assert.equal(recoveries, 0)
    const result = await page.evaluate(
      ({ pose, span, tilt, count, name }) => {
        const game = globalThis.__unbounded
        const surface = document.querySelector('canvas')
        const sheet = document.createElement('canvas')
        const wide =
          ['skim', 'bank', 'plane'].includes(name) ||
          name === 'sail' ||
          name === 'dive' ||
          name === 'swim' ||
          name === 'jet' ||
          name === 'pullout'
        const cols = Math.min(8, count)
        const rows = Math.ceil(count / cols)
        const W = Math.min(320, Math.round(3800 / cols))
        const H = wide ? 256 : 360
        sheet.width = W * cols
        sheet.height = H * 3 * rows
        const ctx = sheet.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        ctx.fillStyle = '#21142a'
        ctx.fillRect(0, 0, sheet.width, sheet.height)
        const aspect = surface.width / surface.height
        const reach = span / (2 * aspect * Math.tan((49 * Math.PI) / 360))
        const top = pose.y + (name === 'portrait' ? 1.68 : name === 'carve' ? 0.77 : 0.99)
        for (const [j, traveler] of ['ibis', 'sirocco', 'kite'].entries()) {
          game.options({ traveler })
          for (let i = 0; i < count; i++) {
            const bearing = pose.yaw + (i * 2 * Math.PI) / count
            const d = reach * Math.cos(tilt)
            game.camera({
              fov: 49,
              eye: {
                x: pose.x - Math.sin(bearing) * d,
                y: top + Math.sin(tilt) * reach,
                z: pose.z + Math.cos(bearing) * d,
              },
              target: { x: pose.x, y: top, z: pose.z },
            })
            const w = surface.width,
              h = (w * H) / W
            ctx.drawImage(
              surface,
              0,
              (surface.height - h) / 2,
              w,
              h,
              (i % cols) * W,
              (j * rows + Math.floor(i / cols)) * H,
              W - 2,
              H - 2,
            )
          }
        }
        game.camera(null)
        return sheet.toDataURL('image/jpeg', 0.962).split(',')[1]
      },
      { pose, span, tilt, count, name },
    )
    assert.ok(result.length > 10000, 'empty turntable')
    await writeFile(path.join(output, name + '.jpg'), Buffer.from(result, 'base64'))
    console.log(name, count * 3, 'views')
  }
}
