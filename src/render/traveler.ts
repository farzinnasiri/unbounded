import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu'
import { attribute, cameraPosition, normalWorld, positionWorld, screenUV } from 'three/tsl'
import type { World } from '../core/world'
import { clamp, mix, smooth, TAU, type V3 } from '../core/math'
import { speed, type Pose } from '../core/sim'
import { type Pigments, shader } from './materials'

// Cylindrical pattern pieces in local coordinates. Each row gives the station
// along the bone, half-width, depth, then an optional offset toward the back.
type Section = readonly [number,number,number,number?]
const trousers:Section[]=[[0,.103,.109],[.14,.135,.134],[.49,.126,.132],[.72,.118,.098],[.77,.122,.115],[.92,.1,.116],[1,.082,.09]]
const shin:Section[]=[[0,.086,.093],[.12,.099,.098],[.21,.097,.113],[.48,.078,.092],[.56,.082,.084],[.62,.067,.078],[1,.052,.06]]
const sleeve:Section[]=[[0,.098,.101],[.16,.104,.11],[.37,.092,.093],[.73,.074,.09],[.86,.084,.085],[1.04,.075,.078]]
const wrap:Section[]=[[0,.076,.08],[.14,.08,.08],[.2,.068,.07],[.48,.061,.063],[1,.044,.045]]
const hand:Section[]=[[0,.039,.037],[.42,.054,.04],[.7,.048,.03],[1,.035,.02],[1.1,.017,.018]]
const boot:Section[]=[[.02,.083,.176,-.068],[.14,.087,.181,-.068],[.25,.085,.179,-.068],[.34,.079,.157,-.056],[.53,.066,.094,.007],[.71,.075,.087,.0],[.92,.078,.089,.0],[1,.074,.085]]
const coat:Section[]=[[-.28,.228,.196],[-.12,.244,.173],[.1,.198,.153],[.4,.155,.137],[.73,.192,.15],[.94,.229,.14],[1.03,.168,.126],[1.15,.095,.102]]
const hood:Section[]=[[-.1,.13,.138,.024],[.03,.198,.165,.029],[.19,.209,.179,.037],[.32,.194,.204,.039],[.57,.157,.194,.022],[.81,.138,.162,.003],[.95,.094,.113,.005],[1,.035,.044,.014],[.997,0,0,.014]]
const cowl:Section[]=[[-.21,.311,.217,.022],[-.12,.31,.215,.016],[.09,.216,.193,.018],[.22,.243,.211,.024],[.30,.198,.197,.015],[.42,.217,.217,.01],[.55,.139,.152]]
const red=0xe02a21,scarlet=0xff4326,wine=0x9a1220,gold=0xffcf6e,ink=0x172b3b,sand=0xdf8e61
const N=12
const up = new Vector3(0,1,0), right=new Vector3(1,0,0)

// The seam, binding, boots, scarf and cloth share one draw. Topology and
// dyes are written once. The pose streams just positions and normals.
export class Traveler {
  private geo=new BufferGeometry()
  private color=new Float32Array(5300*3)
  private positions=new Float32Array(5300*3)
  private triangles:number[]=[]
  private vert=0
  private built=false
  private points=Array.from({length:104},()=>new Vector3())
  private cursor=0
  private u=new Vector3()
  private v=new Vector3()
  private w=new Vector3()
  private r=new Vector3()
  readonly mesh:Mesh<BufferGeometry,MeshBasicNodeMaterial>
  constructor(readonly world:World,palette:Pigments){
    const material=new MeshBasicNodeMaterial({side:DoubleSide})
    material.colorNode=shader<'vec3'>(`
      fn cloth(pos:vec3f,eye:vec3f,norm:vec3f,dye:vec3f,light:vec3f,climate:vec4f,uv:vec2f) -> vec3f {
        let n=normalize(norm);
        let v=normalize(eye-pos);
        let rim=pow(1.-clamp(abs(dot(n,v)),0.,1.),2.6);
        let lum=dot(n,light);
        let sky=n.y*.27+.73;
        let grain=fract(52.982*fract(dot(uv*vec2f(821.,1680.),vec2f(.06711056,.00583715))))-.5;
        let hue=mix(vec3f(.64,.42,.58),vec3f(1.,.945,.84),smoothstep(-.24,.35,lum));
        var c=dye*hue*(.83+sky*.31)+vec3f(.02,.047,.07)*(.8-.6*lum);
        c+=vec3f(1.,.68,.37)*(rim*.27*max(.16,lum+.49)+smoothstep(.76,1.,lum)*.084);
        c*=mix(vec3f(.68,.58,.75),vec3f(1.),climate.y);
        return pow(max(c+grain*.052,vec3f(0)),vec3f(2.2));
      }`,positionWorld,cameraPosition,normalWorld,attribute('dye','vec3'),palette.sun,palette.climate,screenUV)
    this.mesh=new Mesh(this.geo,material)
    this.mesh.frustumCulled=false
  }
  private point(x=0,y=0,z=0){return this.points[this.cursor++].set(x,y,z)}
  private put(x:number,y:number,z:number,rgb:number,shade=1){
    const i=3*this.vert++
    this.positions[i]=x;this.positions[i+1]=y;this.positions[i+2]=z
    if(!this.built){
      this.color[i]=(rgb>>16)*shade/255
      this.color[i+1]=(rgb>>8&255)*shade/255
      this.color[i+2]=(rgb&255)*shade/255
    }
  }
  private join(cols:number,reverse=false){
    if(this.built)return
    for(let i=this.vert-cols;i<this.vert-1;i++){
      const a=i-cols,b=a+1,c=i,d=i+1
      if(reverse)this.triangles.push(a,c,b,b,c,d)
      else this.triangles.push(a,b,c,b,d,c)
    }
  }
  private tailor(a:Vector3,b:Vector3,shape:Section[],rgb:number,second=rgb,kind=0){
    const axis=this.w.subVectors(b,a)
    const u=this.u.copy(Math.abs(axis.x)<.95*axis.length()?right:up)
    const v=this.v.crossVectors(u,axis).normalize()
    u.crossVectors(axis,v).normalize()
    const sides=kind===1?20:N
    for(let j=0;j<shape.length;j++){
      const [t,rx,rz,offset=0]=shape[j]
      this.r.copy(a).addScaledVector(axis,t)
      for(let i=0;i<=sides;i++){
        const angle=i/sides*TAU
        const sn=Math.sin(angle),cs=Math.cos(angle)
        const fold=1+.027*Math.sin(5*angle+j*.56)+.014*Math.sin(8*angle+j*1.14)
        const x=rx*sn*fold,z=rz*cs*fold+offset
        const isFace=kind===1&&cs<-.46&&t>.09&&t<.84
        const dip=kind===2?.042*Math.sin(2*angle+j*.6)+.02*cs:0
        const color=isFace?(t>.29&&t<.8?sand:ink):kind===3?(j<2?0x101923:j===6?0x885742:rgb):j%3===1?second:rgb
        this.put(this.r.x+u.x*x+v.x*z,this.r.y+u.y*x+v.y*z+dip,this.r.z+u.z*x+v.z*z,color,1+.065*Math.sin(3*angle+j))
      }
      if(j)this.join(sides+1)
    }
  }
  private brass(hand:Vector3){
    for(let j=0;j<=18;j++){
      const a=j/18*TAU
      for(let i=0;i<=6;i++){
        const b=i/6*TAU,r=.085+.014*Math.cos(b)
        this.put(hand.x+Math.cos(a)*r,hand.y+Math.sin(a)*r-.076,hand.z+.014*Math.sin(b),gold)
      }
      if(j)this.join(7)
    }
  }
  update(p:Pose,wind:V3,time:number){
    this.vert=0;this.cursor=0
    const vel=speed(p), sy=Math.sin(p.yaw), cy=Math.cos(p.yaw)
    const localWind = (wind.x-p.vx)*cy+(wind.z-p.vz)*sy
    const tailWind = (p.vx-wind.x)*sy-(p.vz-wind.z)*cy
    const rush=smooth(0,18,Math.max(0,tailWind))
    const fast=smooth(2,12,vel)
    const glide=smooth(.03,.46,p.airTime)*(.54+.46*p.spread)
    const open=clamp(p.spread*1.18)*smooth(.0,.25,p.airTime)
    const low=clamp(.65*fast+.25*Math.abs(p.turn)+.48*p.landing)
    const gait=p.gait,walk=smooth(.05,1.25,vel)*(1-fast)*(1-glide)
    const breathe=.012*Math.sin(3.2*time)+.032*walk*Math.sin(2*gait)
    const leaning=clamp(p.roll,-.84,.84)
    const tilt=low*.72+glide*(.81-p.pitch*.56)-p.pitch*.17
    const hip=this.point(.12*leaning,.945-.285*low+breathe+.37*glide,.065*low+.13*glide)
    const shoulder=this.point(hip.x+.37*leaning,hip.y+.54*Math.cos(tilt)-.09*Math.abs(leaning),hip.z-.54*Math.sin(tilt))
    const head=this.point(shoulder.x+.056*leaning,shoulder.y+.388-.12*glide,shoulder.z-.069-.19*glide)
    this.tailor(hip,shoulder,coat,0x243241,0x2a3241)
    this.tailor(shoulder,head,hood,red,wine,1)
    this.tailor(shoulder,head,cowl,0xba1821,scarlet,2)
    for(let side=-1;side<=1;side+=2){
      const step=Math.sin(gait)*side*walk
      const x=side*(.124+low*.225+.075*glide)
      const z=step*.36-side*.39*low+.095*low
      const floor=p.grounded?clamp(this.world.height(p.x+cy*x-sy*z,p.z+sy*x+cy*z)-p.y,-.46,.46):0
      const toe=this.point(mix(x,side*.098,glide),mix(floor+.024+.147*Math.max(0,-side*Math.cos(gait))*walk+.19*(1-glide)*smooth(0,.1,p.airTime),hip.y-.30+.06*side,glide),mix(z,hip.z+.79,glide))
      const ankle=this.point().copy(toe).addScaledVector(up,.144).addScaledVector(this.point(0,.04,-.11),glide)
      const root=this.point().copy(hip).addScaledVector(right,side*.116)
      const knee=this.point().lerpVectors(root,ankle,.5)
      const bend=Math.sqrt(Math.max(.003,.438**2-.25*ankle.distanceToSquared(root)))
      knee.z-=bend*(1-glide);knee.x+=side*bend*.31;knee.y-=bend*.61*glide
      this.tailor(root,knee,trousers,0x203346,0x293d4d)
      this.tailor(knee,ankle,shin,0x273446,0x3e4543)
      this.tailor(toe,this.point().lerpVectors(ankle,knee,.43),boot,0x382836,0x222331,3)
      const arm=this.point(shoulder.x+side*.211,shoulder.y-.055-leaning*side*.17,shoulder.z+side*low*.067)
      const span=.11+.36*low+.26*glide
      const elbow=this.point(arm.x+side*span*.54,arm.y-.281+.21*glide,arm.z+.047+step*.18+.16*low)
      const wrist=this.point(arm.x+side*span,arm.y-.531+.455*glide-.069*leaning*side,arm.z+step*.38-.032+.24*glide)
      const tip=this.point().lerpVectors(elbow,wrist,1.46)
      this.tailor(arm,elbow,sleeve,0x353343,0x483538)
      this.tailor(elbow,wrist,wrap,0x60443c,0x936749)
      this.tailor(wrist,tip,hand,sand)
      if(side===1)this.brass(tip)
    }
    const blow=clamp(localWind*.074-leaning*.95,-1.2,1.2)
    // A pleated mantle sweeps into a single cambered airfoil. Wave travel
    // starts at the collar and reaches the free hem later. Gusts skew it.
    const cols=41,rows=28
    const beat=time*(4+Math.min(vel,30)*.19)
    for(let j=0;j<=rows;j++){
      const t=j/rows
      for(let i=0;i<cols;i++){
        const u=(i/(cols-1))*2-1, e=Math.abs(u),e2=e*e
        const scallop=.06*Math.sin(10*u+1)+.035*Math.sin(u*19)+.085*Math.abs(u)
        const breadth=mix(.232+.26*t+.20*t*rush,2.1-.63*t+.17*Math.sin(t*5.2),open)
        const span=u*breadth
        const ruffle=(.038+.037*t)*Math.sin(14*u+.51*Math.sin(4*t-beat)+2*t)
        const swell=Math.sin(t*8.6+u*1.9-beat)*(.065+.056*rush)*t
        const sweep=(.23+.6*rush+.21*glide)*(1-open)+.86*open
        const x=shoulder.x+span+blow*t*t*(.83-.64*open)+t*(.047+.056*rush)*Math.sin(6*t-beat*.75)
        const drop=1.28*(1-rush*.79)*(1-open)*(1-glide*.62)*t
        const camber=(.19*Math.sin(Math.PI*t)+.18*e2-.13*t-.032+.081*Math.sin(4*e-beat*.48)*e)*open
        const y=shoulder.y+.052-drop*(1+scallop)-e*.13*(1-open)-span*leaning*(.65-.36*t)+camber+swell+ruffle*sweep + .041*t*wind.y
        const z=shoulder.z+.148+t*(1.9*sweep+.11)*(1-scallop-.34*e2*open)+.61*e2*open+.065*(1-e)+ruffle*(1-sweep)+.08*Math.sin(4*u-beat)*t
        let dye=i===1||i===cols-2||j===rows-1?0xff9551:j===rows||i===0||i===cols-1?0x70182b:Math.abs(u)<.23?0xd2181c:red
        if(j===4+Math.round(9*(1-e))&&i%3!==0)dye=0xff6040
        this.put(x,y,z,dye,.94+.061*Math.cos(15*u+t)+.055*t)
      }
      if(j)this.join(cols,true)
    }
    for(let side=-1;side<=1;side+=2){
      for(let i=0;i<=33;i++){
        const t=i/33
        const q=beat*.76+t*-6.6+side*.91
        const swing=blow*(.94+.34*rush)+.28*Math.sin(q)
        const x=shoulder.x+side*(.073+.25*t)+t*swing
        const y=shoulder.y+.135+t*(-1.16*(1-rush)*(1-open)+.17*Math.sin(q+side*.7)+.056*wind.y)
        const z=shoulder.z+.233+t*(.74+1.65*rush+.32*side+.38*glide)
        const breadth=.064*(1-.5*t)*Math.cos(1.7*t+.4*Math.sin(q))
        this.put(x-breadth,y+.042*Math.sin(q),z,wine)
        this.put(x+breadth,y-.042*Math.sin(q),z+.033,side===1?scarlet:0xdf1a1d)
        if(i)this.join(2)
      }
    }
    if(!this.built){
      if(this.vert*3>this.positions.length)throw Error('Tailoring buffer overflow')
      this.geo.setAttribute('position',new BufferAttribute(this.positions.subarray(0,this.vert*3),3).setUsage(DynamicDrawUsage))
      this.geo.setAttribute('dye',new BufferAttribute(this.color.subarray(0,this.vert*3),3))
      this.geo.setIndex(this.triangles)
      this.triangles=[]
      this.built=true
    }
    this.geo.attributes.position.needsUpdate=true
    this.geo.computeVertexNormals()
    this.mesh.position.set(p.x,p.y,p.z)
    this.mesh.rotation.y=-p.yaw
  }
  dispose(){this.geo.dispose();this.mesh.material.dispose()}
}
