import {
  LinearSRGBColorSpace,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  RenderTarget,
  type PerspectiveCamera,
  type Scene,
  type WebGPURenderer,
  Vector4,
} from 'three/webgpu'
import { positionGeometry, sampler, screenUV, texture, uniform, vec4 } from 'three/tsl'
import { shader, noiseCode } from './materials'

// An expanding tear in the outgoing print. Distances are isotropic even
// on a very tall display. Lift pigment into a curling rim, with a second
// broken line slightly behind it. The opening sees the live destination.
const tear =
  `
fn crossing(plate:texture_2d<f32>,s:sampler,uv:vec2f,clock:vec4f) -> vec4f {
  let t=clamp(clock.x,0.,1.);
  if(clock.w<.0){
    return vec4f(textureSampleLevel(plate,s,uv,0.).rgb,1.-smoothstep(.0,1.,t));
  }
  let scale=vec2f(clock.y,1.);
  let centre=vec2f(.5,clock.z);
  let d=(uv-centre)*scale;
  let r=max(.00001,length(d));
  let n=d/r;
  let across=vec2f(-n.y,n.x);
  let turn=atan2(n.y,n.x+.0000001);
  let span=length(vec2f(.5,clock.z)*scale);
  let time=smoothstep(.0,.99,t);
  let spread=(.205*t+.795*time)*(.82+.18*t);
  let radius=(spread*1.23-.031)*span;
  let pulse=smoothstep(0.,.156,t)*(1.-smoothstep(.71,.99,t));
  let grain=value2(uv*vec2f(clock.y,1.)*417.)-.5;
  let dry=value2(vec2f(dot(n,vec2f(49.,-32.)),r*193.+clock.w));
  let wave=.009*sin(3.*turn+7.*t)+.017*sin(2.*turn-3.*t)+.005*sin(11.*turn-8.*t);
  let seam=r-radius+pulse*(wave+.004*grain+.0036*dry);
  let wash=exp(-19.*abs(seam));
  let pressure=exp(-8.*abs(seam-.011))*pulse;
  let curl=.86*sin(2.*turn-2.7*t)+.18*cos(9.*turn+7.3*t)+.21;
  let drift=n*(.055+.013*curl+.012*dry)+across*curl*.069;
  let pinch=uv-drift*pressure/scale;
  let ink=textureSampleLevel(plate,s,pinch,0.).rgb;
  let edge=1.-smoothstep(.0012,.0048+.005*dry,abs(seam-.004*grain));
  let echo=1.-smoothstep(.00054,.0028,abs(seam-.019-.012*curl+.002*grain));
  let leaf=1.-smoothstep(.0008,.0018,abs(seam+.019-.013*curl+.001*grain));
  let broken=smoothstep(.06,.64,dry+.27*grain);
  let gold=mix(vec3f(1.,.294,.047),vec3f(1.,.888,.451),dry);
  let fire=pulse*(edge+.96*echo*broken+leaf*broken);
  let hue=mix(ink,vec3f(.743,.334,.115),pressure*.18);
  let paper=mix(hue,vec3f(1.,.853,.62),.65*wash*pulse);
  let front=mix(paper,gold,clamp(fire,0.,1.))+.18*wash*pulse;
  let alpha=max(smoothstep(-.012,.013,seam),fire);
  return vec4f(front,clamp(alpha,0.,1.)*(1.-smoothstep(.89,.995,t)));
}
` + noiseCode

// The previous world lives for a single render into an RGB plate. Release
// its geometry, shadow maps and tile cache before bringing in the next one.
export class Crossing {
  private plate: RenderTarget
  readonly mesh: Mesh<PlaneGeometry, MeshBasicNodeMaterial>
  private clock = uniform(new Vector4())
  private duration: number
  constructor(
    renderer: WebGPURenderer,
    scene: Scene,
    lens: PerspectiveCamera,
    width: number,
    height: number,
    reduced: boolean,
    seed: number,
  ) {
    const scale = Math.min(1, Math.sqrt(1000000 / Math.max(1, width * height)))
    this.duration = reduced ? 0.32 : 1.18
    this.plate = new RenderTarget(
      Math.max(2, Math.round(width * scale)),
      Math.max(2, Math.round(height * scale)),
      {
        colorSpace: LinearSRGBColorSpace,
        depthBuffer: true,
      },
    )
    renderer.setRenderTarget(this.plate)
    try {
      renderer.render(scene, lens)
    } catch (e) {
      this.plate.dispose()
      throw e
    } finally {
      renderer.setRenderTarget(null)
    }
    const m = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, transparent: true })
    const map = texture(this.plate.texture)
    this.clock.value.set(0, width / height, 0.625, reduced ? -1 : (seed >>> 0) % 71)
    m.vertexNode = vec4(positionGeometry.xy, 0, 1)
    m.colorNode = shader<'vec4'>(tear, map, sampler(map), screenUV, this.clock)
    this.mesh = new Mesh(new PlaneGeometry(2, 2), m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3.95
  }
  advance(time: number) {
    this.clock.value.x = Math.max(0, time) / this.duration
    return this.clock.value.x >= 1
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.plate.dispose()
  }
}
