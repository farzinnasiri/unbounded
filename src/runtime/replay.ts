import { signature, type Signature } from '../core/config'
import { HZ, type Pose, type Simulation } from '../core/sim'
import type { Recording } from '../core/recording'
import type { V3 } from '../core/math'

export type RecordedReport = { world: Signature; replay: Recording }

// This file is reachable only from the development probe and tests. Parse
// the entire run before changing the current world or stepping any ticks.
export function readReplay(report: RecordedReport, pose: Pose, count?: number) {
  const fail = (): never => {
    throw Error('Invalid or missing manual ride in run report')
  }
  const world = signature(report?.world)
  const clip = report.replay
  if (clip?.version !== 1 || !Array.isArray(clip.runs) || !clip.start) return fail()
  if (
    !Number.isInteger(clip.ticks) ||
    clip.ticks < 1 ||
    clip.ticks > 30 * HZ ||
    clip.runs.length > clip.ticks
  )
    return fail()
  const ticks = count ?? clip.ticks
  if (!Number.isInteger(ticks) || ticks < 0 || ticks > clip.ticks) return fail()
  const s = clip.start
  const p = { ...pose }
  if (!s.pose || typeof s.pose.grounded !== 'boolean') return fail()
  p.grounded = s.pose.grounded
  for (const key of Object.keys(p) as (keyof Pose)[]) {
    if (key === 'grounded') continue
    const v =
      key === 'reserve' && !(key in s.pose)
        ? 1
        : (key === 'burst' ||
              key === 'planing' ||
              key === 'wallX' ||
              key === 'wallZ' ||
              key === 'plant' ||
              key === 'vault' ||
              key === 'palmX' ||
              key === 'palmY' ||
              key === 'palmZ' ||
              key === 'pressed' ||
              key === 'kick' ||
              key === 'grace' ||
              key === 'buffer' ||
              key === 'brace' ||
              key === 'immersion' ||
              key === 'settled' ||
              key === 'run' ||
              key === 'stride' ||
              key === 'skate') &&
            !(key in s.pose)
          ? 0
          : s.pose[key]
    if (!Number.isFinite(v) || Math.abs(v) > 1e8) return fail()
    if (key === 'reserve' && (v < 0 || v > 1)) return fail()
    p[key] = v
  }
  const point: V3 = s.impactPosition
  if (
    !point ||
    !Number.isSafeInteger(s.tick) ||
    s.tick < 0 ||
    !Number.isSafeInteger(s.impactTick) ||
    ![s.distance, s.impactSpeed, point.x, point.y, point.z].every(Number.isFinite)
  )
    return fail()
  const runs = clip.runs.map((r) => {
    if (
      !Array.isArray(r) ||
      r.length !== 5 ||
      !r.every(Number.isFinite) ||
      !Number.isInteger(r[0]) ||
      r[0] < 1 ||
      Math.abs(r[1]) > 1 ||
      Math.abs(r[2]) > 1 ||
      r[3] < 0 ||
      r[3] > 1 ||
      !Number.isInteger(r[4]) ||
      r[4] < 0 ||
      r[4] > 7
    )
      return fail()
    return {
      ticks: r[0],
      input: {
        steer: r[1],
        drive: r[2],
        tune: r[3],
        brake: !!(r[4] & 1),
        jump: !!(r[4] & 2),
        burst: !!(r[4] & 4),
      },
    }
  })
  if (runs.reduce((sum, r) => sum + r.ticks, 0) !== clip.ticks) return fail()
  return {
    world,
    play(sim: Simulation, onStep?: () => void) {
      sim.restart()
      sim.place(p, { x: p.vx, y: p.vy, z: p.vz })
      Object.assign(sim.p, p)
      Object.assign(sim.previous, p)
      sim.tick = s.tick
      sim.distance = s.distance
      sim.impactTick = s.impactTick
      sim.impactSpeed = s.impactSpeed
      Object.assign(sim.impactPosition, { x: point.x, y: point.y, z: point.z })
      let remaining = ticks
      for (const r of runs) {
        const n = Math.min(remaining, r.ticks)
        for (let i = 0; i < n; i++) {
          sim.step(r.input)
          onStep?.()
        }
        remaining -= n
        if (!remaining) break
      }
    },
  }
}
