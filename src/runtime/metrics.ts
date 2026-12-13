import { clamp } from '../core/math'
import { stages } from '../render/timer'
export type Timing = {
  callbacks: number
  hz: number
  ticks: number
  interval: number
  simulation: number
  render: number
  gpu: number | null
  calls: number
  triangles: number
  chunks: number
  bytes: number
  width: number
  height: number
  dropped: number
}
export const blankTiming: Timing = {
  callbacks: 0,
  hz: 0,
  ticks: 0,
  interval: 0,
  simulation: 0,
  render: 0,
  gpu: null,
  calls: 0,
  triangles: 0,
  chunks: 0,
  bytes: 0,
  width: 0,
  height: 0,
  dropped: 0,
}

const channels = 7 + stages.length
const capacity = 1800

export class Metrics {
  tick = 0
  newTiles = 0
  terrain = 0
  offscreen = 0
  main = 0
  prepare = 0
  encode = 0
  present: number | null = null
  readonly live = { ...blankTiming }
  private readonly samples = new Float32Array(capacity * channels)
  private cursor = 0
  private count = 0
  private elapsed = 0
  private frames = 0
  private steps = 0
  private slow = 0
  private quick = 0
  // The graph rolls over. Keep constant-space totals for long phone rides.
  private submissions = 0
  private activeMs = 0
  private over25Ms = 0
  private over50Ms = 0
  private worstMs = 0
  private pendingGpu = -1
  private readonly pendingPass = new Float32Array(stages.length).fill(-1)
  private callbackCount = 0
  private gpuAverage = 0
  private gpuReadings = 0
  private gpuAge = 0
  epoch = 0
  private slowest: ReturnType<Metrics['drawCost']> | null = null
  private drawCost(drawMs: number) {
    return {
      tick: this.tick,
      drawMs,
      prepareMs: this.prepare,
      encodeMs: this.encode,
      presentMs: this.present,
      tileDispatchMs: this.terrain,
      newTiles: this.newTiles,
      offscreenMs: this.offscreen,
      mainMs: this.main,
      width: this.live.width,
      height: this.live.height,
      calls: this.live.calls,
      triangles: this.live.triangles,
    }
  }
  callback() {
    this.callbackCount++
  }
  recordGpu(ms: number | undefined, epoch = this.epoch, passes?: Float32Array) {
    if (epoch !== this.epoch) return
    if (ms === undefined || !Number.isFinite(ms) || ms <= 0) {
      this.live.gpu = null
      return
    }
    this.live.gpu = ms
    this.pendingGpu = ms
    if (passes) this.pendingPass.set(passes)
    this.gpuAverage = this.gpuReadings ? this.gpuAverage * 0.66 + ms * 0.34 : ms
    this.gpuReadings++
    this.gpuAge = 0
  }
  beginSample() {
    this.epoch++
    this.slowest = null
    this.live.gpu = null
    this.live.dropped = 0
    this.submissions = this.activeMs = this.over25Ms = this.over50Ms = this.worstMs = 0
    this.cursor = this.count = this.elapsed = this.frames = this.steps = 0
    this.pendingGpu = -1
    this.pendingPass.fill(-1)
    this.callbackCount = this.gpuReadings = this.gpuAverage = this.gpuAge = 0
  }
  scale = 1
  reset() {
    this.beginSample()
    this.slow = this.quick = 0
    Object.assign(this.live, blankTiming)
    this.scale = 1
  }
  append(delta: number, steps: number, sim: number, render: number, adaptive: boolean) {
    const { live: l } = this
    this.submissions++
    this.activeMs += delta
    if (delta > 25) this.over25Ms++
    if (delta > 50) this.over50Ms++
    this.worstMs = Math.max(this.worstMs, delta)
    l.interval = delta
    l.simulation = sim
    l.render = render
    // Keep the phases of one real submission together. Independent
    // per-stage maxima often belong to completely different frames.
    if (!this.slowest || render > this.slowest.drawMs) this.slowest = this.drawCost(render)
    const j = this.cursor * channels
    this.samples[j] = delta
    this.samples[j + 1] = sim
    this.samples[j + 2] = render
    this.samples[j + 3] = this.pendingGpu
    this.samples[j + 4] = this.prepare
    this.samples[j + 5] = this.encode
    this.samples[j + 6] = this.present ?? -1
    this.samples.set(this.pendingPass, j + 7)
    if (this.pendingGpu >= 0) this.pendingPass.fill(-1)
    this.pendingGpu = -1
    this.count = Math.min(this.count + 1, capacity)
    this.cursor = (this.cursor + 1) % capacity
    this.elapsed += delta
    this.gpuAge += delta
    this.frames++
    this.steps += steps
    if (this.elapsed >= 500) {
      l.hz = (this.frames * 1000) / this.elapsed
      l.ticks = (this.steps * 1000) / this.elapsed
      l.callbacks = (this.callbackCount * 1000) / this.elapsed
      this.callbackCount = 0
      // Render submission can look healthy while work queues on the
      // GPU. Reserve headroom for compositing, ignore stale queries and
      // use wider hysteresis on the way back up to avoid resizing churn.
      const gpu = this.gpuReadings >= 3 && this.gpuAge < 1200 ? this.gpuAverage : 0
      this.slow = l.hz < 54 || gpu > 14.45 ? this.slow + 1 : 0
      this.quick = l.hz > 58 && gpu < 10.6 ? this.quick + 1 : 0
      if (adaptive && (this.slow >= 3 || this.quick >= 14)) {
        this.scale = clamp(this.scale + (this.slow >= 3 ? -0.1 : 0.045), 0.52, 1)
        this.slow = this.quick = 0
        this.gpuReadings = 0
      }
      this.elapsed = this.frames = this.steps = 0
    }
    if (!adaptive) this.scale = 1
  }
  recent(count = 96, channel = 0) {
    const n = capacity,
      len = Math.min(count, this.count)
    return Array.from(
      { length: len },
      (_, i) => this.samples[((n + this.cursor - len + i) % n) * channels + channel],
    )
  }
  report() {
    const summary = (channel: number) => {
      const list = this.recent(this.count, channel)
        .filter((n) => n >= 0)
        .sort((a, b) => a - b)
      const p = (f: number) => list[Math.floor((list.length - 1) * f)] ?? null
      return { samples: list.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), worst: p(1) }
    }
    const gpuPassMs: Record<string, ReturnType<typeof summary>> = {}
    if (this.live.gpu !== null || this.recent(this.count, 3).some((ms) => ms > 0)) {
      for (let i = 0; i < stages.length; i++) {
        const pass = summary(i + 7)
        if (pass.samples) gpuPassMs[stages[i]] = pass
      }
    }
    return {
      samples: this.count,
      session: {
        submissions: this.submissions,
        activeMs: this.activeMs,
        averageHz: this.activeMs ? (1000 * this.submissions) / this.activeMs : 0,
        over25Ms: this.over25Ms,
        over50Ms: this.over50Ms,
        worstMs: this.worstMs,
      },
      slowestDraw: this.slowest && { ...this.slowest },
      latest: { ...this.live },
      submittedMs: summary(0),
      simulationMs: summary(1),
      renderCpuMs: summary(2),
      gpuMs: summary(3),
      gpuScope: 'render-pass-span' as const,
      gpuPassMs,
      prepareCpuMs: summary(4),
      encodeCpuMs: summary(5),
      presentCallMs: summary(6),
      displayPresentMs: null,
    }
  }
}
