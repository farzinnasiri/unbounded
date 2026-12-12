import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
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
fn loom(p:vec3f,eye:vec3f,f:vec4f,life:vec2f,climate:vec4f) -> vec4f {
  let dist=distance(eye,p);
  let u=f.x;
  let v=f.y;
  let time=climate.w;
  let up=smoothstep(.35,6.1,f.z);
  let down=smoothstep(.6,5.,-f.z);
  let opacity=clamp(f.w*.105,0.,1.);
  let phase=life.x;
  let seed=life.y;
  let view=smoothstep(3.,22.,dist)*(1.-smoothstep(122.,271.,dist));
  let window=smoothstep(.0,.17,v)*(1.-smoothstep(.76,1.,v));
  let drift=sin(10.*v+.17*time+seed*3.)*.085+sin(7.*u+16.*v-.22*time)*.039;
  let fold=u+drift+sin(18.*v+seed*6.)*.11;
  let stripe=fold*24.4+sin(u*14.+v*9.)*.65;
  let grain=abs(fract(stripe)-.5);
  let width=clamp(fwidth(stripe),.01,.57);
  let fine=(1.-smoothstep(.012,.065+width,grain))*(1.-smoothstep(.06,.68,width));
  let flow=phase-time;
  let ridge=abs(fold+.27*sin(6.6*v+seed));
  let glint=1.-smoothstep(.003,.018+fwidth(ridge),ridge);
  let core=exp(-ridge*5.7);
  let second=exp(-abs(fold-.51)*58.);
  let pulse=.5+.5*cos(flow*.67+12.*u+seed*3.);
  let beam=smoothstep(.69,.999,pulse)*smoothstep(.23,.99,.5+.5*cos(31.*u+3.*v+seed));
  let fringe=1.-smoothstep(.59,1.,abs(u));
  var c=mix(vec3f(.013,.95,.802),vec3f(.66,1.,.51),core);
  c=mix(c,vec3f(1.,.744,.207),up*.92);
  c=mix(c,vec3f(.036,.395,1.),down*.95);
  c=mix(c,vec3f(.978,1.,.858),clamp(glint*.9+fine*.48+beam*.7+second*.47,0.,1.));
  var alpha=(.049+core*.219+glint*.50+second*.18+fine*.28+beam*.21)*(.76+.33*pulse);
  alpha*=window*view*fringe*opacity*(1.+.21*up);
  return vec4f(c*(.32+.81*climate.y),clamp(alpha,0.,.77));
}
`

class AirCell {
  readonly geo = new BufferGeometry()
  readonly points = new Float32Array(stride * streams * 3)
  readonly flow = new Float32Array(stride * streams * 4)
  readonly travel = new Float32Array(stride * streams * 2)
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  x = Infinity
  z = Infinity
  constructor(material: MeshBasicNodeMaterial) {
    this.geo.setAttribute('position', new BufferAttribute(this.points, 3).setUsage(DynamicDrawUsage))
    this.geo.setAttribute('flow', new BufferAttribute(this.flow, 4).setUsage(DynamicDrawUsage))
    this.geo.setAttribute('progress', new BufferAttribute(this.travel, 2).setUsage(DynamicDrawUsage))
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
      const width = 7 + rng() * 17
      const step = 5.1 + 2.6 * rng()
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
            t[id * 2] = secs
            t[id * 2 + 1] = phase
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
      attribute('progress', 'vec2'),
      palette.climate,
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
