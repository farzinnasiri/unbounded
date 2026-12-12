import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu'
import { attribute, cameraPosition, positionWorld, positionGeometry, varying } from 'three/tsl'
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
// Low-frequency terms are resolved at each station. Fine strokes still
// use screen derivatives at native resolution, including within a fold.
const envelope = `
fn gather(p:vec3f,eye:vec3f,f:vec4f,life:vec4f,climate:vec4f,focus:vec2f) -> vec4f {
  let dist=distance(eye,p);
  let v=f.y;
  let time=climate.w;
  let up=smoothstep(.35,5.,f.z);
  let down=smoothstep(.6,4.2,-f.z);
  let speed=clamp(f.w*.122,0.,1.);
  let seed=life.y;
  // Fade by emission point too, so no distant tip can appear when its
  // parent cell enters the scrolling window at three cells of separation.
  let coverage=1.-smoothstep(178.,255.,distance(life.zw,focus));
  let view=smoothstep(3.,25.,dist)*(1.-smoothstep(154.,281.,dist));
  let window=smoothstep(.0,.28,v)*(1.-smoothstep(.72,1.,v));
  let drift=sin(10.*v+.17*time+seed*3.)*.085+sin(18.*v+seed*6.)*.11;
  return vec4f(drift,.27*sin(6.6*v+seed),window*view*coverage*speed*(.86+.44*up),up-down);
}
`
const veil = `
fn loom(f:vec4f,life:vec4f,climate:vec4f,band:vec4f) -> vec4f {
  let u=f.x;
  let v=f.y;
  let time=climate.w;
  let up=max(0.,band.w);
  let down=max(0.,-band.w);
  let phase=life.x;
  let seed=life.y;
  let fold=u+band.x+sin(7.*u+16.*v-.22*time)*.039;
  let stripe=fold*18.6+sin(u*14.+v*9.)*.65;
  let grain=abs(fract(stripe)-.5);
  let width=clamp(fwidth(stripe)*.81,.01,.57);
  let fine=(1.-smoothstep(.009,.051+width,grain))*(1.-smoothstep(.04,.51,width));
  let flow=phase-time;
  let ridge=abs(fold+band.y);
  let glint=1.-smoothstep(.002,.011+.72*fwidth(ridge),ridge);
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
  var alpha=(.036+core*.27+glint*.56+second*.28+fine*.176+beam*.26+.096*ripples)*(.81+.29*pulse);
  alpha*=band.z*fringe;
  return vec4f(c*(.36+.73*climate.y),clamp(alpha,0.,.78));
}
`

class AirCell {
  readonly geo = new BufferGeometry()
  readonly points = new Float32Array(stride * streams * 3)
  readonly center = new Float32Array(stride * streams * 3)
  readonly flow = new Float32Array(stride * streams * 4)
  readonly travel = new Float32Array(stride * streams * 4)
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  pending = streams
  private rng = random(0)
  x = Infinity
  z = Infinity
  constructor(material: MeshBasicNodeMaterial) {
    this.geo.setAttribute('position', new BufferAttribute(this.points, 3))
    this.geo.setAttribute('spine', new BufferAttribute(this.center, 3))
    this.geo.setAttribute('flow', new BufferAttribute(this.flow, 4))
    this.geo.setAttribute('progress', new BufferAttribute(this.travel, 4))
    this.geo.setIndex(index)
    this.mesh = new Mesh(this.geo, material)
    this.mesh.layers.set(1)
    this.mesh.renderOrder = 1
  }
  reset(world: World, i: number, j: number) {
    this.pending = streams
    this.mesh.visible = false
    this.x = i
    this.z = j
    this.rng = random(cell(world.spec.seed + 73, i, j))
  }
  weave(world: World) {
    const { x: i, z: j, rng } = this
    const wind = v3(),
      path = this.points,
      flow = this.flow,
      t = this.travel
    const r = (stations - 1) / 2
    const s = streams - this.pending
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
          this.center[id * 3] = x
          this.center[id * 3 + 1] = y
          this.center[id * 3 + 2] = z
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
    if (--this.pending > 0) return
    this.mesh.visible = true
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
  private readonly queue: AirCell[] = []
  private sx = Infinity
  private sz = Infinity
  constructor(
    readonly world: World,
    palette: Pigments,
  ) {
    // Collapse nearly invisible stream ends before rasterization. A
    // translucent sheet crossing the eye can otherwise shade the screen
    // many times, even where the fragment fade is already zero.
    this.fabric.positionNode = shader<'vec3'>(
      `
fn narrow(p:vec3f,spine:vec3f,eye:vec3f,f:vec4f,life:vec4f,focus:vec2f)->vec3f{
 let d=distance(eye,spine);
 let strength=smoothstep(.0,.13,f.y)*(1.-smoothstep(.85,1.,f.y));
 let near=smoothstep(7.,32.,d);
 let far=1.-smoothstep(180.,283.,d);
 let window=1.-smoothstep(213.,255.,distance(life.zw,focus));
 return mix(spine,p,near*far*window*strength);
}`,
      positionGeometry,
      attribute('spine', 'vec3'),
      cameraPosition,
      attribute('flow', 'vec4'),
      attribute('progress', 'vec4'),
      palette.focus,
    )
    const band = varying(
      shader<'vec4'>(
        envelope,
        positionWorld,
        cameraPosition,
        attribute('flow', 'vec4'),
        attribute('progress', 'vec4'),
        palette.climate,
        palette.focus,
      ),
    )
    this.fabric.colorNode = shader<'vec4'>(
      veil,
      attribute('flow', 'vec4'),
      attribute('progress', 'vec4'),
      palette.climate,
      band,
    )
  }
  update(x: number, z: number, immediate = false) {
    const sx = Math.floor(x / side),
      sz = Math.floor(z / side)
    if (sx !== this.sx || sz !== this.sz) {
      immediate ||= Math.abs(this.sx - sx) > 1 || Math.abs(this.sz - sz) > 1
      this.queue.length = 0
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
          if (c.x !== i || c.z !== j) c.reset(this.world, i, j)
          if (c.pending) this.queue.push(c)
        }
      const d = (c: AirCell) => ((c.x + 0.5) * side - x) ** 2 + ((c.z + 0.5) * side - z) ** 2
      this.queue.sort((a, b) => d(b) - d(a))
    }
    // A new cell is still outside the fade. Weave one filament per
    // display update. Warps and paused test views are resolved at once.
    while (this.queue.length) {
      const c = this.queue[this.queue.length - 1]
      c.weave(this.world)
      if (!c.pending) this.queue.pop()
      if (!immediate) break
    }
  }
  dispose() {
    for (const c of this.cells) c?.geo.dispose()
    this.root.clear()
    this.fabric.dispose()
  }
}
