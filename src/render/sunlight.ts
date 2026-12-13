import {
  HalfFloatType,
  RGFormat,
  RenderTarget,
  StorageBufferAttribute,
  StorageTexture,
  Vector2,
  type Node,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  dot,
  float,
  instanceIndex,
  int,
  ivec2,
  max,
  select,
  storage,
  texture,
  textureStore,
  uniform,
  vec2,
  vec4,
  wgslFn,
} from 'three/tsl'
import type { World } from '../core/world'

// The source is twice as long as it is wide. The extra 768 m look
// towards the sun, so a ridge casts a shadow before it enters the view.
// The surface, airborne cloth and mist all query the same column of air.
const W = 256,
  H = 2 * W,
  spacing = 3,
  snap = 8
const shelter = wgslFn<Node[]>(`
fn shelter(field:vec4f,point:vec3f,focus:vec2f,day:f32)->vec2f {
 let coverage=(1.-smoothstep(222.,349.,distance(point.xz,focus)));
 let penumbra=.96+.029*field.y;
 let blocked=smoothstep(.35,penumbra+.55,field.x-point.y);
 let shade=blocked*day*(1.-smoothstep(520.,748.,field.y));
 let ambient=field.w*(1.-smoothstep(2.,27.,point.y-field.z));
 return vec2f(shade,ambient)*coverage;
}`)

// This cache wraps at powers of two, including for negative world cells.
function address(u: Node<'int'>, v: Node<'int'>) {
  return v
    .bitAnd(int(H - 1))
    .mul(int(W))
    .add(u.bitAnd(int(W - 1)))
}

// A separate light-space height mask preserves holes. Scanning the
// upper surface as a solid mountain would put the entire opening in shade.
export class ArchShade {
  readonly target = new RenderTarget(640, 640, {
    type: HalfFloatType,
    format: RGFormat,
    depthBuffer: false,
  })
  readonly origin = uniform(new Vector2())
  readonly slant = uniform(new Vector2())
  constructor(world: World) {
    const { sun } = world
    this.slant.value.set(sun.x, sun.z).multiplyScalar(1 / Math.max(0.16, sun.y))
    this.target.texture.name = 'Eroded cap light mask'
  }
  uv(p: Node<'vec3'>) {
    return p.xz
      .sub(p.y.mul(this.slant))
      .sub(this.origin)
      .mul(1 / 640)
  }
  at(p: Node<'vec3'>, base: Node<'vec2'>, intensity: Node<'float'>) {
    const uv = this.uv(p)
    const mask = texture(this.target.texture, uv.add(0.5)).level(float(0)).rg
    return archShade(p, uv, mask, base, intensity) as Node<'vec2'>
  }
  dispose() {
    this.target.dispose()
  }
}
const archShade = wgslFn<Node[]>(`
fn castRock(p:vec3f,uv:vec2f,mask:vec2f,base:vec2f,day:f32)->vec2f {
 // Filtering absolute heights turns a 60 m cliff into a hard staircase.
 // Reconstruct height under the covered portion of the footprint first.
 let coverage=mask.y;
 let top=mask.x/max(.0001,coverage);
 let fade=1.-smoothstep(.355,.492,max(abs(uv.x),abs(uv.y)));
 let occlusion=day*coverage*fade*smoothstep(.82,3.8,top-p.y)*smoothstep(.0,1.3,top);
 return vec2f(max(base.x,occlusion),base.y);
}`)
export class Sunlight {
  readonly arches?: ArchShade
  private readonly ground = new StorageBufferAttribute(new Float32Array(W * H), 1)
  readonly field = new StorageTexture(W, W)
  readonly spacing = spacing
  readonly size = W
  get origin() {
    return this.base.value.clone()
  }
  private readonly base = uniform(new Vector2())
  private readonly shift = uniform(new Vector2())
  private readonly aim = uniform(new Vector2())
  private readonly right = uniform(new Vector2())
  private readonly focus = uniform(new Vector2())
  private readonly intensity
  private readonly daylight
  private readonly survey
  private readonly sweep
  private u = Infinity
  private v = Infinity
  constructor(world: World, bed: (xz: Node<'vec2'>) => Node<'float'>) {
    if (world.arches && world.sun.y > 0.02) this.arches = new ArchShade(world)
    const { sun } = world
    const horizontal = Math.hypot(sun.x, sun.z)
    this.aim.value.set(sun.x / horizontal, sun.z / horizontal)
    this.right.value.set(sun.z / horizontal, -sun.x / horizontal)
    this.daylight = Math.min(1, Math.max(0, sun.y * 7))
    this.intensity = uniform(this.daylight)
    const fall = uniform(spacing * Math.max(0.05, sun.y / horizontal))
    this.field.type = HalfFloatType
    this.field.generateMipmaps = false
    this.field.name = 'Height of the sunlit boundary'
    const out = storage(this.ground, 'float', W * H)
    const source = storage(this.ground, 'float', W * H).toReadOnly()
    // Only newly exposed rows and columns require terrain synthesis.
    this.survey = Fn(() => {
      const k = int(instanceIndex)
      const ij = ivec2(k.mod(int(W)), k.div(int(W)))
      const old = ij.add(ivec2(this.shift))
      If(
        old.x
          .lessThan(0)
          .or(old.x.greaterThanEqual(W))
          .or(old.y.lessThan(0))
          .or(old.y.greaterThanEqual(H)),
        () => {
          const cell = ij.add(ivec2(this.base))
          const p = this.aim
            .mul(float(cell.y))
            .add(this.right.mul(float(cell.x)))
            .mul(spacing)
          out.element(address(cell.x, cell.y)).assign(max(0, bed(p)))
        },
      )
    })()
      .computeKernel([64])
      .setName('Sample sunward relief')
    // Each thread walks one column away from the sun. At a given step
    // light reaches points above the tallest upstream silhouette reduced
    // by the drop of the sun ray. Track the blocker distance for soft edges.
    this.sweep = Fn(() => {
      const column = int(instanceIndex)
      const x = column.add(int(this.base.x))
      const horizon = float(-2048).toVar()
      const reach = float(0).toVar()
      Loop(H, ({ i }) => {
        const row = int(H - 1).sub(i)
        const z = row.add(int(this.base.y))
        const h = source.element(address(x, z)).toVar()
        If(row.lessThan(W), () => {
          const left = source.element(address(x.sub(6), z))
          const right = source.element(address(x.add(6), z))
          const cavity = left.add(right).mul(0.5).sub(h).mul(0.09).clamp(0, 1)
          textureStore(this.field, ivec2(column, row), vec4(horizon, reach, h, cavity))
        })
        reach.assign(select(horizon.greaterThan(h), reach.add(spacing), float(spacing)))
        horizon.assign(max(h, horizon).sub(fall))
      })
    })()
      .computeKernel([64])
      .setName('Sweep ridge silhouettes')
  }
  enable(enabled: boolean) {
    this.intensity.value = enabled ? this.daylight : 0
  }
  update(x: number, z: number) {
    this.focus.value.set(x, z)
  }
  flush(renderer: WebGPURenderer) {
    const pos = this.focus.value
    const u = Math.round(this.right.value.dot(pos) / (snap * spacing)) * snap - W / 2
    const v = Math.round(this.aim.value.dot(pos) / (snap * spacing)) * snap - W / 2
    if (u === this.u && v === this.v) return
    this.base.value.set(u, v)
    this.shift.value.set(
      Number.isFinite(this.u) ? u - this.u : W,
      Number.isFinite(this.v) ? v - this.v : H,
    )
    renderer.compute(this.survey, [(W * H) / 64, 1, 1])
    renderer.compute(this.sweep, [W / 64, 1, 1])
    this.u = u
    this.v = v
  }
  at(p: Node<'vec3'>) {
    const cell = vec2(dot(p.xz, this.right), dot(p.xz, this.aim)).div(spacing)
    const uv = cell.sub(this.base).add(0.5).div(W)
    const values = texture(this.field, uv).level(float(0))
    const light = shelter(values, p, this.focus, this.intensity) as Node<'vec2'>
    return this.arches?.at(p, light, this.intensity) ?? light
  }
  dispose() {
    this.arches?.dispose()
    this.survey.dispose()
    this.sweep.dispose()
    this.ground.dispose()
    this.field.dispose()
  }
}
