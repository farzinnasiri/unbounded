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
import { attribute, cameraWorldMatrix, positionGeometry, vec4 } from 'three/tsl'
import { type Trace, HISTORY, span } from '../core/trace'
import type { World } from '../core/world'
import { DT, type Pose } from '../core/sim'
import { hash, mix, smooth, clamp, type V3 } from '../core/math'
import { noiseCode, shader, type Pigments } from './materials'

// Porous salt absorbs the print almost at once. Brine carries two spreading
// pigment fronts out from the loaded soles. Neither is a persistent road.
const wakeCode =
  `
fn wake(t:vec4f,contact:vec4f,climate:vec4f) -> vec4f {
  let wing=step(1.5,t.w);
  let u=t.x;
  let age=t.z;
  let strength=t.w-2.*wing;
  let wet=contact.x;
  let load=contact.y;
  let uv=vec2f(u*24.,t.y*3.1);
  let fiber=value2(uv);
  let grit=value2(uv*vec2f(3.2,1.8));
  let brush=smoothstep(.22,.62,.65*fiber+.35*grit);
  let spread=age*(.072+.53*wet)*(1.+.21*abs(load));
  let tooth=(fiber-.5)*(.081+.36*age)+(grit-.5)*(.044+.12*age);
  let left=u-contact.z+spread*(1.+.64*load);
  let right=u-contact.w-spread*(1.-.64*load);
  let delta=min(abs(left),abs(right));
  let outside=clamp(.5-sign(u)*load*.5,0.,1.);
  let width=(.012+.023*wet+.022*outside+.22*age)*(.51+.76*brush);
  let edge=abs(delta+tooth);
  let core=1.-smoothstep(.0,width*1.15,edge);
  let foam=(1.-smoothstep(.001,.017+.022*age,abs(edge-width)))*brush*smoothstep(.22,.7,grit);
  let wash=(1.-smoothstep(.006,.18+.18*age,edge))*wet*(.04+.26*brush);
  let ink=mix(vec3f(.029,.36,.53),vec3f(.017,.107,.695),wet);
  var c=mix(ink,vec3f(.9,1.,1.),clamp(foam*(1.55+wet)+.58*grit*brush,0.,1.));
  var a=min(1.,.53*core+1.23*foam+wash)*(.68+.33*outside);
  let loom=climate.x;
  c=mix(c,vec3f(1.,.91,.54),loom);
  let life=mix(.36,.79,wet)*(.49+.55*fiber);
  let fade=1.-smoothstep(.015,life,age);
  a*=fade*fade*(.38+.53*wet)*(.35+.71*brush)*(1.-.86*loom);
  let mist=1.-smoothstep(.0,.97,abs(u));
  let tipFade=1.-smoothstep(.045,.5,age);
  c=mix(c,vec3f(1.,.93,.63),wing);
  a=mix(a,mist*.63*tipFade*tipFade,wing)*strength;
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
  update(trace: Trace, time: number, tips: V3[], p: Pose) {
    const out = this.pos,
      data = this.params
    let j = 0,
      k = 0
    this.used = 0
    for (let i = 0; i < trace.count; i++) {
      const s = trace.ago(i),
        src = trace.ago(0)
      const age = Math.max(0, time - s.tick * DT)
      const start = i * columns
      // Never interpolate across takeoff, a pivot or a missing contact.
      if (i) {
        const prev = trace.ago(i - 1)
        if (s.foot > 0 && prev.foot > 0 && s.dx * prev.dx + s.dz * prev.dz > 0.67 && age < 1.34)
          for (let u = 0; u < 4; u++) this.segment(start + u)
        if (s.wing > 0 && prev.wing > 0 && age < 0.55) {
          this.segment(start + 5)
          this.segment(start + 7)
        }
      }
      const root = !i && p.grounded && s.foot > 0
      for (let u = 0; u < 5; u++) {
        const d = (u * 0.5 - 1) * span
        out[j++] = (root ? p.x : s.x) + s.dx * d
        out[j++] = s.ground[u] + 0.018 + (root ? p.y - s.y : 0)
        out[j++] = (root ? p.z : s.z) + s.dz * d
        this.contact[k] = s.wet
        this.contact[k + 1] = s.edge
        this.contact[k + 2] = s.left
        this.contact[k + 3] = s.right
        data[k++] = d
        data[k++] = s.path
        data[k++] = age
        data[k++] = s.foot
      }
      for (let side = -1; side <= 1; side += 2) {
        // Keep the tip attached in the actual camera basis at emission.
        // Advect its sampled displacement with the same gust as the cloak.
        const tip = tips[side < 0 ? 0 : 1],
          drift = age * 0.48
        const local = side * 1.94 + 0.34 * s.bank,
          origin = side * 1.94 + 0.34 * src.bank
        const fx = tip.x + (s.x - src.x) + local * s.sx - origin * src.sx + s.wx * drift
        const fy = tip.y + (s.y - src.y) - (s.bank - src.bank) * side * 0.83 + s.wy * drift
        const fz = tip.z + (s.z - src.z) + local * s.sz - origin * src.sz + s.wz * drift
        for (let l = -1; l <= 1; l += 2) {
          const radius = l * (0.021 + 0.019 * age)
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
const motes = 510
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
      const pressure = clamp((0.31 * s.speed) / 25 + 0.13 * s.load + 0.55 * Math.abs(s.edge) + s.shock)
      const count = 2 + Math.floor(pressure * 5.2 + s.wet * 2)
      for (let k = 0; k < count; k++) {
        const h = hash(seed + Math.imul(s.tick, 0x75abc1) + k * 79)
        const a = (h & 1023) / 1024,
          b = ((h >>> 10) & 1023) / 1024
        const side = ((h >>> 20) & 255) / 255 < 0.5 - 0.38 * s.edge ? 1 : -1
        const impulse = (0.41 + 3.13 * pressure + s.shock * 2.15) * (0.68 + 0.32 * s.wet)
        const high = age * (a * impulse + 0.35 - 0.5 * age * this.world.spec.gravity)
        if (high < 0) continue
        const d = (side === 1 ? s.right : s.left) + side * (b * 0.081 + age * (0.24 + b * 1.16) * impulse)
        const drift = age * (0.8 + 1.7 * b)
        this.put(
          s.x + s.dx * d + s.dz * drift + age * s.wx * 0.14,
          s.y + 0.034 + high + (s.ground[side > 0 ? 3 : 1] - s.y) * 0.65,
          s.z + s.dz * d - s.dx * drift + age * s.wz * 0.14,
          (0.008 + 0.029 * b) * (0.52 + pressure),
          loom * 0.67,
          s.foot * (1 - smooth(0.09, 0.62, age)) * (1 - 0.5 * loom),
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
