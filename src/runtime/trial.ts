import { rideInput, testSeconds } from '../core/ride'
import { HZ, type Clock, type Simulation } from '../core/sim'
import type { Metrics } from './metrics'

// The real ride, wake history and HUD trace stay untouched until Resume.
// Only the drawing resources are shared. Results are private to the lab.
export class Trial {
  readonly ticks = HZ * testSeconds
  readonly route
  elapsedMs = 0
  frames = 0
  interruptions = 0
  readonly samples: {
    second: number
    scale: number
    width: number
    height: number
    hz: number
    bytes: number
  }[] = []
  constructor(
    readonly original: {
      sim: Simulation
      clock: Clock
      metrics: Metrics
      frame: number
      playing: boolean
    },
    readonly finish: () => void,
  ) {
    const family = original.sim.world.spec.family
    this.route = Array.from({ length: testSeconds * 2 }, (_, i) => rideInput(family, i))
  }
  input(tick: number) {
    return this.route[Math.floor((tick * 2) / HZ)]
  }
  record(delta: number, tick: number, metrics: Metrics) {
    if (delta <= 0) return
    this.elapsedMs += delta
    this.frames++
    if (tick >= HZ * (this.samples.length + 1)) {
      const { width, height, hz, bytes } = metrics.live
      this.samples.push({
        second: this.samples.length + 1,
        scale: metrics.scale,
        width,
        height,
        hz,
        bytes,
      })
    }
  }
  get rate() {
    return this.elapsedMs ? (1000 * this.frames) / this.elapsedMs : 0
  }
  report() {
    return {
      recipe: 'traversal-2',
      simulationTicks: this.ticks,
      elapsedMs: this.elapsedMs,
      submissions: this.frames,
      interruptions: this.interruptions,
      averageHz: this.rate,
      seconds: this.samples,
    }
  }
}
