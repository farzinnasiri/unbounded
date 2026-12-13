import {
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  MaxEquation,
  OneFactor,
  OrthographicCamera,
  Scene,
  type WebGPURenderer,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  Sphere,
  type PerspectiveCamera,
} from 'three/webgpu'
import type { ArchShade } from './sunlight'
import { attribute, positionGeometry, varying, vec2, vec4 } from 'three/tsl'
import { SECTIONS, type ArchField, type Arch } from '../core/arches'
import { Thresholds } from './thresholds'
import { TAU } from '../core/math'
import { type Pigments, shader } from './materials'

// An instance is the span between neighbouring rock sections. The two
// rings use the same local coordinates at every distance. Only the number
// of chords around a ring changes. Neither axis nor span is estimated.
const a = attribute('lintelA', 'vec4'),
  b = attribute('lintelB', 'vec4'),
  d = attribute('lintelAxis', 'vec3')
const position = shader<'vec3'>(
  `
fn stone(p:vec3f,a:vec4f,b:vec4f,d:vec3f)->vec3f {
 let column=mix(a,b,p.z);
 let q=p.xy*p.xy;
 let scale=mix(1.,inverseSqrt(sqrt(dot(q,q))),d.z);
 return column.xyz + column.w*scale*vec3f(d.x*p.x,p.y,d.y*p.x);
}`,
  positionGeometry,
  a,
  b,
  d,
)
const rockSection = shader<'vec4'>(
  `
fn stoneField(p:vec3f,a:vec4f,b:vec4f,d:vec3f,s:vec3f,t:vec3f)->vec4f {
 // Both spans meeting a station use the same local derivative. Keep
 // the silhouette on the actual rings without lighting every join.
 let slope=mix(s,t,p.z);
 let v=normalize(d.xy);
 let q=p.xy*p.xy;
 let rim=p.xy*mix(1.,inverseSqrt(sqrt(dot(q,q))),d.z);
 let norm=mix(rim,rim*rim*rim,d.z);
 let tangent=vec3f(v.y+v.x*slope.x,slope.y,-v.x+v.y*slope.x);
 let ring=vec3f(d.x*rim.x,rim.y,d.y*rim.x);
 let side=vec3f(-d.x*norm.y,norm.x,-d.y*norm.y);
 let n=normalize(cross(tangent+ring*slope.z,side));
 let h=mix(a.y+a.w*rim.y,b.y+b.w*rim.y,p.z);
 return vec4f(n.xz,h,n.y);
}`,
  positionGeometry,
  a,
  b,
  d,
  attribute('upstream', 'vec3'),
  attribute('downstream', 'vec3'),
)

class Rings {
  readonly g = new InstancedBufferGeometry()
  readonly shape: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  private readonly start: InstancedBufferAttribute
  private readonly end: InstancedBufferAttribute
  private readonly directions: InstancedBufferAttribute
  private readonly rise?: InstancedBufferAttribute
  private readonly fall?: InstancedBufferAttribute
  private readonly order = new Int32Array(2 * 121)
  private readonly axis = new Float64Array(4)
  private used = 0
  private changed = false
  private active = 0
  constructor(
    segments: number,
    limit: number,
    material: MeshBasicNodeMaterial,
    depth: MeshBasicNodeMaterial | null,
    group: Group,
  ) {
    const verts: number[] = [],
      indices: number[] = []
    for (let i = 0; i < segments; i++) {
      const angle = (TAU * i) / segments
      const x = Math.cos(angle),
        y = Math.sin(angle)
      verts.push(x, y, 0, x, y, 1)
      const j = 2 * i,
        k = 2 * ((i + 1) % segments)
      indices.push(j, j + 1, k, k, j + 1, k + 1)
    }
    const size = limit * SECTIONS
    this.g.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3))
    this.g.setIndex(indices)
    const buffer = (n: number) =>
      new InstancedBufferAttribute(new Float32Array(n * size), n).setUsage(DynamicDrawUsage)
    this.start = buffer(4)
    this.end = buffer(4)
    this.directions = buffer(3)
    this.g.setAttribute('lintelA', this.start)
    this.g.setAttribute('lintelB', this.end)
    this.g.setAttribute('lintelAxis', this.directions)
    this.g.instanceCount = 0
    this.shape = new Mesh(this.g, material)
    this.shape.frustumCulled = false
    group.add(this.shape)
    if (!depth) return
    this.rise = buffer(3)
    this.fall = buffer(3)
    this.g.setAttribute('upstream', this.rise)
    this.g.setAttribute('downstream', this.fall)
    const occluder = new Mesh(this.g, depth)
    occluder.layers.set(1)
    occluder.frustumCulled = false
    group.add(occluder)
  }
  begin() {
    this.changed = false
    this.used = 0
  }
  add(a: Arch) {
    const j = this.used++
    if (j < this.active && this.order[2 * j] === a.i && this.order[2 * j + 1] === a.j) return
    this.order[2 * j] = a.i
    this.order[2 * j + 1] = a.j
    this.changed = true
    const points = a.sections,
      v = this.axis
    for (let i = 0; i <= SECTIONS; i++) {
      const p = 3 * i
      const arc = i * a.spacing - a.span
      const depth = points[p]
      v[0] = a.x + arc * a.ax - depth * a.az
      v[1] = points[p + 1]
      v[2] = a.z + arc * a.az + depth * a.ax
      v[3] = points[p + 2]
      const k = j * SECTIONS + i
      if (i) {
        this.end.array.set(v, (k - 1) * 4)
        this.directions.setXYZ(k - 1, -a.az * a.ratio, a.ax * a.ratio, +a.table)
      }
      if (i < SECTIONS) this.start.array.set(v, k * 4)
      if (this.rise && this.fall) {
        const lo = Math.max(0, p - 3),
          hi = Math.min(SECTIONS * 3, p + 3)
        const scale = 3 / ((hi - lo) * a.spacing)
        const offset = (points[hi] - points[lo]) * scale
        const rise = (points[hi + 1] - points[lo + 1]) * scale
        const width = (points[hi + 2] - points[lo + 2]) * scale
        if (i) this.fall.setXYZ(k - 1, offset, rise, width)
        if (i < SECTIONS) this.rise.setXYZ(k, offset, rise, width)
      }
    }
  }
  finish() {
    this.g.instanceCount = this.used * SECTIONS
    this.active = this.used
    if (!this.changed || !this.used) return
    for (const attr of [this.start, this.end, this.directions, this.rise, this.fall]) {
      if (!attr) continue
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, this.g.instanceCount * attr.itemSize)
      attr.needsUpdate = true
    }
  }
  dispose() {
    this.g.dispose()
  }
}
class StoneShadow {
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 3)
  private readonly scene = new Scene()
  private readonly material = new MeshBasicNodeMaterial({
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
    forceSinglePass: true,
    transparent: true,
    blending: CustomBlending,
    blendEquation: MaxEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  })
  private readonly batch: Rings
  private dirty = false
  private x = Infinity
  private z = Infinity
  constructor(
    private readonly field: ArchField,
    private readonly light: ArchShade,
  ) {
    const outline = new Group()
    this.material.vertexNode = vec4(light.uv(position).mul(vec2(2, -2)), 0.5, 1)
    const height = varying(position.y)
    this.material.colorNode = vec4(height, height.greaterThan(0).select(1, 0), 0, 1)
    this.batch = new Rings(28, 81, this.material, null, outline)
    this.scene.add(outline)
  }
  align(view: PerspectiveCamera) {
    const slant = this.light.slant.value
    const px = view.position.x - view.position.y * slant.x
    const pz = view.position.z - view.position.y * slant.y
    const x = Math.round(px / 48) * 48,
      z = Math.round(pz / 48) * 48
    if (this.x === x && this.z === z) return
    this.x = x
    this.z = z
    this.light.origin.value.set(x, z)
    const pitch = this.field.pitch
    const u = Math.floor(x / pitch),
      v = Math.floor(z / pitch)
    this.batch.begin()
    for (let i = u - 4; i <= u + 4; i++)
      for (let j = v - 4; j <= v + 4; j++) {
        const a = this.field.get(i, j)
        if (!a.active) continue
        const dx = a.x - x,
          dz = a.z - z
        const margin = 332 + Math.hypot(a.reach, a.span)
        if (
          Math.min(dx, dx - slant.x * a.height) > margin ||
          Math.max(dx, dx - slant.x * a.height) < -margin ||
          Math.min(dz, dz - slant.y * a.height) > margin ||
          Math.max(dz, dz - slant.y * a.height) < -margin
        )
          continue
        this.batch.add(a)
      }
    this.batch.finish()
    this.dirty = true
  }
  async warm(renderer: WebGPURenderer) {
    renderer.setRenderTarget(this.light.target)
    try {
      await renderer.compileAsync(this.scene, this.camera)
    } finally {
      renderer.setRenderTarget(null)
    }
  }
  draw(renderer: WebGPURenderer) {
    if (!this.dirty) return
    renderer.setRenderTarget(this.light.target)
    try {
      renderer.render(this.scene, this.camera)
      this.dirty = false
    } finally {
      renderer.setRenderTarget(null)
    }
  }
  dispose() {
    this.batch.dispose()
    this.material.dispose()
    this.scene.clear()
  }
}
export class Arches {
  readonly shadow?: StoneShadow
  private readonly mirror: boolean
  readonly root = new Group()
  private readonly thresholds: Thresholds
  private readonly stone: MeshBasicNodeMaterial
  private readonly depth = new MeshBasicNodeMaterial({ colorWrite: false })
  private readonly near: Rings
  private readonly far: Rings
  private readonly frustum = new Frustum()
  private readonly clip = new Matrix4()
  private readonly bounds = new Sphere()
  constructor(
    private readonly field: ArchField,
    p: Pigments,
  ) {
    this.mirror = p.world.mirror
    this.thresholds = new Thresholds(p)
    this.root.add(this.thresholds.mesh)
    const light = p.atlas.sunlight.arches
    if (light) this.shadow = new StoneShadow(field, light)
    this.stone = p.ground(null, true, { position, field: rockSection })
    this.depth.positionNode = position
    this.near = new Rings(80, 16, this.stone, this.depth, this.root)
    this.far = new Rings(22, 121, this.stone, this.depth, this.root)
  }
  update(view: PerspectiveCamera, distance: number, power = 0) {
    this.shadow?.align(view)
    const eye = view.position
    const pitch = this.field.pitch
    const x = Math.floor(eye.x / pitch),
      z = Math.floor(eye.z / pitch)
    const shell = Math.min(5, Math.ceil(distance / pitch + 0.34))
    this.frustum.setFromProjectionMatrix(
      this.clip.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse),
      view.coordinateSystem,
    )
    this.thresholds.begin(power)
    this.near.begin()
    this.far.begin()
    for (let j = z - shell; j <= z + shell; j++) {
      for (let i = x - shell; i <= x + shell; i++) {
        const s = this.field.get(i, j)
        if (!s.active) continue
        const mid = this.mirror ? 0 : s.height * 0.5
        const reach = Math.hypot(s.span, s.reach, s.height - mid)
        const dist = Math.hypot(eye.x - s.x, eye.z - s.z) - reach
        if (
          dist > distance ||
          !this.frustum.intersectsSphere(this.bounds.set(this.bounds.center.set(s.x, mid, s.z), reach))
        )
          continue
        if (s.threshold && dist < 600) this.thresholds.add(s.threshold)
        if (Math.hypot(eye.x - s.x, eye.z - s.z) < pitch * 0.85) this.near.add(s)
        else this.far.add(s)
      }
    }
    this.thresholds.finish()
    this.near.finish()
    this.far.finish()
  }
  dispose() {
    this.shadow?.dispose()
    this.thresholds.dispose()
    this.near.dispose()
    this.far.dispose()
    this.stone.dispose()
    this.depth.dispose()
  }
}
