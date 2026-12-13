import { fractureField } from './caldera'
import { distantSky, traceFloor } from './cosmos'
import {
  BackSide,
  Color,
  MeshBasicNodeMaterial,
  type Node,
  SphereGeometry,
  Mesh,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
} from 'three/webgpu'
import {
  abs,
  attribute,
  cameraPosition,
  float,
  max,
  positionWorld,
  screenUV,
  sampler,
  smoothstep,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  wgslFn,
} from 'three/tsl'
import { smooth } from '../core/math'
import type { World } from '../core/world'
import type { DebugFlags } from '../core/config'
import type { Impressions } from './impressions'
import { paper } from './paper'
import { waterLight } from './waterLight'
import { CELLS, type HeightAtlas } from './elevation'

// WGSL handles the colour equations. TSL owns the attributes, vertex
// interpolation, bindings, textures and output transform on both platforms.
export function shader<S extends 'vec2' | 'vec3' | 'vec4' | 'float'>(code: string, ...inputs: Node[]) {
  return wgslFn<Node[]>(code)(...inputs) as Node<S>
}
export const noiseCode = `
fn rand2(pixel: vec2f) -> f32 {
  var p = fract(pixel.xyx * vec3f(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
fn value2(p:vec2f) -> f32 {
  let i=floor(p);
  var a=fract(p);
  a=a*a*(3.-2.*a);
  return mix(mix(rand2(i),rand2(i+vec2f(1,0)),a.x),
    mix(rand2(i+vec2f(0,1)),rand2(i+vec2f(1,1)),a.x),a.y);
}
fn layers(p:vec2f) -> f32 {
  let r=mat2x2f(.8,.6,-.6,.8);
  return value2(p)*.54+value2(r*p*2.15)*.27+value2(p*4.9)*.13+value2(r*p*10.1)*.06;
}
fn toLinear(c:vec3f) -> vec3f { return pow(max(c,vec3f(0)),vec3f(2.2)); }
`

// A distant ridge dissolves into exactly the same atmospheric gradient
// as the sky above it. At sunrise this also removes hard polygon silhouettes.
const atmosphere =
  `
fn washSky(h:f32,loom:f32,day:f32,f:f32,elev:f32,optic:vec4f)->vec3f {
  let sunset=1.-smoothstep(.0,.56,elev);
  let horizon=mix(vec3f(.729,.943,.991),vec3f(1.,.945,.755),loom);
  let zenith=mix(vec3f(.0,.511,.908),vec3f(.016,.318,.57),loom);
  let low=mix(vec3f(.0,.744,.925),vec3f(.04,.691,.786),loom);
  var light=mix(horizon,low,smoothstep(.0,.21,h));
  light=mix(light,zenith,smoothstep(.13,.74,h));
  light=mix(light,vec3f(.015,.237,.57),smoothstep(.54,1.,h)*.82);
  light=mix(light,vec3f(.998,.47,.3),sunset*(.37+.53*f*f)*exp(-h*4.));
  let crystal=mix(vec3f(1.,.914,.764),vec3f(.147,.564,.866),smoothstep(.0,.32,h));
  light=mix(light,mix(crystal,vec3f(.066,.241,.598),smoothstep(.29,.84,h)),optic.x);
  let ochre=mix(vec3f(1.,.741,.427),vec3f(.169,.382,.461),smoothstep(.0,.52,h));
  light=mix(light,ochre,optic.y*.92);
  return mix(mix(vec3f(.135,.244,.421),vec3f(.015,.033,.125),smoothstep(.0,.34,h)),light,day);
}
fn disk(d:vec3f,sun:vec3f,day:f32,f:f32)->vec3f {
  let sunDist=length(d-sun);
  let glow=vec3f(1.,.832,.52)*(.25*pow(f,21.)+.21*pow(f,194.))*day;
  return glow;
}
// Eye-space attenuation alone leaves the far edge of the height field
// visible below the ocean horizon. The dome and rock converge to the
// same light returned by a deep column. Beams converge on the refracted
// sun, with the phase carried slowly across the ray by surface waves.
fn inWater(d:vec3f,eye:vec3f,sun:vec3f,lens:f32,climate:vec4f,optic:vec4f)->vec3f {
 let day=climate.y;
 let time=climate.w;
 let channel=normalize(vec3f(sun.x*.71,.74+sun.y*.22,sun.z*.71));
 let across=normalize(vec3f(-channel.z,.0,channel.x));
 // Project a fan around the refracted source. Never mirror the
 // pattern at the horizon, where beams should cross without bending.
 let cosine=clamp(dot(channel,d),-1.,1.);
 let fan=dot(d,across)/sqrt(.059+1.-cosine*cosine);
 let u=20.*fan+.121*dot(eye,across);
 let phase=u+.24*sin(u*.54-.065*time)+.67*dot(d,channel);
 let stream=sin(phase+.13*time)+.49*cos(1.71*phase-.16*time)+.25*sin(2.78*phase+.21*time);
 let beam=smoothstep(.35,1.3,stream)+.27*smoothstep(.5,.91,cos(4.2*u+.119*time));
 let direct=clamp(dot(channel,d),.0,1.);
 let air=clamp(.74+.76*d.y-.009*lens,0.,1.);
 let silt=returnLight(air,optic);
 // A broad silver shaft with slower, finer filaments above the
 // refracted horizon. The two strata slide past each other on a dive.
 let farFan=fan*43.+.06*dot(eye,across)-time*.079;
 let seams=smoothstep(.22,1.34,.83*cos(farFan)+.62*sin(farFan*1.53+phase));
 let bloom=(.09+.18*beam+.42*direct+.071*seams)*max(.0,d.y+.72);
 let haze=(.38+.62*smoothstep(-.22,.31,cosine))*smoothstep(.0,11.,lens)*exp(-.009*lens);
 // Let brighter shafts penetrate the blue body of water at depth.
 let glint=(bloom+.23*smoothstep(.52,.96,beam+.18*seams)*max(.0,d.y+1.))*haze;
 return silt*(.39+.61*day)+vec3f(.838,.968,.711)*glint*day;
}
` + waterLight
const skyUV = `
fn cloudUV(dir:vec3f,eye:vec3f,wind:vec3f,t:vec4f)->vec2f {
  let d=normalize(dir);
  let deck=max(64.,eye.y-156.)/(.068+max(-d.y,0.));
  let upper=max(205.,635.-min(eye.y,430.))/(.08+max(d.y,.0));
  let coords=eye.xz+d.xz*select(upper,deck,d.y<0.)-wind.xz*t.w;
  return coords*vec2f(.00020,.00038);
}`

const ordinarySky =
  `
fn skyWash(dir:vec3f,sun:vec3f,climate:vec4f,screen:vec2f,eye:vec3f,media:vec2f,optic:vec4f,ink:texture_2d<f32>,s:sampler,uv:vec2f,dx:vec2f,dy:vec2f) -> vec3f {
  let d=normalize(dir);
  let h=max(d.y,0.);
  let loom=climate.x;
  let day=climate.y;
  let f=clamp(dot(d,sun),0.,1.);
  var c=washSky(h,loom,day,f,sun.y,optic);
  // A cut-paper cumulus bank with a sunlit lip, a blue underside and
  // a second transparent impression carried by the same prevailing air.
  // A single wash crosses from the outer terrain rings to the dome.
  // Gradients are taken by the caller before branching at the horizon.
  var skyTex=vec4f(.5);
  var wisp=vec4f(.5);
  let below=smoothstep(.011,.248,-d.y)*smoothstep(153.,546.,eye.y);
  if(h>.024 || below>.0) {
    let zoom=vec2f(1.7,5.1);
    skyTex=textureSampleGrad(ink,s,uv,dx,dy);
    wisp=textureSampleGrad(ink,s,uv*zoom,dx*zoom,dy*zoom);
  }
  let bulge=.82*skyTex.x+.115*skyTex.y+.063*skyTex.z;
  let moisture=bulge+.2*(wisp.r-.5)-.08*smoothstep(.03,.54,h);
  let threshold=.625-.053*loom;
  let form=moisture-threshold;
  let aw=min(.045,2.1*length(abs(dx)+abs(dy)))+.002;
  // Distant downward rays cross the lower cloud deck. These are the
  // same strokes on both sides of the last terrain ring.
  let seaLight=mix(vec3f(.28,.612,.701),vec3f(.172,.463,.612),smoothstep(.15,.83,-d.y));
  c=mix(c,seaLight*(.21+.79*day),below);
  let clear=max(smoothstep(.024,.135,h),below);
  let cloud=smoothstep(-aw,aw,form)*clear;
  let rim=1.-smoothstep(.001,.036,form);
  let high=smoothstep(.4,.645,skyTex.y+.39*(wisp.g-.5)+.28*f);
  let chalk=mix(vec3f(.37,.826,.947),vec3f(.76,.958,.97),high);
  let warm=mix(vec3f(1.,1.,.984),vec3f(1.,.957,.776),loom);
  let shade=chalk+optic.x*vec3f(.06,-.078,.041)+optic.y*vec3f(.34,-.131,-.33);
  let tint=mix(shade,warm,clamp(.65*high+.61*rim+.27*f,0.,1.));
  let brume=smoothstep(.556,.661,wisp.r+.08*(skyTex.g-.5));
  c=mix(c,warm*(.18+.82*day),brume*clear*.20);
  c=mix(c,tint*(.16+.84*day),cloud*(.77+.22*loom));
  let heat=media.y;
  let copper=mix(vec3f(1.,.616,.285),vec3f(.138,.061,.17),smoothstep(.0,.59,h+.037*form*clear));
  c=mix(c,copper+(.161*rim+.095*high)*clear+.24*sun.y+.019*(.5+clear*(skyTex.z-.5)),.83*heat);
  // A faint ice halo blooms on cold days in the clear part of the sky.
  let halo=abs(f-.9272);
  let veil=1.-smoothstep(.0008,.011,halo);
  c+=optic.x*day*(1.-cloud)*clear*veil*vec3f(.156,.121,.094);
  c+=disk(d,sun,day,f);
  // A low sun is a disc cut out of the paint. Let a few wisps
  // cross it and retain the silhouette at full daylight.
  let size=mix(.065,.043,smoothstep(.04,.77,sun.y));
  let corona=length(d-sun);
  let disc=(1.-smoothstep(size-.0018,size+.0019,corona))*smoothstep(-.109,.035,sun.y);
  let gild=mix(vec3f(1.,.671,.294),vec3f(1.02,.939,.621),smoothstep(-.02,.64,sun.y+.055*wisp.g));
  c=mix(c,gild+.072*skyTex.x+.11*(wisp.g-.5),disc*(1.-.39*cloud));
  let under=step(.01,media.x)*smoothstep(.0,1.08,media.x-eye.y);
  if(under>.0){
    c=mix(c,inWater(d,eye,sun,media.x-eye.y,climate,optic),under);
  }
  let stargrid=d.xz*410./(.9+h);
  let stars=step(.994,rand2(floor(stargrid)))*(1.-smoothstep(.0,.32,length(fract(stargrid)-.5)));
  c+=(1.-day)*stars*smoothstep(.04,.31,h)*(1.-cloud);
  c+=(rand2(screen*vec2f(1130.,2030.))-.5)*.032+(skyTex.b-.5)*.03*clear;
  return c;
}
` +
  skyUV +
  noiseCode +
  atmosphere

const skyCode = (skyLight: string) =>
  `
fn firmament(dir:vec3f,sun:vec3f,climate:vec4f,screen:vec2f,wind:vec3f,eye:vec3f,media:vec2f,optic:vec4f,ink:texture_2d<f32>,s:sampler) -> vec3f {
  let uv=cloudUV(dir,eye,wind,climate);
  return toLinear(skyWash(dir,sun,climate,screen,eye,media,optic,ink,s,uv,dpdx(uv),dpdy(uv)));
}
` + skyLight

// Temperature, slope and wind packing mirror classify() in core/surface.
// Evaluate on the interpolated field, per pixel. Computing a sharp
// snow threshold at coarse vertices left sawteeth along distant slopes.
const phaseCode = `
fn surfacePhase(a:vec4f,weather:vec4f,sun:vec3f,wind:vec3f,pack:f32,level:f32)->vec4f {
  let n=normalize(vec3f(a.x,a.w,a.y));
  let alt=max(0.,a.z);
  let temp=weather.x-.053*alt+2.8*dot(n,sun)-1.4;
  let heat=smoothstep(.34,.94,weather.w);
  let pool=(1.-smoothstep(.0,.38,a.z))*smoothstep(.21,.76,weather.y+.22*weather.z);
  let melt=heat*(1.-smoothstep(-.84,1.52,a.z));
  let frozen=1.-smoothstep(-1.85,1.35,temp+20.*weather.z);
  let wet=pool*(1.-melt);
  let drift=dot(n,wind)/max(1./.14,length(wind));
  let hold=smoothstep(.68,.977,n.y+.18*drift);
  let snow=smoothstep(.18,.83,weather.y)*(1.-smoothstep(-2.2,1.8,temp))*(1.-heat);
  let powder=(1.-pool)*snow*hold*smoothstep(.036,1.25,alt);
  let ice=wet*frozen+(1.-pool)*snow*(1.-hold)*smoothstep(.37,.68,n.y)*.86;
  let cap=pack*smoothstep(-.7,.28,a.z-level)*(1.-smoothstep(1.51,2.4,a.z-level));
  return vec4f(wet*(1.-frozen),mix(ice,1.,cap),powder*(1.-cap),melt);
}`

const rockCode = (skyLight: string, relief: string) =>
  `
fn printRock(p:vec3f,eye:vec3f,a:vec4f,sun:vec3f,climate:vec4f,vapor:vec3f,screen:vec2f,reflected:vec3f,debug:vec2f,phase:f32,pitch:f32,scout:vec4f,castWeightHere:vec2f,impact:vec4f,
   patinaTex:vec4f,surfaceGrain:vec4f,hatch:vec4f,clouds:vec4f,leftSole:vec3f,rightSole:vec3f,faceX:vec4f,faceZ:vec4f,shade:vec2f,damp:vec4f,cover:vec4f,track:vec2f,localUV:vec2f,optic:vec4f,stoneKey:u32,ink:texture_2d<f32>,inkSampler:sampler) -> vec3f {
  let dir=p-eye;
  let dist=length(dir);
  let d=normalize(dir);
  let n=normalize(vec3f(a.x,a.w,a.y));
  let slope=1.-n.y;
  let loom=climate.x;
  let day=climate.y;
  let direct=dot(n,sun);
  let f=clamp(dot(d,sun),0.,1.);
  let shadow=max(shade.x,.79*smoothstep(.04,.79,-n.y));
  let hollow=shade.y;
  let clearSun=1.-shadow;
  let water=cover.x;
  let frozen=cover.y;
  let snow=cover.z;
  let magma=cover.w;
  let wet=damp.x*(water+.52*frozen);
  let rough=damp.y;
  let sky=1.-clamp(dot(n,-d),0.,1.);
  let close=1.-smoothstep(20.,155.,dist);
  // Two upright plates retain a readable grain on steep faces where
  // a planar texture stretches to a single streak. Cut horizontal beds
  // through both plates at the same elevation.
  let wall=smoothstep(.071,.43,slope);
  let split=n.x*n.x/max(.0001,dot(n.xz,n.xz));
  // Let the irregular, larger pigment islands carry the value at
  // distance. Small repeated fibres should disappear into their wash.
  let grainWeight=.12+.88*(1.-smoothstep(19.,127.,dist));
  let plates=mix(patinaTex.yzxw,mix(faceZ,faceX,split),grainWeight);
  let grit=mix(patinaTex.zxyw,surfaceGrain,grainWeight);
  let grainMap=mix(grit,plates,.82*wall);
  let pigment=patinaTex.x-.5;
  let wash=grainMap.x-.5;
  let chip=grainMap.y-.5;
  let dry=grainMap.z-.5;
  let grain=rand2(screen*vec2f(1135.,2280.))-.5;
  let brush=((hatch.x-.5)*.81+(hatch.y-.5)*.29)*grainWeight;
  let scatter=wash*.143+chip*.09+dry*.032;
  let bed=p.y+pigment*3.1+wash*.38;
  let edge=abs(fract(bed*.073)-.5);
  let aa=fwidth(bed)*.073;
  let contour=(1.-smoothstep(.004,.006+aa,edge))*(1.-smoothstep(.026,.13,aa));
  let seam=smoothstep(.15,.26,brush+.49*chip);
  let slip=plates.x-.5;
  let knot=plates.y-.5;
  let gouge=mix(faceZ.w,faceX.w,split)-.5;
  let flood=dot(p,vec3f(.013,.108,-.009))+.58*pigment+.17*slip;
  let layersY=flood+.38*sin(flood*1.711)+.28*pigment+.088*chip+.085*gouge;
  let exposeBed=smoothstep(-.075,.18,pigment+.47*chip+.27*slip+.46*gouge);
  let ridgeWidth=fwidth(layersY);
  let floorBand=(1.-smoothstep(.007,.032+ridgeWidth,abs(fract(layersY)-.5)))*(1.-smoothstep(.08,.38,ridgeWidth))*exposeBed;
  let splits=smoothstep(.074,.21,.65*knot+slip+.28*dry)*wall;
  let soleil=smoothstep(-.096,.04,direct+scatter);
  let crisp=smoothstep(.16,.232,direct+scatter);
  let coat=smoothstep(.165,.23,slope+.19*pigment+.63*scatter);
  let face=smoothstep(.33,.56,slope+.8*scatter+.29*pigment);
  let abrasion=smoothstep(.105,.18,pigment*.35+wash*.42+chip*.44+.48*dry);
  // Blue underprint exposed through a thin, chalk-white crust. A surface
  // is white on a flat or sunlit shelf and inky on a cut bank.
  let powder=mix(vec3f(.655,.867,.943),vec3f(1.,.992,.973),crisp);
  let ice=mix(vec3f(.035,.264,.436),vec3f(.23,.684,.826),soleil);
  let lit=smoothstep(.1,.20,direct+.18*slip+.12*knot);
  let cutRock=mix(vec3f(.019,.185,.282),vec3f(.766,.915,.952),lit);
  var basin=mix(powder,mix(ice,cutRock,face),coat);
  basin=mix(basin,vec3f(.994,.992,.962),abrasion*face*.47);
  let shaleCut=floorBand*wall*smoothstep(-.21,.17,slip+.6*knot)*.76;
  let fracture=clamp(.65*shaleCut+.47*splits,0.,.9);
  basin=mix(basin,mix(vec3f(.061,.586,.779),vec3f(.068,.206,.341),lit),fracture);
  basin+=vec3f(.041,.125,.162)*wall*(slip+1.6*knot);
  basin=mix(basin,vec3f(.0,.63,.876),contour*.32*(1.-.76*face)*smoothstep(-.095,.071,wash+.4*brush));
  basin+=vec3f(.072,.062,.047)*seam-vec3f(.033,.026,.015)*(1.-soleil);
  basin+=.15*pigment+.074*wash+.081*chip+.059*dry;
  // Below the datum more of the sky comes through. The tide line and
  // all the wandering white fringes are contours of actual bed elevation.
  let brineZ=damp.z;
  let shoal=1.-smoothstep(.08,1.08,brineZ);
  let chemistry=smoothstep(.13,4.6,-brineZ);
  let ribbon=abs(fract((brineZ+.34)*.83)-.5);
  let edgeWidth=.012+min(.21,fwidth(brineZ));
  let foam=(1.-smoothstep(.008,.015+edgeWidth,ribbon))*(1.-smoothstep(.18,1.,abs(brineZ)));
  let brine=mix(vec3f(.404,.906,.966),vec3f(.0,.66,.868),chemistry);
  let mirror=pow(max(reflected,vec3f(0.)),vec3f(.4545));
  let glint=smoothstep(.134,.194,brush+chip*.36+dry*.22);
  let gleam=glint*close*.124*(.42+.58*chemistry)*(1.-rough*.62)*clearSun;
  let slopeLight=clamp(dot(reflect(d,n),sun)+.024*damp.w,0.,1.);
  let shine=pow(slopeLight,mix(195.,36.,rough))*day*clearSun*(1.-rough*.73);
  let fresnel=clamp(.51+.36*sky*sky+.062*brush,.0,.91);
  let film=mix(brine,mirror,wet*fresnel*(1.-.56*rough));
  let glass=film+vec3f(.08,.063,.071)*brush+gleam+shine*(.40+glint*.76);
  basin=mix(basin,glass,shoal*(1.-coat*.76)*clamp(water+frozen,0.,1.));
  basin+=vec3f(.7,.44,.28)*foam*(1.-smoothstep(.051,.4,p.y))*(1.-wall);
  // Dried rafts break into short veined scales in the shallows. Give the
  // eye a few stable marks to pass before the far wall of the basin.
  let local=1.-smoothstep(8.,39.,dist);
  let islands=smoothstep(.115,.206,chip*.46+wash-dry*.145);
  let rim=1.-smoothstep(.0,.038+fwidth(wash),abs(wash+chip*.19-.167));
  let scaleRim=.104+.40*rough;
  let crust=local*(scaleRim*islands+.19*rim*smoothstep(-.12,.06,chip))*(1.-coat);
  basin=mix(basin,mix(vec3f(.167,.667,.765),vec3f(.994,1.,1.),shoal),crust);
  // The travelling impulse stays at the touchdown point, even when
  // momentum carries the traveler out of the frame. Break the second
  // capillary front where brine becomes dry salt.
  if(impact.w>.001 && dot(p.xz-impact.xy,p.xz-impact.xy)<12.) {
    let radial=length(p.xz-impact.xy)-impact.z+.054*chip+.072*wash;
    let front=1.-smoothstep(.011,.078,abs(radial));
    let tail=1.-smoothstep(.005,.041,abs(radial+.25*impact.z));
    let band=1.-smoothstep(.015,.16,abs(radial+.097));
    let strength=impact.w*shoal*wet;
    basin*=1.-strength*.27*band;
    basin=mix(basin,vec3f(.97,.995,1.),strength*(.77*front+.23*tail)*(.81+.19*seam));
  }
  // Laminated blue shale and a dry ochre cap. Lighting is deliberately
  // quantised into printed planes, with thin chips breaking the joins.
  let shale=mix(vec3f(.012,.139,.341),vec3f(.009,.484,.672),smoothstep(-.33,.18,direct+pigment*.46));
  let verdigris=mix(shale,vec3f(.062,.632,.654),.78*crisp);
  let cap=mix(vec3f(.386,.732,.678),vec3f(.997,.895,.68),smoothstep(.006,.15,direct+scatter));
  let mesa=smoothstep(.764,.841,n.y+scatter+.117*pigment);
  let abrasionValue=.076*brush+.045*wash+.082*chip+.022*dry+.059*grain;
  var loomRock=mix(verdigris,cap,mesa);
  let gold=vec3f(1.,.813,.418);
  let sediment=1.-smoothstep(.0,.023+aa,abs(fract((bed+brush*.49)*.026)-.5));
  loomRock=mix(loomRock,gold,clamp(.14*sediment+.18*abrasion+.071*contour,0.,.45));
  let cliffs=sin(bed*1.52+pigment*8.+.3*chip);
  let striae=(1.-smoothstep(.0,.11+aa,abs(cliffs)))*(1.-smoothstep(.002,.059,aa));
  loomRock+=abrasionValue+pigment*.28+.05*seam+.065*striae*(1.-mesa);
  loomRock+=vec3f(.19,.132,.034)*shaleCut+vec3f(.078,.127,.097)*splits;
  loomRock*=1.-.12*smoothstep(.017,.095,abs(knot))*wall;
  loomRock+=vec3f(.123,.078,.011)*smoothstep(.36,.79,direct)*mesa;
  let mist=exp(-max(0.,p.y)*.015)*.59;
  loomRock=mix(loomRock,vec3f(.005,.258,.644),mist);
  // In a warm basin each harder seam forms a pale lip. Its windward
  // face catches drifting seeds, while bare flutes hold cool sky light.
  // Read the same bed and normal as the plant roots, including at the
  // floor of a canyon where direct light may never reach the slope.
  let growth=0.;
  if(growth>0.) {
    // Exposed tables turn from cool moss to sun-baked oats. The
    // change follows the broad drainage pattern, not a row of stripes.
    let windward=-dot(n.xz,vapor.xy)/max(1.,length(vapor.xy));
    let rise=smoothstep(4.,118.,p.y+45.*pigment+11.*slip);
    let cleft=.71*slip+.37*knot+.13*chip+.62*pigment;
    let grove=smoothstep(-.018,.132,cleft+.083*windward);
    let ledge=p.y*.132+1.6*pigment+.294*slip+.26*knot+.063*dry;
    let bench=1.-smoothstep(.017,.077+min(.08,fwidth(ledge)),abs(fract(ledge)-.43));
    let caps=smoothstep(.57,.742,n.y+.16*slip+.082*wash+.11*pigment);
    let groveTop=smoothstep(.33,.86,rise+.6*pigment-.25*windward+.57*grove);
    let drought=smoothstep(-.06,.146,1.3*pigment+.24*brush+.48*wash-.21*windward+.123*rise);
    let broken=.143*wash+.071*brush+.093*chip+.083*slip;
    let sidelight=smoothstep(-.032,.071,direct+broken+.064*cleft);
    let topLight=clamp(.19+.64*sidelight+.19*crisp,0.,1.);
    let faceWarm=mix(vec3f(.491,.502,.321),vec3f(1.034,.91,.659),.19+.78*drought);
    let shaleBlue=mix(vec3f(.032,.212,.244),vec3f(.093,.412,.397),.21+.53*rise+.17*grove);
    let slopeLight=mix(shaleBlue,faceWarm,sidelight*(.43+.4*grove+.14*rise));
    let vertical=mix(vec3f(.068,.377,.317),vec3f(.426,.651,.248),.17+.59*sidelight+.19*grove);
    let faceRock=mix(slopeLight,vertical,grove*groveTop*(.22+.42*windward*windward));
    // Two scales of flattened straw. Local patches keep their roots
    // while the front of a gust runs down the valley. Align its phase
    // with the stalks in grow() instead of scrolling a ground texture.
    let windSpeed=length(vapor.xy);
    let axis=(vapor.xy+vec2f(.005,0.))/max(.005,windSpeed);
    let fetch=dot(p.xz,axis);
    let flank=dot(p.xz,vec2f(-axis.y,axis.x));
    let force=clamp(.13*windSpeed,0.,1.);
    let gust=sin(climate.w*(.94+.079*windSpeed)+.27*fetch+2.6*pigment+.036*flank);
    let field=vec2f(flank+.7*sin(.23*fetch+.34*flank)+.23*gust*force,fetch+.21*p.y);
    let swath=field*vec2f(.119,.038)+vec2f(.11,.04)*pigment;
    let seedHeads=textureSampleGrad(ink,inkSampler,swath,dpdx(swath),dpdy(swath));
    let stroke=(seedHeads.a-.5)*close;
    let bent=field*vec2f(.0137,.0069)+.031*pigment+.0053*force*gust;
    let sweep=textureSampleGrad(ink,inkSampler,bent,dpdx(bent),dpdy(bent));
    let fur=sweep.a-.5;
    let rows=.23*fur+.14*stroke+.39*pigment+.19*slip+.18*wash+.026*gust*force;
    let moss=mix(vec3f(.066,.339,.257),vec3f(.411,.731,.301),topLight);
    let oat=mix(vec3f(.633,.511,.142),vec3f(1.024,.801,.28),topLight);
    let straw=smoothstep(.025,.177,.66*rows+.121*drought+.079*rise-.031*windward);
    let turf=mix(moss,oat,straw);
    let chalk=vec3f(1.032,.966,.799);
    let lit=clamp(.37*seam+.28*smoothstep(.089,.206,rows)+.57*smoothstep(.108,.24,stroke)+.097*groveTop,0.,.91);
    let tip=(.16+.42*close)*stroke+.28*fur;
    let sward=mix(turf,chalk,lit)+vec3f(1.,.95,.49)*tip;
    let ridge=bench*(.047+.145*grove)*grainWeight*(1.-caps)*(1.-smoothstep(.035,.22,aa));
    let alt=mix(faceRock,sward,caps);
    let relief=broken*(.69+.6*close)+.18*pigment+ridge-.046*splits;
    loomRock=mix(loomRock,alt+relief,growth*(.946-.096*close));

  }
  var c=mix(basin,loomRock,loom);
  // A lake on the ochre tables can be half frozen. The scoured face
  // reflects the same horizon as the liquid beside it, with a much
  // broader lobe and a tracer of turquoise beneath the trapped air.
  c=mix(c,glass,loom*water);

  let defect=abs(.89*(slip+.047*chip)+.09*(knot+.63*dry)+.047*brush);
  let crack=(1.-smoothstep(.0,.015+fwidth(defect),defect))*smoothstep(-.012,.23,chip+.26*wash)*(1.-smoothstep(.03,.24,fwidth(defect)));
  let frost=mix(vec3f(.057,.438,.687),vec3f(.494,.915,.976),.61*soleil+.28*sky);
  // Pressure seams in the trapped air. Use oblique, wind-aligned
  // fractures so they stay anchored to the bed under a rapid turn.
  let wind=vapor.xy/max(.001,length(vapor.xy));
  let strain=select(vec2f(.71,.704),wind,dot(wind,wind)>.9);
  let plane=vec2f(dot(p.xz,strain),dot(p.xz,vec2f(strain.y,-strain.x)));
  let broken=plane*vec2f(.104,.168)+vec2f(.062*wash+2.18*pigment,.09*slip-.04*wash+1.79*(patinaTex.y-.5));
  let slab=vec3f(broken,dot(broken,vec2f(-1.51,.79))+.47+.61*(patinaTex.z-.5));
  let fiss=abs(fract(slab+.21)-.5);
  let cutAA=min(fwidth(slab),vec3f(.081));
  let spine=1.-smoothstep(vec3f(.001),.009+cutAA,fiss);
  let stress=vec3f(.33+1.31*pigment,.31-1.42*pigment,.18+1.18*wash+.26*knot);
  let fractures=dot(spine,clamp(stress,vec3f(0.),vec3f(.92)))*(1.-smoothstep(.015,.097,cutAA.x));
  let tear=crack*close*(.21+.53*seam);
  let pockets=smoothstep(.047,.24,.41*wash+.74*pigment+.134*dry);
  let depthBlue=mix(vec3f(.033,.162,.371),vec3f(.112,.582,.789),.43+.4*dry+.22*seam);
  let deep=mix(depthBlue,frost,.29+.57*pockets);
  let glaze=mix(deep,mirror,wet*(.75+.56*sky))+.09*wash+.125*brush+.171*shine+.075*dry+
    vec3f(.46,.61,.68)*min(1.,fractures+tear)*close*(.61+.28*seam);
  c=mix(c,glaze,smoothstep(.09,.86,frozen+.25*scatter));
  let packed=clamp(snow*(1.08+scatter),0.,1.);
  let grainIce=smoothstep(.162,.236,chip*.63+dry*.57+.45*brush);
  let furrow=smoothstep(.034,.256,brush-.18*chip+.1*wash+.31*pigment);
  let bank=mix(vec3f(.572,.798,.91),vec3f(.987,.982,.949),.65*crisp+.35*soleil);
  let fill=bank+vec3f(.113,.085,.063)*(.27-furrow)*close+vec3f(.083,.068,.054)*grainIce*clearSun+.10*wash+.048*dry;
  c=mix(c,fill,.84*packed);
  // A fissure opens where the cooling skin is thin. The hottest
  // portions keep radiating after sundown.
  let heat=0.;
  // Fractured plates above a hotter, slower-moving channel.
  // Local grain breaks the rim. It never determines the path by itself.
  let t=climate.w;
  let hotJoint=coolingJoints(p.xz,stoneKey);
  let u=.047*p.x+.019*p.z;
  let v=.053*p.z-.028*p.x;
  let vein=hotJoint.x;
  let joint=hotJoint.z;
  let flux=sin(1.02*u-.53*t+1.24*v+3.91*joint+.61*sin(1.73*v+.36*t));
  let aaRiver=min(.15,fwidth(vein));
  let rind=dot(surfaceGrain.xy-vec2f(.5),vec2f(.16,.21));
  let scum=vein+.146*wash+.175*chip+.67*rind*close+.087*slip+.039*flux;
  let hot=1.-smoothstep(.056,.175+aaRiver,scum);
  let skinLight=1.-smoothstep(.0,.326,vein);
  let channel=hot*(.68+.21*flux+.129*wash+.187*smoothstep(-.4,.4,joint)-.62*rind*close);
  let ember=clamp(magma*(.027+.396*skinLight+.86*channel+.087*seam),0.,1.);
  let clinker=vec3f(.041,.045,.112)+vec3f(.34,.051,.041)*skinLight*magma;
  let iron=clamp(.19+.26*direct+.31*crisp+.17*smoothstep(-.13,.53,direct+.14*wash+.09*chip),0.,1.);
  let baked=mix(vec3f(.19,.109,.203),vec3f(.69,.215,.105),iron);
  let cold=mix(vec3f(.087,.06,.153),vec3f(.282,.169,.207),crisp*.83+.14*joint);
  let basalt=mix(mix(cold,baked,smoothstep(3.,39.,p.y)),clinker,magma)+.16*slip+.113*dry+.065*chip;
  c=mix(c,basalt+vec3f(.25,.056,.039)*splits+.13*floorBand*wall,heat*.98);
  let overcast=smoothstep(.56,.62,clouds.r+.16*(clouds.g-.5));
  c*=mix(1.,.81,overcast*(.35+.65*loom));
  // A cool sky still lights the faces in the lee of a ridge. Deep
  // brine reflects the actual shaded scenery, so tint its base less.
  let enclosure=hollow*(.088+.054*loom);
  let castWeight=shadow*(1.-.66*wet*(1.-loom));
  let cool=mix(vec3f(.51,.714,.91),vec3f(.235,.54,.754),loom);
  let bounce=mix(vec3f(.018,.056,.084),vec3f(.002,.067,.117),loom);
  let lush=growth*loom*(1.-wet)*(1.-snow)*(1.-frozen);
  let fillSky=mix(cool,vec3f(.605,.807,.916),lush);
  let indirect=mix(bounce,vec3f(.049,.087,.084),lush);
  c=mix(c,c*fillSky+indirect,castWeight);
  c*=1.-enclosure*vec3f(1.,.79,.58);
  // Ice faces break into planes of cobalt in shade and ivory on the
  // sunny side. Keep the highest frequencies to the thin layer of rime.
  let pack=0.;
  let waterLevel=0.;
  let polar=max(pack,optic.x*.91);
  if(polar>0.){
    let h=p.y-waterLevel;
    let strut=dot(p.xz,vec2f(.056,.074))+.012*p.y+pigment*1.76+.15*chip+.47*patinaTex.z;
    let tooth=abs(fract(strut)-.47);
    let broken=smoothstep(.12,.27,tooth+.21*knot+.583*pigment);
    let height=p.y*.103+dot(p.xz,vec2f(.017,-.011))+.27*pigment+.069*dry;
    let ledge=smoothstep(.38,.47,fract(height));
    let facet=smoothstep(-.44,.43,dot(n.xz,vec2f(.866,.5))+.44*wash+.73*pigment);
    let dark=mix(vec3f(.159,.375,.582),vec3f(.443,.693,.862),.13+.14*broken+.063*ledge+.55*facet);
    let cut=mix(dark,vec3f(.572,.798,.91),.063+.36*soleil);
    let fire=mix(vec3f(.868,.786,.705),vec3f(1.,.929,.817),.18+.26*broken+.19*ledge+.33*facet);
    let faceLight=smoothstep(.01,.19,direct+.042*wash+.041*chip-.071*broken)*clearSun;
    let plane=mix(cut,fire,faceLight);
    let cap=mix(vec3f(.677,.816,.962),vec3f(1.04,1.,.923),.13+.82*clearSun);
    let uplift=mix(plane,cap,smoothstep(.49,.91,n.y+.043*wash+.063*slip));
    let chisel=.114*pigment+.073*slip+.071*dry+.049*chip-.029*floorBand;
    c=mix(c,uplift+chisel,polar*smoothstep(-.03,1.52,h)*(.76+.17*wall));
  }
  // The wide brush follows the dominant bedding plane. Project in
  // world space, independently of the observer, with narrower marks
  // chipped out of the lit edge. Filtering keeps small strokes quiet.
  let sweep=vec2f(.65*p.x-.74*p.z+.11*p.y,p.y)*vec2f(.0073,.0057);
  let uFace=sweep+vec2f(.124*pigment+.036*chip,.108*wash+.044*knot);
  let sheet=textureSampleGrad(ink,inkSampler,uFace,dpdx(uFace),dpdy(uFace));
  let scaleWash=sheet.a-.5;
  let stone=scaleWash+.28*pigment+.28*slip+.69*gouge*grainWeight;
  let sideLine=1.-smoothstep(.0,.029+min(.057,fwidth(stone)),abs(stone-.103));
  let sunny=smoothstep(-.14,.28,direct+.6*stone);
  let recess=smoothstep(.024,.146,-stone+.09*dry);
  let mica=smoothstep(.109,.192,stone+.069*dry);
  let heatLight=mix(vec3f(.884,.963,.987),vec3f(1.,.945,.755),sunny);
  let slabShade=mix(vec3f(.32,.563,.761),vec3f(.474,.661,.519),growth);
  let wallTint=mix(c*mix(vec3f(1.),slabShade,recess*.61),heatLight,mica*(.127+.37*sunny));
  let chalky=sideLine*smoothstep(.04,.31,gouge+.26*chip)*(.041+.092*sunny);
  let wallMask=smoothstep(.116,.47,slope+.08*slip)*(1.-smoothstep(457.,972.,dist));
  c=mix(c,wallTint+.098*stone+chalky,wallMask*(1.-.81*heat));
  // Snow compacts into a blue groove and a lip of loose crystals.
  // Ice picks up a bright scratch. The same cut opens hot clinker.
  let edgeFade=1.-smoothstep(.36,.495,max(abs(localUV.x),abs(localUV.y)));
  let depression=track.x/max(.004,track.y);
  let torn=.122*dry+.066*brush;
  let furrowMask=smoothstep(.24+.27*frozen,.87+.08*frozen,depression+torn);
  let ridge=(1.-smoothstep(.013,.283,abs(depression-.32+torn)))*(1.-furrowMask);
  let tooth=clamp(.81+.73*dry+.72*brush+.21*wash,.24,1.);
  let print=vec2f(furrowMask,ridge)*track.y*edgeFade*smoothstep(.35,.68,n.y)*tooth;
  let dye=mix(mix(vec3f(.131,.202,.247),vec3f(.152,.437,.647),snow),vec3f(.096,.362,.61),water);
  let scratchColor=mix(mix(dye,vec3f(1.03,1.08,1.12),frozen),vec3f(1.37,.707,.124),magma);
  let furrowLight=mix(vec3f(.997,.956,.762),vec3f(.951,1.,1.),snow+frozen+water);
  c=mix(c,scratchColor,print.x*(.65+.24*seam-.18*snow));
  c=mix(c,furrowLight*(1.-.24*shadow),print.y*(.23+.14*grainIce+.54*snow-.108*frozen));
  // A close pass needs a length reference. Follow the same folded beds
  // as the distant strata and expose alternating faces of the chipped lip.
  let ledge=p.y*.219+dot(p.xz,vec2f(.021,-.029))+1.11*pigment+.54*slip+.19*knot+.071*dry;
  let bandAA=min(.081,fwidth(ledge));
  let flake=fract(ledge)-.5;
  let fresh=1.-smoothstep(.032,.15+bandAA,abs(flake-.026));
  let planeFace=smoothstep(-.07,.129,slip+.67*knot+.155*chip-.05*brush+.13*flake);
  let flaking=clamp(.45+2.6*slip+1.3*knot+.79*chip,.0,1.);
  let sand=vec3f(.52,.81,.82)*(.74+.26*soleil);
  let strata=mix(c*vec3f(.43,.64,.78),c*1.14+vec3f(.0,.052,.044),planeFace);
  let shelf=step(.024,flake)*fresh*(.38+.62*flaking);
  let chipped=mix(strata*(1.-.41*fresh),sand,shelf*.53);
  let nearRock=(1.-smoothstep(.24,.69,n.y))*(1.-smoothstep(15.,61.,dist));
  c=mix(c,chipped,nearRock*(.44+.17*loom)*(1.-magma));
  if(pack>.0){
    // Carved blue-green edge, translucent ledge and a warm, dry crust.
    let z=p.y-waterLevel;
    let scarp=1.-smoothstep(.76,.97,n.y);
    // The thin pack rises against the stone in scales. Stress lines
    // wrap across the blue face and end in white chips at the crest.
    let splinter=slip+.68*knot+.4*brush+.52*stone;
    let rift=dot(p.xz,vec2f(-.421,.618))+.182*z+.192*slip+.13*knot+.21*brush+1.6*pigment;
    let riftAA=min(.25,fwidth(rift));
    let cut=fract(rift)-.5;
    let shell=smoothstep(.15,.23+riftAA,splinter+.61*cut);
    let cleft=(1.-smoothstep(.007,.032+riftAA,abs(cut)))*(1.-smoothstep(.012,.19,riftAA));
    let roof=1.48+scarp*(.59*stone+1.12*slip+.18*shell);
    let shelf=pack*smoothstep(-5.-49.*scarp,-.2,z)*(1.-smoothstep(roof,roof+.91,z));
    let chalk=vec3f(1.06,1.022,.961)+.076*(wash+.62*brush+.3*dry)+.21*fractures;
    let polish=mix(vec3f(.77,.89,1.),chalk,.59+.36*crisp);
    let blueIce=mix(vec3f(.018,.317,.482),vec3f(.47,.885,.856),.087+.58*soleil+.148*shell+.43*stone+.14*gouge);
    let enamel=smoothstep(-.05,.34,z+.11*brush-.067*shell);
    let face=blueIce+.22*cleft*shell+.093*splinter-.081*recess+.116*fresh;
    let lip=mix(face,polish,enamel*(1.-scarp+.086*scarp*shell));
    let glacier=lip*mix(vec3f(.71,.851,.993),vec3f(1.),clearSun)+.064*print.x;
    c=mix(c,glacier,shelf*(.948-.11*scarp));
  }
  ${relief}
  // A receiver on any slope shares the projected silhouette of the live
  // drawn mesh. Two shorter-range probes retain contact in deep shade.
  let rel=p.xz-scout.xy;
  let gap=scout.z-p.y;
  let base=rel+gap*sun.xz/max(.33,sun.y);
  if(gap> -1.93 && gap<34. && dot(base,base)<64.) {
    var occlude=0.;
    if (dot(rel,rel)<4. && gap<2.) {
      let a1=p.xz-leftSole.xy;
      let a2=p.xz-rightSole.xy;
      let contactL=exp(-dot(a1,a1)*48.-8.*abs(leftSole.z-p.y));
      let contactR=exp(-dot(a2,a2)*48.-8.*abs(rightSole.z-p.y));
      occlude=.35*exp(-dot(rel,rel)*5.5-2.8*abs(gap))+.93*max(contactL,contactR);
      // A shoulder can brush a cliff that never supports a sole.
      let shoulder=gap+.71;
      occlude+=.64*(1.-smoothstep(.2,.72,n.y))*exp(-2.87*dot(rel,rel)-2.15*shoulder*shoulder);
    }
    let attenuation=smoothstep(-.08,.16,sun.y)*smoothstep(-1.93,-1.47,gap)*
      (1.-smoothstep(15.,34.,gap))/(1.+max(0.,gap)*.152);
    let penumbra=castWeightHere.x*attenuation*(.12+.88*clearSun);
    c*=1.-vec3f(.73,.56,.45)*clamp(.74*occlude+.45*penumbra,0.,.82);
  }
  c*=1.-castWeightHere.y*vec3f(.61,.47,.35);
  c*=mix(vec3f(.225,.335,.516),vec3f(1.),day);
  c+=vec3f(.092,.012,-.066)*(1.-smoothstep(.18,.6,sun.y))*day;
  c=mix(c,vec3f(1.12,.112+.756*ember*ember,.012+.35*ember*ember*ember)+.054*flux,ember);
  c+=vec3f(.07,.012,.013)*magma+vec3f(.47,.077,.016)*ember;
  c+=print.x*vec3f(.17,.14,.026)*magma;
  let blue=max(0.,c.b-min(c.r,c.g));
  c+=blue*optic.x*vec3f(.06,.018,.062);
  c+=optic.y*(vec3f(.41,.036,-.12)*blue+vec3f(.043,.011,-.081)*mesa);
  c*=mix(vec3f(1.),vec3f(.56,.71,.83),smoothstep(.0,.48,-n.y));
  let sea=0.;
  let depth=max(0.,sea-p.y);
  let lens=max(0.,sea-eye.y);
  // Sort air and water along the viewing ray. Air over a deep bay
  // scatters the light returning from the water. A diver looking at a
  // distant peak sees the reverse order.
  let waterDist=select(0.,dist*clamp(max(depth,lens)/max(.001,abs(p.y-eye.y)),0.,1.),sea>.01);
  let sundust=pow(f,6.)*day*(1.-.64*shadow);
  let coast=select(0.,1.-smoothstep(.0,37.,p.y-sea),sea>.01);
  let veil=airLayer(dist-waterDist,select(mist,.59*exp(-.015*sea),depth>0.),climate,heat,optic,sundust,coast);
  if(sea>.01){
    let absorption=transmission(waterDist,optic);
    let silt=inWater(d,eye,sun,lens,climate,optic);
    let caustic=p.xz+sun.xz*depth*.72;
    let swell=sin(.48*caustic.x+.2*caustic.y+3.1*wash+.56*climate.w)+
       .69*cos(.43*caustic.y-.73*caustic.x-.79*climate.w);
    let line=abs(.69*swell+.73*sin(caustic.y*.77+1.23*wash+.59*climate.w+.48*caustic.x)+.31*chip);
    let net=1.-smoothstep(.0,.051+min(.18,fwidth(line)),line);
    let bottom=smoothstep(.0,.91,depth);
    let refraction=clearSun*day*bottom*exp(-depth*.032)*(.61*net+.132*max(0.,swell));
    // Scour exposes luminous sand, with sun-baked lips on the
    // newly grown reef and a cooler, stratified mineral core.
    let warmReef=0.;
    let basal=clamp(.24+.54*direct+.49*stone+.32*slip+.09*gouge,.0,1.);
    let shade=smoothstep(.15,.26,basal+.104*slip);
    let farFace=mix(vec3f(.047,.079,.256),vec3f(.094,.394,.578),shade);
    let teal=mix(vec3f(.008,.309,.322),vec3f(.291,.781,.723),smoothstep(.26,.64,basal));
    let seams=planeFace*.13+shelf*.31-.12*recess;
    let wallColor=mix(farFace,teal,.29+.57*warmReef)+vec3f(.35,.47,.69)*seams;
    let lipLine=clamp(n.y-.17*chip-.31*stone-.061*gouge,.0,1.);
    let lightSand=mix(vec3f(.253,.711,.779),vec3f(.682,.978,.944),crisp*.78+.11*flake+.12*fresh);
    let sandColor=mix(lightSand,vec3f(1.,.945,.632)+.23*pigment,.57*warmReef*crisp);
    let capLine=smoothstep(.59,.79,lipLine+.18*sheet.a);
    let coralTone=mix(vec3f(.91,.18,.18),vec3f(1.13,.862,.398),smoothstep(.05,.46,basal));
    let coral=warmReef*smoothstep(-.037,.137,stone+.123*chip)*smoothstep(.38,.60,lipLine)*(1.-smoothstep(.84,.99,lipLine));
    let turf=mix(mix(wallColor,sandColor,capLine),coralTone,coral);
    let floor=mix(turf+vec3f(.149,.17,.126)*(splits+gouge+stone+.64*dry),c,.19);
    let mineral=mix(vec3f(.29,.384,.761),vec3f(1.),.26+.74*clearSun);
    let glaze=clearSun*day*bottom*exp(-depth*.044)*(.54*net+.22*max(0.,swell));
    let reef=clamp(bottom*smoothstep(.41,2.,depth),0.,1.);
    let stoneLight=floor*mineral*(.36+.64*day)*(1.-castWeightHere.y*vec3f(.79,.62,.47));
    let material=mix(c,stoneLight,reef)+(.69*refraction+.46*glaze)*vec3f(.75,.92,.72);
    // The wet band climbs the face with the incident swell.
    // The projected footprint keeps the pale edge legible at range.
    let lap=.19*wash+.068*sin(.58*climate.w+2.*swell);
    let margin=abs(p.y-sea+lap);
    let band=.26+min(1.37,.96*fwidth(p.y));
    let surf=1.-smoothstep(.0,band,margin);
    let foamLight=mix(vec3f(.46,.79,.77),vec3f(.993,1.,.874),clearSun)*(.27+.73*day);
    let wetBand=smoothstep(.35,1.76,margin);
    let shore=mix(material*(.81+.19*wetBand),foamLight,.73*surf);
    let incoming=mix(shore,veil.rgb,veil.a*step(.00001,lens));
    c=mix(silt,incoming,absorption);
    ${relief ? 'c=mix(c,liquidFilter(c),.899*smoothstep(.0,1.9,waterDist));' : ''}
  }
  if(lens<=0.){c=mix(c,veil.rgb,veil.a);}
  // Air is between the eye and the water. Applying absorption after
  // this fade painted silhouettes of the submerged tiles in the sky.
  let far=mapEdge(dir.xz,vapor.z);
  let uv=cloudUV(dir,eye,vec3f(vapor.x,0.,vapor.y),climate);
  let dx=dpdx(uv);
  let dy=dpdy(uv);
  if (eye.y>220. && p.y<264. && d.y<-.01) {
    // Tall rock rises through the same lower cloud layer seen in
    // the distance. A canopy that passes through loses sight of it.
    let mist=textureSampleGrad(ink,inkSampler,uv,dx,dy);
    let drift=textureSampleGrad(ink,inkSampler,uv*vec2f(1.7,5.1),dx*vec2f(1.7,5.1),dy*vec2f(1.7,5.1));
    let wash=.82*mist.x+.115*mist.y+.063*mist.z+.2*(drift.x-.5);
    let form=smoothstep(.606-.051*loom,.641-.051*loom,wash);
    let cover=smoothstep(215.,421.,eye.y)*(1.-smoothstep(105.,246.,p.y))*smoothstep(.041,.15,-d.y);
    let color=mix(vec3f(.639,.853,.841),vec3f(.997,.937,.782),smoothstep(.43,.64,mist.y+.32*drift.g));
    c=mix(c,color*(.17+.83*day),cover*form*.53);
  }
  if(far>0.) {
    let light=skyWash(dir,sun,climate,screen,eye,vec2f(sea,heat),optic,ink,inkSampler,uv,dx,dy);
    c=mix(c,light,far);
  }
  c+=grain*.047*(1.-far);
  let cell=fract(p.xz/(${CELLS}.*pitch));
  let cellEdge=min(cell,1.-cell);
  if (debug.x>.5 && min(cellEdge.x,cellEdge.y)<.009) { c=vec3f(1.,.19,.1); }
  if (debug.y>.5) { c=mix(c,.5+.48*cos(log2(pitch)*2.+vec3f(0,2,4)),.44)+phase*.19; }
  return toLinear(c);
}
` +
  skyLight +
  fractureField

export class Pigments {
  readonly print = paper()
  readonly fabric = uniform(new Vector4())
  readonly soles = [uniform(new Vector3()), uniform(new Vector3())]
  readonly scout = uniform(new Vector4())
  readonly impact = uniform(new Vector4())
  readonly focus = uniform(new Vector2())
  readonly sun = uniform(new Vector3())
  readonly climate = uniform(new Vector4())
  readonly chemistry = uniform(new Vector4())
  readonly media = uniform(new Vector2())
  readonly optics = uniform(new Vector4())
  readonly wind = uniform(new Vector3())
  readonly vapor = uniform(new Vector3())
  readonly debug = uniform(new Vector2())
  readonly dome: Mesh<SphereGeometry, MeshBasicNodeMaterial>
  private readonly heavens: string
  readonly terrain: MeshBasicNodeMaterial
  readonly reflected: MeshBasicNodeMaterial
  readonly fog = new Color()
  constructor(
    readonly world: World,
    mirror: Texture,
    readonly atlas: HeightAtlas,
    readonly impressions: Impressions,
  ) {
    this.heavens = world.recurrence
      ? distantSky(world.spec) + skyUV + noiseCode + atmosphere
      : ordinarySky
    const sky = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false })
    const sight = positionWorld.sub(cameraPosition)
    const paperMap = texture(this.print)
    sky.colorNode = shader<'vec3'>(
      skyCode(this.heavens),
      sight,
      this.sun,
      this.climate,
      screenUV,
      this.wind,
      cameraPosition,
      this.media,
      this.optics,
      paperMap,
      sampler(paperMap),
    )
    this.dome = new Mesh(new SphereGeometry(1, 36, 22), sky)
    this.dome.frustumCulled = false
    this.dome.renderOrder = 10
    this.terrain = this.ground(world.mirror && world.sea <= 0.01 ? mirror : null, false)
    this.reflected = this.ground(null, true)
    const { temperature, precipitation, salinity, geothermal } = world.spec
    this.chemistry.value.set(temperature - world.spec.freezeAt, precipitation, salinity, geothermal)
    this.media.value.set(world.sea, smooth(0.19, 0.89, geothermal))
    const { frost, dust, silt, minerals } = world.optics
    this.optics.value.set(frost, dust, silt, minerals)
    this.sun.value.copy(world.sun)
    this.wind.value.copy(world.air).multiplyScalar(world.spec.wind)
  }
  ground(
    mirror: Texture | null,
    reflection: boolean,
    arch?: { position: Node<'vec3'>; field: Node<'vec4'> },
  ) {
    const m = new MeshBasicNodeMaterial()
    const patch = attribute('tileOrigin', 'vec4')
    const vertex = this.atlas.vertex(patch)
    const xz = patch.xy.add(vertex.xz.mul(patch.z))
    const delta = abs(xz.sub(this.focus))
    const dist = max(delta.x, delta.y).div(patch.z.mul(CELLS))
    const t = smoothstep(2.51, 2.98, dist)
    const surface = arch ?? this.atlas.surface(patch, vertex, t)
    m.positionNode = surface.position
    // A height sample carries horizontal derivatives and grid pitch.
    // The stone rings have a full normal, including a downward component.
    const normalBed = arch ? surface.field : vec4(surface.field.xyz, 1)
    const data = varying(normalBed)
    if (reflection)
      m.maskNode = positionWorld.y.greaterThan(
        arch && this.world.sea > 0.01 ? this.media.x.negate() : this.world.sea + 0.025,
      )
    const uv = positionWorld.xz.add(positionWorld.y.mul(vec2(0.38, 0.57)))
    const broad = texture(this.print, uv.mul(0.0028))
    const grain = texture(this.print, uv.mul(vec2(0.064, 0.081)).add(broad.xy.mul(0.51)))
    const streaks = texture(this.print, uv.mul(vec2(0.03, 0.36)).add(grain.xy.mul(0.052)))
    // The pore pattern changes the waterline, colour and reflected lobe
    // together. A deep pool stays glassy even under a rough salt print.
    const damp =
      this.world.mirror && this.world.sea <= 0.01
        ? shader<'vec4'>(
            `
fn brineFilm(bed:f32,p:vec3f,patina:vec4f,grain:vec4f,streak:vec4f)->vec4f {
  let pore=grain.x-.5+.47*(grain.y-.5)-.14*(grain.z-.5);
  let edge=bed+.71*(patina.x-.5)+.46*pore;
  let wet=(1.-smoothstep(-.49,.12,edge))*(1.-smoothstep(.004,.083,p.y));
  let scale=smoothstep(.12,.22,pore);
  let exposure=smoothstep(-3.,.04,edge);
  let ripple=(streak.x-.5)*.81+(streak.y-.5)*.29+.23*(grain.z-.5);
  let rough=clamp(.035+.21*abs(ripple)+.14*scale+.58*exposure*scale+.56*(1.-wet),.04,1.);
  return vec4f(wet,rough,edge,ripple);
}`,
            data.z,
            positionWorld,
            broad,
            grain,
            streaks,
          )
        : vec4(0)
    const water = mirror
      ? texture(
          mirror,
          vec2(screenUV.x, screenUV.y.oneMinus()).add(
            shader<'vec2'>(
              `fn ripple(p:vec3f,t:vec4f,film:vec4f,wind:vec3f) -> vec2f {
        let air=length(wind.xz);
        let along=wind.xz/max(.01,air);
        let uv=vec2f(dot(p.xz,along),dot(p.xz,vec2f(-along.y,along.x)));
        let atten=1.-smoothstep(.027,.32,length(fwidth(p.xz)));
        let coarse=sin(uv.x*3.2+uv.y*1.7-t.w*.23*air);
        let fine=sin(uv.x*29.+uv.y*4.-t.w*.36*air)+.42*cos(17.*uv.x-11.*uv.y);
        let wave=vec2f(.00044*coarse,.0013*coarse+.0021*fine*atten)*min(1.48,air*.31);
        let scratch=vec2f(.004,.011)*film.w*film.y;
        return (wave+scratch)*(.14+.86*atten)*film.x;
      }`,
              positionWorld,
              this.climate,
              damp,
              this.wind,
            ),
          ),
        ).rgb
      : vec3(0.1, 0.6, 0.91)
    const shade = texture(
      this.print,
      positionWorld.xz.sub(this.vapor.xy.mul(this.climate.w)).mul(0.00165),
    )
    const region = this.impressions.region
    const localUV = positionWorld.xz.sub(region.xy).mul(region.z)
    // The plate only covers a 36 m square. Keep the four penumbra
    // taps inside the receiver and use explicit LOD away from derivatives.
    const plate = texture(this.impressions.plate.texture)
    const paperMap = texture(this.print)
    const mark = shader<'vec4'>(
      `
fn imprints(map:texture_2d<f32>,s:sampler,p:vec3f,uv:vec2f,person:vec4f,sun:vec3f,center:vec4f,crown:f32) -> vec4f {
  var track=vec4f(0.);
  if(max(abs(uv.x),abs(uv.y))<.495) {
    track=textureSampleLevel(map,s,uv+.5,0.);
  }
  let gap=person.z-p.y;
  let base=p.xz-person.xy+gap*sun.xz/max(.33,sun.y);
  var shade=0.;
  if(gap> -1.93 && gap<34. && dot(base,base)<64.) {
    let v=base/36.+vec2f(.25,.5);
    let r=(max(gap,0.)*.034+.024)/36.;
    shade=.25*(textureSampleLevel(map,s,v+r*vec2f(-.78,-.46),0.).b
      +textureSampleLevel(map,s,v+r*vec2f(.46,-.78),0.).b
      +textureSampleLevel(map,s,v+r*vec2f(.78,.46),0.).b
      +textureSampleLevel(map,s,v+r*vec2f(-.46,.78),0.).b);
  }
  var root=0.;
  let local=p.xz-round(center.xy*6.)/6.;
  if(crown<.5 && dot(local,local)<900.){
    root=textureSampleLevel(map,s,local/128.+vec2f(.75,.5),0.).b;
  }
  return vec4f(mix(track.r,track.a,crown),track.g,shade,root);
}`,
      plate,
      sampler(plate),
      positionWorld,
      localUV,
      this.scout,
      this.sun,
      region,
      float(arch ? 1 : 0),
    )
    const s = this.world.spec
    const dry = s.precipitation <= 0.18 && s.precipitation + 0.22 * s.salinity <= 0.21
    const phases =
      dry && s.geothermal <= 0.34
        ? vec4(0)
        : shader<'vec4'>(
            phaseCode,
            data,
            this.chemistry,
            this.sun,
            this.wind,
            float(this.world.pack),
            float(this.world.sea),
          )
    m.colorNode = shader<'vec3'>(
      // Only compile the relevant pigment stack. Uniform branches
      // would evaluate both sets of terrain chemistry on some backends.
      rockCode(this.heavens, this.world.recurrence ? '{' + traceFloor() + '}' : '')
        .replace('let loom=climate.x;', `let loom=${(1 - this.world.glacial).toFixed(4)};`)
        .replace('let pack=0.;', `let pack=${this.world.pack.toFixed(5)};`)
        .replace('let warmReef=0.;', `let warmReef=${this.world.reef.growth.toFixed(5)};`)
        .replace('let waterLevel=0.;', `let waterLevel=${this.world.sea.toFixed(5)};`)
        .replace('let growth=0.;', `let growth=${this.world.grass.toFixed(5)};`)
        .replace('let sea=0.;', `let sea=${(reflection && !arch ? 0 : this.world.sea).toFixed(5)};`)
        .replace('let magma=cover.w;', s.geothermal <= 0.34 ? 'let magma=0.;' : 'let magma=cover.w;')
        .replace(
          'let heat=0.;',
          `let heat=${smooth(0.19, 0.89, this.world.spec.geothermal).toFixed(4)};`,
        ),
      positionWorld,
      cameraPosition,
      data,
      this.sun,
      this.climate,
      this.vapor,
      screenUV,
      water,
      this.debug,
      arch ? float(0) : varying(float(t)),
      arch ? float(0.25) : varying(surface.field.w),
      this.scout,
      mark.ba,
      this.impact,
      broad,
      grain,
      streaks,
      shade,
      this.soles[0],
      this.soles[1],
      texture(this.print, positionWorld.zy.mul(vec2(0.052, 0.049)).add(broad.xy.mul(0.48))),
      texture(this.print, positionWorld.xy.mul(vec2(0.029, 0.054)).add(broad.yx.mul(0.42))),
      this.atlas.sunlight.at(positionWorld),
      damp,
      phases,
      mark.rg,
      localUV,
      this.optics,
      uniform(s.seed, 'uint'),
      paperMap,
      sampler(paperMap),
    )
    return m
  }
  update(x: number, z: number, seconds: number, distance: number, flags: DebugFlags, height = 0) {
    const w = this.world,
      s = w.spec
    this.atlas.sunlight.update(x, z)
    this.focus.value.set(x, z)
    // A long diagonal through thin air scatters less than a ray of
    // equal length along the floor of a mist-filled basin.
    this.climate.value.set(1 - w.glacial, w.daylight, (s.haze * 0.00173) / (1 + height * 0.0032), seconds)
    this.vapor.value.set(this.wind.value.x, this.wind.value.z, distance)
    this.debug.value.set(+flags.chunks, +flags.lod)
  }
  dispose() {
    this.print.dispose()
    this.dome.geometry.dispose()
    this.dome.material.dispose()
    this.terrain.dispose()
    this.reflected.dispose()
  }
}
