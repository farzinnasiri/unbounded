import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  Vector2,
  Vector3,
} from 'three/webgpu'
import { attribute, positionGeometry, positionWorld, cameraPosition, varying, uniform } from 'three/tsl'
import { type Pigments, shader, noiseCode } from './materials'

// Position the painted strokes at the depths of the articulated joints.
// Only the material coordinates of the fabric are procedural. The broad
// seam follows the warp and the solar mark stays on the moving cloth.
const inkCode =
  `
fn travelerInk(pos:vec3f,dye:vec3f,cut:vec2f,climate:vec4f,air:vec4f,eclipse:f32,cutAndLoad:vec2f,point:vec3f,media:vec2f,optic:vec4f,sunDir:vec3f,eye:vec3f)->vec3f {
 let style=cutAndLoad.x;
 let front=step(2.,cut.x);
 let u=cut.x-4.*front;
 let t=cut.y;
 let wing=air.x*(1.-front);
 let breeze=air.y;
 // The mantle carries positive warp coordinates. Wrapped strokes use
 // the same derivative space below -1.5. Flat marks use the image plane.
 let sheet=select(vec2f(u,t),pos.xy,t<0. && t> -1.5);
 // Surface tangents come from the displaced world positions. Reverse
 // the winding on the lining so the same panel keeps its sunlight
 // while the camera crosses the edge. All derivatives precede branches.
 let px=dpdx(point);
 let py=dpdy(point);
 let ux=dpdx(sheet);
 let uy=dpdy(sheet);
 let slope=cross(px,py);
 let facing=select(-1.,1.,ux.x*uy.y-ux.y*uy.x<0.)*(1.-2.*front);
 let normal=facing*slope*inverseSqrt(max(1.e-16,dot(slope,slope)));
 let wash=clamp(dot(normal,sunDir),-1.,1.);
 let textile=abs(ux)+abs(uy);
 let pixel=min(.1,max(textile.x,textile.y));
 let tooth=mix(.5,value2(48.*sheet),1.-smoothstep(.008,.028,pixel));
 let grain=.022*(tooth-.5);
 let toothy=.018*(tooth-.5);
 let fibre=vec2f(13.*sheet.x,39.*sheet.y-21.*sheet.x);
 let drag=mix(.5,value2(fibre),1.-smoothstep(.009,.041,pixel));
 let light=.024*(value2(7.*sheet)-.5);
 var pigment=dye;
 if(t< -1.5) {
   // Bold planes of colour, a dark brush on the silhouette and dry
   // breaks in the halftone. Keep this legible on a 3-pixel-wide calf.
   let lit=smoothstep(-.23,-.055,wash+.098*drag);
   let bright=smoothstep(.61,.71,wash-.14*drag);
   let shade=mix(vec3f(.59,.53,.74),vec3f(1.,.945,.941),lit);
   let contour=1.-smoothstep(.102,.387,abs(dot(normal,normalize(eye-point))));
   let part=sin(u*43.982+t*2.85+.44*drag);
   let pleat=smoothstep(.78,.89,part)*.134;
   let glint=(.054+.042*drag)*bright;
   pigment=dye*(shade+glint-pleat)+vec3f(.071,.044,.024)*bright+.018*(drag-.5);
   pigment=mix(pigment,vec3f(.088,.064,.126),.78*contour);
 } else if(t>=0.) {
   // Three cuts of sail, lit like stacked washes of opaque pigment.
   let ibis=1.-step(.5,abs(style-1.));
   let kite=step(1.5,style);
   let rider=1.-step(.5,style);
   let lip=1.-t;
   let flareArc=sin(3.5*u+t*4.+breeze*.71);
   let flare=sin(3.*t+1.6*u+breeze*.81);
   let bias=(.7*t+.13*flare)*(.4+.6*t);
   let weave=u+bias+.051*sin(4.5*t+1.7*u+breeze*.73);
   let ridge=.71*sin(4.17*weave+.18*breeze)+.38*sin(7.*u-2.31*t+.47*breeze)+.48*wash;
   let shade=smoothstep(-.76,-.60,ridge+.66*t+.08*drag);
   let sun=smoothstep(.71,.81,ridge-.39*t+.044*drag);
   let wine=vec3f(.342,.047,.149);
   let ruby=vec3f(.641,.065,.139);
   let vermilion=vec3f(.885,.171,.102);
   let saffron=vec3f(1.,.352,.135);
   var cloth=mix(ruby,vermilion,shade);
   cloth=mix(cloth,mix(vec3f(.994,.267,.119),saffron,kite),sun);
   let slash=.72*u+.69*t+.018*flare;
   let crease=(1.-smoothstep(.064,.091,abs(slash+.11)))*smoothstep(.17,.61,t);
   cloth=mix(cloth,wine,crease*.42);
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
   let vane=smoothstep(.61,.89,abs(u))*(1.-smoothstep(.28,.65,t));
   let drop=1.-smoothstep(.05,.46,abs(t-.19+.18*u-.061*ridge));
   let underwing=wing*clamp(.065*drop+.37*vane*ibis+.24*vane*rider,0.,.59);
   cloth=mix(cloth,vec3f(.286,.082,.159),underwing);
   cloth=mix(cloth,vec3f(.472,.058,.151),.31*(1.-smoothstep(.0,.25,t)));
   let lining=smoothstep(.45,.81,abs(u)) * smoothstep(.16,.29,t-.16*ridge-.38*(1.-abs(u)));
   cloth=mix(cloth,vec3f(.293,.102,.218)+.091*shade+.042*drag,lining*wing*rider*.88);
   // Light follows the big diagonal pleats. On the fully extended
   // sail a broken return under the arms carves a second silhouette.
   let shoulder=abs(u)-.34+.26*t+.049*ridge;
   let panel=1.-smoothstep(.007,.036,abs(shoulder)-.056*(1.-t)+toothy);
   let fold=1.-smoothstep(.007,.034,abs(.58*u-.69*t+.29+toothy)-.036*(1.-t));
   let slip=max(fold*.68,panel*(1.-smoothstep(.092,.58+.104*u,t)))*smoothstep(.48,.91,wing)*(1.-kite);
   cloth=mix(cloth,vec3f(.217,.04,.092),slip*mix(.52,.76,ibis));
   let turn=1.-smoothstep(.009,.054,abs(t-.82-.377*u+.04*drag)+toothy);
   cloth=mix(cloth,wine,turn*.6*ibis*wing);
   let gold=mix(vec3f(1.,.81,.402),vec3f(1.,.691,.269),rider);
   let seam=1.-smoothstep(.001,.009,abs(t-.46+.41*u-.025*flare)+toothy*.38);
   let heel=1.-smoothstep(.0,.009,abs(lip-.033)+toothy);
   // Eclipse and trailing beads on Sirocco, a tilted crescent on Ibis.
   let centre=vec2f(mix(-.099,.129,rider)*(1.-wing)+.158*rider*wing,.386-.057*wing+.044*rider);
   let r=vec2f(mix(.329-.005*rider,.092+.017*rider,wing),mix(.144+.016*rider,.187+.021*rider,wing));

   let moon=(vec2f(u-.074*(t-.217),t-(.116-.105*wing)*u)-centre)/r;
   let arc=length(moon);
   let rim=length(moon+vec2f(.063+.025*ibis,.057+.244*ibis));
   let aaRadius=max(.038,min(.207, .61*length(textile/r)));
   let moonInk=(1.-smoothstep(1.-aaRadius,1.+aaRadius,arc+toothy*2.7))*smoothstep(.776-aaRadius,.776+aaRadius,rim+toothy*1.7);
   let bead= min(length(moon-vec2f(-.64,1.21))-.177,
       min(length(moon-vec2f(-.99,1.57))-.118,length(moon-vec2f(-1.29,1.893))-.076));
   let paint=max(moonInk,rider*(1.-smoothstep(-.03,.024,bead+toothy)));
   let flutter=.091*sin(u*6.+t*4.+breeze*.35)+.051*ridge;
   let underHem=smoothstep(.61,.667,t+flutter+.26*abs(u))*kite*wing*(1.-front);
   cloth=mix(cloth,mix(saffronHem,vec3f(1.,.959,.775),.59*shade),underHem);
   let chest=vec2f((u+.082+.13*t)*3.81,(t-.448-.095*u)*6.);
   let disk=length(chest);
   let inside=length(chest+vec2f(-.097,.286));
   let breast=(1.-smoothstep(.88,1.08,disk+.11*toothy))*smoothstep(.71,.91,inside);
   let stamp=mix(mix(paint,breast*ibis,front),max(seam,heel*.69),kite)*(1.-front*smoothstep(.15,.55,air.x));
   // Shadow hatching is printed along the weave. Suppress the small
   // breaks as soon as the projected marks approach a pixel.
   let hatch=1.-smoothstep(.26,.64,sin(49.*u+92.*t+.76*drag));
   let grainEdge=(1.-smoothstep(.014,.036,pixel))*(1.-smoothstep(.04,.31,abs(ridge+.284+toothy)));
   let glint=smoothstep(.035,.23,wash+.18*ridge);
   cloth=mix(cloth*vec3f(.83,.74,.94),cloth+vec3f(.042,.046,.023),.21+.79*glint);
   cloth=mix(cloth,wine,.26*hatch*grainEdge);
   // A narrow key line separates the loose hem from light and dark
   // backgrounds alike. Its width is measured in screen pixels.
   let stroke=min((1.-abs(u))/max(.0001,textile.x),lip/max(.0001,textile.y));
   let edge=1.-smoothstep(.48,1.57,stroke+toothy*6.);
   cloth=mix(cloth,mix(vec3f(.226,.055,.117),vec3f(1.,.615,.266),smoothstep(.52,.88,wash)),edge*.87);
   // Water drains towards the hem. Pigment remains dark below the
   // ragged waterline even after the body clears the free surface.
   let soaked=air.z;
   let tide=lip-1.11*soaked+.069*ridge+.109*(drag-.5);
   let damp=(1.-smoothstep(-.02,.04,tide))*smoothstep(.0,.13,soaked);
   cloth=mix(cloth,cloth*vec3f(.64,.62,.89)+vec3f(.016,.006,.051),damp);
   cloth+=vec3f(.19,.224,.19)*damp*smoothstep(.59,.87,drag+.21*sun-.26*abs(tide));
   // The gilded edge reaches the two tips at full reserve. On release
   // the gold lifts into the outer folds. The centre mark stays legible
   // as burnished copper when empty.
   let burn=cutAndLoad.y;
   let needle=abs(u)-1.12*air.w+.022*(drag-.5);
   let charged=(1.-smoothstep(-.04,.04,needle))*smoothstep(.0,.08,air.w);
   let selvedge=1.-smoothstep(.014,.036,lip-.021*burn+.011*toothy);
   let heat=smoothstep(.72,.96,t+.111*ridge);
   let illuminated=mix(gold,vec3f(1.,.964,.777),.65*burn+.3*kite);
   cloth=mix(cloth,illuminated,charged*selvedge*(.56+.42*burn)*(1.-front));
   cloth+=burn*heat*(1.-front)*vec3f(.246,.102,.017);
   let emblem=mix(vec3f(.78,.32,.139),illuminated,.36+.64*air.w);
   cloth=mix(cloth,emblem*(.89+.092*shade+.054*drag),
     stamp*(.94+.052*tooth-.28*step(.865,drag)));
   pigment=cloth+vec3f(.065,.043,.033)*(drag-.5);
 }
 let c=max(vec3f(.015),pigment+grain+light);
 let submerged=step(.01,media.x)*smoothstep(-.02,.16,media.x-point.y);
 let caustic=.5+.5*sin(point.z*2.7+point.x*4.3+1.37*climate.w+.88*tooth);
 let bounce=vec3f(.072,.139,.169)+optic.z*vec3f(.037,.045,-.061)+optic.w*vec3f(.021,-.039,.042);
 let water=bounce+vec3f(.82,.83,.93)*c+.103*caustic*caustic*caustic;
 let edgeDepth=abs(media.x-point.y+.022*(tooth-.5));
 let meniscus=step(.01,media.x)*step(media.x,eye.y)*(1.-smoothstep(.004,.023,edgeDepth));
 let glow=media.y*(1.-smoothstep(.0,4.,point.y))*(.77+.23*tooth);
 let illuminated=mix(c,water,submerged)*mix(vec3f(.69,.75,.9),vec3f(1.),climate.y)+vec3f(.14,.041,.013)*glow;
 let rim=mix(illuminated,vec3f(.99,.994,.889),(.54+.29*caustic)*meniscus);
 return toLinear(mix(rim,rim*vec3f(.77,.715,.94)+vec3f(.009,.021,.057),eclipse));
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
  private inset = 0
  private stroke = 0
  private near = 0
  private far = 0
  private gradientX = 0
  private gradientY = 0
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>
  readonly cutAndLoad = uniform(new Vector2(1, 0))
  readonly eye = uniform(new Vector3())
  constructor(palette: Pigments) {
    const g = new BufferGeometry()
    const m = new MeshBasicNodeMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: true,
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
    // During the reflected pass media.x is the negated free surface.
    // A swimmer below it must not cast a floating second reflection.
    if (palette.world.sea > 0.01 && palette.world.mirror)
      m.maskNode = positionWorld.y.greaterThan(palette.media.x.negate())
    m.colorNode = shader<'vec3'>(
      inkCode,
      varying(positionGeometry),
      attribute('dye', 'vec3'),
      attribute('cut', 'vec2'),
      palette.climate,
      palette.fabric,
      varying(palette.atlas.sunlight.at(positionWorld).x),
      this.cutAndLoad,
      positionWorld,
      palette.media,
      palette.optics,
      palette.sun,
      cameraPosition,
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
  layer(a: Vector3, b?: Vector3, inset = 0) {
    this.inset = inset
    this.stroke = 0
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
    // Nested strokes on a joint retain their paint order even with
    // depth writes enabled for overlaps between limb and fabric.
    this.stroke += 0.00135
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
    this.pos[j * 3 + 2] = z + (t === -1 ? this.inset + this.stroke : 0)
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
  strokeIndex() {
    return this.v
  }
  // Apply the head angle to the drawn features, including the edge of
  // a hat. The neck and shoulder line stay on their physical joints.
  turn(first: number, anchor: Vector3, radians: number) {
    const cs = Math.cos(radians),
      sn = Math.sin(radians)
    const x = anchor.x,
      y = anchor.y
    for (let j = first * 3; j < this.v * 3; j += 3) {
      const dx = this.pos[j] - x,
        dy = this.pos[j + 1] - y
      this.pos[j] = x + dx * cs - dy * sn
      this.pos[j + 1] = y + dy * cs + dx * sn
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
