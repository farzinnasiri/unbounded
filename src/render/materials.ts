import {
 BackSide, Color, MeshBasicNodeMaterial, type Node, SphereGeometry, Mesh, Vector2, Vector3, Vector4, type Texture,
} from 'three/webgpu'
import {
 abs, attribute, cameraPosition, float, max, mix, positionGeometry, positionWorld, screenUV,
 smoothstep, texture, uniform, varying, vec2, vec3, vec4, wgslFn,
} from 'three/tsl'
import type {World} from '../core/world'
import type {DebugFlags} from '../core/config'
import {CELLS} from './terrain'

// WGSL handles the colour equations. TSL owns the attributes, vertex
// interpolation, bindings, textures and output transform on both platforms.
export function shader<S extends 'vec2'|'vec3'|'vec4'|'float'>(code:string,...inputs: Node[]){
  return wgslFn<Node[]>(code)(...inputs) as Node<S>
}
export const noiseCode=`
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

const skyCode=`
fn firmament(dir:vec3f,eye:vec3f,sun:vec3f,climate:vec4f,wind:vec3f,screen:vec2f) -> vec3f {
  let d=normalize(dir);
  let h=max(d.y,0.);
  let loom=climate.x;
  let day=climate.y;
  let f=clamp(dot(d,sun),0.,1.);
  let sunset=1.-smoothstep(.0,.56,sun.y);
  let horizon=mix(vec3f(.8,.972,1.),vec3f(1.,.945,.755),loom);
  let zenith=mix(vec3f(.008,.53,.90),vec3f(.028,.39,.64),loom);
  var light=mix(horizon,vec3f(.034,.785,.927),smoothstep(-.05,.17,h));
  light=mix(light,zenith,smoothstep(.12,.72,h));
  light=mix(light,vec3f(.032,.19,.53),smoothstep(.5,1.1,h)*.79);
  light=mix(light,vec3f(1.,.50,.32),sunset*(.32+.54*f*f)*exp(-h*4.));
  var c=mix(mix(vec3f(.12,.21,.38),vec3f(.015,.033,.125),smoothstep(.0,.34,h)),light,day);
  let uv=(eye.xz+ d.xz*(580.-min(eye.y,430.))/(.045+max(d.y,.0))-wind.xz*climate.w)*.0016;
  let broad=layers(uv*vec2f(.79,1.45));
  let detail=layers(uv*5.+vec2f(broad*2.));
  let cloud=smoothstep(.51-.09*loom,.78-.08*loom,broad*.7+detail*.36)*smoothstep(.012,.14,h);
  let feather=smoothstep(.44,.8,layers(uv*vec2f(.78,6.)+vec2f(0.,broad*2.))) * (.11+.08*loom);
  let cloudLight=mix(vec3f(.76,.90,.97),vec3f(1.,.99,.86),smoothstep(.1,.77,detail+f*.23));
  c=mix(c,cloudLight*(.24+.80*day),clamp(cloud*.94+feather,0.,1.));
  let sunDist=length(d-sun);
  c+=vec3f(1.,.82,.48)*(.55*pow(f,20.)+.38*pow(f,340.)+(1.-smoothstep(.037,.039,sunDist)))*day;
  c+=vec3f(.98,.89,.67)*.17*(1.-smoothstep(.0008,.0028,abs(sunDist-.064)))*day;
  let stargrid=d.xz*410./(.9+h);
  let stars=step(.994,rand2(floor(stargrid)))*(1.-smoothstep(.0,.32,length(fract(stargrid)-.5)));
  c+=(1.-day)*stars;
  c+=(rand2(screen*vec2f(1130.,2030.))-.5)*.021;
  return toLinear(c);
}
`+noiseCode

const rockCode=`
fn printRock(p:vec3f, eye:vec3f, a:vec4f, sun:vec3f, climate:vec4f, vapor:vec3f, screen:vec2f, reflected:vec3f, debug:vec2f, phase:f32) -> vec3f {
  let dir=p-eye;
  let dist=length(dir);
  let d=normalize(dir);
  let n=normalize(vec3f(a.x,1.,a.y));
  let slope=1.-n.y;
  let loom=climate.x;
  let day=climate.y;
  let direct=dot(n,sun);
  let f=clamp(dot(d,sun),0.,1.);
  let wet=1.-smoothstep(-.25,.04,a.z);
  let sky=1.-clamp(dot(n,-d),0.,1.);
  let uv=p.xz+vec2f(.27,.71)*p.y;
  let salt=p.xz*vec2f(.72,1.2)+vec2f(p.y*.82);
  let close=1.-smoothstep(28.,185.,dist);
  let wide=value2(uv*.015);
  let wave=layers(uv*.117+wide*.2);
  let small=value2(uv*vec2f(1.09,2.7));
  let grain=rand2(screen*vec2f(1135.,2280.))-.5;
  let chalk=(wide-.5)*.10+(wave-.5)*.12+(small-.5)*.064*close;
  let bandHeight=p.y+1.35*wide+wave*.42+small*.07*close;
  let layersA=fract(bandHeight*.53);
  let strata=sin(1.8*bandHeight)+.6*sin(.76*bandHeight)+.23*sin(5.43*bandHeight);
  let bands=(1.-smoothstep(.0,.065+min(.3,fwidth(bandHeight)),abs(layersA-.5)))*close;
  let light=smoothstep(-.22,.67,direct);
  let ash=smoothstep(.048,.48,slope+chalk*.95);
  let powder=mix(vec3f(.59,.87,.96),vec3f(1.,.995,.973),light);
  let stone=mix(vec3f(.028,.185,.355),vec3f(.44,.815,.90),smoothstep(-.32,.42,direct));
  var basin=mix(powder,stone,ash*.99);
  basin+=chalk+strata*(.006+.026*ash);
  // Thin contour deposits. Their spacing follows elevation, never a path.
  let edge=abs(fract(bandHeight*.109)-.5);
  let ridge=(1.-smoothstep(.012,.016+fwidth(edge),edge))*(1.-smoothstep(90.,380.,dist));
  basin=mix(basin,vec3f(.025,.655,.86),ridge*.62*(1.-ash));
  basin-=bands*(.02+.11*ash);
  let shoal=1.-smoothstep(.1,2.35,a.z+wave*.55);
  let foam=smoothstep(.30,.72,small*.48+wave*.61);
  let brine=mix(vec3f(.014,.63,.835),vec3f(.32,.865,.93),wave*.86+small*.11);
  let ripple=value2(salt*vec2f(2.,21.)+vec2f(climate.w*.15,0.));
  let mirror=pow(max(reflected,vec3f(0.)),vec3f(.4545));
  let glass=mix(brine,mirror,clamp(.45+.42*sky*sky+.07*(ripple-.5),0.,.92));
  let water=mix(brine,glass,wet)+(.055*(ripple-.5)+.055*(small-.5))*close;
  let saltRim=1.-smoothstep(.0,.12+.5*wave,abs(a.z-.29));
  basin=mix(basin,water,shoal*(1.-ash*.85));
  basin+=vec3f(saltRim*(.25+.35*foam));
  let sparkle=pow(clamp(dot(reflect(d,n),sun),0.,1.),152.)*day;
  basin+=vec3f(1.,.96,.79)*sparkle*(.3+.64*ripple)*shoal;
  // Limestone shelves emerge above a humid valley. Exposed faces receive
  // a blue bounce, broken by weathered mineral strata in the cap rock.
  let top=smoothstep(.72,.965,n.y+chalk*.58);
  let patina=clamp((wave-.14)*1.46+strata*.065+wide*.28,0.,1.);
  let deep=mix(vec3f(.019,.15,.32),vec3f(.02,.52,.57),patina);
  let cliff=mix(deep,vec3f(.38,.76,.675),light*.83);
  let summit=mix(vec3f(.45,.76,.69),vec3f(1.,.888,.617),smoothstep(-.08,.44,direct));
  var loomRock=mix(cliff,summit,top);
  loomRock+=chalk*1.35+strata*.032-bands*.105;
  loomRock+=vec3f(.18,.115,.045)*smoothstep(.36,.8,direct)*(.5+wave);
  let vein=1.-smoothstep(.04,.12+fwidth(edge),edge);
  loomRock=mix(loomRock,vec3f(.99,.78,.426),vein*.12*close);
  let mist=exp(-max(0.,p.y)*.019)*.53;
  loomRock=mix(loomRock,vec3f(.026,.45,.62),mist);
  var c=mix(basin,loomRock,loom);
  let shadow=layers((p.xz+vapor.xy*climate.w)*.006);
  c*=mix(1.,.81,smoothstep(.50,.70,shadow)*(.45+.55*loom));
  c*=mix(vec3f(.20,.29,.49),vec3f(1.),day);
  c+=vec3f(.075,.019,-.017)*(1.-smoothstep(.18,.6,sun.y))*day;
  let fogColor=mix(vec3f(.24,.764,.922),vec3f(.18,.659,.685),loom);
  let horizon=mix(vec3f(.82,.962,.99),vec3f(.94,.945,.82),loom);
  let fog=1.-exp(-dist*climate.z*(1.+loom*mist*2.));
  let sundust=pow(f,6.)*day;
  let haze=mix(fogColor,horizon,clamp(.5*fog+sundust*.65,0.,1.));
  c=mix(c,haze*mix(vec3f(.24,.31,.52),vec3f(1.),day),fog);
  c+=grain*.028;
  let far=smoothstep(vapor.z*.67,vapor.z*.98,dist);
  c=mix(c,mix(vec3f(.12,.21,.38),horizon,day),far);
  let cell=fract(p.xz/(16.*a.w));
  let cellEdge=min(cell,1.-cell);
  if (debug.x>.5 && min(cellEdge.x,cellEdge.y)<.009) { c=vec3f(1.,.19,.1); }
  if (debug.y>.5) { c=mix(c,.5+.48*cos(log2(a.w)*2.+vec3f(0,2,4)),.44)+phase*.19; }
  return toLinear(c);
}
`+noiseCode

export class Pigments {
  readonly focus=uniform(new Vector2())
  readonly sun=uniform(new Vector3())
  readonly climate=uniform(new Vector4())
  readonly wind=uniform(new Vector3())
  readonly vapor=uniform(new Vector3())
  readonly debug=uniform(new Vector2())
  readonly dome:Mesh<SphereGeometry,MeshBasicNodeMaterial>
  readonly terrain:MeshBasicNodeMaterial
  readonly reflected:MeshBasicNodeMaterial
  readonly fog=new Color()
  constructor(readonly world:World, mirror:Texture){
    const sky=new MeshBasicNodeMaterial({side:BackSide,depthWrite:false})
    sky.colorNode=shader<'vec3'>(skyCode,positionWorld.sub(cameraPosition),cameraPosition,this.sun,this.climate,this.wind,screenUV)
    this.dome=new Mesh(new SphereGeometry(1,36,22),sky)
    this.dome.frustumCulled=false
    this.dome.renderOrder=10
    this.terrain=this.ground(world.spec.family==='salt'?mirror:null,false)
    this.reflected=this.ground(null,true)
    this.sun.value.copy(world.sun)
    this.wind.value.copy(world.air).multiplyScalar(world.spec.wind)
  }
  private ground(mirror:Texture|null,reflection:boolean){
    const m=new MeshBasicNodeMaterial()
    const field=attribute('field','vec4'),coarse=attribute('coarse','vec4')
    const screenDelta=abs(positionGeometry.xz.sub(this.focus))
    const dist=max(screenDelta.x,screenDelta.y).div(field.w.mul(CELLS))
    const t=smoothstep(2.51,2.98,dist)
    m.positionNode=vec3(positionGeometry.x,mix(positionGeometry.y,coarse.x,t),positionGeometry.z)
    const data=varying(vec4(mix(field.xy,coarse.zw,t),mix(field.z,coarse.y,t),field.w))
    if(reflection)m.maskNode=positionWorld.y.greaterThan(.025)
    const water=mirror ? texture(mirror,vec2(screenUV.x,screenUV.y.oneMinus()).add(
      shader<'vec2'>(`fn ripple(p:vec3f,t:vec4f) -> vec2f {
        return vec2f(.00085*sin(4.5*p.x),.0037*(sin(p.z*48.+p.x*6.+t.w*.64)+.52*cos(21.*p.z-11.*p.x)));
      }`,positionWorld,this.climate)
    )).rgb : vec3(.1,.6,.91)
    m.colorNode=shader<'vec3'>(rockCode,positionWorld,cameraPosition,data,this.sun,this.climate,this.vapor,screenUV,water,this.debug,varying(float(t)))
    return m
  }
  update(x:number,z:number,seconds:number,distance:number,flags:DebugFlags){
    const w=this.world,s=w.spec
    this.focus.value.set(x,z)
    this.climate.value.set(s.family==='wind'?1:0,w.daylight,s.haze*.00255,seconds)
    this.vapor.value.set(this.wind.value.x,this.wind.value.z,distance)
    this.debug.value.set(+flags.chunks,+flags.lod)
  }
  dispose(){
    this.dome.geometry.dispose();this.dome.material.dispose()
    this.terrain.dispose();this.reflected.dispose()
  }
}
