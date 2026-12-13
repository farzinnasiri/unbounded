import {
  type RNCanvasContext,
  requestAnimationFrame as nextFrame,
  cancelAnimationFrame as cancelFrame,
  getGpuMemory,
} from 'react-native-webgpu'
import { Platform } from 'react-native'
import { WebGPURenderer, UnsignedByteType } from 'three/webgpu'
import { debugFlags, type Signature, preferences, type Options } from '../core/config'
import { Clock, DT, Simulation, interpolate, type Input } from '../core/sim'
import { Controls, mediumAt, type Medium } from '../core/controls'
import { RideRecorder } from '../core/recording'
import { restoreSpot, type Spot } from '../core/journal'
import { World } from '../core/world'
import { approaching, threaded, type Threshold } from '../core/threshold'
import { carry } from '../core/crossing'
import { Crossing } from '../render/crossing'
import { Landscape } from '../render/scene'
import { RenderTimer } from '../render/timer'
import { Feedback } from './feedback'
import { Metrics } from './metrics'
import { Trial } from './trial'

const now = () => performance.now()
const browser = Platform.OS === 'web'

export class Game {
  readonly controls = new Controls()
  readonly recorder = new RideRecorder()
  clock = new Clock()
  trial?: Trial
  rehearsal?: { stopAt: number; read: () => Input }
  metrics = new Metrics()
  readonly flags = { ...debugFlags }
  readonly options: Options = { ...preferences }
  readonly feedback = new Feedback(this.options)
  sim!: Simulation
  land!: Landscape
  renderer!: WebGPURenderer
  private device?: GPUDevice
  private width = 1
  private height = 1
  private dpi = 1
  private frame = 0
  private next = 0
  private last = 0
  private handle: number | null = null
  private lost = false
  private timing = false
  private gpuQueries?: RenderTimer
  private background = false
  private loading = false
  private paused = false
  private playing = true
  private disposed = false
  medium: Medium = 'foot'
  approach?: Threshold
  onApproach?: (near: boolean) => void
  onThread?: (code: number) => void
  private departure?: Threshold
  private reserve = 1
  onReserve?: (value: number) => void
  private vaultReady = false
  onMedium?: (medium: Medium, vault: boolean) => void
  private nativeBytes = 0
  private prevQuality = ''
  onError: (why: string) => void = () => {}
  onWorld: (spec: Signature) => void = () => {}
  constructor(readonly context: RNCanvasContext) {
    this.controls.look = (x, y, held) => this.land?.camera.look(x, y, held)
    this.controls.touch = (kind) => this.feedback.touch(kind, this.sim.tick, this.controls.input.tune)
  }
  async start(spec: Signature, spot?: Spot) {
    if (!navigator.gpu)
      throw Error(
        'Use a WebGPU browser on HTTPS or localhost, or install the Unbounded development build.',
      )
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw Error('WebGPU could not find a compatible graphics adapter.')
    const timestamps = typeof BigUint64Array !== 'undefined' && adapter.features.has('timestamp-query')
    const device = await adapter.requestDevice({
      requiredFeatures: timestamps ? ['timestamp-query'] : [],
    })
    if (this.disposed) {
      device.destroy()
      return
    }
    this.device = device
    const r = (this.renderer = new WebGPURenderer({
      device,
      canvas: this.context.canvas,
      context: this.context,
      antialias: false,
      alpha: false,
      outputBufferType: UnsignedByteType,
      trackTimestamp: false,
    }))
    r.info.autoReset = false
    r.onDeviceLost = (info) => {
      if (__DEV__) console.error('WebGPU device lost', info.reason, info.message)
      this.fail('The graphics device was interrupted. Reopen this world.')
    }
    r.onError = (error: unknown) => {
      const message = (error as { message?: string })?.message ?? String(error)
      this.fail(message)
    }
    this.feedback.prepare()
    await r.init()
    if (this.disposed) return
    if (timestamps) this.gpuQueries = RenderTimer.create(device, r.backend)
    await this.load(spec, spot)
  }
  async submitted() {
    await this.device?.queue.onSubmittedWorkDone()
  }
  async load(spec: Signature, spot?: Spot, crossing = false) {
    if (this.loading || this.disposed) return
    const world = new World(spec)
    const continuous = crossing && !this.suspended
    this.loading = true
    this.stop(continuous)
    let print: Crossing | undefined
    try {
      if (crossing && this.land) {
        const { width, height } = this.metrics.live
        // Leave the living figure out of the departing landscape. Render
        // it once over both horizons, even when crossing in a bank.
        const figure = this.land.traveler.mesh
        const visible = figure.visible
        figure.visible = false
        try {
          print = new Crossing(
            this.renderer,
            this.land.scene,
            this.land.camera.lens,
            width,
            height,
            this.options.reducedMotion,
            world.spec.seed,
          )
        } finally {
          figure.visible = visible
        }
      }
      // The old field and its render targets can still be in the GPU queue.
      // Drain on a world switch only, outside the display-paced frame loop.
      if (this.land) await this.submitted()
      if (this.disposed || this.lost) return
      const departing = this.sim
      this.land?.dispose()
      const tune = world.sea > 1 ? 0.5 : world.wing > 0.5 ? 0.79 : 0.38
      this.sim = new Simulation(world, world.launch(), tune)
      this.land = new Landscape(world, print)
      print = undefined
      if (spot) restoreSpot(this.sim, spot)
      else if (crossing && departing) carry(departing, this.sim)
      if (continuous) {
        if (!this.controls.visual.tuning) this.controls.input.tune = spot?.tune ?? tune
        this.controls.changed()
      } else this.controls.reset(spot?.tune ?? tune)
      this.clock.dropped = 0
      this.metrics.reset()
      this.recorder.clear()
      this.feedback.beginSample()
      this.prevQuality = ''
      this.prepare(this.sim.p, 0, 0)
      await this.land.warm(this.renderer)
      if (this.disposed) return
      this.draw(true)
      this.onWorld(world.spec)
    } finally {
      print?.dispose()
      this.loading = false
      this.schedule()
    }
  }
  private fail(reason: string) {
    if (this.lost || this.disposed) return
    this.lost = true
    this.stop()
    console.error(reason)
    this.onError(reason)
  }
  get suspended() {
    return this.lost || this.loading || this.disposed || this.background || this.paused || !this.playing
  }
  resize(width: number, height: number, dpi: number) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.dpi = dpi
    if (this.land && this.suspended && !this.loading) this.refresh()
  }
  private prepare(p: Simulation['p'], time: number, dt: number) {
    // Round to the resolution of the little gauge. No React renders
    // are needed when the rider is carrying a steady charge.
    const charge = Math.round(p.reserve * 64) / 64
    if (charge !== this.reserve) {
      this.reserve = charge
      this.onReserve?.(charge)
    }
    const medium = mediumAt(p, this.land.world.wing, this.medium)
    if (medium !== this.medium || this.vaultReady !== this.sim.vaultReady) {
      this.medium = medium
      this.vaultReady = this.sim.vaultReady
      this.onMedium?.(medium, this.vaultReady)
    }
    const field = this.land.world.arches
    const here = field && !this.trial && !this.land.crossing ? approaching(field, p) : undefined
    if (this.approach !== here) {
      this.approach = here
      this.onApproach?.(!!here)
      if (here && dt > 0) this.feedback.threshold(this.sim)
    }
    const o = this.options,
      info = this.metrics.live
    const cap = o.quality === 'ultra' ? 3 : o.quality === 'balanced' ? 2 : 1.45
    const maxPixels = o.quality === 'ultra' ? 3600000 : o.quality === 'balanced' ? 1750000 : 940000
    const scale =
      Math.min(cap, this.dpi, Math.sqrt(maxPixels / (this.width * this.height))) *
      o.resolution *
      this.metrics.scale
    const width = Math.max(2, Math.round(this.width * scale)),
      height = Math.max(2, Math.round(this.height * scale))
    if (width !== info.width || height !== info.height || o.quality !== this.prevQuality) {
      this.renderer.setSize(width, height, false)
      this.land.resize(width, height, o.quality)
      info.width = width
      info.height = height
      this.prevQuality = o.quality
    }
    this.land.prepare(p, this.sim, time, o, this.flags, this.width / this.height, dt)
  }
  private draw(force = false) {
    const m = this.metrics.live,
      r = this.renderer
    this.frame++
    const q = !force && this.frame % 15 === 0 && !this.timing ? this.gpuQueries : undefined
    const encoding = now()
    q?.begin()
    try {
      this.land.draw(r, this.options, this.frame, force, q)
    } finally {
      q?.end()
    }
    const encoded = now()
    this.metrics.encode = encoded - encoding
    const passes = this.land.passes
    this.metrics.tick = this.sim.tick
    this.metrics.newTiles = passes.tiles
    this.metrics.terrain = passes.terrainEnd - encoding
    this.metrics.offscreen = passes.offscreenEnd - passes.terrainEnd
    this.metrics.main = encoded - passes.offscreenEnd
    if (!browser) {
      this.context.present()
      // This call can block. It does not expose display scan-out.
      this.metrics.present = now() - encoded
    }
    m.calls = r.info.render.drawCalls
    m.triangles = r.info.render.triangles
    m.chunks = this.land.terrain.count
    if (q) {
      this.timing = true
      const metrics = this.metrics
      const epoch = metrics.epoch
      q.read()
        .then((value) => metrics.recordGpu(value, epoch, q.durations))
        .catch(() => metrics.recordGpu(undefined, epoch))
        .finally(() => {
          this.timing = false
        })
    }
    if (!browser && this.device && this.frame % 180 === 1) {
      const memory = getGpuMemory(this.device)
      if (memory) this.nativeBytes = memory.textures + memory.buffers
    }
    m.bytes = this.nativeBytes || r.info.memory.total
    m.dropped = this.clock.dropped
  }
  refresh() {
    if (!this.land || this.disposed || this.loading || this.lost || this.background) return
    this.prepare(this.sim.p, this.sim.tick * DT, this.paused ? -1 : 0)
    this.draw(true)
  }
  beginSample() {
    this.clock.dropped = 0
    this.recorder.clear()
    this.metrics.beginSample()
    this.feedback.beginSample()
  }
  beginTrial(finish: () => void) {
    if (this.trial || !this.paused || this.loading || this.lost) return
    this.stop()
    const { sim, clock, metrics, frame } = this
    this.trial = new Trial({ sim, clock, metrics, frame, playing: this.playing }, finish)
    this.playing = true
    this.land.finishCrossing()
    this.sim = sim.fromStart()
    this.feedback.beginTrial()
    this.metrics = new Metrics()
    this.clock = new Clock()
    this.frame = 0
    this.land.camera.reset()
    this.refresh()
  }
  returnFromTrial() {
    if (!this.trial) return
    this.stop()
    const { sim, clock, metrics, frame, playing } = this.trial.original
    this.playing = playing
    this.trial = undefined
    this.feedback.endTrial()
    this.sim = sim
    this.clock = clock
    this.metrics = metrics
    this.frame = frame
    this.prevQuality = ''
    this.land.camera.reset()
    this.refresh()
  }
  private fixed = () => {
    if (this.trial) {
      // A late display frame can straddle the last step. End at precisely
      // the same physics tick on every device.
      if (this.sim.tick >= this.trial.ticks) return
      this.sim.step(this.trial.input(this.sim.tick), this.options.sensitivity)
    } else {
      const route = __DEV__ ? this.rehearsal : undefined
      // The last callback can contain several steps, including steps past
      // a benchmark's endpoint. Do not feed live controls into that tail.
      if (route && this.sim.tick >= route.stopAt) return
      const input = route ? route.read() : this.controls.read()
      this.recorder.write(this.sim, input, this.options.sensitivity)
      this.sim.step(input, this.options.sensitivity)
      // Read both ends of every solver step, even in a late display
      // callback. The scene itself isn't replaced until after submission.
      const field = this.land.world.arches
      if (input.burst && field && !route && !this.land.crossing && !this.departure)
        this.departure = threaded(field, this.sim.previous, this.sim.p, input)
    }
    this.feedback.step(this.sim)
  }
  private loop = (stamp: number) => {
    this.handle = null
    if (this.suspended) return
    this.schedule()
    if (this.last) this.metrics.callback()
    if (this.next && stamp < this.next - 0.75) return
    const delta = this.last ? stamp - this.last : 0
    this.next = Math.max(this.next + 1000 / 60, stamp + 1000 / 60 - 4)
    this.last = stamp
    const start = now()
    try {
      const before = this.sim.tick
      this.clock.advance(delta * 0.001, this.fixed)
      const ticks = this.sim.tick - before
      const middle = now()
      const s = this.sim
      if (this.land.crossing && before === 0 && ticks > 0) this.feedback.cross(s)
      this.feedback.frame(s)
      const end = __DEV__ && this.rehearsal && s.tick >= this.rehearsal.stopAt
      const pose = end ? s.p : interpolate(s.previous, s.p, this.clock.alpha, s.frame)
      this.prepare(
        pose,
        (end ? s.tick : s.tick + this.clock.alpha - 1) * DT,
        Math.min(0.1, delta * 0.001),
      )
      this.metrics.prepare = now() - middle
      this.draw()
      if (delta > 0)
        this.metrics.append(delta, ticks, middle - start, now() - middle, this.options.adaptive)
      if (this.departure) {
        const { code } = this.departure
        this.departure = undefined
        this.onThread?.(code)
      }
      if (end) this.play(false)
      if (this.trial) {
        this.trial.record(delta, s.tick, this.metrics)
        if (s.tick === this.trial.ticks) {
          this.setMenu(true)
          this.trial.finish()
        }
      }
    } catch (error) {
      this.fail(String(error))
    }
  }
  private schedule() {
    if (!this.suspended && this.handle === null && this.land) {
      // The first input can arrive between restart and the first display callback.
      if (!this.last) this.feedback.continuePlay()
      this.handle = nextFrame(this.loop)
    }
  }
  private stop(keepInput = false) {
    if (this.handle !== null) cancelFrame(this.handle)
    this.handle = null
    this.last = 0
    this.next = 0
    this.clock.remainder = 0
    this.rehearsal = undefined
    if (!keepInput) this.controls.cancel()
    this.feedback.pause()
  }
  setBackground(value: boolean) {
    if (value && !this.background && this.trial && !this.paused) this.trial.interruptions++
    this.background = value
    if (value) this.stop()
    else this.schedule()
  }
  setMenu(value: boolean) {
    this.paused = value
    if (value) this.stop()
    else this.schedule()
  }
  play(value: boolean) {
    this.playing = value
    if (!value) this.stop()
    else this.schedule()
  }
  returnTo(spot: Spot) {
    this.land.finishCrossing()
    this.stop()
    this.recorder.clear()
    restoreSpot(this.sim, spot)
    this.controls.reset(this.sim.p.tune)
    this.land.camera.reset()
    this.refresh()
    this.schedule()
  }
  restart() {
    this.land.finishCrossing()
    this.recorder.clear()
    this.sim.restart()
    this.controls.reset(this.sim.p.tune)
    this.land.camera.reset()
    this.stop()
    this.refresh()
    this.schedule()
  }
  dispose() {
    this.disposed = true
    this.stop()
    this.land?.dispose()
    this.gpuQueries?.dispose()
    this.feedback.dispose()
    this.renderer?.dispose()
    this.context.unconfigure?.()
    this.device?.destroy()
  }
}
