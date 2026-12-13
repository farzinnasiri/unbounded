import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
} from 'three/webgpu'
import { attribute, positionGeometry, positionWorld, varying, uniform } from 'three/tsl'
import { type Pigments, shader, noiseCode } from './materials'

// Position the painted strokes at the depths of the articulated joints.
// Only the material coordinates of the fabric are procedural. The broad
// seam follows the warp and the solar mark stays on the moving cloth.
const inkCode =
  `
fn travelerInk(pos:vec3f,dye:vec3f,cut:vec2f,climate:vec4f,air:vec2f,eclipse:f32,style:f32,point:vec3f,media:vec2f,optic:vec4f)->vec3f {
 let u=cut.x;
 let t=cut.y;
 let wing=air.x;
 let breeze=air.y;
 let sheet=mix(pos.xy,cut,step(0.,t));
 let fleck=rand2(floor(sheet*377.));
 let tooth=value2(72.*sheet);
 let grain=.072*(fleck-.5)+.047*(tooth-.5);
 let toothy=.017*(tooth-.5)+.008*(fleck-.5);
 let drag=value2(vec2f(16.*sheet.x,62.*sheet.y-27.*sheet.x));
 let light=.023*(value2(8.*sheet)-.5);
 var pigment=dye;
 if(t>=0.) {
   // Three cuts of sail, lit like stacked washes of opaque pigment.
   let ibis=1.-step(.5,abs(style-1.));
   let kite=step(1.5,style);
   let rider=1.-step(.5,style);
   let lip=1.-t;
   let flareArc=sin(3.5*u+t*4.+breeze*.71);
   let flare=sin(3.*t+1.6*u+breeze*.81);
   let bias=(.7*t+.13*flare)*(.4+.6*t);
   let weave=u+bias+.051*sin(4.5*t+1.7*u+breeze*.73);
   let ridge=sin(4.17*weave+.18*breeze)+.47*sin(7.*u-2.31*t+.47*breeze);
   let shade=smoothstep(-.76,-.60,ridge+.66*t+.08*drag);
   let sun=smoothstep(.71,.81,ridge-.39*t+.044*drag);
   let wine=vec3f(.43,.055,.134);
   let ruby=vec3f(.686,.085,.139);
   let vermilion=vec3f(.893,.183,.111);
   let saffron=vec3f(1.,.352,.135);
   var cloth=mix(ruby,vermilion,shade);
   cloth=mix(cloth,mix(vec3f(.994,.267,.119),saffron,kite),sun);
   let slash=.62*u+.53*t+.04*flare;
   let crease=(1.-smoothstep(.064,.091,abs(slash+.11)))*smoothstep(.17,.61,t);
   cloth=mix(cloth,wine,crease*.52);
   let inner=abs(u)-.513*t+.055*flareArc+.068*t*ridge;
   cloth=mix(cloth,vec3f(.512,.049,.107),.32*(1.-smoothstep(.015,.046,abs(inner-.065)+toothy))*wing);
   cloth=mix(cloth,vec3f(.961,.298,.137),.49*(1.-smoothstep(.006,.026,abs(inner-.157)+toothy)));
   let dart=1.-smoothstep(.04,.073,abs(.43*u-.632*t+.231+.082*flareArc)+toothy);
   cloth=mix(cloth,wine,.44*dart*smoothstep(.16,.51,t));
   let tuck=smoothstep(.52,.54,u*.61+t*.38+toothy)*smoothstep(.59,.87,t);
   let shadow=smoothstep(.73,.75,-u-.14*flare+.09*ridge+toothy)*smoothstep(.18,.86,t);
   cloth=mix(cloth,wine,.74*max(shadow,tuck));
   let folded=1.-smoothstep(.021,.036,lip-(.083+.169*kite)*smoothstep(.06,.68,-ridge+.3)*(.5+.5*flare)-.051*kite+toothy);
   let raw=vec3f(.984,.725,.353)+.107*ridge;
   let saffronHem=mix(raw,vec3f(1.,.941,.74),.23+smoothstep(.2,.8,sin(5.3*u-1.6*t+.161*breeze))*.62);
   cloth=mix(cloth,mix(wine,saffronHem,kite),folded);
   // Dye follows the warp. Broad planes carry to play scale and shorter
   // breaks of brush texture emerge on the near side of a crease.
   let lightFold=.42+.39*rider+.23*kite;
   let gather=abs(.66*u+.32*t-.16+.076*flareArc+.21*wing*abs(u));
   let under=smoothstep(.18,.205,gather+toothy)*(1.-smoothstep(.21,.338,gather+.055*drag));
   let dryFold=smoothstep(.54,.55,.49*t-.21*u+.33*drag+.078*flare+.26*tooth);
   cloth=mix(cloth,wine,lightFold*under*mix(.19,.46,dryFold)*(1.-folded));
   let cutline=abs(u-.48+.21*t+.061*flareArc+.088*t*drag);
   cloth+=vec3f(.061,.053,.025)*(1.-smoothstep(.012,.061,cutline))*smoothstep(.26,.65,t);
   // Sirocco's scalloped shadow, Ibis's dark gathered shoulder, Kite's
   // bright lining. A loaded wing keeps its leading edge in shadow.
   let vane=smoothstep(.51,.89,abs(u))*(1.-smoothstep(.28,.65,t));
   let drop=1.-smoothstep(.05,.46,abs(t-.19+.18*u-.061*ridge));
   let underwing=wing*clamp(.065*drop+.37*vane*ibis+.24*vane*rider,0.,.59);
   cloth=mix(cloth,vec3f(.286,.082,.159),underwing);
   cloth=mix(cloth,vec3f(.472,.058,.151),.31*(1.-smoothstep(.0,.25,t)));
   let gold=mix(vec3f(1.,.81,.402),vec3f(1.,.691,.269),rider);
   let seam=1.-smoothstep(.001,.009,abs(t-.46+.41*u-.025*flare)+toothy*.38);
   let heel=1.-smoothstep(.0,.009,abs(lip-.033)+toothy);
   // Eclipse and trailing beads on Sirocco, a tilted crescent on Ibis.
   let centre=vec2f(mix(-.11,.087,rider)*(1.-wing),.302+.054*rider);
   let r=vec2f(mix(.351,.078,wing),mix(.139,.21,wing)+.034*rider);
   let moon=(vec2f(u-.159*(t-.217),t-(.109-.065*wing)*u)-centre)/r;
   let arc=length(moon);
   let rim=length(moon+vec2f(.063+.067*ibis,.057+.23*ibis));
   let moonInk=(1.-smoothstep(.966,1.04,arc+toothy*2.7))*smoothstep(.775,.863,rim+toothy*1.7);
   let bead= min(length(moon-vec2f(-.64,1.21))-.177,
       min(length(moon-vec2f(-.99,1.57))-.118,length(moon-vec2f(-1.29,1.893))-.076));
   let paint=max(moonInk,rider*(1.-smoothstep(-.03,.024,bead+toothy)));
   let stamp=mix(paint,max(seam,heel*.69),kite);
   cloth=mix(cloth,mix(gold,vec3f(1.,.916,.741),kite)*(.89+.092*shade+.054*drag),
     stamp*(.94+.052*tooth-.28*step(.865,drag)));
   pigment=cloth+vec3f(.071,.058,.045)*(drag-.5);
 }
 let dry=step(.987,fleck)*smoothstep(.42,.79,tooth);
 let c=max(vec3f(.015),pigment+grain+light+dry*vec3f(.22,.172,.143));
 let submerged=step(.01,media.x)*smoothstep(-.02,.16,media.x-point.y);
 let caustic=.5+.5*sin(point.z*2.7+point.x*4.3+1.37*climate.w+.88*tooth);
 let bounce=vec3f(.072,.139,.169)+optic.z*vec3f(.037,.045,-.061)+optic.w*vec3f(.021,-.039,.042);
 let water=bounce+vec3f(.82,.83,.93)*c+.103*caustic*caustic*caustic;
 let glow=media.y*(1.-smoothstep(.0,4.,point.y))*(.77+.23*tooth);
 let illuminated=mix(c,water,submerged)*mix(vec3f(.69,.75,.9),vec3f(1.),climate.y)+vec3f(.14,.041,.013)*glow;
 return toLinear(mix(illuminated,illuminated*vec3f(.77,.715,.94)+vec3f(.009,.021,.057),eclipse));
}
` + noiseCode

const limit = 4608
export class Ink {
  private readonly pos = new Float32Array(3 * limit)
  private readonly dyes = new Float32Array(3 * limit)
  private readonly cut = new Float32Array(2 * limit)
  private readonly index = new Uint16Array(5 * limit)
  private v = 0
  private count = 0
  private first = 0
  private layout = -1
  private redraw = true
  private lastSize = 0
  private depth = 0
  private near = 0
  private far = 0
  private gradientX = 0
  private gradientY = 0
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  readonly style = uniform(1)
  readonly eye = uniform(new Vector3())
  constructor(palette: Pigments) {
    const g = new BufferGeometry()
    const m = new MeshBasicNodeMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      forceSinglePass: true,
    })
    // The points are projected in the main view. Put them back at the
    // depth of each joint along its ray for correct perspective in water.
    m.positionNode = shader<'vec3'>(
      `
fn footing(p:vec3f,eye:vec3f) -> vec3f {
 return mix(vec3f(p.xy,0.),eye,p.z/max(.14,eye.z));
}`,
      positionGeometry,
      this.eye,
    )
    m.colorNode = shader<'vec3'>(
      inkCode,
      varying(positionGeometry),
      attribute('dye', 'vec3'),
      attribute('cut', 'vec2'),
      palette.climate,
      palette.fabric,
      varying(palette.atlas.sunlight.at(positionWorld).x),
      this.style,
      positionWorld,
      palette.media,
      palette.optics,
    )
    g.setAttribute('position', new BufferAttribute(this.pos, 3))
    g.setAttribute('dye', new BufferAttribute(this.dyes, 3))
    g.setAttribute('cut', new BufferAttribute(this.cut, 2))
    g.setIndex(new BufferAttribute(this.index, 1))
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }
  // A pose moves the brush strokes but preserves their order, colour,
  // UVs and connectivity. Repaint those only when the set of strokes
  // changes. Use versioned attributes so a mirror can reuse the upload.
  begin(layout: number) {
    this.redraw = layout !== this.layout
    this.layout = layout
    if (this.redraw) this.count = 0
    this.v = this.first = 0
  }
  // A line between two projected joints carries a linear depth ramp.
  layer(a: Vector3, b?: Vector3) {
    const x = (b?.x ?? a.x) - a.x,
      y = (b?.y ?? a.y) - a.y
    const scale = ((b?.z ?? a.z) - a.z) / Math.max(0.0005, x * x + y * y)
    // Never extrapolate a stroke several metres behind the limb when
    // both joints nearly coincide on screen (an ankle aimed at the eye).
    this.near = Math.max(a.z, b?.z ?? a.z) + 0.039
    this.far = Math.min(a.z, b?.z ?? a.z) - 0.039
    this.gradientX = x * scale
    this.gradientY = y * scale
    this.depth = a.z - this.gradientX * a.x - this.gradientY * a.y
  }
  start() {
    this.first = this.v
  }
  dot(
    x: number,
    y: number,
    color: number,
    u = 0,
    t = -1,
    z = Math.max(this.far, Math.min(this.near, this.depth + this.gradientX * x + this.gradientY * y)),
  ) {
    const j = this.v++
    this.pos[j * 3] = x
    this.pos[j * 3 + 1] = y
    this.pos[j * 3 + 2] = z
    if (!this.redraw) return
    this.dyes[j * 3] = (color >> 16) / 255
    this.dyes[j * 3 + 1] = ((color >> 8) & 255) / 255
    this.dyes[j * 3 + 2] = (color & 255) / 255
    this.cut[j * 2] = u
    this.cut[j * 2 + 1] = t
  }
  join(width = 2) {
    if (!this.redraw || this.v - this.first <= width) return
    for (let i = this.v - width; i < this.v - 1; i++) {
      const a = i - width
      this.index[this.count++] = a
      this.index[this.count++] = a + 1
      this.index[this.count++] = i
      this.index[this.count++] = i
      this.index[this.count++] = a + 1
      this.index[this.count++] = i + 1
    }
  }
  quad(
    color: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3 = x2,
    y3 = y2,
  ) {
    this.start()
    this.dot(x0, y0, color)
    this.dot(x1, y1, color)
    this.dot(x3, y3, color)
    this.dot(x2, y2, color)
    this.join()
  }
  // Two quadratic edges leave the same point and meet at a tapered tip.
  leaf(
    x: number,
    y: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number,
    ex: number,
    ey: number,
    color: number,
    steps = 7,
  ) {
    this.start()
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        k = 2 * t * (1 - t),
        u = (1 - t) * (1 - t)
      this.dot(x * u + cx * k + ex * t * t, y * u + cy * k + ey * t * t, color)
      this.dot(x * u + dx * k + ex * t * t, y * u + dy * k + ey * t * t, color)
      this.join()
    }
  }
  // Variable pressure brush. r0, rm and r1 are the radii at start, mid
  // stroke, and end, which keeps the character readable at phone scale.
  line(
    x: number,
    y: number,
    cx: number,
    cy: number,
    ex: number,
    ey: number,
    r0: number,
    rm: number,
    r1: number,
    color: number,
    steps = 7,
  ) {
    this.start()
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        u = 1 - t,
        k = 2 * t * u
      const px = u * u * x + k * cx + t * t * ex,
        py = u * u * y + k * cy + t * t * ey
      const tx = (cx - x) * u + (ex - cx) * t,
        ty = (cy - y) * u + (ey - cy) * t
      const r =
        (u * u * r0 + k * (2 * rm - (r0 + r1) * 0.5) + t * t * r1) / (Math.sqrt(tx * tx + ty * ty) || 1)
      this.dot(px + ty * r, py - tx * r, color)
      this.dot(px - ty * r, py + tx * r, color)
      this.join()
    }
  }
  oval(x: number, y: number, w: number, h: number, color: number, n = 12) {
    this.start()
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI,
        s = Math.sin(a) * h
      this.dot(x + w * Math.cos(a), y + s, color)
      this.dot(x + w * Math.cos(a), y - s, color)
      this.join()
    }
  }
  halo(x: number, y: number, r: number, w: number, color: number) {
    this.start()
    for (let i = 0; i <= 26; i++) {
      const a = (i * Math.PI) / 13,
        c = Math.cos(a),
        s = Math.sin(a)
      this.dot(x + r * c, y + r * s, color)
      this.dot(x + (r - w) * c, y + (r - w) * s, color)
      this.join()
    }
  }
  finish() {
    if (this.v > limit || this.count > this.index.length) throw Error('Illustration buffer overflow')
    const g = this.mesh.geometry
    if (this.redraw) {
      this.lastSize = this.v
      g.setDrawRange(0, this.count)
      g.attributes.cut.needsUpdate = true
      g.attributes.dye.needsUpdate = true
      g.index!.needsUpdate = true
    } else if (this.v !== this.lastSize) throw Error('A new stroke needs a distinct illustration layout')
    g.attributes.position.needsUpdate = true
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
