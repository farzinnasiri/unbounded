import { Quaternion, Vector3 } from 'three/webgpu'
import type { Options } from '../src/core/config'
import { mix } from '../src/core/math'
import { HZ, type Simulation } from '../src/core/sim'
import type { World } from '../src/core/world'
import { ChaseCamera } from '../src/render/camera'
import { Rig } from '../src/render/rig'

// Check the view between saved frames. Keep the rig, camera and the
// sampling clock entirely separate from rendering and its timing budget.
export function sightlines(world: World, options: Options) {
  const rig = new Rig(),
    camera = new ChaseCamera()
  const prev = new Quaternion(),
    joint = new Vector3()
  const points = [rig.head, rig.chest, rig.pelvis]
  const entries = ['head', 'chest', 'pelvis'].map((name) => ({
    name,
    blocked: 0,
    longest: 0,
    sinceTick: null as number | null,
  }))
  const consecutive = [0, 0, 0]
  const report = { samples: 0, hz: 60, joints: entries, largestTurnDeg: 0, turnTick: 0 }
  const tickStep = HZ / report.hz
  const sample = (s: Simulation) => {
    if (s.tick % tickStep) return
    const { p, tick } = s
    camera.update(world, p, options, 1 / report.hz, 402 / 874)
    const cam = camera.lens
    const deg = (prev.angleTo(cam.quaternion) * 180) / Math.PI
    if (report.samples && deg > report.largestTurnDeg) {
      report.largestTurnDeg = deg
      report.turnTick = tick
    }
    prev.copy(cam.quaternion)
    report.samples++
    rig.pose(world, p, s.wind, s.n, tick / HZ, cam, options.traveler)
    for (let i = 0; i < points.length; i++) {
      const point = points[i],
        row = entries[i]
      rig.worldPoint(joint, p, point.x, point.y, point.z)
      if (!blocked(world, joint, cam.position)) {
        consecutive[i] = 0
        continue
      }
      row.blocked++
      if (++consecutive[i] > row.longest) {
        row.longest = consecutive[i]
        row.sinceTick = tick - (row.longest - 1) * tickStep
      }
    }
  }
  return { sample, report }
}

// Include the joint itself. A forward lean can place it inside a wall
// even when the boots, camera and open segment are all clear.
function blocked(world: World, a: Vector3, b: Vector3) {
  for (let i = 0; i <= 20; i++) {
    const t = i / 20,
      x = mix(a.x, b.x, t),
      y = mix(a.y, b.y, t),
      z = mix(a.z, b.z, t)
    if (world.height(x, z) > y + 0.002 || world.arches?.contains(x, y, z)) return true
  }
  return false
}
