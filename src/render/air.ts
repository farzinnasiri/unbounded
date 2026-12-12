import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu'
import { attribute, cameraPosition, positionWorld } from 'three/tsl'
import type { World } from '../core/world'
import { cell, clamp, random, v3, TAU } from '../core/math'
import { shader, type Pigments } from './materials'

// Integrate both ways from an Eulerian sample. The moving lines are phase
// fronts. A parcel takes ds / |wind| seconds to reach the next station.
const stations = 37,
  ribs = 7,
  streams = 4,
  side = 96,
  half = 3
const stride = stations * ribs
const index: number[] = []
for (let j = 0; j < streams; j++)
  for (let i = 1; i < stations; i++)
    for (let k = 1; k < ribs; k++) {
      const a = j * stride + i * ribs + k
      index.push(a, a - 1, a - ribs, a - ribs, a - 1, a - 1 - ribs)
    }
const veil = `
fn loom(p:vec3f,eye:vec3f,f:vec4f,life:vec4f,climate:vec4f,focus:vec2f) -> vec4f {
  let dist=distance(eye,p);
  let u=f.x;
  let v=f.y;
  let time=climate.w;
  let up=smoothstep(.35,5.,f.z);
  let down=smoothstep(.6,4.2,-f.z);
  let speed=clamp(f.w*.122,0.,1.);
  let phase=life.x;
  let seed=life.y;
  // Fade by emission point too, so no distant tip can appear when its
  // parent cell enters the scrolling window at three cells of separation.
  let coverage=1.-smoothstep(196.,285.,distance(life.zw,focus));
  let view=smoothstep(3.,25.,dist)*(1.-smoothstep(154.,281.,dist));
  let window=smoothstep(.0,.28,v)*(1.-smoothstep(.72,1.,v));
  let drift=sin(10.*v+.17*time+seed*3.)*.085+sin(7.*u+16.*v-.22*time)*.039;
  let fold=u+drift+sin(18.*v+seed*6.)*.11;
  let stripe=fold*24.4+sin(u*14.+v*9.)*.65;
  let grain=abs(fract(stripe)-.5);
  let width=clamp(fwidth(stripe),.01,.57);
  let fine=(1.-smoothstep(.009,.051+width,grain))*(1.-smoothstep(.04,.51,width));
  let flow=phase-time;
  let ridge=abs(fold+.27*sin(6.6*v+seed));
  let glint=1.-smoothstep(.002,.012+fwidth(ridge),ridge);
  let core=exp(-ridge*5.7);
  let second=exp(-abs(fold-.51)*32.);
  let pulse=.5+.5*cos(flow*.67+12.*u+seed*3.);
  let beam=smoothstep(.67,.996,pulse)*smoothstep(.15,.91,.5+.5*cos(24.*u+3.*v+seed));
  let fringe=1.-smoothstep(.47,1.,abs(u));
  let ripples=smoothstep(.31,.77,.5+.5*cos(17.*fold+6.*v+.25*flow+seed));
  // The strokes carry cool descending air, green level wind and the
  // warmer flashes of updrafts. Distance keeps each ink at its own value.
  let green=mix(vec3f(.005,.46,.39),vec3f(.062,.995,.675),core);
  var c=mix(green,vec3f(.84,.72,.084),up*.96);
  c=mix(c,vec3f(.015,.195,.716),down*.94);
  let highlight=mix(vec3f(.677,1.,.648),vec3f(1.,.945,.389),up);
  c=mix(c,highlight,clamp(glint*.97+fine*.20+beam*.28+second*.46,0.,1.));
  var alpha=(.043+core*.29+glint*.56+second*.28+fine*.129+beam*.26+.096*ripples)*(.81+.29*pulse);
  alpha*=window*view*coverage*fringe*speed*(.86+.44*up);
  return vec4f(c*(.36+.73*climate.y),clamp(alpha,0.,.78));
}
`

class AirCell {
  readonly geo = new BufferGeometry()
  readonly points = new Float32Array(stride * streams * 3)
  readonly flow = new Float32Array(stride * streams * 4)
  readonly travel = new Float32Array(stride * streams * 4)
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  x = Infinity
  z = Infinity
  constructor(material: MeshBasicNodeMaterial) {
    this.geo.setAttribute('position', new BufferAttribute(this.points, 3))
    this.geo.setAttribute('flow', new BufferAttribute(this.flow, 4))
    this.geo.setAttribute('progress', new BufferAttribute(this.travel, 4))
    this.geo.setIndex(index)
    this.mesh = new Mesh(this.geo, material)
    this.mesh.renderOrder = 1
  }
  fill(world: World, i: number, j: number) {
    this.x = i
    this.z = j
    const rng = random(cell(world.spec.seed + 73, i, j))
    const wind = v3(),
      path = this.points,
      flow = this.flow,
      t = this.travel
    const r = (stations - 1) / 2
    for (let s = 0; s < streams; s++) {
      const originX = (i + rng()) * side,
        originZ = (j + rng()) * side
      const floor = world.height(originX, originZ)
      const altitude =
        s === 0
          ? floor + 9 + 22 * rng()
          : s === 1
            ? floor + 38 + 47 * rng()
            : s === 2
              ? world.heightScale * (0.42 + 0.59 * rng()) + 10
              : world.heightScale * (1.12 + 0.85 * rng()) + 16
      const phase = rng() * TAU
      const width = 9 + rng() * 16
      const step = 5.7 + 2.6 * rng()
      for (let dir = -1; dir <= 1; dir += 2) {
        let x = originX,
          y = altitude,
          z = originZ,
          secs = phase
        for (let l = 0; l <= r; l++) {
          const station = r + l * dir
          const a = station / (stations - 1)
          world.windAt(x, y, z, wind)
          const strength = Math.sqrt(wind.x * wind.x + wind.y * wind.y + wind.z * wind.z)
          const len = Math.sqrt(wind.x * wind.x + wind.z * wind.z)
          const tx = len > 0.01 ? wind.x / len : world.air.x
          const tz = len > 0.01 ? wind.z / len : world.air.z
          const ang = phase + Math.sin(7.7 * a + phase) * 1.02 + a * 0.75
          const sway = width * (0.79 + 0.31 * Math.sin(a * 7 + phase))
          const sx = Math.sin(ang) * sway,
            sy = Math.cos(ang) * sway
          const pitch = clamp(wind.y / (strength || 1), -0.87, 0.87)
          for (let k = 0; k < ribs; k++) {
            const id = s * stride + station * ribs + k
            const u = (2 * k) / (ribs - 1) - 1
            const bow = (u * u - 0.25) * sway * 0.46
            const across = sx * u + bow * Math.cos(ang)
            const rise = sy * u - bow * Math.sin(ang)
            path[id * 3] = x - tz * across - tx * pitch * rise
            path[id * 3 + 1] = y + rise
            path[id * 3 + 2] = z + tx * across - tz * pitch * rise
            flow[id * 4] = u
            flow[id * 4 + 1] = a
            flow[id * 4 + 2] = wind.y
            flow[id * 4 + 3] = strength
            t[id * 4] = secs
            t[id * 4 + 1] = phase
            t[id * 4 + 2] = originX
            t[id * 4 + 3] = originZ
          }
          const dt = (dir * step) / Math.max(1.5, strength)
          x += dt * wind.x
          y += dt * wind.y
          z += dt * wind.z
          secs += dt
        }
      }
    }
    for (const attr of Object.values(this.geo.attributes)) attr.needsUpdate = true
    this.geo.computeBoundingSphere()
  }
}

export class Air {
  readonly root = new Group()
  private readonly cells: AirCell[] = []
  private readonly fabric = new MeshBasicNodeMaterial({
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
  })
  private sx = Infinity
  private sz = Infinity
  constructor(
    readonly world: World,
    palette: Pigments,
  ) {
    this.fabric.colorNode = shader<'vec4'>(
      veil,
      positionWorld,
      cameraPosition,
      attribute('flow', 'vec4'),
      attribute('progress', 'vec4'),
      palette.climate,
      palette.focus,
    )
  }
  update(x: number, z: number) {
    const sx = Math.floor(x / side),
      sz = Math.floor(z / side)
    if (sx === this.sx && sz === this.sz) return
    this.sx = sx
    this.sz = sz
    const n = 2 * half + 1
    for (let j = sz - half; j <= sz + half; j++)
      for (let i = sx - half; i <= sx + half; i++) {
        const key = (((i % n) + n) % n) + n * (((j % n) + n) % n)
        let c = this.cells[key]
        if (!c) {
          c = this.cells[key] = new AirCell(this.fabric)
          this.root.add(c.mesh)
        }
        if (c.x !== i || c.z !== j) c.fill(this.world, i, j)
      }
  }
  dispose() {
    for (const c of this.cells) c?.geo.dispose()
    this.root.clear()
    this.fabric.dispose()
  }
}
