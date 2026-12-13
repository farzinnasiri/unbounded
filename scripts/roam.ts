import { sin } from '../src/core/numeric'
import { random } from '../src/core/math'
import { HZ, Simulation, speed, neutral, type Input } from '../src/core/sim'
import { World } from '../src/core/world'
import type { Signature } from '../src/core/config'

// An endurance test, never a controller in the game. A fixed sequence of
// flight commands can spend most of a long ride walking in a valley. This
// one pushes off again when it touches down and steers once per second.
export function makeRider(world: Signature) {
  const rng = random(world.seed)
  const input = neutral()
  return (sim: Simulation) => {
    const second = Math.floor(sim.tick / HZ),
      phase = second % 45
    if (sim.tick % HZ === 0) {
      input.steer = second < 5 ? 0 : sin(second * 0.33) * 0.41 + 0.38 * (rng() - 0.5)
      input.tune = world.family === 'wind' ? 0.64 + 0.36 * rng() : 0.1 + 0.73 * rng()
    }
    input.drive = sim.p.grounded
      ? phase < 28 || speed(sim.p) < 6
        ? 1
        : 0
      : phase < 9
        ? 0.77
        : phase > 31
          ? -0.31
          : 0.02
    return input
  }
}

// Resolve contact-dependent choices before the browser stopwatch starts.
// Playback then uses the regular probe with no extra per-frame polling.
export function planRide(world: Signature, seconds: number, tune: number) {
  const w = new World(world)
  const s = new Simulation(w, w.launch(), tune)
  const next = makeRider(world)
  const route: { ticks: number; input: Input }[] = []
  let flying = 0
  const ticks = Math.round(seconds * HZ)
  for (let i = 0; i < ticks; i++) {
    const input = next(s),
      last = route[route.length - 1]
    if (last && i % HZ !== 0 && last.input.drive === input.drive) last.ticks++
    else route.push({ ticks: 1, input: { ...input } })
    s.step(input)
    if (!s.p.grounded) flying++
  }
  if (s.recoveries) throw Error('A physics recovery interrupted the endurance route')
  return {
    route,
    summary: { ticks, distance: s.distance, airborneSeconds: flying / HZ, finalPose: { ...s.p } },
  }
}
