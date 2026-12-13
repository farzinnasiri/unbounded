import {
  BoxGeometry,
  SphereGeometry,
  Group,
  Frustum,
  Matrix4,
  Sphere,
  Vector3,
  Mesh,
  MeshBasicNodeMaterial,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  DynamicDrawUsage,
  DoubleSide,
  OrthographicCamera,
  Scene,
  CustomBlending,
  MaxEquation,
  OneFactor,
  type PerspectiveCamera,
  type WebGPURenderer,
  type BufferGeometry,
} from 'three/webgpu'
import {
  attribute,
  positionGeometry,
  positionWorld,
  normalGeometry,
  cameraPosition,
  screenUV,
  texture,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import type { Formation, Recurrence } from '../core/recursion'
import { shader, noiseCode, type Pigments } from './materials'
import { spectrum } from './cosmos'
import type { ArchShade } from './sunlight'
import { Thresholds } from './thresholds'
import { Filings } from './filings'

const origin = attribute('nucleus', 'vec4'),
  facing = attribute('lattice', 'vec4')
const geometry = shader<'vec3'>(
  `
fn expandLeaf(v:vec3f,c:vec4f,axes:vec4f)->vec3f{
 return c.xyz+c.w*vec3f(v.x*axes.x-v.z*axes.y,v.y,v.z*axes.x+v.x*axes.y);
}`,
  positionGeometry,
  origin,
  facing,
)

const light =
  `
fn leafInk(local:vec3f,face:vec3f,point:vec3f,eye:vec3f,sun:vec3f,c:vec4f,axes:vec4f,weather:vec4f,haze:vec3f,sea:vec2f,shadow:vec2f,paper:vec4f,screen:vec2f,foot:vec4f)->vec3f{
 let d=normalize(point-eye);
 let dist=length(point-eye);
 let ball=step(.5,axes.w);
 let unit=normalize(mix(face,local,ball));
 let n=vec3f(unit.x*axes.x-unit.z*axes.y,unit.y,unit.z*axes.x+unit.x*axes.y);
 let view=clamp(dot(n,-d),0.,1.);
 let rim=pow(1.-view,3.);
 let tooth=rand2(screen*vec2f(1260.,2860.))-.5;
 let brush=paper.w-.5;
 let scrape=paper.y-.5;
 let washes=paper.x-.5;
 let direct=dot(n,sun);
 let cloud=mix(.92,1.,smoothstep(.21,.7,paper.x));
 let light=direct+.11*washes+.047*tooth+.12*brush;
 let halfTone=smoothstep(-.21,-.16,light);
 let glaze=smoothstep(.35,.39,light);
 let sky=smoothstep(.19,.62,n.y);
 let key=axes.z;
 let rangeM=haze.z;
 let rust=mix(vec3f(.683,.257,.445),vec3f(.76,.331,.143),axisTint());
 let lapis=mix(vec3f(.22,.139,.377),vec3f(.084,.326,.383),axisTint());
 let ink=fluxColor()*.74;
 let milk=mix(vec3f(.927,.764,.811),vec3f(1.,.839,.611),axisTint());
 let gilt=vec3f(1.,.736,.288);
 let deep=mix(ink,lapis,.29+.57*key);
 // A low second light, bounced off the mirror. It grazes the
 // undersides, separating the openings from the shaded faces.
 let bounce=clamp(.32-.41*direct-.49*n.y,.0,1.);
 let west=dot(n,normalize(vec3f(-sun.z,.21,sun.x)));
 let east=smoothstep(-.17,.23,west+.14*brush);
 let cool=mix(vec3f(.34,.322,.722),vec3f(.092,.618,.678),axisTint());
 let yellow=mix(milk,gilt,smoothstep(.47,.83,key));
 var color=deep;
 let aa=max(.0004,min(.31,length(fwidth(local))));
 let a=abs(local);
 let texel=1.-smoothstep(.009,.058,aa);
 if(ball>.5) {
   // Latitude washes turn with the axis of each family of satellites.
   let lat=dot(unit,normalize(vec3f(-.51+.55*key,.91,.34+.21*key)));
   let cloudEdge=lat+.061*sin(5.*local.x+1.4*local.z+8.*key)+.007*brush+.012*washes;
   let trail=fract(3.12*cloudEdge+.15);
   let sands=smoothstep(.47,.50,trail)*(1.-smoothstep(.75,.87,trail));
   let cap=smoothstep(.54,.56,abs(cloudEdge));
   let gold=planetBand(cloudEdge-.206,.009,.001+aa)+.37*planetBand(cloudEdge-.159,.003,.001+aa);
   let jade=mix(lapis,vec3f(.216,.715,.703),smoothstep(.1,.55,key));
   let hue=mix(jade,rust,smoothstep(.31,.43,key));
   let mantle=mix(hue,yellow,.13+.14*sands+.55*cap);
   color=mix(deep,mantle,.38*halfTone+.47*glaze+.13*light);
   color=mix(color,milk,.33*smoothstep(.65,.71,light)+.156*sky);
   let cloudBelt=smoothstep(-.026,.018,cloudEdge+.136)*(1.-smoothstep(.123,.19,cloudEdge+.17));
   let afterglow=mix(cool,mix(gilt,rust,.36),east);
   color=mix(color,afterglow,bounce*(.16+.2*sands+.23*cap+.24*cloudBelt));
   color+=gilt*gold*(.71+.27*halfTone)*texel+.32*sky*jade*rim;
   color+=mix(cool,milk,east)*(.16+.27*rim)*(.73+.49*sands);
   color+=vec3f(.14,.071,.04)*step(.76,key)*sky;
   color+=vec3f(1.,.76,.49)*pow(1.-view,7.)*(.44+.42*direct);
 }else{
   // Inset gilt on the two surviving scales of the cut. In the distance
   // the fine strokes drop away while the primary voids remain open.
   let af=abs(face);
   let plane=a*(1.-af);
   let u=max(plane.x,max(plane.y,plane.z));
   let v=plane.x+plane.y+plane.z-u;
   let flare=planetBand(u-.956,.016,.004+aa*.65);
   let frame=planetBand(u-.864,.004,.002+aa*.43);
   let iris=planetBand(u+v-.36,.012,.006+aa*.53);
   let band=step(.48,key)*planetBand(max(u,v*1.6)-.214,.04,.031+aa);
   let depth=smoothstep(.86,.99,u);
   let shell=mix(lapis,rust,.26+.49*key);
   let planeColor=mix(shell,milk,.14+.72*sky);
   color=mix(deep,planeColor,clamp(.19+.21*halfTone+.43*glaze+.14*light,.0,1.));
   color+=mix(vec3f(.118,.027,.039),vec3f(.47,.19,.075),key)*glaze;
   color*=1.-.23*depth;
   let filament=mix(cool,mix(gilt,milk,.36),east);
   let repeat=abs(fract(plane*1.5)-.5)*(1.-af);
   let small=max(repeat.x,max(repeat.y,repeat.z))*2.;
   let recess=1.-smoothstep(.24-aa,.38+aa,small);
   let border=planetBand(u-.323,.013,.003+aa*.65);
   let inlay=smoothstep(.15,.83,key+.074*brush);
   let center=1.-smoothstep(.28-aa,.36+aa,u);
   let foil=(frame*.72+flare*.62+iris*.45+band*.21)*(.49+.49*key);
   let glow=1.-smoothstep(.19,.97,u+.031*tooth+.08*brush);
   color=mix(color,filament,(.17+.24*east+.16*inlay)*bounce);
   color+=vec3f(.168,.063,.029)*glow*inlay;
   color=mix(color,deep,(.32*recess*texel+.39*center)*(1.-inlay));
   color+=gilt*(foil+.52*border*inlay+.29*recess*inlay)*(.21+.79*texel)+.1*rim;
 }
 let tall=smoothstep(.1,2.1,abs(foot.z-point.y));
 let nearSole=(1.-tall)*exp(-2.51*dot(point.xz-foot.xy,point.xz-foot.xy));
 color*=cloud*(1.-.27*shadow.x-.67*nearSole);
 color+=.091*scrape+.069*brush+.092*washes;
 let aerial=1.-exp(-dist*weather.z*.94);
 let fade=smoothstep(rangeM*.59,rangeM*.979,length(point.xz-eye.xz));
 let mist=twilight(d,sun);
 color=mix(color*(.27+.73*weather.y),mist,clamp(max(aerial*.94,fade),0.,1.));
 if(sea.x>.01 && eye.y<sea.x){
    color=liquidFilter(mix(color,fluxColor(),1.-exp(-dist*.021)));
 }
 return toLinear(color+.031*tooth);
}
` + noiseCode

// The draw list is bounded by the 11x11 field used by stone bridges.
// Only changes of visibility or angular-size class repack the GPU buffer.
class Leaves {
  readonly mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  private readonly center: InstancedBufferAttribute
  private readonly axes: InstancedBufferAttribute
  private readonly old = new Float64Array(121 * 3)
  private readonly ends = new Uint32Array(121)
  private count = 0
  private last = 0
  private active = 0
  private dirty = false
  constructor(model: BufferGeometry, material: MeshBasicNodeMaterial, capacity: number, parent: Group) {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', model.getAttribute('position'))
    g.setAttribute('normal', model.getAttribute('normal'))
    g.setIndex(model.index)
    this.center = new InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(
      DynamicDrawUsage,
    )
    this.axes = new InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(DynamicDrawUsage)
    g.setAttribute('nucleus', this.center)
    g.setAttribute('lattice', this.axes)
    this.mesh = new Mesh(g, material)
    this.mesh.frustumCulled = false
    parent.add(this.mesh)
  }
  begin() {
    this.count = 0
    this.active = 0
    this.dirty = false
  }
  add(a: Formation, lo = 0, hi = a.count) {
    const l = this.active++,
      o = l * 3
    const code = lo * 100 + hi
    if (
      !this.dirty &&
      l < this.last &&
      this.old[o] === a.i &&
      this.old[o + 1] === a.j &&
      this.old[o + 2] === code
    ) {
      this.count = this.ends[l]
      return
    }
    this.dirty = true
    this.old[o] = a.i
    this.old[o + 1] = a.j
    this.old[o + 2] = code
    let at = this.count
    if (a.orbs) {
      const b = a.bodies
      for (let k = lo * 4; k < hi * 4; k += 4) {
        this.center.setXYZW(at, b[k], b[k + 1], b[k + 2], b[k + 3])
        this.axes.setXYZW(at++, a.ax, a.az, (a.pigment + k * 0.173) % 1, 1)
      }
    } else {
      const d = a.spacing
      for (let k = 0; k < 81; k++) {
        if (!a.mask[k]) continue
        const u = ((k % 9) - 4) * d,
          v = (((k / 9) | 0) - 4) * d
        const x = a.xAt(u, v),
          z = a.zAt(u, v)
        for (let l = 0; l < 9; l++) {
          if ((a.mask[k] & (1 << l)) === 0) continue
          this.center.setXYZW(at, x, a.y + (l - 4) * d, z, d * 0.50001)
          this.axes.setXYZW(at++, a.ax, a.az, a.pigment * 0.74 + (0.26 * ((l + 0.21 * k) % 3)) / 3, 0)
        }
      }
    }
    this.count = this.ends[l] = at
  }
  finish() {
    this.last = this.active
    this.mesh.geometry.instanceCount = this.count
    if (!this.dirty || !this.count) return
    for (const attr of [this.center, this.axes]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, this.count * 4)
      attr.needsUpdate = true
    }
  }
  dispose() {
    this.mesh.geometry.dispose()
  }
}

// Project the actual occupied cells, including holes, into the existing
// sunlight map. Recompute only on the next 48 m step of the shadow plate.
class CutShadow {
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 3)
  private readonly m = new MeshBasicNodeMaterial({
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    transparent: true,
    blending: CustomBlending,
    blendEquation: MaxEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  })
  private readonly grid: Leaves
  private readonly orbs: Leaves
  private dirty = false
  private x = Infinity
  private z = Infinity
  constructor(
    private readonly field: Recurrence,
    private readonly light: ArchShade,
  ) {
    const g = new Group()
    this.m.vertexNode = vec4(light.uv(geometry).mul(vec2(2, -2)), 0.5, 1)
    this.m.colorNode = vec4(varying(geometry.y), 1, 0, 1)
    this.grid = new Leaves(new BoxGeometry(2, 2, 2), this.m, 81 * 400, g)
    this.orbs = new Leaves(new SphereGeometry(1, 12, 8), this.m, 81 * 64, g)
    this.scene.add(g)
  }
  align(view: PerspectiveCamera) {
    const s = this.light.slant.value
    const x = Math.round((view.position.x - view.position.y * s.x) / 48) * 48
    const z = Math.round((view.position.z - view.position.y * s.y) / 48) * 48
    if (x === this.x && z === this.z) return
    this.x = x
    this.z = z
    this.light.origin.value.set(x, z)
    const i = Math.floor(x / this.field.pitch),
      j = Math.floor(z / this.field.pitch)
    this.orbs.begin()
    this.grid.begin()
    for (let v = j - 4; v <= j + 4; v++)
      for (let u = i - 4; u <= i + 4; u++) {
        const a = this.field.get(u, v)
        if (!a.active) continue
        const extent = a.orbs ? a.reach : a.span
        if (
          Math.abs(a.x - x - a.y * s.x) > 330 + a.reach + extent * Math.abs(s.x) ||
          Math.abs(a.z - z - a.y * s.y) > 330 + a.reach + extent * Math.abs(s.y)
        )
          continue
        if (a.orbs) this.orbs.add(a)
        else this.grid.add(a)
      }
    this.orbs.finish()
    this.grid.finish()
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
    this.m.dispose()
    this.grid.dispose()
    this.orbs.dispose()
    this.scene.clear()
  }
}

export class Formations {
  readonly root = new Group()
  readonly shadow?: CutShadow
  private readonly cut: Leaves
  private readonly near: Leaves
  private readonly far: Leaves
  private readonly moons: Leaves
  private readonly m = new MeshBasicNodeMaterial()
  private readonly sea: number
  private readonly rings: Thresholds
  private readonly dust: Filings
  private readonly frustum = new Frustum()
  private readonly clip = new Matrix4()
  private readonly sphere = new Sphere(new Vector3())
  constructor(
    private readonly field: Recurrence,
    p: Pigments,
  ) {
    this.sea = p.world.sea
    this.rings = new Thresholds(p)
    this.dust = new Filings(p)
    this.root.add(this.rings.mesh, this.dust.mesh)
    this.m.positionNode = geometry
    const uv = positionWorld.xz.mul(vec2(0.074, 0.05)).add(positionWorld.y.mul(vec2(0.024, 0.116)))
    this.m.colorNode = shader<'vec3'>(
      light + spectrum(p.world.spec),
      varying(positionGeometry),
      varying(normalGeometry),
      positionWorld,
      cameraPosition,
      p.sun,
      origin,
      facing,
      p.climate,
      p.vapor,
      p.media,
      p.atlas.sunlight.at(positionWorld),
      texture(p.print, uv),
      screenUV,
      p.scout,
    )
    if (p.world.sea > 0) this.m.maskNode = positionWorld.y.greaterThanEqual(p.media.x.negate())
    this.cut = new Leaves(new BoxGeometry(2, 2, 2), this.m, 121 * 400, this.root)
    this.near = new Leaves(new SphereGeometry(1, 48, 32), this.m, 121, this.root)
    this.far = new Leaves(new SphereGeometry(1, 18, 12), this.m, 121 * 64, this.root)
    this.moons = new Leaves(new SphereGeometry(1, 10, 7), this.m, 121 * 64, this.root)
    if (p.atlas.sunlight.arches) this.shadow = new CutShadow(field, p.atlas.sunlight.arches)
  }
  update(view: PerspectiveCamera, distance: number, power = 0) {
    this.shadow?.align(view)
    const eye = view.position
    const pitch = this.field.pitch
    const x = Math.floor(eye.x / pitch),
      z = Math.floor(eye.z / pitch),
      shell = Math.min(5, Math.ceil(distance / pitch + 0.46))
    this.frustum.setFromProjectionMatrix(
      this.clip.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse),
      view.coordinateSystem,
    )
    this.rings.begin(power)
    this.dust.begin()
    this.near.begin()
    this.far.begin()
    this.cut.begin()
    this.moons.begin()
    for (let j = z - shell; j <= z + shell; j++)
      for (let i = x - shell; i <= x + shell; i++) {
        const a = this.field.get(i, j)
        if (!a.active) continue
        const d = Math.hypot(eye.x - a.x, eye.z - a.z)
        const reach = a.orbs ? a.reach : a.span * Math.sqrt(3)
        if (d - reach > distance) continue
        // The reflected camera can see objects above the real frustum.
        const bounds = this.sphere
        bounds.center.set(a.x, a.y, a.z)
        bounds.radius = reach
        if (!this.frustum.intersectsSphere(bounds)) {
          bounds.center.y = 2 * this.sea - a.y
          if (!this.frustum.intersectsSphere(bounds)) continue
        }
        if (d < 604 + reach) this.dust.add(a)
        if (a.threshold && d < 600) this.rings.add(a.threshold)
        if (!a.orbs) this.cut.add(a)
        else {
          const range = Math.hypot(d, a.y - eye.y)
          if (range < a.span * 8.6) {
            this.near.add(a, 0, 1)
            this.far.add(a, 1)
          } else {
            this.far.add(a, 0, 1)
            this.moons.add(a, 1)
          }
        }
      }
    this.rings.finish()
    this.dust.finish()
    this.near.finish()
    this.far.finish()
    this.cut.finish()
    this.moons.finish()
  }
  dispose() {
    this.shadow?.dispose()
    this.rings.dispose()
    this.dust.dispose()
    this.cut.dispose()
    this.near.dispose()
    this.far.dispose()
    this.moons.dispose()
    this.m.dispose()
  }
}
