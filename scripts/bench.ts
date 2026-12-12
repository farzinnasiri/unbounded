import { performance } from 'node:perf_hooks'
import { defaults, type Family } from '../src/core/config'
import { World } from '../src/core/world'
import { Simulation, HZ, speed, neutral } from '../src/core/sim'
import { random } from '../src/core/math'

const families: Family[] = ['salt', 'wind']
const seconds = Number(process.env.BENCH_SECONDS ?? 1200)
const round = (v: number) => Math.round(v * 100) / 100
for (const family of families) {
  const world = new World(defaults[family])
  const sim = new Simulation(world, world.launch(), family === 'wind' ? 0.8 : 0.4)
  const input = neutral()
  const rng = random(world.spec.seed)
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
    const phase = second % 45
    input.steer = second < 5 ? 0 : Math.sin(second * 0.33) * 0.41 + 0.38 * (rng() - 0.5)
    input.tune = family === 'wind' ? 0.64 + 0.36 * rng() : 0.1 + 0.73 * rng()
    for (let i = 0; i < HZ; i++) {
      const before = sim.p.grounded
      input.drive = before
        ? phase < 28 || speed(sim.p) < 6
          ? 1
          : 0
        : phase < 9
          ? 0.77
          : phase > 31
            ? -0.31
            : 0.02
      sim.step(input)
      const p = sim.p,
        v = speed(p)
      if (!Number.isFinite(v) || p.y < world.height(p.x, p.z) - 0.00001)
        throw Error('Invalid simulation state at ' + sim.tick)
      if (p.grounded) grounded++
      if (before && !p.grounded) takeoffs++
      if (v < 1) stopped++
      if (!p.grounded && p.vy > 1) positive++
      streak = !p.grounded ? streak + 1 : 0
      drift = v < 1 ? drift + 1 : 0
      longest = Math.max(longest, streak)
      maxAgl = Math.max(maxAgl, p.y - world.height(p.x, p.z))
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
