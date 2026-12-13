import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  Vector4,
} from 'three/webgpu'
import { attribute, cameraWorldMatrix, positionGeometry, uniform, screenUV, varying } from 'three/tsl'
import { type Trace, HISTORY, span, TRACE_TICKS } from '../core/trace'
import type { DriftPatch } from './littoral'
import type { World } from '../core/world'
import { DT, type Pose, type Simulation } from '../core/sim'
import { hash, mix, smooth, clamp, type V3 } from '../core/math'
import { noiseCode, shader, type Pigments } from './materials'

// The wake expands away from the loaded soles and dissipates in the
// film of brine. Longer-lived cuts into solid material use Impressions.
const wakeCode =
  `
fn wake(t:vec4f,contact:vec4f,climate:vec4f) -> vec4f {
  let wing=step(1.5,t.w);
  let u=t.x;
  let signedAge=t.z;
  let age=max(.0,signedAge);
  let strength=t.w-2.*wing;
  let wet=contact.x;
  let load=contact.y;
  let uv=vec2f(u*29.,t.y*4.8);
  let fiber=value2(uv);
  let grit=value2(uv*vec2f(3.2,1.8));
  let brush=smoothstep(.22,.62,.65*fiber+.35*grit);
  if(wet>1.5 && wing<.5) {
    // The compressed centre runs blue. Sunlit spindrift peels away
    // on either side, with the longer fan outside the cut.
    let chop=value2(vec2f(u*4.7,t.y*1.67));
    let drift=.13*(chop-.5)+.076*(fiber-.5)+.043*(grit-.5);
    let curl=abs(u)-.277-.31*smoothstep(.0,.48,age)+.164*load*u;
    let wave=curl+drift;
    let lip=1.-smoothstep(.006,.039+.041*age,abs(wave));
    let foam=(1.-smoothstep(.024,.23,abs(wave+.052)))*smoothstep(.41,.78,grit*.68+fiber*.52);
    let bow=(1.-smoothstep(.003,.047,abs(wave-.16+.1*chop)))*(1.-smoothstep(.1,.51,age));
    let gap=smoothstep(.26,.72,.68*chop+.34*brush);
    let well=1.-smoothstep(-.14,.28,wave);
    let comb=1.-smoothstep(.04,.19,abs(wave+.28-.1*fiber));
    let light=clamp((.9*lip+.68*foam+.91*bow)*(.28+.73*gap)+.29*comb*brush,.0,1.);
    let tint=mix(vec3f(.006,.197,.47),vec3f(.017,.626,.76),.67*comb+.31*chop);
    let wakeTint=mix(tint,vec3f(.979,1.,.874),light);
    let streak=clamp(1.29*light+.55*well*(.34+.66*brush),.0,1.)*strength;
    return vec4f(toLinear(wakeTint)*(.37+.63*climate.y),streak*(.39+.61*gap)*(1.-smoothstep(.12,.67,age)));
  }
  let spread=age*(.13+1.14*wet)*(1.+.37*abs(load))*(.65+.74*fiber);
  let tooth=(fiber-.5)*(.101+.63*age)+(grit-.5)*(.071+.34*age);
  let left=u-contact.z+spread*(1.+.64*load);
  let right=u-contact.w-spread*(1.-.64*load);
  let delta=min(abs(left),abs(right));
  let outside=clamp(.5-sign(u)*load*.5,0.,1.);
  let width=(.017+.055*wet+.04*outside+.29*age)*(.37+.89*brush);
  let edge=abs(delta+tooth);
  let core=1.-smoothstep(.0,width*1.15,edge);
  let foam=(1.-smoothstep(.0,.048+.067*age,abs(edge-width)))*smoothstep(.48,1.,grit*.65+fiber*.47);
  let wash=(1.-smoothstep(.006,.16+.49*age,edge))*wet*(.07+.31*brush);
  let ink=mix(vec3f(.029,.36,.53),vec3f(.023,.132,.608),wet);
  var c=mix(ink,vec3f(.94,1.,1.),clamp(foam*(1.3+wet)+.27*grit*brush,0.,1.));
  var a=min(1.,.78*core+1.32*foam+wash)*(.57+.57*outside);
  let loom=climate.x;
  c=mix(c,vec3f(.7,.96,.96),.17*loom);
  let life=(.19+.129*wet)*(.64+.55*fiber)*(.72+.52*outside);
  let fade=1.-smoothstep(.007,life,age);
  a*=fade*fade*wet*(.36+.73*brush);
  // A pair of broken blue pressure ridges opens away from the loaded
  // boots. Salt gathers on the outer curl, leaving a deeper pool inside.
  let swell=age*(1.12+.62*outside+.47*abs(load));
  let cut=abs(u)-mix(abs(contact.z),abs(contact.w),step(0.,u))-swell;
  let tide=cut+tooth*.39;
  let ribbon=1.-smoothstep(.027,.109+.39*age,abs(tide));
  let lee=1.-smoothstep(.006,.038+.12*age,abs(tide-.077-.31*age));
  let stream=(1.-smoothstep(.034,.49,age))*(1.-smoothstep(.44,.93,age+abs(tooth)));
  let wake=wet*stream*clamp(.63+.55*outside+.25*load*load,0.,1.);
  let comb=smoothstep(.27,.75,grit*.64+fiber*.55);
  let dye=ribbon*wake*(.48+.38*brush);
  let curl=wake*lee*comb;
  c=mix(c,mix(vec3f(.018,.203,.59),vec3f(.032,.42,.808),grit),dye);
  c=mix(c,vec3f(.807,1.,1.),curl);
  a=max(a,max(dye,curl));
  a*=(1.-smoothstep(.81,1.14,abs(u)))*smoothstep(-.018,.0,signedAge);
  let mist=1.-smoothstep(.0,.97,abs(u));
  let tipFade=1.-smoothstep(.037,.252,age);
  c=mix(c,vec3f(1.,.93,.63),wing);
  a=mix(a,mist*.54*tipFade*tipFade,wing)*strength;
  return vec4f(toLinear(c)*(.35+.65*climate.y),a);
}
` + noiseCode

const columns = 9
export class Tracks {
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  private readonly pos = new Float32Array(columns * HISTORY * 3)
  private readonly contact = new Float32Array(columns * HISTORY * 4)
  private readonly index = new BufferAttribute(new Uint16Array(HISTORY * 36), 1).setUsage(
    DynamicDrawUsage,
  )
  private used = 0
  private segment(a: number) {
    const ar = this.index.array
    ar[this.used++] = a
    ar[this.used++] = a + 1
    ar[this.used++] = a - columns
    ar[this.used++] = a + 1
    ar[this.used++] = a + 1 - columns
    ar[this.used++] = a - columns
  }
  private readonly params = new Float32Array(columns * HISTORY * 4)
  constructor(
    readonly world: World,
    palette: Pigments,
  ) {
    const g = new BufferGeometry()
    const m = new MeshBasicNodeMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      forceSinglePass: true,
    })
    g.setIndex(this.index)
    g.setAttribute('contact', new BufferAttribute(this.contact, 4).setUsage(DynamicDrawUsage))
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage))
    g.setAttribute('track', new BufferAttribute(this.params, 4).setUsage(DynamicDrawUsage))
    m.colorNode = shader<'vec4'>(
      wakeCode,
      attribute('track', 'vec4'),
      attribute('contact', 'vec4'),
      palette.climate,
    )
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }
  update(trace: Trace, time: number, tips: V3[], p: Pose, blade: V3) {
    const out = this.pos,
      data = this.params
    let j = 0,
      k = 0
    this.used = 0
    const reach = 0.5 * Math.hypot(tips[0].x - tips[1].x, tips[0].y - tips[1].y, tips[0].z - tips[1].z)
    for (let i = 0; i < trace.count; i++) {
      const s = trace.ago(i),
        src = trace.ago(0)
      const age = Math.max(0, time - s.tick * DT)
      const start = i * columns
      // Never interpolate across takeoff, a pivot or a missing contact.
      if (i) {
        const prev = trace.ago(i - 1)
        if (
          s.wake <= 0.04 &&
          prev.wake <= 0.04 &&
          s.wet > 0.008 &&
          prev.wet > 0.008 &&
          s.foot > 0 &&
          prev.foot > 0 &&
          s.dx * prev.dx + s.dz * prev.dz > 0.67 &&
          age < 1.34
        )
          for (let u = 0; u < 4; u++) this.segment(start + u)
        if (s.wake > 0.04 && prev.wake > 0.04 && s.dx * prev.dx + s.dz * prev.dz > 0.67)
          for (let u = 0; u < 4; u++) this.segment(start + u)
        if (s.wing > 0 && prev.wing > 0 && age < 0.55) {
          this.segment(start + 5)
          this.segment(start + 7)
        }
      }
      const root = !i && p.grounded && s.foot > 0
      // Extend the front row to the leading boot. At the rear one
      // the pigment starts later by the actual distance between soles.
      const forward = root ? s.wet * Math.abs(s.lead) : 0
      const delay = s.wet * s.lead * Math.sign(s.right - s.left)
      // Attach only the leading rows to the posed boot. The spray
      // already shed by an old turn stays in the water on reversal.
      const track = s.skim * (1 - smooth(0.093, 0.33, age))
      const head = !i && s.skim > 0.34 && p.planing > 0.32
      const rootX = (head ? p.x : s.x) + (s.sx * blade.x - s.sz * blade.z) * track
      const rootZ = (head ? p.z : s.z) + (s.sz * blade.x + s.sx * blade.z) * track
      for (let u = 0; u < 5; u++) {
        const d = (u * 0.5 - 1) * span
        if (s.wake > 0.04) {
          const wash = 1 - s.skim
          const side =
            d *
            (0.34 + wash * 0.36 + age * (2.07 - wash * 0.98 + 0.063 * s.speed)) *
            (1 - 0.24 * s.edge * Math.sign(d))
          out[j++] = rootX + s.dx * side
          out[j++] = this.world.sea + 0.013
          out[j++] = rootZ + s.dz * side
          this.contact[k] = 2
          this.contact[k + 1] = s.edge
          data[k++] = d
          data[k++] = s.path
          data[k++] = age
          data[k++] = s.wake
          continue
        }
        out[j++] = (root ? p.x : s.x) + s.dx * d + s.dz * forward
        out[j++] = s.ground[u] + 0.018 + (root ? p.y - s.y : 0)
        out[j++] = (root ? p.z : s.z) + s.dz * d - s.dx * forward
        this.contact[k] = s.wet
        this.contact[k + 1] = s.edge
        this.contact[k + 2] = s.left
        this.contact[k + 3] = s.right
        data[k++] = d
        data[k++] = s.path
        data[k++] = age + (clamp(2.6 * d, -1, 1) * delay - forward) / Math.max(s.speed, 4)
        data[k++] = s.foot * s.strength[u]
      }
      for (let side = -1; side <= 1; side += 2) {
        // Keep the tip attached in the actual camera basis at emission.
        // Advect its sampled displacement with the same gust as the cloak.
        const tip = tips[side < 0 ? 0 : 1],
          drift = age * 0.48
        // The hand moves inboard at a wall. Leave the old vortices
        // at their wider launch spacing instead of dragging them in too.
        const local = side * (reach - (reach - 0.45) * s.folded) + 0.34 * s.bank,
          origin = side * (reach - (reach - 0.45) * src.folded) + 0.34 * src.bank
        const fx = tip.x + (s.x - src.x) + local * s.sx - origin * src.sx + s.wx * drift
        const fy = tip.y + (s.y - src.y) - (s.bank - src.bank) * side * 0.83 + s.wy * drift
        const fz = tip.z + (s.z - src.z) + local * s.sz - origin * src.sz + s.wz * drift
        for (let l = -1; l <= 1; l += 2) {
          const radius = l * (0.017 + 0.017 * age)
          out[j++] = fx + s.sx * radius
          out[j++] = fy + radius * 0.38
          out[j++] = fz + s.sz * radius
          data[k++] = l
          data[k++] = s.path
          data[k++] = age
          data[k++] = 2 + s.wing
        }
      }
    }
    const geo = this.mesh.geometry
    this.mesh.visible = this.used > 0
    geo.setDrawRange(0, this.used)
    if (this.used > 0) {
      this.index.needsUpdate = true
      geo.attributes.position.needsUpdate = true
      geo.attributes.track.needsUpdate = true
      geo.attributes.contact.needsUpdate = true
    }
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

// Instanced camera-facing splinters of salt, windborne seeds and flecks of
// sunlight. Each instance has one centre/radius and one style parameter.
// Near particles sit in a moving lattice around the eye. Project a
// short exposure of the actual air-relative velocity into the image
// plane. A dive or a crosswind makes a different streak. Keep the centre
// clear, avoid a postprocess and pass no history between render frames.
const fleckPosition = `
fn drifting(local:vec3f,instance:vec4f,style:vec2f,basis:mat4x4f,velocity:vec4f,flow:vec4f) -> vec4f {
  let eye=basis[3].xyz;
  let right=basis[0].xyz;
  let up=basis[1].xyz;
  let back=basis[2].xyz;
  if(style.x< -11.5){
    // A folded scale, its long axis aligned to the current in world
    // space. Pitch and azimuth share the negative style range.
    let key=-style.x-12.;
    let turn=floor(key)*.0245436926;
    let pitch=3.*(fract(key)-.5);
    let tangent=normalize(vec3f(sin(turn),pitch,cos(turn)));
    let across=cross(back,tangent);
    let span=length(across);
    let flat=across/max(span,.01);
    let bill=cross(flat,back);
    let along=(bill*max(.48,span)+tangent*dot(tangent,back)*.18)*local.x+flat*local.y;
    let flicker=.93+.07*abs(dot(tangent,back));
    let point=instance.xyz+instance.w*along;
    return vec4f(point,style.y*flicker);
  }
  if (style.x<1.5) {
    return vec4f(instance.xyz+(local.x*right+local.y*up)*instance.w,style.y);
  }
  let drifted=instance.xyz+flow.xyz*(.73+.27*style.y)-eye;
  let p=drifted-16.*round(drifted/16.);
  let dist=length(p);
  let forward=-dot(p,back);
  if(forward<1.3 || dist>=7.95 || velocity.w<.001){
    return vec4f(eye-back,0.);
  }
  let projected=vec2f(dot(p,right),dot(p,up))/forward;
  let motion=vec2f(dot(velocity.xyz,right),dot(velocity.xyz,up))+projected*dot(velocity.xyz,back);
  let magnitude=length(motion);
  let along=(motion+vec2f(0.,.0001))/max(.0001,magnitude);
  let across=vec2f(along.y,-along.x);
  let label=instance.w;
  let extension=min(.53,magnitude*.013)*velocity.w;
  let q=along*(local.y*(label+extension))+across*(local.x*label);
  let fade=smoothstep(1.3,3.,forward)*(1.-smoothstep(5.2,7.95,dist));
  return vec4f(eye+p+q.x*right+q.y*up,fade*(.31+.64*style.y)*velocity.w);
}`
const dustCode = `
fn fleck(q:vec2f,style:vec2f,climate:vec4f,alpha:f32,screen:vec2f) -> vec4f {
  let streak=step(1.5,style.x);
  let fire=clamp(style.x-2.*streak,0.,1.);
  if(style.x< -11.5){
    let axis=q.y-.067*sin(q.x*4.+style.x*3.1);
    let lengthwise=abs(q.x-.19);
    let thickness=.249-.357*lengthwise+.034*sin(3.77*q.x);
    let mid=abs(axis)-thickness;
    let fin=abs(abs(axis)-.59*(-.5-q.x))-.079;
    let silhouette=min(mid,max(fin,max(-.95-q.x,q.x+.45)));
    let mark=1.-smoothstep(-.046,.043,silhouette);
    let light=smoothstep(-.09,.035,axis-.092*q.x);
    let hot=.5+.5*cos(style.x*1.7);
    let gold=mix(vec3f(.963,.392,.028),vec3f(.97,.967,.58),hot);
    let pearl=mix(vec3f(.016,.145,.284),gold,light);
    let rim=vec3f(1.3,1.43,1.04)*step(.098,axis+q.x*.117);
    let fleck=mix(pearl,rim,.72*smoothstep(.03,.16,axis+.08*q.x));
    return vec4f(fleck*max(.31,climate.y),alpha*mark);
  }
  if(style.x< -7.5) {
    // A curled husk, broad on the sunlit fold and split at the end.
    let hot=step(style.x,-9.5);
    let angle=(style.x+8.5+2.*hot)*2.1;
    let u=vec2f(q.x*cos(angle)+q.y*sin(angle),q.y*cos(angle)-q.x*sin(angle));
    let seam=u.x-.154*u.y*u.y;
    let head=length(vec2f(3.21*seam,1.14*u.y));
    let blade=1.-smoothstep(.59,.98,head+.21*seam);
    let veil=(1.-smoothstep(.0,.97,length(q)))*.21;
    let gold=mix(vec3f(1.,.51,.06),vec3f(1.1,1.05,.78),smoothstep(-.06,.08,seam+.12*u.y));
    let flame=mix(vec3f(.9,.06,.008),vec3f(2.4,1.27,.23),smoothstep(-.62,.8,u.y+seam));
    return vec4f(mix(gold*max(.31,climate.y),flame,hot),alpha*min(1.,blade+veil));
  }
  if(style.x< -5.5){
    let axis=(style.x+6.5)*1.57;
    let u=q+vec2f(axis*q.y,-axis*q.x);
    let blade=length(u*vec2f(2.35-.85*u.y,1.08));
    let edge=1.-smoothstep(.42,.94,blade);
    let c=mix(vec3f(.029,.522,.794),vec3f(.96,1.,.94),clamp(.47+.41*u.y+.37*edge,.0,1.));
    return vec4f(c*(.56+.56*climate.y),edge*alpha);
  }
  if(style.x< -3.5){
    let tilt=(style.x+4.5)*1.6;
    let u=q+vec2f(tilt*q.y,-tilt*q.x*.61);
    let wedge=1.48*abs(u.x+.17*u.y)+max(-u.y*.79,.42*u.y);
    let rim=1.-smoothstep(.71,.95,max(wedge,u.y));
    let cut=smoothstep(-.05,.08,u.x-.42*u.y+.07);
    let splinter=mix(vec3f(.036,.122,.167),vec3f(.983,.773,.426),cut);
    return vec4f(splinter*(.58+.58*climate.y),rim*alpha);
  }
  if(style.x< -2.5){
    let u=q*vec2f(.98,1.05);
    let r=length(u);
    let shell=(1.-smoothstep(.72,1.,r))*(.089+.66*smoothstep(.43,.88,r));
    let shine=1.-smoothstep(.05,.4,length(u-vec2f(-.37,.48)));
    let c=mix(vec3f(.041,.61,.77),vec3f(.87,1.,.945),.42+.45*q.y+shine);
    return vec4f(c*(.36+.7*climate.y),alpha*min(1.,shell+shine));
  }
  if(style.x<-.5){
    let fleck=fract(sin(dot(floor(screen*vec2f(725.,1713.)),vec2f(32.3,124.87)))*137.843);
    let r=length(q*vec2f(1.03,.82));
    let cloud=(1.-smoothstep(.058,1.,r+.18*fleck));
    let snow=mix(vec3f(.25,.65,.95),vec3f(1.,1.,1.),cloud);
    let ash=mix(vec3f(.387,.029,.012),vec3f(.96,.186,.035),cloud);
    return vec4f(mix(snow*(.51+.65*climate.y),ash,step(1.5,-style.x)),alpha*cloud*(.57+.47*fleck));
  }
  let d=length(q*vec2f(1.52,.98));
  let edge=1.-smoothstep(.27,.65,d);
  let bloom=(1.-smoothstep(.1,1.13,d))*.46;
  let flame=mix(vec3f(1.,.49,.035),vec3f(1.,.96,.6),edge);
  let spray=mix(vec3f(.19,.82,.98),vec3f(.97,1.,1.),edge);
  let c=mix(mix(spray,flame,fire),vec3f(1.88,.18+.57*edge,.035),step(1.13,style.x)*(1.-streak));
  let side=length((screen-vec2f(.5,.53))*vec2f(1.,.83));
  let window=mix(1.,smoothstep(.15,.43,side),streak);
  return vec4f(c*(.41+.84*climate.y),min(1.,edge+bloom)*alpha*window);
}
`
const nearCount = 228
// Two glints, at most ten spray grains, two loose plumes per sample.
const chips = 46
const sprayCount = 88
// Six 12 m cells per axis intersect a 31 m neighbourhood.
const liftSeeds = 9
const motes = 26 * 14 + 228 + nearCount + chips + sprayCount + 36 * liftSeeds
class Flecks {
  readonly mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  private readonly centers = new Float32Array(motes * 4)
  private readonly styles = new Float32Array(motes * 2)
  private count = 0
  private readonly cloud = new Float32Array(228 * 4)
  private readonly impactNormal = { x: 0, y: 1, z: 0 }
  private readonly velocity = uniform(new Vector4())
  private readonly flow = uniform(new Vector4())
  constructor(
    readonly world: World,
    palette: Pigments,
  ) {
    const g = new InstancedBufferGeometry()
    const quad = [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]
    g.setAttribute('position', new BufferAttribute(new Float32Array(quad), 3))
    g.setAttribute('corner', new BufferAttribute(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2))
    g.setAttribute('particle', new InstancedBufferAttribute(this.centers, 4).setUsage(DynamicDrawUsage))
    g.setAttribute('style', new InstancedBufferAttribute(this.styles, 2).setUsage(DynamicDrawUsage))
    g.setIndex([0, 1, 2, 2, 1, 3])
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    const center = attribute('particle', 'vec4')
    const offset = shader<'vec4'>(
      fleckPosition,
      positionGeometry,
      center,
      attribute('style', 'vec2'),
      cameraWorldMatrix,
      this.velocity,
      this.flow,
    )
    m.positionNode = offset.xyz
    m.colorNode = shader<'vec4'>(
      dustCode,
      attribute('corner', 'vec2'),
      attribute('style', 'vec2'),
      palette.climate,
      varying(offset.w),
      screenUV,
    )
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    // A burst against the wall must stay behind the traveler.
    this.mesh.renderOrder = 3.5
    const fire = 3 - world.glacial
    for (let i = 0; i < nearCount; i++) {
      const n = Math.imul(i + 1, 0x7359a) ^ world.spec.seed
      const h = hash(n)
      this.put(
        (16 * (h & 1023)) / 1024,
        (16 * ((h >>> 10) & 1023)) / 1024,
        (16 * ((h >>> 20) & 1023)) / 1024,
        0.009 + 0.017 * ((hash(n + 15) & 255) / 255),
        fire,
        (hash(n + 11) & 255) / 255,
      )
    }
    for (let i = 0; i < this.cloud.length; i++)
      this.cloud[i] = hash(i + world.spec.seed) * 2.3283064365386963e-10
  }
  private put(x: number, y: number, z: number, r: number, type: number, opacity: number) {
    const i = this.count++
    this.centers[i * 4] = x
    this.centers[i * 4 + 1] = y
    this.centers[i * 4 + 2] = z
    this.centers[i * 4 + 3] = r
    this.styles[i * 2] = type
    this.styles[i * 2 + 1] = opacity
  }
  // A steep impact can leave the feet airborne throughout. Emit once
  // from the collision point, even when the body has already bounced.
  private scatter(sim: Simulation, time: number, reduced: boolean) {
    const age = time - sim.impactTick * DT
    const hit = sim.impactPosition
    if (age < 0 || age > 0.54 || sim.impactSpeed < 1.6 || hit.y < this.world.sea) return
    const n = this.impactNormal
    const gap = this.world.arches?.gap(hit.x, hit.y, hit.z, n)
    if (gap === undefined || Math.abs(gap) > 0.09) this.world.normal(hit.x, hit.z, n, hit.y)
    if (n.y > 0.61) return
    const blow = smooth(1.6, 12, sim.impactSpeed) * (reduced ? 0.46 : 1)
    const seed = this.world.spec.seed ^ Math.imul(sim.impactTick, 0x7f4a7c15)
    const count = 6 + Math.floor((chips - 6) * blow)
    for (let k = 0; k < count; k++) {
      const sample = hash(seed + 83 * k)
      const u = (sample & 1023) / 1024,
        v = ((sample >>> 10) & 1023) / 1024,
        f = ((sample >>> 20) & 1023) / 1024
      const dust = k % 5 === 0
      const flight = age * (1.1 + 4.9 * blow) * (dust ? 0.72 : 1)
      const across = (u - 0.5) * (0.63 + 3.09 * flight)
      const out = 0.06 + flight * (0.13 + 0.56 * f)
      const drift = age * age * (dust ? 0.62 : 0.17)
      const rise = flight * (1.16 * v - 0.22) - 0.5 * this.world.spec.gravity * age * age
      const alpha = (1 - smooth(0.06, 0.28 + f * 0.26, age)) * (0.35 + 0.65 * blow)
      this.put(
        hit.x + n.x * out - n.z * across + sim.wind.x * drift,
        hit.y + 0.065 + n.y * out + rise + sim.wind.y * drift,
        hit.z + n.z * out + n.x * across + sim.wind.z * drift,
        dust ? 0.092 + 0.72 * age : 0.023 + f * 0.075,
        dust ? -1 : -4 - u,
        alpha * (dust ? 0.36 : 1),
      )
    }
  }
  // A fan of droplets follows the incoming heading while a second
  // packet of bubbles travels down with the entry. They are anchored
  // at the actual crossing, not attached to the moving traveler.
  private spray(trace: Trace, time: number, reduced: boolean) {
    const hit = trace.splash
    const age = time - hit.time
    if (age < 0 || age > 0.94) return
    const pressure = smooth(0.35, 9.3, Math.abs(hit.vy))
    const count = Math.floor(sprayCount * (0.25 + 0.75 * pressure) * (reduced ? 0.48 : 1))
    const seed = this.world.spec.seed ^ Math.imul(Math.floor(hit.time / DT), 0x6ab23)
    const gravity = this.world.spec.gravity
    const speed = Math.hypot(hit.vx, hit.vz)
    const carry = Math.min(0.74, 7 / Math.max(1, speed))
    const damp = 1 / (1 + 0.97 * age)
    for (let k = 0; k < count; k++) {
      const sample = hash(seed + 83 * k)
      const u = (sample & 1023) / 1024
      const v = ((sample >>> 10) & 1023) / 1024
      const w = ((sample >>> 20) & 1023) / 1024
      const jet = (0.43 + 0.71 * v) * (1.43 + pressure * 5.1)
      const pop = k % 4 === 0
      const angle = 6.2831853 * u
      const r = 0.13 + 0.11 * v + age * damp * jet * (0.31 + 0.52 * w)
      const drift = age * carry * (0.38 + w * 0.68) * damp
      const x = hit.x + drift * hit.vx + r * Math.cos(angle)
      const z = hit.z + drift * hit.vz + r * Math.sin(angle)
      const y = pop
        ? -(0.15 + 1.17 * w) + age * (Math.min(0, hit.vy) * 0.36 * damp + 1.9 * age)
        : age * (jet * (1.15 - 0.36 * w) - 0.5 * gravity * age)
      if ((pop && y > 0) || (!pop && y < 0)) continue
      const opacity = (1 - smooth(0.16, 0.42 + 0.52 * v, age)) * (0.55 + 0.45 * w)
      const size = (pop ? 0.054 : 0.116) * (0.38 + 0.98 * w) * (1 - 0.32 * age)
      this.put(x, this.world.sea + y, z, size, pop ? -3 : -6 - u, opacity)
    }
  }
  // Grass seeds and cinders climb out of the same low currents that
  // can launch the traveler. The root and next gust are sampled once
  // per patch. The arc between them is analytic, including on seek.
  private loft(p: Pose, time: number, patches: readonly DriftPatch[]) {
    const heat = this.world.spec.geothermal > 0.4
    for (let i = 0; i < patches.length; i++) {
      const patch = patches[i]
      const { source, gust, aloft, flight } = patch
      if (!flight) continue
      const x = source.x - p.x,
        z = source.z - p.z
      const r = x * x + z * z
      if (r >= 31 * 31 || Math.abs(source.y - p.y) > 62) continue
      const lift = smooth(3.3, 9, gust.y)
      const opacity = (1 - smooth(20 * 20, 31 * 31, r)) * lift
      const key = hash(this.world.spec.seed ^ Math.imul(patch.x, 719) ^ Math.imul(patch.z, 13877))
      for (let k = 0; k < liftSeeds; k++) {
        const bits = hash(key + 0x3da1 * k)
        const alpha = (bits & 1023) / 1024
        const shift = ((bits >>> 10) & 1023) / 1024
        const phase = (time * (0.73 + 0.27 * alpha)) / flight + shift
        const t = phase - Math.floor(phase)
        const age = flight * t
        const spin = (bits >>> 20) * 0.048 + age * (1.12 + alpha)
        const spread = (0.74 + 3.1 * alpha) * (1 + 0.41 * t)
        const xx = source.x + age * (gust.x + (aloft.x - gust.x) * t * 0.5) + spread * Math.sin(spin)
        const yy = source.y + age * (gust.y + (aloft.y - gust.y) * t * 0.5)
        const zz = source.z + age * (gust.z + (aloft.z - gust.z) * t * 0.5) + spread * Math.cos(spin)
        const dx = xx - p.x,
          dy = yy - p.y,
          dz = zz - p.z
        const d = dx * dx + dy * dy + dz * dz
        const window = smooth(0, 0.15, t) * smooth(1, 0.7, t) * smooth(5, 24, d) * smooth(1490, 620, d)
        if (window <= 0.001) continue
        this.put(
          xx,
          yy,
          zz,
          0.128 + 0.198 * shift,
          (heat ? -10.5 : -8.5) + 0.46 * Math.sin(spin * 0.927 + alpha),
          opacity * window,
        )
      }
    }
  }
  // A flock of folded scales gathers in the swept part of a channel.
  // Centred on two measured velocities, they describe the turn before
  // you reach it. They never pull, steer, or collide with the player.
  private shoals(p: Pose, time: number, patches: readonly DriftPatch[]) {
    const sea = this.world.sea
    const below = smooth(1.3, 3.4, sea - p.y)
    if (!below) return
    for (let i = 0; i < patches.length; i++) {
      const patch = patches[i]
      const { source, drift, aloft, shoal } = patch
      if (!shoal) continue
      const dx = source.x - p.x,
        dz = source.z - p.z
      const range = dx * dx + dz * dz
      if (range >= 31 * 31 || Math.abs(source.y - p.y) > 30) continue
      const key = hash(this.world.spec.seed ^ Math.imul(patch.x, 719) ^ Math.imul(patch.z, 13877))
      const phase = time / shoal + ((key >>> 16) & 1023) / 1024
      const strength =
        below * (1 - smooth(24 * 24, 31 * 31, range)) * smooth(2.42, 6.35, Math.hypot(drift.x, drift.z))
      for (let k = 0; k < liftSeeds; k++) {
        const bits = hash(key + 0x3da1 * k)
        const offset = (bits & 1023) / 1024
        const r = ((bits >>> 10) & 1023) / 1024
        const y = (bits >>> 20) / 4096
        const cycle = phase + 0.32 * offset
        const t = cycle - Math.floor(cycle)
        const age = t * shoal
        const pulse = 4.46 * time + 0.76 * k + offset
        const vx = mix(drift.x, aloft.x, t),
          vz = mix(drift.z, aloft.z, t),
          vy = mix(drift.y, aloft.y, t)
        const u = Math.max(0.31, Math.hypot(vx, vz))
        const s = (r - 0.5) * 5.31 + 0.46 * Math.cos(time * 2.64 + y * 2.41)
        const xx = source.x + 0.5 * age * (vx + drift.x) + (s * vz) / u
        const zz = source.z + 0.5 * age * (vz + drift.z) - (s * vx) / u
        const yy = source.y + 0.5 * age * (vy + drift.y) + (y - 0.5) * 2.12 + 0.14 * Math.sin(pulse)
        const ex = xx - p.x,
          ey = yy - p.y,
          ez = zz - p.z
        const d = ex * ex + ey * ey + ez * ez
        const window =
          smooth(0, 0.14, t) *
          smooth(1, 0.79, t) *
          smooth(3.1, 17, d) *
          smooth(1090, 390, d) *
          smooth(0.44, 1.71, sea - yy)
        if (window < 0.001) continue
        const turn = Math.round((Math.atan2(vx, vz) + 0.12 * Math.sin(pulse)) * (128 / Math.PI)) & 255
        const slope = clamp(0.5 + (vy / u + 0.105 * Math.cos(pulse)) / 3, 0.03, 0.97)
        this.put(xx, yy, zz, 0.312 + 0.356 * offset, -12 - turn - slope, strength * window)
      }
    }
  }
  update(
    p: Pose,
    sim: Simulation,
    time: number,
    reducedMotion: boolean,
    patches: readonly DriftPatch[],
    blade: V3,
    fingers: V3,
  ) {
    const { trace, wind } = sim
    this.count = nearCount
    this.scatter(sim, time, reducedMotion)
    this.spray(trace, time, reducedMotion)
    if (!reducedMotion && p.immersion < 0.02 && p.clearance < 76) this.loft(p, time, patches)
    else if (!reducedMotion && p.immersion > 0.5) this.shoals(p, time, patches)
    const loom = 1 - this.world.glacial
    const seed = this.world.spec.seed
    for (let i = 0; i < Math.min(trace.count, 26); i++) {
      const s = trace.ago(i),
        age = time - s.tick * DT
      // A hard, almost vertical touchdown still displaces salt or dust.
      const emission = Math.max(s.foot, s.shock)
      if (age < 0) continue
      // Pockets of air leave the cloth on a stroke, then rise at their
      // own speed while a local current carries the trail sideways.
      if (s.skim > 0.047) {
        const track = s.skim * (1 - smooth(0.093, 0.33, age))
        const leadX = s.x + (s.sx * blade.x - s.sz * blade.z) * track
        const leadZ = s.z + (s.sz * blade.x + s.sx * blade.z) * track
        // At the bottom of a low turn the fingertips can draw a
        // separate comb in the water. Use three of the available ten
        // grains. Keep the stream on the same side when steering flips.
        const touch =
          smooth(0.032, -0.026, p.y + 0.012 + fingers.y - this.world.sea) *
          smooth(0.54, 0.91, s.turn * Math.sign(fingers.x))
        const load = 0.37 + 0.63 * Math.abs(s.edge)
        for (let k = 0; k < 10; k++) {
          const h = hash(seed + Math.imul(s.tick, 0x52aab) + k * 1789)
          const u = (h & 1023) / 1024,
            v = ((h >>> 10) & 1023) / 1024
          if (touch > 0.01 && k >= 7) {
            const outward = Math.sign(fingers.x) * age * (0.49 + 2.6 * v)
            const away = age * (0.17 + 0.067 * s.speed)
            const rise = age * (0.64 + 2.24 * u - 0.5 * age * this.world.spec.gravity)
            if (rise > 0)
              this.put(
                s.x + (fingers.x + outward) * s.sx - (fingers.z + away) * s.sz,
                this.world.sea + 0.016 + rise,
                s.z + (fingers.x + outward) * s.sz + (fingers.z + away) * s.sx,
                0.027 + 0.047 * v,
                -6 - u,
                touch * s.skim * (1 - smooth(0.035, 0.26, age)) * (0.67 + 0.27 * v),
              )
            continue
          }
          const sign = k % 2 ? 1 : -1
          const force = (1 - 0.58 * sign * s.edge) * load
          const out = sign * (0.104 + 0.073 * v + age * (1.9 + u * 3.9) * (0.7 + force))
          const rear = 0.116 + age * (1.25 + v * 0.145 * s.speed)
          const height = age * (0.79 + u * 3.76 * force - 0.5 * age * this.world.spec.gravity)
          if (height < 0) continue
          this.put(
            leadX + out * s.dx + rear * s.dz,
            this.world.sea + 0.024 + height,
            leadZ + out * s.dz - rear * s.dx,
            0.022 + 0.053 * v,
            k % 3 === 0 ? -6 - u : 0,
            (1 - smooth(0.093, 0.42, age)) * s.skim * (0.39 + 0.53 * u),
          )
        }
        continue
      }
      if (s.swim > 0.04) {
        const pressure = smooth(0.6, 9.3, Math.hypot(s.speed, s.vy))
        const surge =
          smooth(1.3, 7.5, Math.abs(s.vy)) *
          (1 - smooth(0.11, 1.61, Math.abs(this.world.sea - s.y - 0.62)))
        const amount = pressure + 0.82 * s.retune + surge * 1.6
        const batch = 1 + Math.min(10, Math.floor(3.1 * amount))
        for (let k = 0; k < batch; k++) {
          const h = hash(seed + Math.imul(s.tick, 0x382cd) + k * 1213)
          const u = (h & 1023) / 1024,
            v = ((h >>> 10) & 1023) / 1024,
            f = ((h >>> 20) & 1023) / 1024
          if (u > 0.08 + amount * 0.75) continue
          const sign = h & 0x40000000 ? -1 : 1
          const side = sign * (0.09 + 0.071 * v + (k % 2 ? 0.56 * s.fabric : 0) + age * (f + 0.28))
          const drift = 0.32 + 0.5 * u + age * (0.5 + v)
          const x = s.x + side * s.sx + drift * s.sz + age * s.wx * 0.75
          const z = s.z + side * s.sz - drift * s.sx + age * s.wz * 0.75
          let y = s.y + 0.26 + 0.75 * v + age * (0.4 + 1.66 * f + s.wy * 0.63)
          const spray = surge > 0.085 && k >= 3
          if (spray)
            y = this.world.sea + age * (0.52 + f * surge * 4.6 - 0.5 * age * this.world.spec.gravity)
          else if (y >= this.world.sea) continue
          const opacity = (1 - smooth(0.095, 0.417, age)) * (spray ? surge : s.swim) * (0.46 + 0.44 * v)
          this.put(x, y, z, (0.017 + 0.039 * f) * (1 + 0.43 * age), spray ? 0 : -3, opacity)
        }
        continue
      }
      // A broken line of droplets sheds from the two corners after a
      // breach. Each one starts with the traveler's actual velocity.
      if (s.wetness > 0.16 && !reducedMotion && age < 0.4 && s.y > this.world.sea) {
        const h = hash(seed + Math.imul(s.tick, 0x6ab5d))
        const f = (h & 1023) / 1024
        const u = ((h >>> 10) & 1023) / 1024
        const v = ((h >>> 20) & 1023) / 1024
        if (f < s.wetness * 0.79) {
          const side = (h & 0x40000000 ? 1 : -1) * (0.18 + 0.21 * v + s.fabric * (0.29 + u))
          const drift = 0.31 + 0.55 * u - age * s.speed * (0.97 - 0.47 * age)
          const y =
            s.y + 0.42 + 0.61 * v + (0.68 - u + s.vy) * age - 0.5 * this.world.spec.gravity * age * age
          if (y > this.world.sea)
            this.put(
              s.x + side * s.sx + 0.55 * s.wx * age * age + drift * s.dz,
              y,
              s.z + side * s.sz + 0.55 * s.wz * age * age - drift * s.dx,
              0.017 + 0.024 * v,
              -3,
              s.wetness * (1 - smooth(0.09, 0.38, age)),
            )
        }
      }
      // An adjustment frees a little dust from the boots or the loaded
      // hem. Wind carries it away from where the gesture happened.
      if (s.retune > 0.06 && age < 0.29) {
        const h = hash(seed + Math.imul(s.tick, 0x927c1))
        const fade = s.retune * (1 - smooth(0.02, 0.29, age))
        for (let side = -1; side <= 1; side += 2) {
          const rand = ((h >>> (side > 0 ? 16 : 0)) & 65535) / 65535
          const reach = 0.155 + 0.18 * s.tune + 1.43 * s.fabric
          const drift = (reducedMotion ? 0.25 : 1) * age
          const radius = side * (reach + rand * 0.102 + drift * (0.62 + rand * 1.39))
          const height =
            0.083 +
            s.fabric * (1.12 - side * s.bank * 0.78) +
            drift * (rand * 1.46 + 0.51 - 0.27 * drift * this.world.spec.gravity)
          this.put(
            s.x + radius * s.sx + drift * s.wx * 0.35,
            s.y + height + drift * s.wy * 0.23,
            s.z + radius * s.sz + drift * s.wz * 0.35,
            (0.018 + 0.026 * rand) * (1 - age),
            1,
            fade * (0.52 + 0.46 * rand),
          )
        }
      }
      if (emission <= 0.008) continue
      const pressure = clamp(0.013 * s.speed + 0.17 * s.load + 0.54 * Math.abs(s.edge) + s.shock)
      const snowy = s.powder,
        melt = s.melt
      const count = 2 + Math.floor(pressure * (5.2 - s.ice * 3.1) + 2 * s.wet + 2.7 * snowy + 2 * melt)
      // The boot actually in the snow throws the heaviest crest. A
      // less dense cloud stays aloft while individual grains fall back.
      for (let k = 0; k < count; k++) {
        const h = hash(seed + Math.imul(s.tick, 0x75abc1) + k * 79)
        const a = (h & 1023) / 1024,
          b = ((h >>> 10) & 1023) / 1024
        const side = ((h >>> 20) & 255) / 255 < 0.5 - 0.38 * s.edge ? 1 : -1
        const foot = side > 0 ? s.b : s.a
        const impulse =
          (0.67 + 3.46 * pressure + s.shock * 2.15) *
          (0.72 + 0.39 * s.wet + 0.34 * snowy + 0.2 * melt - 0.414 * s.ice)
        const veil = (snowy > 0.3 || melt > 0.3) && k < 2
        const high = age * (a * impulse + 0.32 - 0.5 * age * this.world.spec.gravity * (veil ? 0.51 : 1))
        if (high < 0 || foot.lift > 0.03) continue
        const d = side * (b * 0.068 + age * (0.245 + b * 1.12) * impulse)
        const drift = age * (0.68 + 1.66 * b + 0.09 * s.speed)
        const opacity = emission * (1 - smooth(0.071, 0.455, age)) * (1 - 0.47 * s.rock)
        this.put(
          foot.x + s.dx * d + s.dz * drift + age * s.wx * 0.14,
          foot.y + 0.042 + high,
          foot.z + s.dz * d - s.dx * drift + age * s.wz * 0.14,
          veil
            ? (0.085 + 0.89 * age) * (0.78 + pressure)
            : (0.012 + 0.031 * b) * (0.72 + pressure + 0.42 * snowy + 0.42 * melt - 0.414 * s.ice),
          veil ? (melt > 0.3 ? -2 : -1) : 0.48 * s.rock + melt * 1.28 + 0.09 * loom,
          opacity * (veil ? 0.48 : 1),
        )
      }
    }
    // A little moving window through a periodic dust volume. The window
    // wraps only where the fade is zero. Integrate with each recorded gust.
    let ax = 0,
      ay = 0,
      az = 0
    for (let i = 0; i < Math.min(trace.count, 46); i++) {
      const s = trace.ago(i),
        factor = (1 - i / 46) * TRACE_TICKS * DT
      ax += s.wx * factor
      ay += s.wy * factor
      az += s.wz * factor
    }
    const vx = wind.x - p.vx,
      vy = wind.y - p.vy,
      vz = wind.z - p.vz
    const exposure = reducedMotion
      ? 0
      : (0.82 * smooth(9, 28, Math.hypot(vx, vy, vz)) + 0.4 * smooth(27, 79, Math.hypot(vx, vy, vz))) *
        smooth(3, 14, Math.hypot(p.vx, p.vy, p.vz))
    this.velocity.value.set(vx, vy, vz, exposure)
    const drift = time * this.world.spec.wind * 0.43
    this.flow.value.set(this.world.air.x * drift + ax, ay * 0.63, this.world.air.z * drift + az, 0)
    const cloud = this.cloud,
      sea = this.world.sea > 0,
      volume = sea ? 24 : loom ? 38 : 29
    for (let i = 0; i < (loom || sea ? 228 : 82) * 4; i += 4) {
      const offset = time * (0.2 + 0.22 * cloud[i + 3]) * (sea ? 0.41 : 1)
      const x = volume * cloud[i] + this.world.air.x * offset * this.world.spec.wind + ax - p.x
      const y = volume * cloud[i + 1] + 0.62 * Math.sin(offset * 2.73 + i) + ay - p.y
      const z = volume * cloud[i + 2] + this.world.air.z * offset * this.world.spec.wind + az - p.z
      const u = x - volume * Math.round(x / volume),
        v = y - volume * Math.round(y / volume),
        w = z - volume * Math.round(z / volume)
      const q = (u * u + v * v + w * w) / (volume * volume)
      if (q > 0.24) continue
      const suspended = sea ? smooth(0, 1.3, this.world.sea - p.y - v) : 0
      const trans = smooth(0.001, 0.012, q) * (1 - smooth(0.07, 0.24, q))
      const pulse = 0.55 + 0.45 * Math.sin(time * (1.9 + cloud[i + 3]) + i)
      this.put(
        p.x + u,
        p.y + v,
        p.z + w,
        mix(0.019, 0.079, cloud[i + 3]) * (0.73 + 0.27 * pulse) * (1 - 0.32 * suspended),
        mix(loom, 0.28, suspended),
        trans *
          (0.58 + 0.42 * pulse) *
          mix((loom ? 1 : 0.6) * clamp(0.5 + Math.abs(wind.y) * 0.055), 0.83, suspended),
      )
    }
    this.mesh.geometry.instanceCount = this.count
    this.mesh.geometry.attributes.particle.needsUpdate = true
    this.mesh.geometry.attributes.style.needsUpdate = true
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

export class Passage {
  readonly root = new Group()
  readonly tracks: Tracks
  readonly flecks: Flecks
  constructor(world: World, palette: Pigments) {
    this.tracks = new Tracks(world, palette)
    this.flecks = new Flecks(world, palette)
    this.root.add(this.tracks.mesh, this.flecks.mesh)
  }
  dispose() {
    this.tracks.dispose()
    this.flecks.dispose()
  }
}
