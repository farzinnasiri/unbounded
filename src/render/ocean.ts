import {
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Vector4,
  type Texture,
} from 'three/webgpu'
import { cameraPosition, positionWorld, screenUV, texture, uniform, vec2, vec3, float } from 'three/tsl'
import { smooth } from '../core/math'
import type { Trace } from '../core/trace'
import { waterLight } from './waterLight'
import { liquidLight, spectrum } from './cosmos'
import { noiseCode, shader, type Pigments } from './materials'

// At the surface the optically denser medium has a narrow window of sky.
// The remainder is internally reflected cool light. Surface slopes and
// whitecaps travel with projected wind. No full-size refraction target.
const sheet = (extra: string) =>
  `
fn tide(p:vec3f,eye:vec3f,sun:vec3f,climate:vec4f,wind:vec3f,bank:vec4f,grain:vec4f,hatch:vec4f,scout:vec4f,optic:vec4f,rangeM:f32,heat:f32,shelter:f32,pack:f32,mirror:vec3f,impact:vec4f,travel:vec4f) -> vec4f {
  let d=normalize(p-eye);
  let ray=length(p-eye);
  let time=climate.w;
  let day=climate.y;
  let w=wind.xz;
  let axis=(w+vec2f(.01,.0))/max(.01,length(w+vec2f(.01,0.)));
  let crosswind=vec2f(-axis.y,axis.x);
  let a=dot(p.xz,axis);
  let b=dot(p.xz,crosswind);
  let wave=.19*min(1.3,length(w)*.16);
  let dt=1.-smoothstep(.72,2.1,fwidth(a)+fwidth(b));
  let g=grain.x-.52;
  let fiber=hatch.y-.5;
  let swell=bank.xy-vec2f(.5);
  let curve=a*.43+.19*b-.68*time+6.*swell.x+2.17*swell.y;
  let lobe=sin(curve)*(.57+.86*swell.x);
  let lip=cos(a*1.743-.93*b-time*2.+6.*g+3.1*grain.y+3.74*lobe)*dt;
  // A disturbance travels out from the entry point. The stretched,
  // broken leading rim and the trailing ripple share the wind texture.
  let off = p.xz - impact.xy;
  var wrinkle=vec2f(0.);
  var curl=0.;
  var froth=0.;
  if(impact.w>.0 && dot(off,off)<112.) {
    let swept = off - travel.xy * dot(off, travel.xy) * travel.z;
    let radial = length(swept);
    let surge = value2(off*3.1+vec2f(2.1,1.9*swell.y));
    let scum = value2(off*11.41+4.3*grain.xy);
    let broken = .12*lip + .28*fiber + .4*g + .51*(surge-.5)+.19*(scum-.5);
    let crestLine = radial-impact.z+(.26+.21*impact.z)*broken;
    let ridge = 1.-smoothstep(.013,.073+.022*impact.z,abs(crestLine));
    froth = smoothstep(.19,.76,.91*scum+.7*fiber+.23*lip);
    let churn = (1.-smoothstep(-.41,.03,crestLine))*smoothstep(-1.32,-.44,crestLine);
    let backwash = 1.-smoothstep(.0,.061,abs(crestLine+.35*impact.z+.14*g));
    let gaps = smoothstep(.27,.71,.83*surge+.34*scum);
    let fade = smoothstep(.48,2.4,ray);
    curl = fade*impact.w*clamp(ridge*gaps*(.41+.84*froth)+(.68*backwash+.56*churn)*froth,0.,1.);
    wrinkle = swept * (.088*impact.w*(ridge-backwash)) / max(.05,radial);
  }
  let relief=wrinkle+wave*(axis*(.78*g+.73*fiber+.19*lobe+.103*lip)+crosswind*(.87*(hatch.x-.5)+.69*swell.y));
  let n=normalize(vec3f(relief.x,1.,relief.y));
  let facing=abs(dot(d,n));
  let salt=pow(max(0.,dot(reflect(d,n),sun)),130.)*day;
  let near=1.-smoothstep(80.,660.,ray);
  let warm=vec3f(1.,.945,.768);
  let lower=vec3f(.007,.178,.336);
  let glare=smoothstep(.067,.177,.71*g+.32*fiber+.28*swell.y+.03*lip+.066*lobe);
  let ring=length(p.xz-scout.xy)-.39+.117*lip+.13*g;
  let splash=(1.-smoothstep(.0,.14,abs(ring)))*(1.-smoothstep(.3,1.67,abs(scout.z-p.y+.8)))*(1.-scout.w)*smoothstep(-.43,.17,g+.15*lip);
  var color=vec3f(0.);
  var opacity=.0;
  let fresnel=pow(1.-clamp(facing,0.,1.),3.);

    let island=1.-smoothstep(.003,.031,abs(.31*g+.48*fiber-.17));
    let spume=(.27*island+.14*glare+.72*salt)*near;
  if(eye.y>p.y){
    let high=mix(vec3f(.02,.521,.627),vec3f(.724,.925,.934),fresnel);
    color=high+vec3f(.08,.14,.12)*(1.5*g+.8*fiber+.19*lip+.82*swell.y)+spume*warm;
    opacity=clamp(.19+.79*fresnel+.26*spume,.0,.98);
    color=mix(color,vec3f(.98,.981,.875),splash*.92);
    opacity=max(opacity,splash)*(1.-mapEdge(p.xz-eye.xz,rangeM));
  }else{
    // At sin(theta)=1/1.33 the refracted world meets its reflection.
    let window=smoothstep(.614,.709,facing+.17*g+.12*fiber);
    let sunward=pow(max(0.,dot(d,sun)),4.);
    let blue=mix(lower,vec3f(.048,.714,.707),clamp(d.y*1.28+g+.7*fiber,.0,1.));
    let glaze=vec3f(.215,.762,.791)+vec3f(.38,.132,.029)*sunward;
    color=mix(blue,glaze,window);
    let crest=(.184*glare+.073*lobe+.032*lip+.19*sunward+.149*swell.y)*near;
    color+=crest*warm;
    opacity=(.963-.347*window)*(1.-smoothstep(27.,127.,ray));
  }
  let water=returnLight(.88,optic);
  color+=(water-vec3f(.034,.634,.636))*clamp(1.33*color.g,.09,.93);
  color=mix(mix(vec3f(.27,.612,.673),water,.55),color,near);
  color*=.42+.58*day;
  if(eye.y>p.y){
    // Wind tears the reflection of the low sun into short gold strokes.
    let back=clamp(dot(reflect(d,n),sun),0.,1.);
    // The lee side still reflects the open sky. At grazing angles a
    // ripple alternates between that sky and the mountain's shadow.
    let gleam=clamp(.47*fiber+.57*g+.37*lobe+.23*lip,-.6,.6);
    let shade=shelter*clamp(.88-gleam-.46*fresnel,.17,1.);
    let halo=pow(back,14.)*day*(1.-shelter);
    let glint=halo*(.32+.51*glare+.26*smoothstep(-.4,.43,lobe));
    if(pack>.27){
      let teal=mix(vec3f(.008,.376,.512),vec3f(.044,.751,.741),clamp(.65+.74*g+.37*fiber+.42*swell.x,0.,1.));
      let frost=pow(max(mirror,vec3f(0.)),vec3f(.4545));
      let sky=clamp(.17+.71*fresnel+.24*glare,.13,.86);
      let broke=smoothstep(.04,.31,g+.66*fiber+.081*lip);
      let polar=mix(teal*(.42+.58*day),frost,sky)+warm*(.26*spume+.071*broke);
      color=mix(color,polar,pack);
      opacity=mix(opacity,clamp(.61+.36*fresnel+.13*glare,.0,.98)*(1.-mapEdge(p.xz-eye.xz,rangeM)),pack);
      color=mix(color,vec3f(.98,.981,.875),splash*.85);
    }
    let path=airLayer(ray,exp(-.015*p.y)*.59,climate,heat,optic,
      pow(clamp(dot(d,sun),0.,1.),6.)*day*(1.-.64*shelter),1.);
    color*=mix(vec3f(1.),vec3f(.42,.745,.875),shade);
    color=mix(color,vec3f(1.10,.922,.651),clamp(glint,0.,.86));
    opacity=max(opacity,glint*.75*(1.-mapEdge(p.xz-eye.xz,rangeM)));
    color=mix(color,path.rgb,path.a);
  }
  ${extra}
  // A thin wash in the foreground leaves the submerged silhouette
  // legible at grazing angles. Keep the distant sky and whitecaps.
  let wash=(1.-smoothstep(5.3,11.8,ray))*smoothstep(-.4,.51,p.y-scout.z)
      *(1.-smoothstep(4.,8.,abs(scout.z-p.y)));
  opacity=mix(opacity,min(opacity,.153+.095*fresnel+.41*splash+.17*spume),wash);
  let foam = mix(vec3f(.47,.91,.92),vec3f(1.,.992,.873),.36+.56*froth+.08*travel.w);
  color=mix(color,foam*(.46+.54*day),curl);
  opacity=max(opacity,curl);
  return vec4f(toLinear(color),opacity);
}
` +
  noiseCode +
  waterLight

export class Ocean {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicNodeMaterial>
  private readonly impact = uniform(new Vector4())
  private readonly travel = uniform(new Vector4())
  constructor(p: Pigments, mirror?: Texture) {
    const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5)
    const m = new MeshBasicNodeMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      forceSinglePass: true,
    })
    const t = p.climate.w
    const uv = positionWorld.xz.sub(p.wind.xz.mul(t).mul(0.23))
    // Crossing wave packets travel at different speeds. Rotate and bend
    // sampling space before introducing capillary detail. At shallow
    // sight angles the mip chain integrates the fine strokes away.
    const bank = texture(p.print, uv.mul(0.0067))
    const offset = positionWorld.xz.sub(p.wind.xz.mul(t).mul(0.131))
    const domain = vec2(
      offset.x.mul(0.83).add(offset.y.mul(0.56)),
      offset.y.mul(0.83).sub(offset.x.mul(0.56)),
    )
    const grain = texture(p.print, domain.mul(vec2(0.018, 0.032)).add(bank.xy.mul(0.171)))
    m.colorNode = shader<'vec4'>(
      p.world.recurrence ? sheet(liquidLight(p.world.spec)) + spectrum(p.world.spec) : sheet(''),
      positionWorld,
      cameraPosition,
      p.sun,
      p.climate,
      p.wind,
      bank,
      grain,
      texture(p.print, uv.mul(vec2(0.041, 0.083)).add(grain.xy.mul(0.223)).add(bank.yx.mul(0.23))),
      p.scout,
      p.optics,
      p.vapor.z,
      p.media.y,
      p.atlas.sunlight.at(positionWorld).x,
      float(p.world.pack),
      mirror
        ? texture(
            mirror,
            vec2(screenUV.x, screenUV.y.oneMinus()).add(
              grain.xy
                .sub(0.5)
                .mul(vec2(0.003, 0.011))
                .add(bank.yx.sub(0.5).mul(vec2(0.004, 0.006))),
            ),
          ).rgb
        : vec3(0),
      this.impact,
      this.travel,
    )
    this.mesh = new Mesh(geometry, m)
    this.mesh.position.y = p.world.sea
    this.mesh.renderOrder = 2
    this.mesh.frustumCulled = false
  }
  update(x: number, z: number, far: number, hit: Trace['splash'], time: number, reduced: boolean) {
    const age = time - hit.time
    if (age >= 0 && age < 1.53) {
      const along = Math.hypot(hit.vx, hit.vz)
      const pressure = smooth(0.4, 8.9, Math.abs(hit.vy))
      const weight = (0.32 + 0.68 * pressure) * (1 - smooth(0.09, 1.53, age)) * (reduced ? 0.57 : 1)
      const drift = Math.min(0.29, 4 / (along + 1)) * age
      const radius = 0.24 + (1.69 + 1.21 * pressure) * Math.sqrt(age * (age + 0.42))
      this.impact.value.set(hit.x + drift * hit.vx, hit.z + drift * hit.vz, radius, weight)
      const inv = 1 / Math.max(0.01, along)
      this.travel.value.set(hit.vx * inv, hit.vz * inv, 0.42 * smooth(1, 23, along), Math.sign(hit.vy))
    } else this.impact.value.set(0, 0, 0, 0)
    this.mesh.scale.setScalar(far * 2.26)
    this.mesh.position.x = x
    this.mesh.position.z = z
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
