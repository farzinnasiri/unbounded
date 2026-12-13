import {
  BufferAttribute,
  Box3,
  DoubleSide,
  Frustum,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  StorageBufferAttribute,
  type PerspectiveCamera,
} from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  positionWorld,
  positionGeometry,
  varying,
  int,
  storage,
  vec4,
} from 'three/tsl'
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
const n = 2 * half + 1,
  base = n * n * streams,
  layers = 4,
  spacing = 268,
  firstCrest = 365,
  capacity = base + layers * n * n
const stride = stations * 12 // centre, tangent across the sheet and curvature, each packed as vec4
const wind = v3()
// Low-frequency terms are resolved at each station. Fine strokes still
// use screen derivatives at native resolution, including within a fold.
const envelope = `
fn gather(p:vec3f,eye:vec3f,f:vec4f,life:vec4f,climate:vec4f,focus:vec2f,media:vec2f,born:f32) -> vec4f {
  let dist=distance(eye,p);
  let v=f.y;
  let time=climate.w;
  let up=smoothstep(1.1,7.5,f.z);
  let down=smoothstep(.6,4.2,-f.z);
  let speed=clamp(f.w*.122,0.,1.);
  let seed=life.y;
  // Fade by emission point too, so no distant tip can appear when its
  // parent cell enters the scrolling window at three cells of separation.
  let coverage=1.-smoothstep(178.,255.,distance(life.zw,focus));
  let water=step(.01,media.x);
  let flooded=water*(1.-smoothstep(-2.,1.,eye.y-media.x));
  let submerged=water*(1.-smoothstep(-3.,3.,p.y-media.x));
  let path=1.-abs(submerged-flooded);
  let view=smoothstep(11.,36.,dist)*(1.-smoothstep(145.,251.,dist))*path*mix(1.,.53,flooded);
  let window=smoothstep(.0,.28,v)*(1.-smoothstep(.72,1.,v));
  let drift=sin(10.*v+.17*time+seed*3.)*.085+sin(18.*v+seed*6.)*.11;
  return vec4f(drift,.27*sin(6.6*v+seed),smoothstep(.0,.34,time-born)*window*view*coverage*speed*(.63+.52*up+.22*down),up-down);
}
`
const veil = `
fn loom(f:vec4f,life:vec4f,climate:vec4f,band:vec4f,shade:f32,media:vec2f) -> vec4f {
  let u=f.x;
  let v=f.y;
  let time=climate.w;
  let up=max(0.,band.w);
  let down=max(0.,-band.w);
  let phase=life.x;
  let seed=life.y;
  let fold=u+band.x+sin(7.*u+16.*v-.22*time)*.039;
  // One wet stroke, torn at the edges, with a warmer line of
  // pigment on the windward fold. Only a lifting column carries gold.
  let flow=phase-time;
  let crest=fold+band.y;
  let spread=clamp(fwidth(crest),.001,.4);
  let head=.5+.5*cos(.94*flow+seed*3.1+1.6*fold);
  let curl=.5+.5*sin(6.7*v+seed*1.7-.16*time);
  let width=(.083+.093*curl+.047*head)*(.51+.54*up+.165*down);
  let edge=abs(crest)-width;
  let body=1.-smoothstep(-.032,.019+spread,edge);
  let brush=smoothstep(.33,.9,.5+.5*cos(31.*crest+.34*flow+1.7*sin(13.*v+seed*.9)));
  let glint=1.-smoothstep(.0,.027+.93*spread,abs(crest+width*.73));
  let veil=exp(-abs(crest)*5.);
  let haze=exp(-abs(fold-.51)*16.);
  let fringe=1.-smoothstep(.46,1.,abs(u));
  let flash=smoothstep(.66,.97,head);
  let load=.24+.72*up+.45*down;
  let sky=vec3f(.574,.907,.874);
  let ivory=vec3f(1.,.954,.796);
  let ochre=vec3f(1.,.66,.196);
  var c=mix(sky,ivory,.34+.63*up);
  c=mix(c,vec3f(.133,.622,.781),down*.93);
  c=mix(c,ochre,up*clamp(glint*.86+.27*brush+.15*flash,0.,1.));
  c=mix(c,vec3f(.999,.988,.836),.49*flash*body);
  let cinder=mix(vec3f(.629,.193,.173),vec3f(1.,.868,.527),.6*up+.25*flash+.15*glint);
  c=mix(c,cinder,media.y);
  let light=mix(c,c*vec3f(.56,.78,.96),shade*(1.-.81*up));
  let paint=.183*veil+.22*glint+.093*haze+body*(.18+.16*brush+.135*flash);
  let alpha=band.z*fringe*load*paint*(.64+.43*curl);
  return vec4f(light*(.36+.73*climate.y),clamp(alpha*(1.-.14*shade),0.,.77));
}
`

// A single template for all the ribbons. Each row points at three vec4s
// in the centreline buffer. The width samples the quadratic cross section.
function ribbonTemplate() {
  const g = new InstancedBufferGeometry()
  const rows = new Float32Array(stations * ribs * 3)
  const indices: number[] = []
  for (let i = 0; i < stations; i++)
    for (let k = 0; k < ribs; k++) {
      const a = i * ribs + k
      rows[a * 3] = (2 * k) / (ribs - 1) - 1
      rows[a * 3 + 1] = i * 3
      rows[a * 3 + 2] = i / (stations - 1)
      if (i && k) indices.push(a, a - 1, a - ribs, a - ribs, a - 1, a - 1 - ribs)
    }
  g.setAttribute('position', new BufferAttribute(rows, 3))
  g.setIndex(indices)
  return g
}

class Stream {
  readonly bounds = new Box3()
  x = 0
  z = 0
  phase = 0
  born = -1
  depth = 0
  constructor(readonly slot: number) {}
}

class AirCell {
  readonly lines: Stream[]
  pending = 0
  layer = -1
  private rng = random(0)
  x = Infinity
  z = Infinity
  constructor(
    readonly slot: number,
    count: number,
  ) {
    this.lines = Array.from({ length: count }, (_, i) => new Stream(slot + i))
  }
  reset(world: World, i: number, j: number, layer: number) {
    this.pending = this.lines.length
    this.x = i
    this.z = j
    this.layer = layer
    this.rng = random(cell(world.spec.seed + 73 + Math.imul(layer + 1, 0x6acd2575), i, j))
  }
  weave(world: World, data: Float32Array) {
    const { x: i, z: j, rng } = this
    const s = this.lines.length - this.pending
    const high = this.layer >= 0
    const line = this.lines[s]
    let originX = (i + rng()) * side,
      originZ = (j + rng()) * side
    const floor = world.height(originX, originZ)
    let altitude =
      s === 0
        ? floor + 9 + 22 * rng()
        : s === 1
          ? floor + 38 + 47 * rng()
          : s === 2
            ? world.heightScale * (0.42 + 0.59 * rng()) + 10
            : world.heightScale * (1.12 + 0.85 * rng()) + 16
    if (high) altitude = firstCrest + spacing * (this.layer + (rng() - 0.5) * 0.86)
    const phase = (line.phase = rng() * TAU)
    const width = (9 + rng() * 16) * (high ? 1.53 : 1)
    const step = (5.7 + 2.6 * rng()) * (high ? 1.32 : 1)
    // Spend one of the four strands on the most readable rising
    // current in this cell. A buried seed used to hide valley exits.
    if (s === 2) {
      let best = -Infinity
      for (let k = 0; k < 4; k++) {
        const x = k ? (i + rng()) * side : originX,
          z = k ? (j + rng()) * side : originZ
        const base = k ? world.height(x, z) : floor
        const y = k ? base + 14 + 31 * rng() : Math.max(altitude, base + 9)
        const lift = world.windAt(x, y, z, wind).y
        if (lift > best) {
          best = lift
          originX = x
          originZ = z
          altitude = y
        }
      }
    }
    line.x = originX
    line.z = originZ
    const { min, max } = line.bounds.makeEmpty()
    const r = (stations - 1) / 2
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
        const ax = -tz * sx - tx * pitch * sy,
          az = tx * sx - tz * pitch * sy
        const bx = 0.46 * (-tz * sy + tx * pitch * sx),
          by = -0.46 * sx,
          bz = 0.46 * (tx * sy + tz * pitch * sx)
        const address = line.slot * stride + station * 12
        data[address] = x
        data[address + 1] = y
        data[address + 2] = z
        data[address + 3] = secs
        data[address + 4] = ax
        data[address + 5] = sy
        data[address + 6] = az
        data[address + 7] = wind.y
        data[address + 8] = bx
        data[address + 9] = by
        data[address + 10] = bz
        data[address + 11] = strength
        // Every point lies on C + A u + B (u² - 1/4), |u| <= 1.
        // Include C too because both end fades collapse toward it.
        const rx = Math.abs(ax) + 0.75 * Math.abs(bx),
          ry = Math.abs(sy) + 0.75 * Math.abs(by),
          rz = Math.abs(az) + 0.75 * Math.abs(bz)
        min.x = Math.min(min.x, x - rx)
        max.x = Math.max(max.x, x + rx)
        min.y = Math.min(min.y, y - ry)
        max.y = Math.max(max.y, y + ry)
        min.z = Math.min(min.z, z - rz)
        max.z = Math.max(max.z, z + rz)
        const dt = (dir * step) / Math.max(1.5, strength)
        x += dt * wind.x
        y += dt * wind.y
        z += dt * wind.z
        secs += dt
      }
    }
    this.pending--
  }
}
function farFirst(a: Stream, b: Stream) {
  return b.depth - a.depth || a.slot - b.slot
}
export class Air {
  // Four rolling layers above the valley. Keep one stream per cell
  // aloft and four by the ground, all in the same instanced draw.
  private readonly cells = Array.from({ length: (layers + 1) * n * n }, (_, key) =>
    key < n * n ? new AirCell(key * streams, streams) : new AirCell(base + key - n * n, 1),
  )
  private readonly active: AirCell[] = []
  private sky = Infinity
  private readonly queue: AirCell[] = []
  private readonly visible: Stream[] = []
  private readonly frustum = new Frustum()
  private readonly view = new Matrix4()
  private readonly records = new StorageBufferAttribute(new Float32Array(stride * capacity), 4)
  private readonly birth = new InstancedBufferAttribute(new Float32Array(capacity), 1)
  private readonly meta = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  private readonly fabric = new MeshBasicNodeMaterial({
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
  })
  readonly root = new Mesh(ribbonTemplate(), this.fabric)
  private sx = Infinity
  private sz = Infinity
  constructor(
    readonly world: World,
    palette: Pigments,
  ) {
    this.root.geometry.setAttribute('stream', this.meta)
    this.root.geometry.setAttribute('born', this.birth)
    this.root.layers.set(1)
    this.root.renderOrder = 1
    this.root.frustumCulled = false
    const stream = attribute('stream', 'vec4')
    const data = storage(this.records, 'vec4', this.records.count).toReadOnly()
    const address = int(stream.x.add(positionGeometry.y))
    const spine = data.element(address)
    const across = data.element(address.add(int(1)))
    const bow = data.element(address.add(int(2)))
    const flow = vec4(positionGeometry.x, positionGeometry.z, across.w, bow.w)
    const progress = vec4(spine.w, stream.yzw)
    this.fabric.positionNode = shader<'vec3'>(
      `
fn expandRibbon(spine:vec3f,across:vec3f,bow:vec3f,eye:vec3f,f:vec4f,life:vec4f,focus:vec2f)->vec3f{
 let d=distance(eye,spine);
 let strength=smoothstep(.0,.13,f.y)*(1.-smoothstep(.85,1.,f.y));
 let near=smoothstep(7.,32.,d);
 let far=1.-smoothstep(180.,283.,d);
 let window=1.-smoothstep(213.,255.,distance(life.zw,focus));
 return spine+(across*f.x+bow*(f.x*f.x-.25))*(near*far*window*strength);
}`,
      spine.xyz,
      across.xyz,
      bow.xyz,
      cameraPosition,
      flow,
      progress,
      palette.focus,
    )
    const band = varying(
      shader<'vec4'>(
        envelope,
        positionWorld,
        cameraPosition,
        flow,
        progress,
        palette.climate,
        palette.focus,
        palette.media,
        attribute('born', 'float'),
      ),
    )
    this.fabric.colorNode = shader<'vec4'>(
      veil,
      varying(flow),
      varying(progress),
      palette.climate,
      band,
      varying(palette.atlas.sunlight.at(positionWorld).x),
      palette.media,
    )
  }
  update(x: number, z: number, cam: PerspectiveCamera, immediate = false, time = 0, speed = 0) {
    const first = !Number.isFinite(this.sx)
    const sx = Math.floor(x / side),
      sz = Math.floor(z / side)
    const sky = Math.floor((cam.position.y - firstCrest) / spacing)
    if (sx !== this.sx || sz !== this.sz || sky !== this.sky) {
      immediate ||=
        !first &&
        (Math.abs(this.sx - sx) > 1 || Math.abs(this.sz - sz) > 1 || Math.abs(this.sky - sky) > 1)
      this.sky = sky
      this.active.length = 0
      this.queue.length = 0
      this.sx = sx
      this.sz = sz
      for (let j = sz - half; j <= sz + half; j++)
        for (let i = sx - half; i <= sx + half; i++) {
          // The nearest point of a corner cell is 272 m from this
          // entire centre cell, past the 255 m emission cutoff.
          if (Math.abs(i - sx) === half && Math.abs(j - sz) === half) continue
          const key = (((i % n) + n) % n) + n * (((j % n) + n) % n)
          for (let row = -1; row < layers; row++) {
            const layer = row < 0 ? -1 : sky - 1 + row
            if (row >= 0 && layer < 0) continue
            // Stagger upper ribbons, with a different wind sample
            // in each neighbouring column. No vertical stack of lines.
            if (layer >= 0 && (i + j + layer) % 2 !== 0) continue
            const c = this.cells[key + (1 + (layer % layers)) * n * n]
            if (c.x !== i || c.z !== j || c.layer !== layer) c.reset(this.world, i, j, layer)
            this.active.push(c)
            if (c.pending) this.queue.push(c)
          }
        }
      // Resolve the opening view first. Points behind the lens and
      // layers far above a valley can be integrated during the ride.
      const m = cam.matrixWorldInverse.elements
      const aheadX = x - 83 * m[2],
        aheadZ = z - 83 * m[10]
      const d = (c: AirCell) =>
        ((c.x + 0.5) * side - aheadX) ** 2 +
        ((c.z + 0.5) * side - aheadZ) ** 2 +
        (c.layer < 0
          ? Math.max(0, cam.position.y - 257)
          : firstCrest + c.layer * spacing - cam.position.y) **
          2
      this.queue.sort((a, b) => d(b) - d(a))
    }
    // A new cell is still outside the fade. Weave one filament per
    // display update. Speed and diagonal crossings can bring in two
    // edges at once. Allow a second line to keep the nearest cells ahead.
    // Warps and paused test views are resolved at once.
    let budget = first ? 12 : speed > 72 && this.queue.length > 13 ? 2 : 1
    while (this.queue.length) {
      const c = this.queue[this.queue.length - 1]
      c.weave(this.world, this.records.array as Float32Array)
      if (!c.pending) {
        this.queue.pop()
        for (const line of c.lines) line.born = first || immediate ? -1 : time
        // A hidden debug layer may miss uploads. Keep even a full
        // trip across a disabled layer bounded and correct on return.
        if (immediate || this.records.updateRanges.length >= this.cells.length) {
          this.records.clearUpdateRanges()
          this.records.addUpdateRange(0, this.records.array.length)
        } else this.records.addUpdateRange(c.slot * stride, c.lines.length * stride)
        this.records.needsUpdate = true
      }
      if (!immediate && --budget === 0) break
    }
    // A paused still or replay seeks directly to the fully resolved
    // scene, independent of how many display frames reached this tick.
    if (immediate) for (const c of this.active) for (const line of c.lines) line.born = -1
    this.cull(x, z, cam)
  }
  private cull(x: number, z: number, cam: PerspectiveCamera) {
    this.frustum.setFromProjectionMatrix(
      this.view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
    )
    const m = cam.matrixWorldInverse.elements
    const sorted = this.visible
    sorted.length = 0
    for (const c of this.active) {
      if (c.pending) continue
      for (const line of c.lines) {
        const dx = line.x - x,
          dz = line.z - z
        if (
          dx * dx + dz * dz >= 255 * 255 ||
          !this.frustum.intersectsBox(line.bounds) ||
          line.bounds.min.y > cam.position.y + 264 ||
          line.bounds.max.y < cam.position.y - 264
        )
          continue
        const { min, max } = line.bounds
        line.depth = -m[2] * (min.x + max.x) - m[6] * (min.y + max.y) - m[10] * (min.z + max.z)
        sorted.push(line)
      }
    }
    // Only the list of visible station offsets is reordered. The 3D
    // centreline samples stay in their slots through every camera turn.
    sorted.sort(farFirst)
    for (let i = 0; i < sorted.length; i++) {
      const s = sorted[i]
      this.meta.setXYZW(i, s.slot * stations * 3, s.phase, s.x, s.z)
      this.birth.setX(i, s.born)
    }
    this.root.geometry.instanceCount = sorted.length
    if (sorted.length) this.meta.needsUpdate = this.birth.needsUpdate = true
  }
  dispose() {
    this.root.geometry.dispose()
    this.records.dispose()
    this.fabric.dispose()
  }
}
