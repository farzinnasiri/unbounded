import {
  BufferAttribute,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  DynamicDrawUsage,
  Mesh,
  DoubleSide,
  MeshBasicNodeMaterial,
} from 'three/webgpu'
import { attribute, cameraPosition, positionGeometry, varying, positionWorld } from 'three/tsl'
import type { Formation } from '../core/recursion'
import { shader, type Pigments } from './materials'

// Narrow strokes of dust advected by the rotational or vent component
// of Recurrence.flow. The orbit radius, inclination and speed come from
// the same cell as the collision volumes. Draw only the nearest field.
const trajectory = `
fn dustStroke(uv:vec3f,g:vec4f,axis:vec4f,eye:vec3f,clock:vec4f)->vec4f {
  let index=uv.z;
  let noise=fract(.6180339*index+.873*axis.w);
  let seed=fract(.382742*index*index+axis.y);
  let tail=1.-uv.x;
  let sphere=abs(axis.z)>.01;
  let span=g.w;
  let dt=clock.w*axis.w/span;
  let long=index<4.;
  var shift=vec3f(0.);
  var dir=vec3f(0.,1.,0.);
  var strength=1.;
  if (sphere) {
    // At r=1.42*span speed is 1.57 times the convective scale.
    let radius=1.42+.37*(noise-.5);
    let r=(radius-1.42)/1.42;
    let v=1.57/(1.+11.*r*r);
    let angle=6.2831853*seed+dt*v/radius-tail*select(.091+.087*noise,1.39+.74*noise,long);
    let u=cos(angle);
    let a=sin(angle);
    let radial=vec3f(axis.x,.0,axis.y);
    let along=vec3f(-axis.y*cos(axis.z),sin(axis.z),axis.x*cos(axis.z));
    shift=span*radius*(u*radial+a*along);
    dir=u*along-a*radial;
  } else {
    // The free shaft and smaller cut-outs have 1.66 and .91 times
    // the convective scale. Let the moving tip fade on entry and exit.
    let secondary=index>=13.;
    let side=select(-.6666667,.6666667,fract(index*.287)<.46);
    let a=6.2831853*seed;
    let offset=select(vec2f(.0),vec2f(side,0.),secondary);
    let lane=offset+vec2f(cos(a),sin(a))*(.084+.128*noise)*select(1.,.32,secondary);
    let velocity=select(1.66,.91,secondary);
    let y=(fract(noise+dt*velocity/3.46)-.5)*3.46;
    shift=span*vec3f(lane.x*axis.x-lane.y*axis.y,y-tail*select(.108+.23*seed,.96,long),lane.x*axis.y+lane.y*axis.x);
    strength=1.-smoothstep(.97,1.71,abs(y));
  }
  let towardsEye=eye-(shift+g.xyz);
  let perp=cross(dir,towardsEye);
  let d=length(towardsEye);
  let width=max(.11,min(.57,d*.00177))*select(.86+seed*1.6,.68+noise*1.5,long);
  let taper=uv.x*(1.-smoothstep(.84,1.,uv.x));
  let p=g.xyz+shift+uv.y*perp/max(.001,length(perp))*width*(.19+1.57*taper);
  let opacity=strength*smoothstep(3.,16.,d)*(1.-smoothstep(230.,598.,d));
  return vec4f(p,opacity*(.39+.46*noise)*select(1.,.77,long));
}`

// Warm threads mark attracting sources. Pearl blue marks repulsion.
// Both lose contrast underwater and close to the camera.
const stroke = (attract: boolean) => `
fn dustNib(uv:vec3f,position:vec3f,fade:f32,sea:vec2f)->vec4f {
  let shape=(1.-uv.y*uv.y)*smoothstep(.0,.68,uv.x)*(1.-smoothstep(.87,1.,uv.x));
  let tip=smoothstep(.71,.95,uv.x);
  let base=${attract ? 'vec3f(1.42,.605,.183)' : 'vec3f(.161,.941,1.471)'};
  let haze=smoothstep(-1.,3.,position.y-abs(sea.x));
  return vec4f(mix(base,vec3f(1.65,1.42,1.09),tip),fade*shape*haze);
}`

export class Filings {
  private center = new InstancedBufferAttribute(new Float32Array(121 * 4), 4).setUsage(DynamicDrawUsage)
  private axis = new InstancedBufferAttribute(new Float32Array(121 * 4), 4).setUsage(DynamicDrawUsage)
  private used = 0
  private dirty = false
  private readonly speed: number
  readonly mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  constructor(p: Pigments) {
    const s = p.world.spec
    this.speed = s.recursion * s.convection
    const g = new InstancedBufferGeometry()
    const vertices = [],
      indices = []
    for (let i = 0; i < 24; i++) {
      const count = i < 4 ? 28 : 6
      for (let j = 0; j <= count; j++) {
        const start = vertices.length / 3
        vertices.push(j / count, -1, i, j / count, 1, i)
        if (j < count) indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3)
      }
    }
    g.setIndex(indices)
    g.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3))
    g.setAttribute('dustCell', this.center)
    g.setAttribute('dustAxis', this.axis)
    const m = new MeshBasicNodeMaterial({
      transparent: true,
      side: DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    })
    const path = shader<'vec4'>(
      trajectory,
      positionGeometry,
      attribute('dustCell', 'vec4'),
      attribute('dustAxis', 'vec4'),
      cameraPosition,
      p.climate,
    )
    m.positionNode = path.xyz
    m.colorNode = shader<'vec4'>(
      stroke(s.polarity >= 0),
      varying(positionGeometry),
      positionWorld,
      varying(path.w),
      p.media,
    )
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1.3
  }
  begin() {
    this.used = 0
    this.dirty = false
  }
  add(a: Formation) {
    if (!this.speed) return
    const i = this.used++
    if (this.center.getX(i) === Math.fround(a.x) && this.center.getZ(i) === Math.fround(a.z)) return
    this.dirty = true
    this.center.setXYZW(i, a.x, a.y, a.z, a.span)
    this.axis.setXYZW(i, a.ax, a.az, a.orbs ? a.inclination : 0, this.speed)
  }
  finish() {
    this.mesh.geometry.instanceCount = this.used
    if (this.dirty) {
      this.axis.needsUpdate = this.center.needsUpdate = true
    }
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
