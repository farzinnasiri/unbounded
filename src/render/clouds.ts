import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  cameraWorldMatrix,
  positionGeometry,
  texture,
  vec4,
  varying,
} from 'three/tsl'
import type { World } from '../core/world'
import type { Quality } from '../core/config'
import { cell, clamp, random, v3 } from '../core/math'
import { shader, type Pigments } from './materials'

// A cloud bank is an Eulerian feature. Humid air keeps arriving on the
// windward side of a relief, condensing, rolling over the top and drying
// downstream. Each tuft is a projected ellipsoid with a cut, sunlit edge.
// The texture is a small periodic density field shared with the rock.
const placement = `
fn tuft(local:vec3f,center:vec4f,life:vec4f,gust:vec4f,basis:mat4x4f,t:vec4f,eye:vec3f)->vec3f {
 let time=t.w;
 let pulse=sin(life.y+time*.072);
 let x=local.x*center.w*(1.+pulse*.041);
 let y=local.y*life.x*(1.-pulse*.055);
 let drift=sin(time*.1+life.y)*gust.xyz*.59;
 let crop=smoothstep(.72,1.51,distance(eye,center.xyz)/center.w);
 return center.xyz+drift+(basis[0].xyz*x+basis[1].xyz*y)*crop;
}`
const light = `
fn scud(local:vec2f,center:vec4f,life:vec4f,gust:vec4f,basis:mat4x4f,t:vec4f,eye:vec3f,sun:vec3f,grain:vec4f,focus:vec2f,shade:f32,media:vec2f,optic:vec4f)->vec4f {
 let q=local*1.4;
 let crown=q+vec2f(.16*asin(q.x*.68),0.);
 let lean=.14*sin(3.*life.y);
 let a=crown*vec2f(1.,.91)+vec2f(lean,-.106);
 let b=vec2f(q.x-.575,q.y+.12)*vec2f(1.59,1.66);
 let h=vec2f(q.x+.643,q.y+.065)*vec2f(1.67,1.53);
 let l=vec2f(q.x-.067,q.y+.485)*vec2f(.87,2.52);
 let d=distance(center.xyz,eye);
 let openAir=1.-step(.01,media.x)*(1.-smoothstep(-1.3,1.3,eye.y-media.x));
 let window=(1.-smoothstep(288.,398.,distance(gust.zw,focus)))*openAir;
 let near=smoothstep(.71,2.4,d/center.w);
 let speck=grain.x-.5;
 let fleck=grain.y-.5;
 let m=min(min(dot(a,a),dot(b,b)),min(dot(h,h),dot(l,l)));
 let body=1.-m+.76*speck+.28*fleck+.064*(grain.z-.5);
 let v=clamp(sqrt(max(body,0.)),0.,1.);
 let centerNormal=select(select(l,h,m==dot(h,h)),select(a,b,m==dot(b,b)),m==dot(a,a)||m==dot(b,b));
 let n=normalize(basis[0].xyz*centerNormal.x+basis[1].xyz*centerNormal.y+basis[2].xyz*v);
 let bounce=.5+.5*dot(n,sun);
 let r=clamp(.24+.54*bounce+.43*q.y+.29*speck+.074*fleck,.0,1.);
 let thin=1.-smoothstep(.0,.13,body);
 let rim=thin*smoothstep(.45,.87,bounce);
 let milk=smoothstep(.405,.458,r);
 let moon=smoothstep(.19,.254,r);
 var c=mix(vec3f(.135,.486,.627),vec3f(.538,.81,.799),moon);
 c=mix(c,vec3f(1.02,.939,.749),milk);
 c=mix(c,vec3f(1.,.965,.821),.73*rim+.23*smoothstep(.68,.74,r));
 c=mix(c,vec3f(.627,.831,.794),.41*smoothstep(151.,440.,d));
 let steam=mix(vec3f(.207,.043,.115),vec3f(1.,.733,.457),r);
 c+=max(0.,c.b-c.r)*(optic.x*vec3f(.09,.011,.071)+optic.y*vec3f(.45,-.04,-.15));
 c=mix(c,steam+.198*rim,media.y);
 let luma=mix(vec3f(.072,.086,.2),vec3f(1.),t.y);
 let alpha=smoothstep(-.025,.016+fwidth(body),body)*(.86+.14*v)*life.z;
 return vec4f(c*luma*mix(vec3f(1.),vec3f(.58,.794,.911),shade),alpha*near*window);
}
`
const side = 137,
  half = 3,
  limit = (2 * half + 1) ** 2 * 9
export class Clouds {
  readonly mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>
  private center = new Float32Array(4 * limit)
  private life = new Float32Array(4 * limit)
  private flow = new Float32Array(4 * limit)
  private sx = Infinity
  private sz = Infinity
  private quality?: Quality
  constructor(
    readonly world: World,
    palette: Pigments,
  ) {
    const geo = new InstancedBufferGeometry()
    geo.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3),
    )
    geo.setIndex([0, 1, 2, 2, 1, 3])
    geo.setAttribute('center', new InstancedBufferAttribute(this.center, 4))
    geo.setAttribute('wool', new InstancedBufferAttribute(this.life, 4))
    geo.setAttribute('gust', new InstancedBufferAttribute(this.flow, 4))
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    const center = attribute('center', 'vec4'),
      wool = attribute('wool', 'vec4'),
      gust = attribute('gust', 'vec4')
    const local = varying(positionGeometry.xy)
    // Flow is packed horizontally with the last two components reserved
    // for the centre of the formation. Vertical advection lives in wool.w.
    const air = vec4(gust.x, wool.w, gust.y, 0)
    m.positionNode = shader<'vec3'>(
      placement,
      positionGeometry,
      center,
      wool,
      air,
      cameraWorldMatrix,
      palette.climate,
      cameraPosition,
    )
    const uv = local
      .mul(0.19)
      .add(wool.y)
      .sub(gust.xy.mul(palette.climate.w.mul(0.00089)))
    m.colorNode = shader<'vec4'>(
      light,
      local,
      center,
      wool,
      gust,
      cameraWorldMatrix,
      palette.climate,
      cameraPosition,
      palette.sun,
      texture(palette.print, uv),
      palette.focus,
      varying(palette.atlas.sunlight.at(center.xyz).x),
      palette.media,
      palette.optics,
    )
    this.mesh = new Mesh(geo, m)
    this.mesh.frustumCulled = false
    this.mesh.layers.set(1)
    this.mesh.renderOrder = 0
  }
  update(x: number, z: number, quality: Quality) {
    const sx = Math.floor(x / side),
      sz = Math.floor(z / side)
    if (this.sx === sx && this.sz === sz && this.quality === quality) return
    this.sx = sx
    this.sz = sz
    this.quality = quality
    const w = this.world,
      wind = v3()
    let at = 0
    for (let j = sz - half; j <= sz + half; j++)
      for (let i = sx - half; i <= sx + half; i++) {
        const rng = random(cell(w.spec.seed + 617, i, j))
        const ox = (i + 0.13 + 0.74 * rng()) * side,
          oz = (j + 0.13 + 0.74 * rng()) * side
        const base = Math.max(w.sea + 14, (0.29 + 1.23 * rng()) * w.heightScale + 14)
        if (w.height(ox, oz) > base + 22) continue
        w.windAt(ox, base, oz, wind)
        const humidity = clamp(0.38 * w.spec.density + 0.077 * wind.y - 0.34)
        if (rng() > humidity) continue
        const size = 24 + 29 * rng()
        const phase = rng() * 6
        const len = Math.hypot(wind.x, wind.z) || 1
        const count = quality === 'ultra' ? 9 : quality === 'balanced' ? 6 : 4
        for (let k = 0; k < count; k++) {
          const along = (rng() - 0.5) * size * 1.43,
            across = (rng() - 0.5) * size * 0.87
          const scale = (k === 0 ? 1.12 : 0.45 + 0.29 * rng()) * size
          const px = ox + (wind.x * along - wind.z * across) / len,
            pz = oz + (wind.z * along + wind.x * across) / len
          const height = scale * (k === 0 ? 0.205 : 0.29 + 0.32 * rng())
          const py = base + (k === 0 ? 0 : height * 0.33 + size * 0.21 * rng()) + along * wind.y * 0.016
          this.center.set([px, py, pz, scale], at)
          this.life.set([height, phase + rng() * 0.83, humidity * (0.43 + 0.39 * rng()), wind.y], at)
          this.flow.set([wind.x, wind.z, ox, oz], at)
          at += 4
        }
      }
    const geo = this.mesh.geometry
    geo.instanceCount = at / 4
    geo.attributes.center.needsUpdate =
      geo.attributes.wool.needsUpdate =
      geo.attributes.gust.needsUpdate =
        true
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
