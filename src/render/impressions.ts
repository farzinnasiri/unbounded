import {
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MaxEquation,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  OrthographicCamera,
  RenderTarget,
  Scene,
  Vector4,
  type WebGPURenderer,
} from 'three/webgpu'
import { attribute, positionGeometry, uniform, varying, modelWorldMatrix, vec4 } from 'three/tsl'
import { MARKS, type Marks } from '../core/marks'
import { HZ } from '../core/time'
import { shader, type Pigments } from './materials'
import type { Traveler } from './traveler'

// Draw each scratch once onto a small overhead field sampled by printRock.
// It cannot float above the actual triangles, even over a sharp change in
// slope or tessellation. Max blending joins successive cuts without a bead.
const vertex = `
fn sweep(unit:vec3f,ab:vec4f,ink:vec4f,region:vec4f)->vec4f{
  let age=(region.w-ink.x)/${HZ}.;
  if(age>ink.w || age<-.017){return vec4f(2.,2.,.5,1.);}
  let radius=1.87*ink.y;
  let lower=min(ab.xy,ab.zw)-vec2f(radius);
  let upper=max(ab.xy,ab.zw)+vec2f(radius);
  let p=mix(lower,upper,unit.xy);
  return vec4f((p-region.xy)*region.z*vec2f(2.,-2.),.5,1.);
}`
const pigment = `
fn groove(unit:vec2f,ab:vec4f,ink:vec4f,region:vec4f)->vec4f{
  let age=max(0.,(region.w-ink.x)/${HZ}.);
  let radius=1.87*ink.y;
  let d=ab.zw-ab.xy;
  let p=mix(min(d,vec2f(0.))-radius,max(d,vec2f(0.))+radius,unit);
  let point=d*clamp(dot(p,d)/max(.000001,dot(d,d)),0.,1.);
  let r=length(p-point)/max(.001,ink.y);
  let fade=abs(ink.z)*(1.-smoothstep(.13,1.,age/max(.01,ink.w)));
  // Max-blend a distance ramp. Constructing the raised rim here would
  // leave a white dash at the end of every segment in a continuous cut.
  let profile=1.-smoothstep(.23,1.52,r);
  let fill=1.-smoothstep(1.13,1.71,r);
  // Bed and crown occupy R and A. They share the wider rim mask in
  // green. A rim without its own profile deposits no pigment.
  let stroke=profile*fade;
  return vec4f(select(stroke,0.,ink.z<0.),fill*fade,0.,select(0.,stroke,ink.z<0.));
}`
export class Impressions {
  readonly plate = new RenderTarget(768, 768, { depthBuffer: false })
  readonly region = uniform(new Vector4())
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 3)
  private readonly scene = new Scene()
  private readonly geometry = new InstancedBufferGeometry()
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
  private readonly segments = new InstancedBufferAttribute(new Float32Array(MARKS * 4), 4).setUsage(
    DynamicDrawUsage,
  )
  private readonly ink = new InstancedBufferAttribute(new Float32Array(MARKS * 4), 4).setUsage(
    DynamicDrawUsage,
  )
  private caster?: Mesh
  private readonly castMaterial = new MeshBasicNodeMaterial({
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
  private active?: Marks
  private revision = -1
  private visible = false
  private empty = false
  constructor() {
    const g = this.geometry,
      m = this.material
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3),
    )
    g.setIndex([0, 1, 2, 2, 1, 3])
    g.setAttribute('ends', this.segments)
    g.setAttribute('store', this.ink)
    const ab = attribute('ends', 'vec4'),
      ink = attribute('store', 'vec4')
    m.vertexNode = shader<'vec4'>(vertex, positionGeometry, ab, ink, this.region)
    m.colorNode = shader<'vec4'>(pigment, varying(positionGeometry.xy), ab, ink, this.region)
    const mesh = new Mesh(g, m)
    mesh.frustumCulled = false
    this.scene.add(mesh)
    this.camera.position.z = 1
  }
  // The footprint target has a spare blue channel. Project this frame's
  // real wrists, boots, hat and cloth along the sun into a small portion
  // of it. Reuse the live vertex and index buffers, including their depth
  // corrections. The terrain reads this plate along the same light ray.
  bind(traveler: Traveler, palette: Pigments) {
    const m = this.castMaterial
    const model = traveler.mesh
    m.vertexNode = shader<'vec4'>(
      `
fn caster(p:vec3f,rotation:mat4x4f,sun:vec3f)->vec4f{
  let local=(rotation*vec4f(p,0.)).xyz;
  let plane=local.xz-sun.xz/max(.33,sun.y)*(local.y+.012);
  return vec4f(plane*vec2f(2.,-2.)/36.,.5,1.);
}`,
      model.material.positionNode!,
      modelWorldMatrix,
      palette.sun,
    )
    m.colorNode = vec4(0, 0, 1, 0)
    this.caster = new Mesh(model.geometry, m)
    this.caster.frustumCulled = false
    this.scene.add(this.caster)
  }
  update(m: Marks, x: number, z: number, seconds: number, traveler: Traveler, clearance: number) {
    const t = seconds * HZ
    const prints = m.count > 0 && m.expires >= t
    if (this.caster) {
      this.caster.quaternion.copy(traveler.mesh.quaternion)
      this.caster.visible = traveler.world.sun.y > 0 && clearance < 38
    }
    this.visible = prints || !!this.caster?.visible
    if (!this.visible) {
      this.geometry.instanceCount = 0
      return
    }
    const scale = 1 / 36
    const px = this.plate.width * scale
    this.region.value.set(Math.round(x * px) / px, Math.round(z * px) / px, scale, t)
    if (prints && (this.active !== m || this.revision !== m.revision)) {
      this.active = m
      this.revision = m.revision
      this.segments.array.set(m.segments)
      this.ink.array.set(m.ink)
      this.ink.needsUpdate = this.segments.needsUpdate = true
    }
    this.geometry.instanceCount = prints ? m.count : 0
  }
  async warm(r: WebGPURenderer) {
    r.setRenderTarget(this.plate)
    try {
      await r.compileAsync(this.scene, this.camera)
    } finally {
      r.setRenderTarget(null)
    }
  }
  draw(r: WebGPURenderer) {
    if (!this.visible && this.empty) return
    const alpha = r.getClearAlpha()
    r.setRenderTarget(this.plate)
    r.setClearAlpha(0)
    try {
      r.render(this.scene, this.camera)
      this.empty = !this.visible
    } finally {
      r.setClearAlpha(alpha)
      r.setRenderTarget(null)
    }
  }
  dispose() {
    this.scene.clear()
    this.material.dispose()
    this.castMaterial.dispose()
    this.geometry.dispose()
    this.plate.dispose()
  }
}
