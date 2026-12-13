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
import type { Littoral } from './littoral'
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
  private roots?: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  private shore?: Littoral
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
  bind(traveler: Traveler, palette: Pigments, shore: Littoral) {
    this.bindRoots(shore, palette)
    const m = this.castMaterial
    const model = traveler.mesh
    m.vertexNode = shader<'vec4'>(
      `
fn caster(p:vec3f,rotation:mat4x4f,sun:vec3f)->vec4f{
  let local=(rotation*vec4f(p,0.)).xyz;
  let plane=local.xz-sun.xz/max(.33,sun.y)*(local.y+.012);
  return vec4f(plane*vec2f(2.,-2.)/36.-vec2f(.5,0.),.5,1.);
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
  // The left half of B holds the traveler. The other half holds soft
  // ambient contacts for the visible shore. Both use the same max pass.
  // Borrow the exact roots from the instanced plant draw. No separate
  // CPU shadow list, texture or readback is needed.
  private bindRoots(shore: Littoral, palette: Pigments) {
    const g = new InstancedBufferGeometry()
    const source = shore.mesh.geometry
    g.setAttribute('position', this.geometry.getAttribute('position'))
    g.setIndex(this.geometry.index)
    g.setAttribute('anchor', source.getAttribute('anchor'))
    g.setAttribute('clump', source.getAttribute('clump'))
    const m = this.castMaterial.clone()
    const root = attribute('anchor', 'vec4'),
      local = attribute('clump', 'vec4')
    m.vertexNode = shader<'vec4'>(
      `
fn footing(unit:vec3f,root:vec4f,local:vec4f,region:vec4f)->vec4f{
  let origin=round(region.xy*6.)/6.;
  let base=root.xz-origin;
  let reach=length(base);
  if(reach>29.5 || root.w<.19){return vec4f(2.,2.,.5,1.);}
  let halfSpan=min(2.07,.24+root.w*select(.49,.69,local.z==5.));
  let corner=(unit.xy*2.-1.)*halfSpan;
  return vec4f((base+corner)*vec2f(2.,-2.)/128.+vec2f(.5,0.),.5,1.);
}`,
      positionGeometry,
      root,
      local,
      this.region,
    )
    m.colorNode = shader<'vec4'>(
      `
fn cover(uv:vec2f,root:vec4f,local:vec4f,region:vec4f,sun:vec3f)->vec4f{
  let q=uv*2.-1.;
  let tuft=local.z==0.;
  let tide=local.z==2. || local.z==3. || local.z==5.;
  let shape=q+sun.xz*select(.24,.17,tide);
  let dark=1.-smoothstep(.056,.57,length(q));
  let shade=1.-smoothstep(.06,.77,length(shape));
  let contact=dark*.57+shade*.48;
  let range=1.-smoothstep(19.2,29.3,distance(root.xz,region.xy));
  let weight=smoothstep(.19,.89,root.w)*range*select(.92,.66,tuft);
  return vec4f(0.,0.,weight*contact,0.);
}`,
      varying(positionGeometry.xy),
      root,
      local,
      this.region,
      palette.sun,
    )
    this.roots = new Mesh(g, m)
    this.roots.frustumCulled = false
    this.scene.add(this.roots)
    this.shore = shore
  }
  update(m: Marks, x: number, z: number, seconds: number, traveler: Traveler, clearance: number) {
    const t = seconds * HZ
    const prints = m.count > 0 && m.expires >= t
    if (this.caster) {
      this.caster.quaternion.copy(traveler.mesh.quaternion)
      this.caster.visible = traveler.world.sun.y > 0 && clearance < 38
    }
    if (this.roots && this.shore) {
      this.roots.geometry.instanceCount = this.shore.mesh.geometry.instanceCount
      this.roots.visible = this.roots.geometry.instanceCount > 0
    }
    this.visible = prints || !!this.caster?.visible || !!this.roots?.visible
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
    if (this.roots) {
      this.roots.geometry.dispose()
      this.roots.material.dispose()
    }
    this.geometry.dispose()
    this.plate.dispose()
  }
}
