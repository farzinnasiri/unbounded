import { performance } from 'node:perf_hooks'
import { defaults, type Family } from '../src/core/config'
import { World } from '../src/core/world'
import { Simulation, HZ, speed } from '../src/core/sim'
import { makeRider } from './roam'

const families: Family[] = ['salt', 'wind']
const seconds = Number(process.env.BENCH_SECONDS ?? 1200)
const round = (v: number) => Math.round(v * 100) / 100
for (const family of families) {
  const world = new World(defaults[family])
  const sim = new Simulation(world, world.launch(), family === 'wind' ? 0.8 : 0.4)
  const next = makeRider(world.spec)
  let grounded = 0,
    takeoffs = 0,
    top = 0,
    maxAgl = 0,
    stopped = 0,
    positive = 0
  let longest = 0,
    drift = 0,
    streak = 0
  const samples = []
  for (let second = 0; second < seconds; second++) {
    const start = performance.now()
    for (let i = 0; i < HZ; i++) {
      const before = sim.p.grounded
      sim.step(next(sim))
      const p = sim.p,
        v = speed(p)
      if (
        !Number.isFinite(v) ||
        p.y < world.height(p.x, p.z) - 0.00001 ||
        world.arches?.contains(p.x, p.y, p.z, 1.879)
      )
        throw Error('Invalid simulation state at ' + sim.tick)
      if (p.grounded) grounded++
      if (before && !p.grounded) takeoffs++
      if (v < 1) stopped++
      if (!p.grounded && p.vy > 1) positive++
      streak = !p.grounded ? streak + 1 : 0
      drift = v < 1 ? drift + 1 : 0
      longest = Math.max(longest, streak)
      maxAgl = Math.max(maxAgl, p.clearance)
      top = Math.max(top, v)
    }
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  const pct = (ticks: number) => round((ticks * 100) / sim.tick)
  console.log({
    family,
    seconds,
    distanceM: round(sim.distance),
    recoveries: sim.recoveries,
    takeoffs,
    topSpeed: round(top),
    maxAgl: round(maxAgl),
    groundedPct: pct(grounded),
    climbPct: pct(positive),
    stoppedPct: pct(stopped),
    longestFlight: round(longest / HZ),
    finalStopped: round(drift / HZ),
    history: sim.trace.count,
    cpuMsPerSimSecond: {
      median: round(samples[Math.floor(seconds * 0.5)]),
      p95: round(samples[Math.floor(seconds * 0.95)]),
      p99: round(samples[Math.floor(seconds * 0.99)]),
    },
  })
  if (sim.recoveries) process.exitCode = 1
}
