import {
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu'
import { attribute, cameraPosition, positionGeometry, uniform, varying } from 'three/tsl'
import type { Threshold } from '../core/threshold'
import { TAU } from '../core/math'
import { shader, type Pigments } from './materials'

// An annulus, not a full-screen effect. The opening is empty even when
// viewed from within it. A rock, ice ledge or swell can hide the rim.
const place = `
fn leaf(v:vec3f,g:vec4f,axis:vec3f)->vec3f {
  return g.xyz+g.w*vec3f(axis.x*v.x,v.y,axis.y*v.x);
}`
const light = `
fn passage(uv:vec2f,g:vec4f,axis:vec3f,eye:vec3f,scout:vec4f,clock:vec4f,power:f32,media:vec2f)->vec4f {
  let phase=axis.z;
  let time=clock.w;
  let d=distance(eye,g.xyz);
  let proximity=1.-smoothstep(41.,116.,distance(scout.xzy,g.xyz));
  let pressure=proximity*power;
  let span=length(uv);
  let n=uv/max(.0001,span);
  let grain=sin(dot(n,vec2f(32.,-61.))+phase+1.5*time)*sin(dot(n,vec2f(14.,42.))+time);
  let sweep=dot(n,vec2f(sin(.67*time+phase),cos(.67*time+phase)));
  let dry=dot(n,vec2f(cos(phase),sin(phase)));
  let split=sin(9.*dry+time*.36)+.24*grain;
  let glow=smoothstep(.04,1.,sweep);
  let wave=.007*split+.002*grain;
  let seam=span-1.+wave;
  let aa=clamp(.79*fwidth(seam),.0005,.064);
  let arc=.0022+.004*glow+.003*pressure+.0017*grain;
  let pen=1.-smoothstep(arc,arc+aa,abs(seam));
  let ink=1.-smoothstep(.007,.013+aa,abs(seam+.005));
  let lift=.027-.034*sweep+.012*split;
  let broken=smoothstep(.087,.72,split*.8+.39*grain);
  let leaf=(1.-smoothstep(.0008,.003+aa,abs(seam-lift)))*broken;
  let fringe=(1.-smoothstep(.0006,.0023+aa,abs(seam+.067-.052*dry)))*glow;
  let spark=(1.-smoothstep(.0,.0044+aa,abs(seam+.081+.038*split)))*smoothstep(.62,1.,grain);
  let halo=exp(-abs(seam)*(46.-12.*pressure));
  let wash=exp(-abs(seam+.016*split)*12.)*smoothstep(.0,.77,split+.071);
  let gold=mix(vec3f(.968,.382,.054),vec3f(1.48,1.22,.55),.5+.49*glow);
  let pearl=vec3f(1.65,1.61,1.18);
  let core=clamp(pen+.9*leaf+fringe+spark,0.,1.);
  let c=mix(vec3f(.528,.139,.034),gold,clamp(.46+core+.32*pressure-.34*ink,0.,1.));
  let color=mix(c,pearl,core*(.44+.48*glow)+pressure*.18);
  let weight=core*.85+ink*.63+.58*halo+.14*wash+pressure*(.28*wash+.96*halo);
  let air=(1.-smoothstep(315.,592.,d))*smoothstep(.0,.158,1.21-span)*smoothstep(.75,.9,span);
  // Distance through water dulls a crossing just like its stone arch.
  // Fold in the real height on the ring, even if only one arc is wet.
  let height=g.y+uv.y*g.w;
  let wet=max(.0,media.x-min(height,eye.y));
  let depth=d*clamp(wet/max(.01,abs(height-eye.y)),0.,1.)*step(.01,media.x);
  let ray=exp(-depth*vec3f(.041,.019,.012));
  let light=mix(vec3f(.029,.69,.76),color,ray);
  return vec4f(light,air*exp(-.027*depth)*clamp(weight*(.69+.22*proximity+.47*pressure),0.,.99));
}
`

export class Thresholds {
  private center = new InstancedBufferAttribute(new Float32Array(4 * 121), 4).setUsage(DynamicDrawUsage)
  private axis = new InstancedBufferAttribute(new Float32Array(3 * 121), 3).setUsage(DynamicDrawUsage)
  private active: Threshold[] = []
  private power = uniform(0)
  private used = 0
  private dirty = false
  readonly mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  constructor(p: Pigments) {
    const g = new InstancedBufferGeometry()
    const vertices = [],
      indices = []
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * TAU
      for (const r of [0.73, 1.22]) vertices.push(r * Math.cos(a), r * Math.sin(a), 0)
      const j = 2 * i,
        k = 2 * ((i + 1) % 96)
      indices.push(j, j + 1, k, k, j + 1, k + 1)
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3))
    g.setAttribute('throat', this.center)
    g.setAttribute('channel', this.axis)
    g.setIndex(indices)
    const v = attribute('throat', 'vec4'),
      a = attribute('channel', 'vec3')
    const m = new MeshBasicNodeMaterial({
      side: DoubleSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: false,
    })
    m.positionNode = shader<'vec3'>(place, positionGeometry, v, a)
    m.colorNode = shader<'vec4'>(
      light,
      varying(positionGeometry.xy),
      v,
      a,
      cameraPosition,
      p.scout,
      p.climate,
      this.power,
      p.media,
    )
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1.5
  }
  begin(power: number) {
    this.power.value = power
    this.used = 0
    this.dirty = false
  }
  add(g: Threshold) {
    const i = this.used++
    if (this.active[i] === g) return
    this.active[i] = g
    this.dirty = true
    this.center.setXYZW(i, g.x, g.y, g.z, g.radius)
    this.axis.setXYZ(i, g.ax, g.az, ((g.code & 65535) * TAU) / 65536)
  }
  finish() {
    this.mesh.geometry.instanceCount = this.used
    if (this.dirty) this.center.needsUpdate = this.axis.needsUpdate = true
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
