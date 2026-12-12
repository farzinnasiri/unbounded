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
} from 'three/webgpu'
import { attribute, cameraWorldMatrix, positionGeometry, positionWorld, vec4 } from 'three/tsl'
import { type Trace, HISTORY, span } from '../core/trace'
import type { World } from '../core/world'
import { DT, type Pose } from '../core/sim'
import { hash, mix, smooth, clamp, type V3 } from '../core/math'
import { noiseCode, shader, type Pigments } from './materials'

// Cross-section in material coordinates. Crystal spray leaves two ragged
// edges around a dark wet print. The second pair of strips traces the tips.
const wakeCode =
  `
fn wake(p:vec3f,t:vec4f,climate:vec4f) -> vec4f {
  let wing=step(1.5,t.w);
  let u=t.x;
  let age=t.z;
  let strength=t.w-2.*wing;
  let salt=1.-climate.x;
  let v=t.y;
  let printUV=vec2f(u*18.,v*.92);
  let fiber=value2(printUV*2.7);
  let lobe=value2(printUV+fiber*.8);
  let width=.106+.143*strength+.21*smoothstep(.04,1.8,age);
  let edge=abs(u)-width-(lobe-.5)*.176;
  let brush=smoothstep(.05,.42,lobe);
  let sliver=value2(vec2f(u*93.,v*4.2));
  let nick=(sliver-.5)*.046;
  let crack=1.-smoothstep(.0,.072,abs(edge+.014+nick));
  let froth=(.43+.75*fiber)*crack;
  let second=1.-smoothstep(.0,.041,abs(edge-.153-.03*lobe));
  let track=1.-smoothstep(-.079,.024,edge);
  let core=vec3f(.009,.137,.836)+vec3f(.01,.23,.175)*fiber;
  let lye=mix(core,vec3f(.061,.63,.94),smoothstep(.085,.37,abs(u)));
  let flash=vec3f(.94,1.,1.);
  var c=mix(vec3f(.96,.72,.44),lye,salt);
  c=mix(c,flash,clamp(froth*1.35+.24*crack+second+.07*fiber+.42*smoothstep(.72,.93,sliver),0.,1.));
  var a=clamp(.98*track+froth+second*.77*brush,0.,1.);
  let fade=1.-smoothstep(.12,6.8,age);
  let vapor=1.-smoothstep(.0,1.0,abs(u));
  c=mix(c,mix(vec3f(1.,.51,.13),flash,.35+.60*vapor),wing);
  a=mix(a*fade*fade*mix(.58,1.,salt),vapor*.86*(1.-smoothstep(.01,2.1,age)),wing);
  a*=strength*(.77+.28*brush)*mix(smoothstep(.0,.046,age),1.,wing);
  return vec4f(toLinear(c)*(.35+.65*climate.y),a);
}
` + noiseCode

const columns = 9
export class Tracks {
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  private readonly pos = new Float32Array(columns * HISTORY * 3)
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
    const index: number[] = []
    for (let i = 1; i < HISTORY; i++)
      for (const c of [0, 1, 2, 3, 5, 7]) {
        const a = i * columns + c
        index.push(a, a + 1, a - columns, a + 1, a + 1 - columns, a - columns)
      }
    g.setIndex(index)
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage))
    g.setAttribute('track', new BufferAttribute(this.params, 4).setUsage(DynamicDrawUsage))
    m.colorNode = shader<'vec4'>(wakeCode, positionWorld, attribute('track', 'vec4'), palette.climate)
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }
  update(trace: Trace, time: number, tips: V3[]) {
    const out = this.pos,
      data = this.params
    let j = 0,
      k = 0
    for (let i = 0; i < trace.count; i++) {
      const s = trace.ago(i)
      const age = Math.max(0, time - s.tick * DT)
      for (let u = 0; u < 5; u++) {
        const d = (u * 0.5 - 1) * span
        out[j++] = s.x + s.dx * d
        out[j++] = s.ground[u] + 0.032 + 0.017 * age
        out[j++] = s.z + s.dz * d
        data[k++] = u * 0.5 - 1
        data[k++] = s.path
        data[k++] = age
        data[k++] = s.foot
      }
      const lift = s.wing
      for (let side = -1; side <= 1; side += 2)
        for (let l = -1; l <= 1; l += 2) {
          const d = side * (0.36 + lift * 1.735)
          const drift = age * 0.24
          const src = trace.ago(0),
            tip = tips[side < 0 ? 0 : 1]
          const scale = l * (0.029 + age * 0.038)
          const join = 1 - smooth(0, 0.52, age)
          const xx = s.x + d * s.sx + 0.57 * s.bank - (src.x + d * src.sx + 0.57 * src.bank)
          const yy = s.y - src.y - (s.bank - src.bank) * d * 0.57
          const zz = s.z + d * s.sz - (src.z + d * src.sz)
          out[j++] = mix(s.x + d * s.sx + 0.57 * s.bank, tip.x + xx, join) + s.wx * drift + s.sx * scale
          out[j++] = mix(s.y + 1.63 - s.bank * d * 0.57, tip.y + yy, join) + s.wy * drift + scale * 0.52
          out[j++] = mix(s.z + d * s.sz, tip.z + zz, join) + s.wz * drift + s.sz * scale
          data[k++] = l
          data[k++] = s.path
          data[k++] = age
          data[k++] = 2 + lift
        }
    }
    const geo = this.mesh.geometry
    this.mesh.visible = trace.count > 1
    geo.setDrawRange(0, Math.max(0, trace.count - 1) * 36)
    geo.attributes.position.needsUpdate = true
    geo.attributes.track.needsUpdate = true
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

// Instanced camera-facing splinters of salt, windborne seeds and flecks of
// sunlight. Each instance has one centre/radius and one style parameter.
const dustCode = `
fn fleck(q:vec2f,style:vec2f,climate:vec4f) -> vec4f {
  let fire=style.x;
  let d=length(q*vec2f(1.52,.98));
  let edge=1.-smoothstep(.27,.65,d);
  let bloom=(1.-smoothstep(.1,1.13,d))*.46;
  let flame=mix(vec3f(1.,.49,.035),vec3f(1.,.96,.6),edge);
  let spray=mix(vec3f(.19,.82,.98),vec3f(.97,1.,1.),edge);
  let c=mix(spray,flame,fire);
  return vec4f(c*(.41+.84*climate.y),min(1.,edge+bloom)*style.y);
}
`
const motes = 420
class Flecks {
  readonly mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  private readonly centers = new Float32Array(motes * 4)
  private readonly styles = new Float32Array(motes * 2)
  private count = 0
  private readonly cloud = new Float32Array(228 * 4)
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
    m.positionNode = center.xyz.add(cameraWorldMatrix.mul(vec4(positionGeometry.mul(center.w), 0)).xyz)
    m.colorNode = shader<'vec4'>(
      dustCode,
      attribute('corner', 'vec2'),
      attribute('style', 'vec2'),
      palette.climate,
    )
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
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
  update(p: Pose, trace: Trace, time: number, wind: { x: number; y: number; z: number }) {
    this.count = 0
    const loom = +(this.world.spec.family === 'wind')
    const seed = this.world.spec.seed
    for (let i = 0; i < Math.min(trace.count, 26); i++) {
      const s = trace.ago(i),
        age = time - s.tick * DT
      if (age < 0 || s.foot <= 0) continue
      const pressure = clamp(s.speed / 25 + 0.43 * Math.abs(s.turn))
      for (let k = 0; k < 7; k++) {
        const h = hash(seed + Math.imul(s.tick, 0x75abc1) + k * 79)
        const a = (h & 1023) / 1024,
          b = ((h >>> 10) & 1023) / 1024
        const side = h & 0x100000 ? 1 : -1
        const impulse = 0.45 + 3 * pressure
        const high = age * (a * impulse + 0.35 - 0.5 * age * this.world.spec.gravity)
        if (high < 0) continue
        const d = side * (0.215 + b * 0.21 + age * (0.25 + b * 1.64) * impulse)
        const drift = age * (0.8 + 1.7 * b)
        this.put(
          s.x + s.dx * d + s.dz * drift + age * s.wx * 0.14,
          s.y + 0.048 + high,
          s.z + s.dz * d - s.dx * drift + age * s.wz * 0.14,
          (0.009 + 0.026 * b) * (0.6 + pressure),
          loom * 0.67,
          s.foot * (1 - smooth(0.18, 0.73, age)),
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
        factor = (1 - i / 46) * 4 * DT
      ax += s.wx * factor
      ay += s.wy * factor
      az += s.wz * factor
    }
    const cloud = this.cloud,
      volume = loom ? 38 : 29
    for (let i = 0; i < (loom ? 228 : 82) * 4; i += 4) {
      const offset = time * (0.2 + 0.22 * cloud[i + 3])
      const x = volume * cloud[i] + this.world.air.x * offset * this.world.spec.wind + ax - p.x
      const y = volume * cloud[i + 1] + 0.62 * Math.sin(offset * 2.73 + i) + ay - p.y
      const z = volume * cloud[i + 2] + this.world.air.z * offset * this.world.spec.wind + az - p.z
      const u = x - volume * Math.round(x / volume),
        v = y - volume * Math.round(y / volume),
        w = z - volume * Math.round(z / volume)
      const q = (u * u + v * v + w * w) / (volume * volume)
      if (q > 0.24) continue
      const trans = smooth(0.001, 0.012, q) * (1 - smooth(0.07, 0.24, q))
      const pulse = 0.55 + 0.45 * Math.sin(time * (1.9 + cloud[i + 3]) + i)
      this.put(
        p.x + u,
        p.y + v,
        p.z + w,
        mix(0.019, 0.079, cloud[i + 3]) * (0.73 + 0.27 * pulse),
        loom,
        trans * (0.58 + 0.42 * pulse) * (loom ? 1 : 0.6) * clamp(0.5 + Math.abs(wind.y) * 0.055),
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
