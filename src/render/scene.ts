import {
  LinearSRGBColorSpace,
  PerspectiveCamera,
  RenderTarget,
  Scene,
  Vector3,
  WebGPURenderer,
  UnsignedByteType,
} from 'three/webgpu'
import { DT, type Pose, type Simulation } from '../core/sim'
import { smooth } from '../core/math'
import type { World } from '../core/world'
import type { DebugFlags, Options } from '../core/config'
import { Terrain } from './terrain'
import { HeightAtlas } from './elevation'
import { Traveler } from './traveler'
import { Pigments } from './materials'
import { Impressions } from './impressions'
import { Ocean } from './ocean'
import { Arches } from './arches'
import { Formations } from './formations'
import { Littoral } from './littoral'
import { Weather } from './weather'
import { Air } from './air'
import { Clouds } from './clouds'
import { Passage } from './passage'
import { Inspector } from './inspector'
import type { Crossing } from './crossing'
import { ChaseCamera } from './camera'
import type { RenderTimer } from './timer'

const axis = new Vector3(0, 1, 0)
const forward = new Vector3()

export class Landscape {
  readonly scene = new Scene()
  readonly camera = new ChaseCamera()
  readonly terrain: Terrain
  readonly pigments: Pigments
  readonly traveler: Traveler
  readonly passage: Passage
  readonly impressions = new Impressions()
  readonly weather?: Weather
  readonly ocean?: Ocean
  readonly littoral: Littoral
  readonly arches?: Arches | Formations
  readonly air?: Air
  readonly clouds?: Clouds
  private overlay?: Inspector
  private debugging = false
  // Three shares a render context between equal attachment formats. Its
  // pipeline key also includes colour space. Match the linear scene target
  // or every mirror/main pair recompiles the sky, rock and traveler.
  private readonly reflection = new RenderTarget(1, 1, {
    type: UnsignedByteType,
    depthBuffer: true,
    colorSpace: LinearSRGBColorSpace,
  })
  private readonly virtual = new PerspectiveCamera()
  private mirrored = false
  readonly passes = { tiles: 0, terrainEnd: 0, offscreenEnd: 0 }
  constructor(
    readonly world: World,
    public crossing?: Crossing,
  ) {
    if (crossing) this.scene.add(crossing.mesh)
    const atlas = new HeightAtlas(world)
    const m = (this.pigments = new Pigments(world, this.reflection.texture, atlas, this.impressions))
    this.terrain = new Terrain(world, m.terrain, atlas)
    this.traveler = new Traveler(world, m)
    if (world.arches) {
      this.arches = world.recurrence ? new Formations(world.recurrence, m) : new Arches(world.arches, m)
      this.scene.add(this.arches.root)
    }
    this.littoral = new Littoral(world, m)
    this.impressions.bind(this.traveler, m, this.littoral)
    this.scene.add(this.littoral.mesh)
    this.passage = new Passage(world, m)
    if (world.sea > 0.01) {
      this.ocean = new Ocean(m, world.mirror ? this.reflection.texture : undefined)
      this.scene.add(this.ocean.mesh)
    }
    if (world.streams && !world.recurrence) {
      this.air = new Air(world, m)
      this.clouds = new Clouds(world, m)
      this.weather = new Weather(this.terrain, m.terrain)
      this.scene.add(this.air.root, this.clouds.mesh, this.weather.mesh)
    }
    this.scene.add(this.traveler.mesh, this.terrain.root, m.dome, this.passage.root)
  }
  resize(width: number, height: number, quality: Options['quality']) {
    const scale = quality === 'ultra' ? 0.53 : quality === 'balanced' ? 0.39 : 0.27
    if (this.weather) {
      // Keep the finest lines legible at 1× and 2× while limiting
      // overdraw on very dense displays.
      const pixels = width * height
      const wash = Math.min(
        0.95,
        Math.sqrt((quality === 'ultra' ? 850000 : quality === 'balanced' ? 540000 : 302000) / pixels),
      )
      this.weather.plate.setSize(
        Math.max(1, Math.round(width * wash)),
        Math.max(1, Math.round(height * wash)),
      )
    }
    if (this.world.mirror)
      this.reflection.setSize(
        Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)),
      )
  }
  finishCrossing() {
    this.crossing?.dispose()
    this.crossing = undefined
  }
  prepare(
    p: Pose,
    sim: Simulation,
    time: number,
    o: Options,
    flags: DebugFlags,
    aspect: number,
    dt: number,
  ) {
    if (this.crossing?.advance(time)) this.finishCrossing()
    const m = this.pigments
    const { wind, trace } = sim
    this.debugging = flags.collision || flags.normals || flags.motion || flags.wind
    if (this.debugging) {
      if (!this.overlay) {
        this.overlay = new Inspector()
        this.scene.add(this.overlay.mesh)
      }
      this.overlay.update(sim, p, flags)
    }
    if (this.overlay) this.overlay.mesh.visible = this.debugging
    this.camera.update(this.world, p, o, dt, aspect)
    const cam = this.camera.lens
    const focus = this.camera.manual ? cam.position : p
    // View distance is the ground setting. At altitude let one more
    // already budgeted LOD ring carry the view towards the horizon.
    const height = Math.max(0, focus.y - Math.max(205, this.world.sea + 100))
    const distance = Math.min(2840, o.distance + height * 1.72)
    this.ocean?.update(cam.position.x, cam.position.z, cam.far, trace.splash, time, o.reducedMotion)
    this.littoral.update(focus.x, focus.z, p, cam, o.quality, dt < 0)
    this.arches?.update(cam, distance, p.burst)
    this.air?.update(focus.x, focus.z, cam, dt < 0, time, Math.hypot(p.vx, p.vz))
    this.clouds?.update(focus.x, focus.z, o.quality)
    if (this.clouds)
      this.clouds.mesh.visible = this.world.sea <= 0.01 || cam.position.y > this.world.sea - 1.3
    this.terrain.update(focus.x, focus.z, distance)
    this.terrain.cull(cam)
    m.scout.value.set(p.x, p.z, p.y, p.planing)

    // Use a shallow ripple speed for the brine sheet. Launch intensity
    // follows the velocity normal to the surface, even on a vertical drop.
    const impact = sim.impactPosition,
      elapsed = time - sim.impactTick * DT
    const weight =
      elapsed < 0 || elapsed > 0.81 || impact.y > 0.045 || !this.world.mirror
        ? 0
        : smooth(1.7, 9.2, sim.impactSpeed) * (1 - smooth(0.08, 0.81, elapsed))
    const radius = weight ? 0.19 + Math.sqrt(this.world.spec.gravity * 0.47) * elapsed : 0
    m.impact.value.set(impact.x, impact.z, radius, weight)
    m.update(focus.x, focus.z, time, distance, flags, height)
    m.dome.scale.setScalar(cam.far * 0.89)
    m.dome.position.copy(cam.position)
    // On either side of the waterline the nearer strokes write depth,
    // the farther ones pick up the translucent surface. A world crossing
    // deliberately keeps the live traveler in front of the old plate.
    this.traveler.mesh.renderOrder = this.ocean && !this.crossing ? 1.8 : 4
    this.traveler.update(p, wind, sim.n, time, cam, o.traveler)
    this.impressions.update(trace.marks, p.x, p.z, time, this.traveler, p.clearance)
    this.passage.tracks.update(trace, time, this.traveler.tips, p, this.traveler.blade)
    this.passage.flecks.update(
      p,
      sim,
      time,
      o.reducedMotion || !!this.camera.manual,
      this.littoral.patches,
      this.traveler.blade,
      this.traveler.fingers,
    )
  }
  private mirror(enabled: boolean) {
    const c = this.camera.lens
    const m = this.pigments
    if (enabled) {
      const virtual = this.virtual
      virtual.copy(c)
      virtual.position.reflect(axis)
      virtual.position.y += 2 * this.world.sea
      c.getWorldDirection(forward)
      virtual.up.set(0, 1, 0).applyQuaternion(c.quaternion).reflect(axis).negate()
      virtual.lookAt(forward.reflect(axis).add(virtual.position))
      virtual.updateMatrixWorld()
    }
    if (this.ocean) {
      this.ocean.mesh.visible = !enabled
      // The reflection camera is below the water plane but its rays
      // travel through air. Exclude the water from this pass.
      m.media.value.x = enabled ? -this.world.sea : this.world.sea
    }
    if (this.crossing) this.crossing.mesh.visible = !enabled
    if (this.overlay) this.overlay.mesh.visible = !enabled && this.debugging
    this.passage.root.visible = !enabled
    this.littoral.mesh.visible = !enabled
    if (this.weather) this.weather.mesh.visible = !enabled
    this.terrain.setMaterial(enabled ? m.reflected : m.terrain)
    m.dome.position.copy(enabled ? this.virtual.position : c.position)
  }
  async warm(renderer: WebGPURenderer) {
    this.terrain.atlas.flush(renderer)
    await this.impressions.warm(renderer)
    await this.arches?.shadow?.warm(renderer)
    if (this.world.mirror) {
      this.mirror(true)
      renderer.setRenderTarget(this.reflection)
      try {
        await renderer.compileAsync(this.scene, this.virtual)
      } finally {
        renderer.setRenderTarget(null)
        this.mirror(false)
      }
    }
    if (this.weather) {
      this.weather.begin(renderer, this.camera.lens)
      try {
        await renderer.compileAsync(this.scene, this.camera.lens)
      } finally {
        this.weather.end(renderer, this.camera.lens)
      }
    }
    await renderer.compileAsync(this.scene, this.camera.lens)
  }
  draw(renderer: WebGPURenderer, o: Options, frame: number, force = false, timer?: RenderTimer) {
    renderer.info.reset()
    this.passes.tiles = this.terrain.atlas.flush(renderer)
    this.passes.terrainEnd = performance.now()
    timer?.stage('Shadows')
    this.arches?.shadow?.draw(renderer)
    timer?.stage('Tracks')
    this.impressions.draw(renderer)
    if (
      this.world.mirror &&
      this.camera.lens.position.y > this.world.sea &&
      (force || !this.mirrored || o.quality === 'ultra' || frame % 2 === 0)
    ) {
      this.mirror(true)
      renderer.setRenderTarget(this.reflection)
      try {
        timer?.stage('Mirror')
        renderer.render(this.scene, this.virtual)
        this.mirrored = true
      } finally {
        renderer.setRenderTarget(null)
        this.mirror(false)
      }
    }
    if (this.weather) {
      this.weather.begin(renderer, this.camera.lens)
      try {
        timer?.stage('Air')
        renderer.render(this.scene, this.camera.lens)
      } finally {
        this.weather.end(renderer, this.camera.lens)
      }
    }
    this.passes.offscreenEnd = performance.now()
    timer?.stage('Scene')
    renderer.render(this.scene, this.camera.lens)
  }
  dispose() {
    this.finishCrossing()
    this.scene.clear()
    this.terrain.dispose()
    this.traveler.dispose()
    this.passage.dispose()
    this.impressions.dispose()
    this.ocean?.dispose()
    this.littoral.dispose()
    this.arches?.dispose()
    this.air?.dispose()
    this.clouds?.dispose()
    this.weather?.dispose()
    this.overlay?.dispose()
    this.pigments.dispose()
    this.reflection.dispose()
  }
}
