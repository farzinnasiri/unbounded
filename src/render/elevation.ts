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

// One slot per patch. Both sides of a boundary use the same integer
// lattice. Two samples of overlap are enough for the coarse central difference.
export const CELLS = 24
export const SIDE = CELLS + 1
export const HALO = SIDE + 4
export const STRIDE = Math.ceil((HALO * HALO) / 64) * 64
export const CAPACITY = 64 + 6 * 48

// Float32 translation of World.bed. Keep the CPU collision evaluator as
// the reference. The development probe checks this kernel by GPU readback.
const bedCode = `
fn deposit(xz:vec2f,seed:u32,law:vec4f,rock:vec4f,scale:f32,w0:vec4f,w1:vec4f,w2:vec4f,w3:vec4f,w4:vec4f,w5:vec4f)->f32{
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
 let raw=p+.42*region-basin+weather*(.137*fluting+.047*fine);
 if(raw<=0.){return raw*scale*.45;}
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
 return scale*(strata-hardness*tip*tip/(.18+tip));
}
fn harmonic(ab:vec2f,w:vec4f)->f32{return sin(dot(ab,w.xy)+w.z)*w.w;}
fn lattice(ij:vec2i,seed:u32)->f32{
 let c=bitcast<vec2u>(ij);
 var word=seed^(c.x*0x1635d1b3u)^(c.y*0xd8163841u);
 word=(word^(word>>16u))*0x7feb352du;
 word=(word^(word>>15u))*0x846ca68bu;
 return f32(word^(word>>16u))*4.656612873077393e-10-1.;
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

export class HeightAtlas {
  private readonly data = new StorageBufferAttribute(new Float32Array(CAPACITY * STRIDE), 1)
  private readonly jobs = new StorageBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  private readonly heights = storage(this.data, 'float', this.data.count).toReadOnly()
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
    const waves = Array.from({ length: 6 }, (_, i) => uniform(new Vector4().fromArray(w.waves, i * 4)))
    const deposit = wgslFn<Node[]>(bedCode)
    this.kernel = Fn(() => {
      const tile = work.element(instanceIndex.div(uint(STRIDE))).toVar()
      const id = instanceIndex.mod(uint(STRIDE))
      const uv = vec2(float(id.mod(uint(HALO))), float(id.div(uint(HALO)))).sub(2)
      const coords = tile.xy.add(uv.mul(tile.z))
      const y = deposit(coords, seed, laws, strata, scale, ...waves) as Node<'float'>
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
    if (!this.pending) return
    this.jobs.needsUpdate = true
    r.compute(this.kernel, [this.pending * (STRIDE / 64), 1, 1])
    this.pending = 0
  }
  reset() {
    this.pending = 0
  }
  // Match sampleTile exactly. Odd vertices converge to a parent edge, not
  // a bilinear surface, to keep the diagonals closed through an LOD change.
  surface(tile: Node<'vec4'>, phase: Node<'float'>) {
    const pitch = tile.z
    const address = int(tile.w.add(positionGeometry.y))
    const delta = int(positionGeometry.x.mod(2)).sub(int(positionGeometry.z.mod(2)).mul(int(HALO)))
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
    const coords = tile.xy.add(positionGeometry.xz.mul(pitch))
    return { position: vec3(coords.x, elevation, coords.y), field: vec4(diff(1), diff(HALO), bed, pitch) }
  }
  async read(r: WebGPURenderer) {
    return new Float32Array(await r.getArrayBufferAsync(this.data))
  }
  dispose() {
    this.kernel.dispose()
    this.jobs.dispose()
    this.data.dispose()
  }
}
