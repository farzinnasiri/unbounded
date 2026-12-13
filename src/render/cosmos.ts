import type { Signature } from '../core/config'
import { hash } from '../core/math'

// Keep the horizon, solid fog, mirror and submerged light in the same
// print. Constants are per-world, so ordinary skies pay none of this cost.
export function spectrum(s: Signature) {
  const warm = s.roundness.toFixed(5)
  const salt = (hash(s.seed + 183) / 4294967296).toFixed(6)
  return `
fn axisTint() -> f32 {return ${warm};}
fn offsetStar() -> f32 {return ${salt};}
fn airGlow() -> f32 {return smoothstep(0.,1.3, ${s.density.toFixed(5)});}
fn twilight(d:vec3f,sun:vec3f)->vec3f {
  let roundness=axisTint();
  let rise=sqrt(clamp(d.y,0.,1.));
  let light=pow(clamp(dot(d,sun),0.,1.),5.);
  let midnight=mix(vec3f(.061,.041,.183),vec3f(.019,.151,.194),roundness);
  let cobalt=mix(vec3f(.271,.182,.496),vec3f(.064,.387,.428),roundness);
  let lip=mix(vec3f(.882,.496,.621),vec3f(.993,.566,.353),roundness);
  let edge=mix(lip,vec3f(1.09,.86,.514),.14+.69*light);
  let band=mix(cobalt,midnight,smoothstep(.33,.85,rise));
  let grad=mix(edge,band,smoothstep(.025,.601,rise));
  // No scattering column above an airless bed. The orange horizon
  // narrows to a sharp glint and the stars reach all the way down.
  let space=mix(vec3f(.024,.014,.078),vec3f(.014,.036,.089),roundness);
  let rim=exp(-92.*abs(d.y))*.42*edge;
  return mix(space+rim,grad,airGlow())+.17*vec3f(1.,.51,.22)*light;
}
fn solventPigment()->vec3f{
 let density=${s.specificGravity.toFixed(5)};
 let claret=mix(vec3f(1.11,.426,.081),vec3f(.614,.328,.96),smoothstep(.19,.62,density));
 return mix(claret,vec3f(.044,.873,.776),smoothstep(.59,1.35,density));
}
fn liquidFilter(c:vec3f)->vec3f{
 let light=dot(c,vec3f(.18,.65,.17));
 let claret=solventPigment();
 let dark=mix(vec3f(.136,.032,.141),vec3f(.047,.105,.297),claret.g);
 let translucent=mix(dark,claret,smoothstep(.03,.81,light));
 return translucent*(.76+.42*light)+smoothstep(.58,.93,light)*.44;
}
fn fluxColor()->vec3f{
 return mix(vec3f(.078,.106,.284),vec3f(.021,.235,.293),axisTint());
}
fn planetBand(q:f32,thickness:f32,aa:f32)->f32{
 return 1.-smoothstep(thickness-aa,thickness+aa,abs(q));
}
`
}

export function distantSky(s: Signature) {
  return (
    `
fn skyWash(dir:vec3f,sun:vec3f,climate:vec4f,screen:vec2f,eye:vec3f,media:vec2f,optic:vec4f,ink:texture_2d<f32>,s:sampler,uv:vec2f,dx:vec2f,dy:vec2f) -> vec3f{
 let d=normalize(dir);
 let t=climate.w;
 let spin=offsetStar();
 let roundness=axisTint();
 let grain=rand2(screen*vec2f(1251.,2681.))-.5;
 let starColor=mix(vec3f(1.,.67,.361),vec3f(1.,.938,.731),roundness);
 let distanceToSun=length(sun-d);
 let direction=normalize(vec3f(.45+spin,.72+spin*.1,-.38+roundness*.46));
 let band=dot(d,direction);
 let az=vec2f(dot(d,normalize(cross(vec3f(0.,1.,0.),direction))),band);
 let tissue=textureSampleGrad(ink,s,az*vec2f(1.,3.7),dx,dy);
 let dust=tissue.x+.207*tissue.z-.59;
 let ridge=.32*az.x+band+.12*sin(2.4*az.x+2.7*spin)+.021*dust;
 let sheen=exp(-19.*abs(ridge-.12));
 var c=twilight(d,sun);
 let wash=vec3f(.21,.17,.19)*(1.-.32*roundness);
 c+=wash*sheen*(.35+.81*tissue.x)+dust*.081+grain*.021;
 // Two stereographic scales of fixed stars. The narrow ring is the
 // projection of a tilted great circle, fixed in space when orbiting.
 let heavens=smoothstep(.002,.016+.204*airGlow(),d.y)*(1.43-.43*airGlow());
 let dome=d.xz/max(.33,1.+d.y);
 for(var i=0;i<2;i++){
   let point=dome*select(117.,41.,i==1)+spin*29.;
   let pixel=floor(point);
   let odds=rand2(pixel);
   let seed=rand2(pixel+vec2f(2.8,-19.));
   let uvp=fract(point)-vec2f(.3+.4*seed,.29+.42*fract(seed*17.));
   let halo=length(uvp);
   let small=1.-smoothstep(.004,select(.118,.067,i==1),halo);
   let ray1=1.-smoothstep(.0,.034,abs(uvp.x)+abs(uvp.y)*.17);
   let ray2=1.-smoothstep(.0,.03,abs(uvp.x)*.31+abs(uvp.y));
   let star=small+.41*(ray1+ray2)*step(.972,seed);
   let show=step(.973-.077*sheen,odds);
   c+=star*show*mix(starColor,vec3f(.79,.858,1.),seed)*heavens*(.45+.53*seed);
 }
 let orbit=dot(d,normalize(vec3f(spin-.72,1.,.29+.17*spin)))-.33;
 let disc=.114+.059*spin;
 let a=distanceToSun-disc;
 let corona=exp(-22.*abs(a));
 let face=1.-smoothstep(-.0015,.0015,a);
 let arc=planetBand(orbit,.0013,.0009)+.5*planetBand(orbit+.017,.00048,.0007);
 let back=vec3f(.182,.076,.259);
 c+=arc*vec3f(1.,.736,.429)*(.23+.4*roundness)*(.71+.4*dust);
 c+=starColor*(.41*corona+.17*exp(-6.*abs(a)));
 let ivory=vec3f(1.,.878,.565)+.16*dust;
 let eclipse=mix(back,ivory,smoothstep(.19,.81,roundness));
 c=mix(c,eclipse+.28*corona*starColor,face);
 let rings=planetBand(a,.0027,.0013)+.45*planetBand(a-.017,.0009,.00087)+.38*planetBand(a-.049,.0007,.00076);
 c+=rings*vec3f(1.,.851,.517);
 let submerged=step(.01,media.x)*smoothstep(0.,1.44,media.x-eye.y);
 let inner=mix(fluxColor()*.69,vec3f(.49,.92,.914),smoothstep(.33,1.,d.y));
 return mix(c*(.43+.57*climate.y),liquidFilter(inner)+grain*.03,submerged);
}
` + spectrum(s)
  )
}

export function traceFloor() {
  return `
  // An engraving drawn in the surface metric. This remains on the
  // floor as the observer moves. The upper faces receive real shadows.
  let planeUV=p.xz*.0194;
  let unit=fract(planeUV)-.5;
  let axis=abs(unit);
  let axisGrid=mix(max(axis.x,axis.y),length(unit),axisTint());
  let contour=abs(fract(.13*max(0.,p.y)+.064*gouge+.06*brush)-.5);
  let fwu=clamp(max(fwidth(planeUV.x),fwidth(planeUV.y)),.0001,.22);
  let glyph=(planetBand(axisGrid-.412,.0017,.001+fwu)+.7*planetBand(axisGrid-.355,.00085,.001+fwu))*(1.-smoothstep(.002,.021,fwu));
  let line=planetBand(contour,.027,.02+min(.3,fwidth(p.y)*.17));
  let vaultTint=twilight(d,sun);
  let luminous=mix(vec3f(.793,.422,.504),vec3f(.93,.594,.284),axisTint());
  let receiver=clamp(.17+.79*direct+.26*n.y+.087*chip+.16*wash,0.,1.);
  let flank=mix(fluxColor()*.87,luminous,receiver*.72)*(.88+.21*brush+.09*chip);
  let slab=flank+vec3f(1.,.81,.48)*(.14*line+.077*dry)+.21*pow(max(0.,n.y),5.);
  let snowSheet=mix(slab,vec3f(1.,.896,.817),.75*(snow+frozen));
  let glass=mix(fluxColor(),mirror,clamp(.43+.55*sky-.14*rough,.0,.98))+.064*wash;
  let form=mix(snowSheet,glass,clamp(wet*1.52,0.,1.))*(.48+.52*clearSun);
  let gilt=(.06+.33*glyph)*vec3f(.923,.743,.411);
  c=mix(c,form+gilt,.92)+.24*print.x;
  c=mix(c,vaultTint,.52*smoothstep(103.,983.,dist));
 `
}

export function liquidLight(s: Signature) {
  const viscosity = s.viscosity.toFixed(4)
  return `
  let inkDye=solventPigment();
  let suspended=pow(max(mirror,vec3f(0.)),vec3f(.4545));
  let hue=mix(liquidFilter(fluxColor()),inkDye,.55+.23*swell.x+.25*g+.131*fiber);
  let reflectance=clamp(.113+.66*fresnel+.063*${viscosity},0.,.959);
  let silver=mix(hue,suspended,reflectance)*(.58+.42*day)+.25*glare*warm;
  let lowerLight=mix(liquidFilter(fluxColor()),inkDye,.37+.51*facing);
  color=mix(liquidFilter(color),select(lowerLight,silver,eye.y>p.y),.86);
  color+=vec3f(.93,.78,.524)*(.76*spume+.9*splash+.17*glare);
  opacity=max(opacity,(.59+.34*fresnel)*(1.-mapEdge(p.xz-eye.xz,rangeM)));
  `
}
