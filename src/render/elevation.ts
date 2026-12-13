import { fractureField } from './caldera'
import { StorageBufferAttribute, Vector4, type WebGPURenderer, type Node } from 'three/webgpu'
import {
  Fn,
  float,
  instanceIndex,
  int,
  max,
  mix,
  positionGeometry,
  storage,
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
  wgslFn,
} from 'three/tsl'
import type { World } from '../core/world'
import { Sunlight } from './sunlight'

// One slot per patch. Both sides of a boundary use the same integer
// lattice. Two samples of overlap are enough for the coarse central difference.
export const CELLS = 24
export const SIDE = CELLS + 1
export const HALO = SIDE + 4
export const STRIDE = Math.ceil((HALO * HALO) / 64) * 64
export const CAPACITY = 64 + 8 * 48

// Each odd boundary vertex can belong to just one edge. Fold it
// before computing the parent morph, normal or storage address. This
// makes all nine edge layouts share one instanced draw per pass.
const stitch = wgslFn<Node[]>(`
fn stitchVertex(v:vec3f,tile:vec4f)->vec3f {
  let index=u32(tile.w);
  let edge=index & u32(v.y);
  let x=v.x-select(0.,1.,(edge & 12u)!=0u);
  let z=v.z-select(0.,1.,(edge & 3u)!=0u);
  let address=f32(index & ~15u)+x+2.+(z+2.)*${HALO}.;
  return vec3f(x,address,z);
}`)

// Float32 translation of World.bed. Keep the CPU collision evaluator as
// the reference. The development probe checks this kernel by GPU readback.
const bedCode = `
fn deposit(xz:vec2f,seed:u32,law:vec4f,rock:vec4f,scale:f32,remaining:f32,mantle:vec4f,ice:vec4f,w0:vec4f,w1:vec4f,w2:vec4f,w3:vec4f,w4:vec4f,w5:vec4f)->f32{
 let wind=law.xy;
 let shear=law.z;
 let warp=law.w;
 let erosion=rock.x;
 let hardness=rock.y;
 let basin=rock.z;
 let uv=xz*rock.w;
 let offset=uv-shear*dot(uv,wind)*wind;
 let u=offset.x;
 let v=offset.y;
 let a=u+warp*(.19*field2(1.65*offset,seed+2u)+.085*sin(v*4.3+w0.z));
 let b=v+warp*(.17*field2(vec2f(v,-u)*1.88,seed+3u)+.077*sin(u*4.9+w1.z));
 let ab=vec2f(a,b);
 let p=harmonic(ab,w0)+harmonic(ab,w1)+harmonic(ab,w2)+harmonic(ab,w3)+harmonic(ab,w4)+harmonic(ab,w5);
 let region=field2(offset*.77,seed+4u);
 let fluting=field2(ab*5.2,seed+5u);
 let fine=field2(ab*14.3,seed+6u);
 let weather=1.-erosion;
 let raw=p+.42*region-basin+weather*(.137*fluting+.047*fine)+regional(ab,mantle.xy,seed,fluting,erosion);
 if(raw<=0.){
   let old=resistant(offset,wind,seed,raw,fluting,fine,remaining,raw*.45);
   let base=scale*faultBlock(offset,seed,mantle.z,hardness,erosion,fluting,fine,old,mantle.w);
   return formShelf(xz,wind,seed,ice,rock.w,base,fluting,fine,region,mantle.y);
 }
 let bank=raw*raw/(.44+raw);
 let stratum=smoothstep(.17,.57,raw);
 let fault=field2(vec2f(a*3.1+v*.46,b*2.7),seed+7u)+.21*fluting+.07*fine;
 let cap=smoothstep(.35,.78,raw+.08*fluting);
 let weak=weather*(.24*fluting+.09*fine+.17*region);
 let crag=cap*(smoothstep(.19,.53,fault)*.47+smoothstep(.48,.57,fault)*.18)*(.42+weather)*(.32+.83*hardness);
 let shelf=stratum*(.53+.15*region)+.14*bank+
   .29*smoothstep(.38,.48,raw+.025*fine)+
   .09*smoothstep(.55,.604,raw+.026*fluting)+.12*smoothstep(.83,1.12,raw);
 let strata=mix(bank,shelf,hardness)+cap*weak+crag;
 let tip=max(0.,strata-1.12);
 let old=resistant(offset,wind,seed,raw,fluting,fine,remaining,strata-hardness*tip*tip/(.18+tip));
 let base=scale*faultBlock(offset,seed,mantle.z,hardness,erosion,fluting,fine,old,mantle.w);
 return formShelf(xz,wind,seed,ice,rock.w,base,fluting,fine,region,mantle.y);
}
// Mirrored in core/province.ts. 'offset' is aligned to the prevailing shear.
fn faultBlock(offset:vec2f,seed:u32,stress:f32,hardness:f32,age:f32,flute:f32,grain:f32,base:f32,datum:f32)->f32{
 if(stress<=0.||base<=datum){return base;}
 let uv=vec2f(.566*offset.x+.237*offset.y,.566*offset.y-.237*offset.x);
 let h=wordAt(vec2i(floor(uv)),seed+197u);
 let yieldAt=f32(h&255u)/255.;
 let slip=f32(h>>24u)/255.;
 let stack=smoothstep(.46,.79,hardness)*(1.-smoothstep(.29,.63,age))*smoothstep(.12,.39,slip);
 let exposed=.73+.236*stack;
 if(yieldAt>exposed){return base;}
 let rate=f32((h>>8u)&255u)/255.;
 let angle=f32((h>>16u)&255u)/255.-.5;
 let d=fract(uv)-.5;
 let edge=max(abs(d.x),abs(d.y));
 if(edge>.477){return base;}
 let strike=d.x+.76*angle*d.y;
 let normal=d.y-.76*angle*d.x;
 let a=select(normal,strike,(h&1u)!=0u);
 let b=select(-strike,normal,(h&1u)!=0u);
 let along=a-.09*angle;
 let fracture=b+.037*flute-.093*angle+.018*grain*(1.-age);
 let end=abs(along)-(.245+.123*rate+.032*stack);
 let side=abs(fracture)-(.043+.129*slip+stack*(.024+.026*flute));
 let plane=max(max(end,side),.68*(end+side+.052));
 let joint=abs(b-.52*a+.21*angle+.018*grain-.094);
 let dist=max(plane,-.162+stack*(.12+.079*rate)-joint);
 if(dist>=.157){return base;}
 let crossing=abs(a+.48*b-.223*angle-.015*flute);
 let notch=smoothstep(.008+.036*rate,.049+.045*rate,crossing);
 let split=smoothstep(.11,.61,slip+.37*hardness)*(1.-notch);
 let retreat=age*.037;
 let skirt=1.-smoothstep(.013,.157,dist);
 let stair=1.-smoothstep(.038,.081+retreat,dist+.013*grain);
 let cap=1.-smoothstep(-.009,.024+retreat,dist);
 let upper=1.-smoothstep(-.029,-.015,dist+.014*flute);
 let layer=.16*skirt+.19*stair+.54*cap+.11*upper;
 let pitch=.87*along*(rate-.45)+.11*b;
 let displacement=stack*(.6+.89*slip+.37*angle);
 let lift=(.41+rate*.87+.28*hardness+displacement+pitch+.029*flute+.007*grain)*layer;
 let root=stress*(1.-smoothstep(exposed-.32,exposed,yieldAt))*(1.-smoothstep(.35,.477,edge));
 let rock=lift*(1.-.98*split);
 let blend=root*skirt*(1.-.64*split)*smoothstep(0.,.104+.17*age-.07*stack,base-datum);
 return mix(base,max(base,rock),blend);
}
// Kept with Reef.deposit and Reef.channel. The same stream phase
// decides where a current runs and where there is room to grow.
fn pinnacle(uv:vec2f,seed:u32,flute:f32,fine:f32)->f32{
 let ab=uv*4.31+vec2f(.09*flute,.068*fine);
 let word=wordAt(vec2i(floor(ab)),seed+267u);
 if ((word&255u)<82u){return 0.;}
 let x=fract(ab.x)-.41-.165*f32((word>>8u)&255u)/255.;
 let z=fract(ab.y)-.347-.108*f32((word>>16u)&255u)/255.;
 if(abs(x)>.406||z < -.34||z>.54){return 0.;}
 let arc=x+.31*z*select(-1.,1.,(word&1u)!=0u);
 let cap=max(max(abs(arc)*.77,abs(z)),.61*(abs(arc)+abs(z)))-.176;
 let spur=max(abs(arc+.086),abs(z-.231)*1.31)-.093;
 let radius=min(cap,spur+.016)+.015*fine;
 let weight=f32(word>>24u)/255.;
 let foot=1.-smoothstep(.027,.133,radius);
 let column=1.-smoothstep(-.01,.062,radius);
 let high=1.-smoothstep(-.043,-.009,radius);
 let flare=.21*foot+.592*column+.197*high;
 return flare*(.62+.38*weight)*(1.-.32*smoothstep(.107,.252,z))*(1.-smoothstep(.34,.406,abs(x)));
}
fn depositReef(xz:vec2f, wind:vec2f, seed:u32, ice:vec4f, frequency:f32, bed:f32, flute:f32, fine:f32, region:f32)->f32{
 let depth=ice.y-max(0.,bed);
 if(depth<=3.2){return bed;}
 let u=dot(xz,wind)*frequency;
 let v=dot(xz,vec2f(-wind.y,wind.x))*frequency;
 let phi=f32(seed&255u)*.02454;
 let theta=f32((seed>>8u)&255u)*.02454;
 let angle=19.8*v+1.48*sin(7.21*u+phi)-.56*sin(15.71*u-5.73*v+theta)+1.11*sin(6.53*v+theta)+.47*sin(3.21*u+7.13*v);
 let flow=cos(angle);
 let lee=1.-smoothstep(.04,.78,flow);
 let mass=.68*flute+.32*fine+.33*region-.15*flow;
 let base=smoothstep(-.61,.13,mass);
 let rim=smoothstep(-.24,.07,mass)*(1.-.76*smoothstep(.24,.58,mass));
 let cup=smoothstep(-.46,.48,fine)*smoothstep(-.37,.15,mass);
 let height=ice.z*smoothstep(3.2,9.7,depth)*min(53.,depth-1.83);
 let tall=ice.w*smoothstep(3.2,13.,depth)*min(64.,depth-1.94);
 let chimney=tall*(.19+.81*lee)*pinnacle(vec2f(u,v),seed,flute,fine);
 let crown=height*(.093*base+lee*(.64*rim+.238*cup));
 let crest=crown+chimney*(1.-crown/max(1.,depth-1.5));
 return bed+crest+max(0.,-bed)*smoothstep(0.,.42,crest);
}
// Keep the bevel, submerged heel and freeboard in sync with World.shelf.
fn formShelf(xz:vec2f,wind:vec2f,seed:u32,ice:vec4f,frequency:f32,raw:f32,flute:f32,fine:f32,region:f32,heat:f32)->f32{
 var bed=raw;
 if(bed < 0. && heat > .61){
   let depth=-bed;
   let skin=coolingJoints(xz,seed).x;
   let cool=smoothstep(.61,.93,heat)*smoothstep(0.,3.8,depth);
   let ledge=.76+3.68*smoothstep(-.59,.48,flute+.23*fine+.23*region);
   let lift=depth*smoothstep(.031,.28,skin)+ledge*smoothstep(.223,.51,skin);
   return bed+cool*lift;
 }
 if(ice.z+ice.w>0.){bed=depositReef(xz,wind,seed,ice,frequency,bed,flute,fine,region);}
 let pack=ice.x;
 let sea=ice.y;
 if(pack<=0. || bed>=sea+6.){return bed;}
 let unit=43.+.076/frequency;
 let u=dot(xz,wind)*.89/unit+.094*flute+.067*fine;
 let v=dot(xz,vec2f(-wind.y,wind.x))*1.21/unit+.24*region-.058*fine;
 let uv=vec2f(u,v);
 let address=vec2i(floor(uv));
 var side=-10.;
 for(var dz=-1;dz<=1;dz++){
  for(var dx=-1;dx<=1;dx++){
    let shift=vec2i(dx,dz);
    let h=wordAt(address+shift,seed+173u);
    let local=fract(uv)-vec2f(shift)-.245-.51*vec2f(f32(h&255u),f32((h>>8u)&255u))/255.;
    let axis=f32((h>>16u)&255u)/255.-.5;
    let r=.145+.419*f32(h>>24u)/255.;
    let ax=abs(local.x+.63*axis*local.y);
    let az=abs(local.y-.63*axis*local.x);
    let cut=max(max(ax,az),max(.69*(ax+az),abs(.87*local.x-.58*local.y)-.055));
    side=max(side,r-cut);
  }
 }
 let edge=(side-.187*(1.-pack)-.76*(1.-smoothstep(.0,.35,pack))+.051*flute+.087*region+.008*fine)*unit;
 if(edge<=-6.1){return bed;}
 let lip=smoothstep(-.59,.66,flute+.46*fine);
 let cap=(.33+1.1*lip+.068*fine+.083*region)*(.4+.6*pack);
 let face=smoothstep(-1.59+.99*lip,1.53-.94*lip,edge);
 let base=smoothstep(-6.1,-.53,edge);
 let heel=1.-smoothstep(-.53,1.69,edge);
 let delta=sea+face*cap-.74*heel-bed;
 let width=0.68+0.77*pack;
 let pressure=max(0.,width-abs(delta));
 return bed+base*(max(0.,delta)+pressure*pressure*(.25/width));
}
fn regional(ab:vec2f,laws:vec2f,seed:u32,flute:f32,age:f32)->f32{
 if (laws.x==0.){return 0.;}
 let uv=vec2f(ab.x*.246+ab.y*.107,ab.y*.246-ab.x*.107);
 let ij=vec2i(floor(uv));
 let h=wordAt(ij,seed+53u);
 let loc=fract(uv);
 let fx=loc.x-.31-.38*f32(h&255u)/255.;
 let fz=loc.y-.31-.38*f32((h>>8u)&255u)/255.;
 if (fx*fx+fz*fz>.34){return 0.;}
 let shape=f32((h>>16u)&63u)/63.;
 let phase=f32((h>>22u)&31u)/31.;
 let tilt=f32(h>>27u)/31.;
 let dx=fx+.6*(tilt-.5)*fz;
 let dz=fz*(.933+shape*.839);
 let r=sqrt(dx*dx+dz*dz)+.017*flute*(1.-age);
 let c=r/(.201+.17*phase);
 if(c>=1.13){return 0.;}
 let border=min(loc,1.-loc);
 let edge=smoothstep(0.,.134,min(border.x,border.y));
 let rise=1.-smoothstep(.342,1.13,c);
 let crater=1.-smoothstep(.076,.568,c);
 let collapse=smoothstep(.33,.9,shape+.6*laws.y);
 let gap=smoothstep(.07,.94,.39+.54*tilt-1.42*dx+.64*flute);
 let head=1.44*rise*(.37+.63*gap)-crater*(.29+1.91*collapse);
 let dip=(1.-smoothstep(.58,1.02,c))*(.59+.34*flute);
 return laws.x*edge*mix(-dip,head,smoothstep(.043,.39,tilt+.23*laws.y));
}
fn harmonic(ab:vec2f,w:vec4f)->f32{return sin(dot(ab,w.xy)+w.z)*w.w;}
fn resistant(uv:vec2f,wind:vec2f,seed:u32,raw:f32,fluting:f32,fine:f32,remaining:f32,bed:f32)->f32{
 if(remaining<=0.||raw<=-.54||raw>=.56){return bed;}
 let axis=vec2f(dot(uv,wind),uv.y*wind.x-uv.x*wind.y)*2.43+vec2f(.037,.033)*fluting;
 let word=wordAt(vec2i(floor(axis)),seed+9u);
 if((word&255u)>134u){return bed;}
 let dx=fract(axis.x)-.4-.122*f32((word>>8u)&255u)/255.+.012*fine;
 let dz=fract(axis.y)-.356-.186*f32((word>>16u)&255u)/255.;
 let strength=f32((word>>24u)&127u)/127.;
 let width=.063+.050*strength;
 let y=dz*select(-1.,1.,(word>>31u)!=0u);
 let broad=max(max(abs(dx)-.099,abs(y)-width),(abs(dx)+abs(y)-width-.153)*.71);
 let broken=max(abs(dx+.041)-.067,abs(y-.183)-.045);
 let d=min(broad,broken+.019);
 let lee=max(0.,dx)*.46;
 let ridge=.20*(1.-smoothstep(.002,.157+lee,d))+.64*(1.-smoothstep(-.004,.043,d))+.16*(1.-smoothstep(-.028,-.006,d));
 let cap=(.205+.362*strength)*ridge*(1.-.35*smoothstep(.102,.183,y));
 let border=min(fract(axis),1.-fract(axis));
 let fade=smoothstep(.0,.089,min(border.x,border.y));
 let rock=fade*remaining*smoothstep(-.54,-.13,raw)*(1.-smoothstep(.11,.56,raw));
 return bed+rock*(max(0.,cap-max(0.,bed))+.037*ridge);
}
fn wordAt(ij:vec2i,seed:u32)->u32{
 let c=bitcast<vec2u>(ij);
 var word=seed^(c.x*0x1635d1b3u)^(c.y*0xd8163841u);
 word=(word^(word>>16u))*0x7feb352du;
 word=(word^(word>>15u))*0x846ca68bu;
 return word^(word>>16u);
}
fn lattice(ij:vec2i,seed:u32)->f32{
 return f32(wordAt(ij,seed))*4.656612873077393e-10-1.;
}
fn field2(xz:vec2f,seed:u32)->f32{
 let i=vec2i(floor(xz));
 let a=fract(xz);
 let t=a*a*a*(a*(a*6.-15.)+10.);
 let lo=mix(lattice(i,seed),lattice(i+vec2i(1,0),seed),t.x);
 let hi=mix(lattice(i+vec2i(0,1),seed),lattice(i+vec2i(1,1),seed),t.x);
 return mix(lo,hi,t.y);
}
`

const foldCode = `
fn foldFloor(xz:vec2f,wind:vec2f,shape:vec4f,coast:vec4f,turn:vec4f) -> f32{
 let uv=vec2f(dot(xz,wind),dot(xz,vec2f(-wind.y,wind.x)))*shape.x;
 var p=uv+.12*shape.y*sin(uv.yx*vec2f(1.63,1.72)+turn.xw)+turn.yz;
 let broad=.37*sin(2.07*p.x+.3*p.y)+.26*sin(2.48*p.y-.31*p.x+turn.x);
 var amplitude=.82;
 var vol=0.;
 for(var i=0;i<4;i++){
   let f=2.*abs(fract(p)-vec2f(.5));
   let metric=mix(max(f.x,f.y),length(f),shape.z);
   let rim=smoothstep(.227,.371,metric)*(1.-smoothstep(.59,.83,metric));
   let face=1.-smoothstep(.11,.77,metric);
   vol+=amplitude*(.63*rim+(.21+.51*shape.z)*face);
   p=3.*p+vec2f(.071,-.06)*shape.y;
   amplitude*=.276+.092*shape.w;
 }
 return .81*coast.x+coast.y*(vol+.66*broad-coast.z-.325);
}`

export class HeightAtlas {
  private readonly data = new StorageBufferAttribute(new Float32Array(CAPACITY * STRIDE), 1)
  private readonly jobs = new StorageBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  private readonly heights = storage(this.data, 'float', this.data.count).toReadOnly()
  readonly sunlight: Sunlight
  private readonly kernel
  private pending = 0
  constructor(w: World) {
    const work = storage(this.jobs, 'vec4', CAPACITY).toReadOnly()
    const dest = storage(this.data, 'float', this.data.count)
    const { spec: s } = w
    const seed = uniform(s.seed, 'uint')
    const laws = uniform(new Vector4(w.air.x, w.air.z, w.shear, s.warp))
    const strata = uniform(new Vector4(s.erosion, s.hardness, s.basin, 1 / s.wavelength))
    const scale = uniform(w.heightScale)
    const remaining = uniform(w.remnants)
    const mantle = uniform(new Vector4(s.uplift, s.geothermal, w.stress, w.faultLine))
    const ice = uniform(new Vector4(w.pack, w.sea, w.reef.growth, w.reef.mineral))
    const waves = Array.from({ length: 6 }, (_, i) => uniform(new Vector4().fromArray(w.waves, i * 4)))
    const deposit = wgslFn<Node[]>(bedCode + fractureField)
    const fold = wgslFn<Node[]>(foldCode)
    const shape = uniform(new Vector4(1 / (w.recurrence?.pitch ?? 1), s.warp, s.roundness, s.recursion))
    const coast = uniform(new Vector4(w.sea, w.heightScale, s.basin, 0))
    const turn = uniform(new Vector4(w.waves[2], w.waves[6], w.waves[10], w.waves[14]))
    const bed = (coords: Node<'vec2'>) =>
      w.recurrence
        ? (fold(coords, laws.xy, shape, coast, turn) as Node<'float'>)
        : (deposit(coords, seed, laws, strata, scale, remaining, mantle, ice, ...waves) as Node<'float'>)
    this.sunlight = new Sunlight(w, bed)
    this.kernel = Fn(() => {
      const tile = work.element(instanceIndex.div(uint(STRIDE))).toVar()
      const id = instanceIndex.mod(uint(STRIDE))
      const uv = vec2(float(id.mod(uint(HALO))), float(id.div(uint(HALO)))).sub(2)
      const coords = tile.xy.add(uv.mul(tile.z))
      const y = bed(coords)
      dest.element(uint(tile.w).add(id)).assign(y)
    })()
      .computeKernel([64])
      .setName('Synthesize changed terrain')
  }
  fill(x: number, z: number, step: number, slot: number) {
    const j = this.pending++ * 4,
      a = this.jobs.array
    a[j] = x
    a[j + 1] = z
    a[j + 2] = step
    a[j + 3] = slot * STRIDE
  }
  flush(r: WebGPURenderer) {
    this.sunlight.flush(r)
    const tiles = this.pending
    if (!tiles) return 0
    this.jobs.needsUpdate = true
    r.compute(this.kernel, [this.pending * (STRIDE / 64), 1, 1])
    this.pending = 0
    return tiles
  }
  reset() {
    this.pending = 0
  }
  vertex(tile: Node<'vec4'>) {
    return stitch(positionGeometry, tile) as Node<'vec3'>
  }
  // Match sampleTile exactly. Odd vertices converge to a parent edge, not
  // a bilinear surface, to keep the diagonals closed through an LOD change.
  surface(tile: Node<'vec4'>, vertex: Node<'vec3'>, phase: Node<'float'>) {
    const pitch = tile.z
    const address = int(vertex.y)
    const delta = int(vertex.x.mod(2)).sub(int(vertex.z.mod(2)).mul(int(HALO)))
    const a = address.sub(delta),
      b = address.add(delta)
    const data = this.heights
    const y = (i: Node<'int'>) => max(data.element(i), 0)
    const avg = (offset: number) =>
      y(a.add(int(offset)))
        .add(y(b.add(int(offset))))
        .mul(0.5)
    const diff = (di: number) => {
      const normal = y(address.sub(int(di))).sub(y(address.add(int(di))))
      const coarse = avg(-2 * di)
        .sub(avg(2 * di))
        .mul(0.5)
      return mix(normal, coarse, phase).div(pitch.mul(2))
    }
    const elevation = mix(y(address), avg(0), phase)
    const bed = mix(data.element(address), data.element(a).add(data.element(b)).mul(0.5), phase)
    const coords = tile.xy.add(vertex.xz.mul(pitch))
    return { position: vec3(coords.x, elevation, coords.y), field: vec4(diff(1), diff(HALO), bed, pitch) }
  }
  async read(r: WebGPURenderer) {
    return new Float32Array(await r.getArrayBufferAsync(this.data))
  }
  dispose() {
    this.sunlight.dispose()
    this.kernel.dispose()
    this.jobs.dispose()
    this.data.dispose()
  }
}
