import { defaults } from '../src/core/config'
import { synthesize } from '../src/core/atlas'
import { World } from '../src/core/world'
import { Simulation, HZ } from '../src/core/sim'
import { makeRider } from './roam'

// Catch the first second in which even one bit of motion changes between
// JS engines. A submillimetre difference may affect a much later collision.
export function trajectories(seconds: number) {
  const traces: Record<string, number[]> = {}
  const values = new Float64Array(22)
  const bits = new Uint32Array(values.buffer)
  for (const spec of [
    defaults.salt,
    defaults.wind,
    ...[5, 6, 40, 47, 734, 19195, 1799, 3452207199, 3271682946, 2853008715, 3489661085].map(synthesize),
  ]) {
    const world = new World(spec)
    const tune = world.sea > 1 ? 0.5 : world.wing > 0.5 ? 0.79 : 0.38
    const sim = new Simulation(world, world.launch(), tune)
    const rider = makeRider(spec)
    const track: number[] = []
    let mark = 0x811c9dc5
    for (let i = 0; i < seconds * HZ; i++) {
      sim.step(rider(sim))
      const p = sim.p
      values.set([
        p.x,
        p.y,
        p.z,
        p.vx,
        p.vy,
        p.vz,
        p.pitch,
        p.roll,
        p.yaw,
        p.spread,
        p.tune,
        p.stride,
        +p.grounded,
        sim.distance,
        p.reserve,
        p.immersion,
        p.planing,
        p.kick,
        p.gait,
        p.vault,
        p.run,
        p.wetness,
      ])
      for (let j = 0; j < bits.length; j++) mark = Math.imul(mark ^ bits[j], 0x01000193)
      if (sim.tick % HZ === 0) track.push(mark >>> 0)
    }
    const key = String(spec.atlas ?? spec.family)
    if (sim.recoveries || track.length !== seconds) throw Error('Interrupted ride in ' + key)
    traces[key] = track
  }
  return traces
}
