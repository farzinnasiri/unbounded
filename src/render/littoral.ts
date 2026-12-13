import {
  Box3,
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  Frustum,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  Vector4,
  type PerspectiveCamera,
} from 'three/webgpu'
import { attribute, cameraPosition, positionGeometry, positionWorld, uniform, varying } from 'three/tsl'
import type { World } from '../core/world'
import { cell, clamp, smooth, v3, hash, unit, set } from '../core/math'
import { PITCH } from '../core/stance'
import { classify, surface } from '../core/surface'
import type { Pose } from '../core/sim'
import type { Quality } from '../core/config'
import { waterLight } from './waterLight'
import { noiseCode, shader, type Pigments } from './materials'

// An 11 by 11 moving window. Each entry owns a small, irregular patch of
// the shore. Generate a couple of incoming strips at a time; assemble only
// the ones visible to the lens into one opaque, double-sided instanced draw.
const patchMargin = 5,
  side = 12,
  half = 5,
  n = 2 * half + 1,
  rows = 7,
  seeds = rows * rows
const vicinity = Array.from({ length: n * n }, (_, k) => [(k % n) - half, Math.floor(k / n) - half]).sort(
  ([x, z], [a, b]) => x * x + z * z - a * a - b * b,
)
export class DriftPatch {
  readonly roots = new Float32Array(seeds * 4)
  readonly flow = new Float32Array(seeds * 4)
  readonly box = new Box3()
  readonly gust = v3()
  readonly source = v3()
  readonly aloft = v3()
  flight = 0
  shoal = 0
  readonly drift = v3()
  private readonly normal = v3()
  private readonly deposit = surface()
  x = Infinity
  z = Infinity
  last = -1
  count = 0
  settle(w: World, i: number, j: number) {
    this.x = i
    this.z = j
    this.count = 0
    this.last = -1
    const s = w.spec,
      midX = (i + 0.5) * side,
      midZ = (j + 0.5) * side
    const h = w.height(midX, midZ)
    const wind = w.windAt(midX, h + 1.4, midZ, this.gust)
    this.flight = 0
    if (wind.y > 3.3 && h >= w.sea && (w.grass > 0.06 || s.geothermal > 0.4)) {
      set(this.source, midX, h + 1.4, midZ)
      const t = clamp(21 / wind.y, 1.17, 3.8)
      w.windAt(midX + t * wind.x, this.source.y + t * wind.y, midZ + t * wind.z, this.aloft)
      this.flight = t
    }
    // Sample a streamline once as the patch comes into range. Roots can
    // be many metres below the jet, so take a second measurement here.
    this.shoal = 0
    const water = w.sea - h
    if (water > 5.7 && w.reef.tide > 0 && w.reef.channel(midX, midZ) > 0.28) {
      const frac = (cell(s.seed + 1187, i, j) & 255) / 255
      const depth = Math.min(water - 2.2, 3.8 + frac * Math.min(water * 0.67, 19.5))
      const here = w.windAt(midX, w.sea - depth, midZ, this.drift)
      const u = Math.hypot(here.x, here.z)
      if (u > 2.42) {
        set(this.source, midX, w.sea - depth, midZ)
        const t = Math.min(3.9, 17.4 / u)
        const x = midX + t * here.x,
          z = midZ + t * here.z
        const rise = clamp(here.y * t, -water * 0.28, depth - 2)
        const endY = this.source.y + rise
        w.windAt(x, endY, z, this.aloft)
        this.aloft.y = Math.max(this.aloft.y, ((w.height(x, z) + 1.4 - this.source.y) * 2) / t - here.y)
        this.aloft.y = Math.min(this.aloft.y, ((depth - 1.6) * 2) / t - here.y)
        this.shoal = t
      }
    }
    const heat = smooth(0.41, 0.89, s.geothermal)
    const dry = 1 - w.glacial
    const dense = smooth(0.43, 2.4, s.density)
    let low = Infinity,
      top = -Infinity
    for (let k = 0; k < seeds; k++) {
      const word = cell(s.seed + 179, i * rows + (k % rows), j * rows + Math.floor(k / rows))
      const x = Math.round(((i + ((k % rows) + (word & 1023) / 1024) / rows) * side) / PITCH) * PITCH
      const z =
        Math.round(((j + (Math.floor(k / rows) + ((word >>> 10) & 1023) / 1024) / rows) * side) / PITCH) *
        PITCH
      const a = ((word >>> 20) & 4095) / 4096,
        b = hash(word ^ 0x735ae1) / 4294967296
      const bed = w.bed(x, z),
        y = Math.max(0, bed),
        depth = w.sea - y
      // Unbroken films of salt are left open. In a flooded canyon,
      // light and wave exposure confine the tall growth to the shelves.
      if (depth < 0.12 && bed < 0.06 && w.grass < 0.09) continue
      const offshore = depth > 0.73
      const axis = w.air
      const along = x * axis.x + z * axis.z,
        across = z * axis.x - x * axis.z
      const belt =
        0.5 +
        0.24 * Math.cos(across * 0.49 + 0.21 * Math.sin(0.28 * along) + w.waves[2]) +
        0.24 * Math.sin(along * 0.13 - across * 0.27 + 0.15 * y + w.waves[6]) +
        0.09 * Math.sin(x * 1.1 - 0.97 * z)
      if (belt + 0.37 * a < (offshore ? 0.48 : 0.572 - 0.23 * w.grass)) continue
      // The root is a near-grid vertex. Use its two forward
      // neighbours for the planting gradient, not another full probe.
      const slope = unit(set(this.normal, y - w.height(x + PITCH, z), PITCH, y - w.height(x, z + PITCH)))
      if (slope.y < (offshore ? 0.37 : 0.76) || (slope.y < 0.945 && bed > 0 && !offshore && a < 0.54))
        continue
      const contact = classify(s, bed, slope, w.sun, w.air, this.deposit, w.pack, w.sea, x, z)
      const exposure = clamp(0.47 - 0.47 * (slope.x * axis.x + slope.z * axis.z))
      let size = 0,
        style = 0
      if (offshore) {
        // A current sweeps the fine growth out of its centre. Tall
        // forest survives on the sheltered side. A sunny, turbulent
        // margin nourishes colonies of fluted mineral cups.
        const shelf = smooth(0.67, 6, depth) * (1 - smooth(34, 79, depth))
        const riparian = 0.26 + 0.74 * smooth(0.28, 0.92, belt)
        const channel = w.reef.channel(x, z)
        const jet = smooth(0.46, 0.96, channel)
        const floor = smooth(0.46, 0.93, slope.y)
        const arch = Math.sin(0.131 * x - 0.078 * z + w.waves[6]) + Math.sin(0.074 * z + 0.057 * x)
        const sun = smooth(4, 17, depth) * smooth(38, 13, depth)
        const food = clamp(0.15 + w.reef.growth + 0.49 * heat) * (0.49 + 0.51 * sun)
        const orchard = smooth(-0.54, 0.73, arch + 0.49 * b + 0.74 * channel)
        const coral = food * (0.14 + 0.83 * orchard) * (0.52 + 0.54 * exposure)
        if (b < jet * 0.886 || depth > 62 + 14 * b) continue
        if (coral + 0.56 * a > 0.826) {
          size = (0.75 + b * b * 2.24 + 0.27 * a) * shelf * (0.54 + 0.46 * orchard)
          style = 5
        } else if (floor + 0.59 * b - 0.67 * jet - 0.24 * arch > 1.24) {
          size = (1.21 + 5.94 * b * b) * shelf * riparian
          style = 2
        } else {
          if (a + orchard < 0.81) continue
          size = (0.93 + 2.71 * a) * shelf * riparian
          style = 3
        }
        size = Math.min(size, depth * 0.72)
      } else if (heat > 0.38 && bed < 9.5 + 22 * heat) {
        if (belt + 0.24 * a < 0.795 || contact.melt > 0.27) continue
        size = (0.19 + 0.78 * b * b) * (0.38 + 0.76 * exposure)
        style = 4
      } else {
        const frost = clamp(w.glacial * 0.8 + contact.ice + contact.powder)
        const mineral = smooth(0.07, 0.37, bed) * (1 - smooth(2, 13, bed)) * s.salinity
        if (frost > 0.49 || mineral > 0.43) {
          if (belt + 0.39 * a < 1.012 - 0.21 * mineral) continue
          size = (0.13 + 0.41 * b * b) * (0.42 + 0.74 * mineral + 0.32 * contact.powder)
          style = 1
        } else {
          const growth =
            (0.35 + 0.65 * dry) * (0.48 + 0.52 * dense) * smooth(-2, 9, contact.temperature) * (1 - heat)
          if (growth < 0.08 || contact.brine > 0.3) continue
          const root = bed >= 0.06 ? 1 : w.grass
          size =
            (0.42 + 0.93 * b * b) *
            (0.45 + 0.93 * clamp(belt)) *
            (0.4 + 0.84 * exposure) *
            growth *
            root *
            (1 + w.grass * (0.201 + 0.37 * b))
        }
      }
      if (size < 0.072) continue
      const o = this.count++ * 4
      this.roots[o] = x
      this.roots[o + 1] = y
      this.roots[o + 2] = z
      this.roots[o + 3] = size
      this.flow[o] = wind.x
      this.flow[o + 1] = wind.z
      this.flow[o + 2] = style
      this.flow[o + 3] = a
      low = Math.min(low, y)
      top = Math.max(top, y + size)
    }
    this.box.min.set(i * side - patchMargin, low - 1, j * side - patchMargin)
    this.box.max.set((i + 1) * side + patchMargin, top + 1, (j + 1) * side + patchMargin)
  }
}
const growth = `
fn grow(p:vec3f,root:vec4f,local:vec4f,eye:vec3f,scout:vec4f,climate:vec4f,pressure:vec4f)->vec3f{
 let t=p.y;
 let k=local.z;
 let h=local.w;
 let blade=p.z;
 let salt=select(0.,1.,k==1.||k==4.);
 let kelp=select(0.,1.,k==2.);
 let fan=select(0.,1.,k==3.);
 let sea=kelp+fan;
 let variety=fract(h*37.19+blade*.1627);
 let reed=select(0.,1.,k==0.);
 let tuft=reed*smoothstep(.64,.81,variety);
 let a=h*17.+blade*2.3999;
 let skew=vec2f(cos(a),sin(a));
 let u=length(local.xy);
 let wind=local.xy/max(.01,u);
 let forward=normalize(eye-root.xyz+vec3f(0.,.04,0.));
 let width=vec2f(-forward.z,forward.x)/max(.18,length(forward.xz));
 let d=distance(root.xyz,eye);
 let high=pressure.w;
 let fade=(1.-smoothstep(.66*high,high,d))*smoothstep(.31,2.3,d);
 let stroke=climate.w*(.94+.079*u)+.27*dot(root.xz,wind)+.21*blade;
 let bend=.65*sin(stroke)+.29*sin(2.4*stroke+h*6.2)+.16*sin(stroke*.68-t*3.);
 let sway=wind*(.26+.49*clamp(u*.069,0.,1.)+.25*bend);
 let lean=skew*(.14+.27*variety+.21*fan+.16*reed)+sway*(1.+.21*reed-.94*salt);
 let lift=t*(.66+.46*variety+.092*tuft+reed*.17*sin(37.*variety+2.*h));
 let height=lift*(1.-.31*dot(lean,lean)*.5);
 let current=kelp*vec2f(sin(.69*stroke-t*5.3),cos(.51*stroke-t*5.3))*.147;
 let side=skew*(.12*blade/5.+.028+.14*reed)*(.19+.55*(1.-sea));
 let offset=side+lean*t*(.18+.79*t)+current*t+width*sea*.078*sin(9.*t+stroke)*t;
 let whip=skew*(.225+.173*variety)*sin(t*3.14)+wind*t*t*(.067+.23*t+.099*sin(stroke+4.4*t));
 let radial=root.xz-scout.xy;
 let behind=clamp(-dot(radial,pressure.xy),0.,pressure.z);
 let loaded=radial+pressure.xy*behind;
 let near=length(loaded);
 let touch=(1.-smoothstep(.13,1.42+.19*root.w,near))*
             (1.-smoothstep(.6,1.6,max(root.y-scout.z-.7,scout.z-root.y-root.w)))*
             (1.-.53*behind/max(.01,pressure.z));
 let push=loaded/max(.16,near)+pressure.xy*.34;
 let bow=touch*t*(1.-.68*salt);
 // A flexible stem and a loose crust have different responses to a boot.
 let pressed=offset+push*bow*.54+reed*whip;
 let y=height*(1.-touch*(.73+.26*salt));
 let pennant=1.-smoothstep(.0,.27,abs(t-.8));
 let brush=.54+.32*sin(4.1*t)-.24*t;
 let sheaf=mix(brush,.122+.855*pennant,tuft);
 let shape=mix(mix(.76+.31*sin(3.14*t)-.63*t,sheaf,reed),1.-.3*t,salt);
 let tip=mix(.032,.105,salt)+.156*fan+reed*(.037+.019*tuft);
 let frond=.42+.41*sin(3.14*t)+.18*variety+.09*sin(28.*t+stroke+blade);
 let lace=.78*sin(2.79*t)+.12*sin(12.*t+.37*blade);
 let size=tip*(.58+.67*variety)*mix(shape,mix(frond,lace,fan),sea)*(1.-smoothstep(.78,1.,t));
 let seam=width*p.x*size;
 // A coral head is five scalloped fans anchored at a common root.
 // Their apparent width comes from their facing in the water, not
 // from the lens. Exposed tips bow a little in the direction of flow.
 if(k==5.){
   let flare=smoothstep(.04,.77,t);
   let rim=t*t*t;
   let tilt=sin(9.16*blade+6.283*variety+p.x*2.47);
   let rimWidth=(.027+.196*flare)*(.67+.55*variety)*(.79+.21*sin(4.1*t));
   let fanAcross=vec2f(-skew.y,skew.x);
   let reach=(skew*(.061*t+.23*flare+.054*rim)+fanAcross*(.027*t*bend+p.x*rimWidth)+.116*sway*t*t+.117*push*bow);
   let rise=t*(.39+.42*variety)+.11*rim*tilt+.131*t*p.x*(variety-.5)-.111*bow;
   return root.xyz+root.w*fade*vec3f(reach.x,rise,reach.y)-vec3f(0.,.019+.087*(1.-t)+.05*smoothstep(12.,44.,d),0.);
 }
 let point=root.xyz+vec3f(pressed.x+seam.x,y,pressed.y+seam.y)*root.w*fade;
 return point-vec3f(0.,.026+.117*root.w*(1.-t)+.083*smoothstep(12.,44.,d),0.);
}`
const dye =
  `
fn glaze(leaf:vec3f,root:vec4f,local:vec4f,p:vec3f,eye:vec3f,solar:f32,climate:vec4f,medium:vec2f,optic:vec4f)->vec3f{
 let t=leaf.y;
 let k=local.z;
 let seed=local.w;
 let detail=fract(seed*37.19+leaf.z*.1627);
 let facet=.5+.5*leaf.x;
 let lit=clamp(.68*t+.12*facet+.29*detail,0.,1.);
 var dark=vec3f(.191,.289,.239);
 var middle=mix(vec3f(.304,.624,.472),vec3f(.951,.641,.212),.83*smoothstep(.22,.91,seed));
 var light=vec3f(1.,.959,.676);
 if(k==1.){
    dark=vec3f(.043,.451,.668);
    middle=vec3f(.58,.942,.993);
    light=vec3f(1.,1.,.992);
 }else if(k==2.){
    dark=vec3f(.011,.119,.265);
    middle=mix(vec3f(.144,.916,.669),vec3f(.012,.354,.539),seed);
    light=vec3f(.971,.981,.487);
 }else if(k==3.){
    // A fan of branching veins. Forks follow the deformed local
    // coordinates, so the entire silhouette moves with the current.
    let axis=abs(leaf.x+.086*sin(9.*t+seed));
    let line=t*6.28-1.11*axis+detail;
    let branch=abs(fract(line)-.5);
    let tooth=abs(fract(axis*5.97+.39*branch+seed)-.5);
    if(axis>.146-.083*t && branch>.146 && (tooth>.138||branch>.337)) { discard; }
    dark=vec3f(.498,.044,.26);
    middle=mix(vec3f(.872,.216,.233),vec3f(.967,.424,.205),detail);
    light=vec3f(1.,.723,.527);
 }else if(k==5.){
    // Scallops, radial ridges and a pale living rim, all bound to the
    // individual fans. Keep a strong, unbroken base on the stalk.
    let x=leaf.x;
    let edge=abs(x);
    let wave=.080*cos(7.5*x+detail*2.7)+.042*sin(16.1*x-5.*detail);
    let top=.853-.164*edge*edge+wave;
    if(t>top){discard;}
    let amber=smoothstep(.41,.89,seed+.18*(detail-.5));
    let petal=mix(vec3f(.871,.089,.294),vec3f(1.09,.503,.046),amber);
    let ridge=abs(sin(9.21*x+2.52*t+detail));
    let relief=step(.49,ridge)*.173+.064*cos(x*33.1+2.*t);
    let base=mix(vec3f(.286,.024,.193),petal,.15+.85*smoothstep(.09,.47,t));
    let print=base*(.71+.12*facet+relief+.24*detail)+vec3f(.19,.132,.093)*smoothstep(.57,.84,t);
    let rim=vec3f(1.06,.921,.723);
    let tooth=1.-smoothstep(.016,.052,top-t);
    let vein=smoothstep(.983,1.,ridge)*.23*(1.-smoothstep(.0,.54,top-t));
    dark=mix(print,rim,clamp(tooth+vein+.12*step(.91,edge),0.,1.));
    middle=dark;
    light=dark;
 }else if(k==4.){
    dark=vec3f(.071,.077,.155);
    middle=vec3f(.249,.149,.206);
    light=vec3f(1.,.318,.086);
 }
 var c=mix(dark,middle,smoothstep(.03,.61,lit));
 c=mix(c,light,smoothstep(.6,1.,lit)*(.58+.35*facet));
 c+=.07*(facet-.5);
 if(k==0.){
    let tuft=smoothstep(.64,.81,detail);
    let hair=abs(leaf.x);
    // Stagger the ears of the windward grass. A split in the brush
    // opens between grains while its vane bends with the stalk.
    let barb=.5+.5*cos(t*119.-hair*6.+14.*seed);
    let grain=smoothstep(.28,.65,barb);
    let awn=tuft*smoothstep(.5,.71,t);
    let glint=smoothstep(.77,.94,hair)+.69*(1.-smoothstep(.0,.21,hair));
    let straw=mix(vec3f(.963,.606,.14),vec3f(1.,.865,.382),facet);
    let green=mix(vec3f(.123,.371,.224),vec3f(.647,.776,.251),facet);
    let leafTint=mix(green,straw,smoothstep(.27,.58,.71*seed+.4*t));
    let split=step(.16,leaf.x+.2*t);
    let vein=mix(.62+.17*detail,.97+.12*t,split);
    c=mix(vec3f(.201,.37,.183),leafTint*vein,smoothstep(.07,.43,t));
    let sunlit=mix(vec3f(.988,.842,.55),vec3f(1.05,1.,.957),.37+.39*grain+.16*facet);
    c=mix(c,sunlit,awn);
    c+=vec3f(.132,.125,.061)*glint*smoothstep(.04,.77,t);
    c-=vec3f(.14,.122,.068)*awn*hair*(1.-grain);
    c=mix(c,vec3f(.485,.531,.159),1.-smoothstep(.072,.38,t));
    if(awn>.36 && hair>.51+.23*grain+.19*seed){discard;}
 }
 if(k==2.){
    let axis=abs(leaf.x+.065*sin(17.*t+detail));
    let vein=(1.-smoothstep(.0,.15,axis))+.61*smoothstep(.7,.98,axis);
    let fibre=.67+.32*cos(23.*axis+3.1*t);
    c+=vec3f(.25,.316,.156)*(.71*vein+.146*fibre)*smoothstep(.06,.68,t);
 }
 if(k==3.){c+=vec3f(.19,.084,.013)*(1.-abs(leaf.x));}
 if(k==5.){c*=1.13+.14*leaf.x-.08*detail;}
 c*=mix(vec3f(1.),vec3f(.49,.67,.85),solar*.8);
 let d=distance(p,eye);
 c=mix(c,vec3f(.65,.847,.855),.23*smoothstep(14.,55.,d));
 let depth=max(0.,medium.x-p.y);
 let lens=max(0.,medium.x-eye.y);
 let ray=d*clamp(max(depth,lens)/max(.01,abs(p.y-eye.y)),0.,1.);
 let visible=transmission(ray,optic);
 let water=returnLight(.59+.83*(p.y-eye.y)/max(.01,d)-lens*.01,optic);
 c=mix(water,c,visible);
 if(k==5.){c+=vec3f(.42,.093,.041)*t*exp(-.027*d);}
 c+=vec3f(.21,.057,.024)*select(0.,1.,k==3.)*t*exp(-d*.031);
 return toLinear(c*(.36+.64*climate.y));
}` +
  noiseCode +
  waterLight
export class Littoral {
  readonly mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  private readonly roots = new InstancedBufferAttribute(new Float32Array(n * n * seeds * 4), 4).setUsage(
    DynamicDrawUsage,
  )
  private readonly flow = new InstancedBufferAttribute(new Float32Array(n * n * seeds * 4), 4).setUsage(
    DynamicDrawUsage,
  )
  readonly patches = Array.from({ length: n * n }, () => new DriftPatch())
  private readonly pressure = uniform(new Vector4())
  private readonly bounds = new Frustum()
  private readonly patchBounds = new Box3()
  private readonly transform = new Matrix4()
  private x = Infinity
  private z = Infinity
  private pending = 0
  constructor(
    private readonly world: World,
    p: Pigments,
  ) {
    const g = new InstancedBufferGeometry()
    const vertices: number[] = [],
      indices: number[] = []
    const divisions = world.sea > 1 ? 10 : world.grass > 0.22 ? 7 : 5
    for (let j = 0; j < 5; j++) {
      for (let i = 0; i <= divisions; i++) {
        const off = vertices.length / 3
        vertices.push(-1, i / divisions, j, 1, i / divisions, j)
        if (i) indices.push(off - 2, off - 1, off, off - 1, off, off + 1)
      }
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3))
    g.setIndex(indices)
    g.setAttribute('anchor', this.roots)
    g.setAttribute('clump', this.flow)
    const m = new MeshBasicNodeMaterial({ side: DoubleSide })
    const root = attribute('anchor', 'vec4'),
      local = attribute('clump', 'vec4')
    m.positionNode = shader<'vec3'>(
      growth,
      positionGeometry,
      root,
      local,
      cameraPosition,
      p.scout,
      p.climate,
      this.pressure,
    )
    m.colorNode = shader<'vec3'>(
      dye,
      varying(positionGeometry),
      root,
      local,
      positionWorld,
      cameraPosition,
      varying(p.atlas.sunlight.at(positionWorld).x),
      p.climate,
      p.media,
      p.optics,
    )
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    g.instanceCount = 0
  }
  update(x: number, z: number, p: Pose, cam: PerspectiveCamera, quality: Quality, immediate: boolean) {
    const cx = Math.floor(x / side),
      cz = Math.floor(z / side)
    const range = quality === 'ultra' ? 51 : quality === 'balanced' ? 41 : 30
    const sp = Math.hypot(p.vx, p.vz)
    const div = 1 / Math.max(1, sp)
    this.pressure.value.set(p.vx * div, p.vz * div, Math.min(3.2, sp * 0.16), range)
    this.bounds.setFromProjectionMatrix(
      this.transform.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
    )
    const first = !Number.isFinite(this.x)
    if (this.x !== cx || this.z !== cz) {
      immediate ||= !first && (Math.abs(this.x - cx) > 1 || Math.abs(this.z - cz) > 1)
      this.x = cx
      this.z = cz
      this.pending = 0
    }
    // Only settle patches that can contribute to the first image.
    // The usual rolling window will fill in behind the camera.
    if (first && !immediate) {
      const box = this.patchBounds
      for (const key of vicinity) {
        const i = cx + key[0],
          j = cz + key[1]
        box.min.set(i * side - patchMargin, cam.position.y - range - 9, j * side - patchMargin)
        box.max.set(
          (i + 1) * side + patchMargin,
          cam.position.y + range + 9,
          (j + 1) * side + patchMargin,
        )
        if (box.distanceToPoint(cam.position) > range || !this.bounds.intersectsBox(box)) continue
        this.patches[(((j % n) + n) % n) * n + (((i % n) + n) % n)].settle(this.world, i, j)
      }
    }
    let budget = immediate ? Infinity : sp > 37 ? 2 : 1
    while (this.pending < vicinity.length) {
      const key = vicinity[this.pending++],
        i = cx + key[0],
        j = cz + key[1]
      const patch = this.patches[(((j % n) + n) % n) * n + (((i % n) + n) % n)]
      if (patch.x === i && patch.z === j) continue
      patch.settle(this.world, i, j)
      if (--budget <= 0) break
    }
    let used = 0,
      dirty = false
    for (let k = 0; k < this.patches.length; k++) {
      const group = this.patches[k]
      if (
        !group.count ||
        group.box.distanceToPoint(cam.position) > range ||
        !this.bounds.intersectsBox(group.box)
      ) {
        group.last = -1
        continue
      }
      if (dirty || group.last !== used) {
        dirty = true
        group.last = used
        // A whole-patch copy can reach the next group. Repack the
        // remaining prefix as well. This avoids transient subarray views.
        this.roots.array.set(group.roots, used * 4)
        this.flow.array.set(group.flow, used * 4)
      }
      used += group.count
    }
    if (dirty) {
      this.roots.clearUpdateRanges()
      this.flow.clearUpdateRanges()
      this.roots.addUpdateRange(0, used * 4)
      this.flow.addUpdateRange(0, used * 4)
      this.roots.needsUpdate = this.flow.needsUpdate = true
    }
    this.mesh.geometry.instanceCount = used
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
