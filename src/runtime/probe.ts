import { fromByteArray } from 'base64-js'
import { soundtrack } from './soundtrack'
import { readReplay, type RecordedReport } from './replay'
import { encode } from 'fast-png'
import { DataUtils, RenderTarget, SRGBColorSpace, Vector3 } from 'three/webgpu'
import { surface, substance } from '../core/surface'
import { DT, speed, type Input } from '../core/sim'
import { synthesize } from '../core/atlas'
import { readJournal } from '../core/journal'
import { v3, type V3 } from '../core/math'
import { signature, type Signature, type DebugFlags } from '../core/config'
import type { Viewpoint } from '../render/camera'
import type { Game } from './game'

// Compare the half-float light plate with an independent walk along
// columns of the CPU world. Only a deliberate developer read touches it.
async function compareSunlight(game: Game) {
  const { world, terrain } = game.land
  const { field, spacing, origin, size } = terrain.atlas.sunlight
  const backend = game.renderer.backend as unknown as {
    copyTextureToBuffer(
      t: typeof field,
      x: number,
      y: number,
      width: number,
      height: number,
      layer: number,
    ): Promise<Uint16Array>
  }
  const data = await backend.copyTextureToBuffer(field, 0, 0, size, size, 0)
  if (!(data instanceof Uint16Array) || data.length !== size * size * 4)
    throw Error('Unexpected sunlight format')
  const { sun } = world
  const horiz = Math.hypot(sun.x, sun.z)
  const fall = spacing * Math.max(0.05, sun.y / horiz)
  // A 320 m ridge only has 25 cm precision in rgba16float. Track
  // deviations outside the nearest two representable heights independently
  // of absolute shading error, including GPU conversions that truncate.
  const unit = (v: number) => 2 ** (Math.max(-14, Math.floor(Math.log2(Math.abs(v)))) - 10)
  let residual = 0,
    max = 0,
    error = 0,
    count = 0,
    shadow = 0
  for (let i = 11; i < size - 7; i += 19) {
    let highest = -2048
    for (let j = 2 * size - 1; j >= 0; j--) {
      const u = ((origin.x + i) * spacing) / horiz,
        v = ((origin.y + j) * spacing) / horiz
      const h = world.height(sun.z * u + sun.x * v, -sun.x * u + sun.z * v)
      if (j < size && j % 7 === 0) {
        const off = (j * size + i) * 4
        const height = DataUtils.fromHalfFloat(data[off + 2])
        const limit = DataUtils.fromHalfFloat(data[off])
        const gap = Math.max(Math.abs(limit - highest), Math.abs(h - height))
        residual = Math.max(
          residual,
          Math.abs(limit - highest) - unit(highest),
          Math.abs(height - h) - unit(h),
        )
        max = Math.max(max, gap)
        error += gap
        if (limit > height + 1) shadow++
        count++
      }
      highest = Math.max(highest, h) - fall
    }
  }
  return { count, shadow, mean: error / count, max, residual }
}

export type Segment = { ticks: number; input?: Partial<Input> }
export function attachProbe(game: Game) {
  const state = () => ({
    tick: game.sim.tick,
    world: { ...game.land.world.spec },
    pose: { ...game.sim.p },
    input: { ...game.controls.input },
    distance: game.sim.distance,
    speed: speed(game.sim.p),
    options: { ...game.options },
    flags: { ...game.flags },
    feedback: game.feedback.report(),
    agl: game.sim.p.y - game.land.world.height(game.sim.p.x, game.sim.p.z, game.sim.p.y),
    impact:
      game.sim.impactSpeed > 0
        ? {
            tick: game.sim.impactTick,
            speed: game.sim.impactSpeed,
            position: { ...game.sim.impactPosition },
          }
        : null,
    recoveries: game.sim.recoveries,
    wind: { ...game.sim.wind },
    normal: { ...game.sim.n },
    surface: { ...game.sim.surface, material: substance(game.sim.surface) },
    forces: JSON.parse(JSON.stringify(game.sim.forces)),
    suspended: game.suspended,
    crossing: !!game.land.crossing,
    threshold: game.approach ?? null,
    view: { eye: game.land.camera.lens.position.toArray(), target: game.land.camera.target.toArray() },
  })
  const step = (ticks: number, inputs?: Partial<Input>) => {
    if (!Number.isInteger(ticks) || ticks < 0 || ticks > 216000) throw Error('Invalid tick count')
    game.play(false)
    game.recorder.clear()
    const s = game.sim
    const input = { drive: 0, steer: 0, tune: game.controls.input.tune, brake: false, ...inputs }
    game.controls.input.tune = input.tune
    for (let i = 0; i < ticks; i++) {
      s.step(input, game.options.sensitivity)
      if (s.tick % 2 === 0)
        game.land.camera.update(s.world, s.p, game.options, DT * 2, game.land.camera.lens.aspect)
    }
  }
  const present = () => {
    game.controls.changed()
    game.refresh()
    return state()
  }
  const api = {
    state,
    advance: (ticks: number, inputs?: Partial<Input>) => {
      step(ticks, inputs)
      return present()
    },
    submitted: () => game.submitted(),
    soundtrack: (route: Segment[], report?: RecordedReport) => soundtrack(game, route, report),
    options: (patch: Partial<Game['options']>) => {
      Object.assign(
        game.options,
        readJournal(JSON.stringify({ options: { ...game.options, ...patch } })).options,
      )
      if (!game.options.adaptive) game.metrics.scale = 1
      game.refresh()
      return { ...game.options }
    },
    // Play in real time through the ordinary display loop. Inputs expire
    // on simulation ticks, so the route is identical across refresh rates.
    rehearse: (route: Segment[], { pauseAtEnd = false } = {}) => {
      let tune = game.controls.input.tune
      let tick = game.sim.tick,
        index = 0
      const steps = route.map(({ ticks, input }) => {
        if (!Number.isInteger(ticks) || ticks < 1 || ticks > 216000) throw Error('Invalid segment')
        tick += ticks
        tune = input?.tune ?? tune
        return { until: tick, input: { drive: 0, steer: 0, brake: false, ...input, tune } }
      })
      const read = () => {
        if (index < steps.length && game.sim.tick >= steps[index].until) index++
        if (index === steps.length) {
          game.rehearsal = undefined
          return game.controls.read()
        }
        const { input } = steps[index]
        if (game.controls.input.tune !== input.tune) {
          game.controls.input.tune = input.tune
          game.controls.changed()
        }
        return input
      }
      // Interactive rehearsal returns to the player. A timing run must
      // pause inside the loop, before the next browser poll can arrive.
      game.rehearsal = { read, stopAt: pauseAtEnd ? tick : Infinity }
      game.play(true)
      return tick
    },
    flags: (flags: Partial<DebugFlags>) => {
      for (const key of Object.keys(game.flags) as (keyof DebugFlags)[]) {
        if (typeof flags[key] === 'boolean') game.flags[key] = flags[key]
      }
      game.refresh()
    },
    place: (at: V3 & { yaw: number }, velocity = v3()) => {
      game.play(false)
      game.recorder.clear()
      game.sim.place(at, velocity)
      game.land.camera.reset()
      game.refresh()
      return state()
    },
    pause: () => game.play(false),
    resume: () => game.play(true),
    reset: () => game.restart(),
    cross: async (code: number) => game.load(synthesize(code), undefined, true),
    discover: async (code: number) => game.load(synthesize(code)),
    load: async (value: Signature) => game.load(signature(value)),
    seed: async (seed: number) => game.load(signature({ ...game.land.world.spec, seed })),
    replay: (steps: Segment[]) => {
      game.play(false)
      game.restart()
      // Replaying a recording can involve thousands of changes in a single
      // JS turn. Advance the camera at 60 Hz and submit only the final view.
      for (const part of steps) step(part.ticks, part.input)
      return present()
    },
    replayReport: async (report: RecordedReport, count?: number) => {
      if (game.trial) throw Error('Finish the test before replaying')
      const run = readReplay(report, game.sim.p, count)
      game.play(false)
      if (JSON.stringify(run.world) !== JSON.stringify(game.land.world.spec)) await game.load(run.world)
      game.recorder.clear()
      const s = game.sim
      game.land.camera.reset()
      run.play(s, () => {
        if (s.tick % 2 === 0)
          game.land.camera.update(s.world, s.p, game.options, DT * 2, game.land.camera.lens.aspect)
      })
      game.controls.reset(s.p.tune)
      game.refresh()
      return state()
    },
    camera: (v: Viewpoint | null) => {
      game.land.camera.reset()
      game.land.camera.manual = v
      game.refresh()
    },
    project: (p: V3) => {
      const q = new Vector3().copy(p).project(game.land.camera.lens)
      return {
        x: 0.5 + q.x * 0.5,
        y: 0.5 - q.y * 0.5,
        visible: Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 && q.z >= 0 && q.z <= 1,
      }
    },
    inspect: (x: number, z: number, y = game.land.world.height(x, z) + 1) => {
      const w = game.land.world,
        n = w.normal(x, z, v3(), y)
      const a = w.arches?.column(x, z, y)
      const contact = w.surfaceAt(x, z, n, surface(), y)
      const gravity = v3(0, -w.spec.gravity, 0)
      const potential = w.spec.gravity * y + (w.recurrence?.potential(x, y, z, gravity) ?? 0)
      return {
        gravity,
        potential,
        bed: w.bed(x, z),
        height: w.height(x, z, y),
        rock: a ? { bottom: a.bottom, top: a.top } : null,
        normal: n,
        wind: w.windAt(x, y, z, v3()),
        sea: w.sea,
        optics: { ...w.optics },
        sun: { ...w.sun },
        depth: Math.max(0, w.sea - y),
        friction: contact.grip,
        surface: contact,
      }
    },
    atmosphere: (wind = true, clouds = true) => {
      if (game.land.air) game.land.air.root.visible = wind
      if (game.land.clouds) game.land.clouds.mesh.visible = clouds
      game.refresh()
    },
    compareTerrain: () => game.land.terrain.compare(game.renderer),
    compareSunlight: () => compareSunlight(game),
    // A deliberate readback, never part of a timed frame. Count pixels
    // on each receiver separately, including the traveler's shadow.
    impressions: async () => {
      const { plate } = game.land.impressions
      const texels = await game.renderer.readRenderTargetPixelsAsync(
        plate,
        0,
        0,
        plate.width,
        plate.height,
      )
      const result = { bed: 0, crown: 0, shadow: 0 }
      for (let i = 0; i < texels.length; i += 4) {
        if (texels[i]) result.bed++
        if (texels[i + 2]) result.shadow++
        if (texels[i + 3]) result.crown++
      }
      return result
    },
    shadows: (enabled = true) => {
      game.land.terrain.atlas.sunlight.enable(enabled)
      game.refresh()
    },
    metrics: () => game.metrics.report(),
    startMetrics: () => game.beginSample(),
    capture: async (readback = false) => {
      game.refresh()
      const el = game.context.canvas
      if (!readback && 'toDataURL' in el) return el.toDataURL('image/png')
      // Both backends can read back a one-off target, including Hermes
      // where there is no HTMLCanvasElement. The live surface remains intact.
      const r = game.renderer,
        { width, height } = game.metrics.live
      const target = new RenderTarget(width, height)
      target.texture.colorSpace = SRGBColorSpace
      const old = r.getRenderTarget()
      try {
        r.setRenderTarget(target)
        r.render(game.land.scene, game.land.camera.lens)
        r.setRenderTarget(old)
        const data = await r.readRenderTargetPixelsAsync(target, 0, 0, width, height)
        if (!(data instanceof Uint8Array) || data.length !== width * height * 4)
          throw Error('Unexpected framebuffer format')
        return 'data:image/png;base64,' + fromByteArray(encode({ width, height, channels: 4, data }))
      } finally {
        r.setRenderTarget(old)
        target.dispose()
      }
    },
  }
  const g = globalThis as typeof globalThis & { __unbounded?: typeof api }
  g.__unbounded = api
  return () => {
    if (g.__unbounded === api) delete g.__unbounded
  }
}
