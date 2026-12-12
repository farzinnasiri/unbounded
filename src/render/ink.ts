import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
  Vector4,
} from 'three/webgpu'
import { attribute, positionGeometry, positionWorld, varying, uniform } from 'three/tsl'
import { type Pigments, shader, noiseCode } from './materials'

// An illustration in a moving plane. Coordinates are metres, measured
// from the feet. No lights or interpolated mesh normals on the figure.
// The worn edges and colour separations stay attached to each print.
const inkCode =
  `
fn travelerInk(pos:vec3f,dye:vec3f,cut:vec2f,climate:vec4f,air:vec2f,eclipse:f32) -> vec3f {
  let paper=pos.xy;
  let grain=rand2(floor(paper*367.));
  let tooth=value2(72.*paper);
  let u=cut.x;
  let t=cut.y;
  let wing=air.x;
  let wind=air.y;
  let hem=abs(u);
  let seam=1.-t;
  let grainline=sin(u*8.6+t*3.1+2.*wind);
  let fork=u+.053*sin(t*5.+4.4*u+wind*.76)+.017*t*sin(t*9.-wind);
  let f=sin(14.7*fork+2.7*t+.69*grainline);
  let pleat=cos(28.*fork+1.6*t+.82*wind);
  let fieldValue=f+.47*pleat+.61*sin(7.*u-t*1.4)+.09*(grain-.5);
  let wrinkle=abs(sin(29.*fork+10.*t+.9*sin(u*11.+wind)));
  let shade=smoothstep(-.78,-.60,fieldValue);
  let red=mix(vec3f(.76,.048,.095),vec3f(1.,.196,.092),smoothstep(.0,.63,fieldValue));
  var cloth=mix(vec3f(.52,.026,.13),red,shade);
  let base=(1.-smoothstep(.12,.49,t))*(1.-hem);
  cloth=mix(cloth,vec3f(.975,.204,.085),base*.67);
  let stroke=1.-smoothstep(.009,.058,wrinkle);
  cloth=mix(cloth,vec3f(.14,.071,.168),smoothstep(.87,1.27,-fieldValue)*smoothstep(.22,.74,t)*.92);
  cloth+=vec3f(.18,.147,.106)*stroke*smoothstep(.04,.62,f)*smoothstep(.1,.45,t);
  let back=seam+.065*grainline+.25*wing*(.4-hem);
  cloth=mix(cloth,vec3f(.174,.063,.151),1.-smoothstep(-.013,.002,back-.045));
  let lip=1.-smoothstep(.002,.012,abs(min((1.-hem)*.6,seam)-.032));
  let thread=1.-smoothstep(.0,.005,abs(seam-.092+.016*grainline));
  cloth=mix(cloth,vec3f(1.,.616,.276),.86*lip+thread*.75);
  let dart=abs(abs(u)-.12-.72*abs(t-.27));
  cloth=mix(cloth,vec3f(1.,.444,.209),.81*(1.-smoothstep(.0,.017,dart))*(1.-smoothstep(.025,.081,abs(t-.27))));
  // Swept copper threads follow tension in the pleats as the mantle opens.
  let threadUV=(.43*t+.58*fork+.076*f-.13*hem)*73.;
  let threadWidth=fwidth(threadUV);
  let silk=(1.-smoothstep(.043,.093+threadWidth,abs(fract(threadUV)-.5)))*(1.-smoothstep(.08,.51,threadWidth));
  cloth=mix(cloth,vec3f(1.,.58,.22),wing*silk*(.15+.28*shade)*smoothstep(.03,.24,hem));
  let cap=mix(dye,cloth,step(.0,t));
  let nap=.034*(tooth-.5)+.095*(grain-.5);
  let dry=step(.982,grain)*smoothstep(.46,.79,tooth);
  let c=cap+nap+dry*vec3f(.27,.20,.153);
  let illuminated=c*mix(vec3f(.71,.74,.91),vec3f(1.),climate.y);
  return toLinear(mix(illuminated,illuminated*vec3f(.73,.69,.94)+vec3f(.009,.021,.057),eclipse));
}
` + noiseCode

// The largest drawing (both contact prints, spray and exposed heels)
// uses 3,661 vertices and 13,422 indices.
const limit = 4096
export class Ink {
  private readonly pos = new Float32Array(3 * limit)
  private readonly dyes = new Float32Array(3 * limit)
  private readonly cut = new Float32Array(2 * limit)
  private readonly index = new Uint16Array(4 * limit)
  private v = 0
  private count = 0
  private first = 0
  private layout = -1
  private redraw = true
  private lastSize = 0
  // The cut attribute uses nonnegative coordinates on the mantle,
  // -1 on body strokes and -2 on strokes anchored to the boot probes.
  atFeet = false
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  readonly feet = uniform(new Vector4())
  readonly eye = uniform(new Vector3())
  constructor(palette: Pigments) {
    const g = new BufferGeometry()
    const m = new MeshBasicNodeMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      forceSinglePass: true,
    })
    // Move the leg strokes along their view rays to the true depth
    // of each boot. This leaves the drawing unchanged in the main view
    // while the reflected boots meet their soles on the brine plane.
    m.positionNode = shader<'vec3'>(
      `
fn footing(p:vec3f,eye:vec3f,feet:vec4f,cut:vec2f) -> vec3f {
 if(cut.y > -1.5) {return p;}
 let span=feet.z-feet.x;
 let a=clamp((p.x-feet.x)*span/max(.001,span*span),0.,1.);
 let shift=mix(feet.y,feet.w,a)*(1.-smoothstep(.31,.77,p.y));
 return mix(p,eye,shift/max(.14,eye.z));
}`,
      positionGeometry,
      this.eye,
      this.feet,
      attribute('cut', 'vec2'),
    )
    m.colorNode = shader<'vec3'>(
      inkCode,
      varying(positionGeometry),
      attribute('dye', 'vec3'),
      attribute('cut', 'vec2'),
      palette.climate,
      palette.fabric,
      varying(palette.atlas.sunlight.at(positionWorld).x),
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
  // Scale a completed group of brush strokes about a joint. Keeping this
  // local avoids changing the projected foot contacts or the flowing cloth.
  mark() {
    return this.v
  }
  fit(start: number, x: number, y: number, sx: number, sy = sx) {
    for (let i = start * 3; i < this.v * 3; i += 3) {
      this.pos[i] = x + (this.pos[i] - x) * sx
      this.pos[i + 1] = y + (this.pos[i + 1] - y) * sy
    }
  }
  start() {
    this.first = this.v
  }
  dot(x: number, y: number, color: number, u = 0, t = -1) {
    const j = this.v++
    this.pos[j * 3] = x
    this.pos[j * 3 + 1] = y
    if (!this.redraw) return
    this.dyes[j * 3] = (color >> 16) / 255
    this.dyes[j * 3 + 1] = ((color >> 8) & 255) / 255
    this.dyes[j * 3 + 2] = (color & 255) / 255
    this.cut[j * 2] = u
    this.cut[j * 2 + 1] = this.atFeet ? -2 : t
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
