import { type Signature, signature } from './config'
import { PI, TAU, type V3, cell, clamp, dot, mix, random, set, smooth, unit, v3 } from './math'

// A seeded, continuous field. No permutation table and no chunk-local coordinate wrap.
function noise(x:number,z:number,seed:number){
  const i=Math.floor(x), j=Math.floor(z)
  const a=x-i,b=z-j
  const u=a*a*a*(a*(a*6-15)+10), v=b*b*b*(b*(b*6-15)+10)
  const lo = mix(cell(seed,i,j),cell(seed,i+1,j),u)
  const hi = mix(cell(seed,i,j+1),cell(seed,i+1,j+1),u)
  return mix(lo,hi,v)/2147483648-1
}
export type Launch = { x: number; y: number; z: number; yaw: number }
export interface Environment {
  readonly spec: Signature
  height(x:number,z:number):number
  normal(x:number,z:number,out:V3):V3
  grip(x:number,z:number,n:V3):number
  windAt(x:number,y:number,z:number,out:V3):V3
}

// Hardness is the fraction of resistant cap rock. Dissolution leaves a salt
// pan at the local datum. Gravity compresses loose relief more than hard stone.
export class World implements Environment {
  readonly spec: Signature
  readonly sun = v3()
  readonly air = v3()
  readonly daylight: number
  readonly wing: number
  readonly heightScale: number
  private readonly waves = new Float64Array(24)
  private readonly inv: number
  private readonly shear: number
  private readonly heating: number

  constructor(input: Signature) {
    const s = this.spec = signature(input)
    const rng = random(s.seed)
    const theta=s.bearing*PI/180
    set(this.air,Math.sin(theta),0,-Math.cos(theta))
    const t=(s.hour-6)*TAU/24
    unit(set(this.sun,Math.cos(t),Math.sin(t)*0.84,-0.52))
    this.daylight=smooth(-0.2,0.29,this.sun.y)
    this.heating=s.convection*(0.15+0.85*smooth(-0.12,0.65,this.sun.y))
    this.wing=smooth(0.25,1.65,s.density*s.lift)
    this.inv=1/s.wavelength
    this.heightScale=s.relief*Math.pow(9.81/s.gravity,0.29-0.18*s.hardness)*(1.12-0.36*s.erosion)
    this.shear=clamp(s.wind*s.density*0.012,0,0.38)
    for(let i=0;i<6;i++) {
      const dir = rng()*TAU
      const k = (2.1 + rng()*1.25) * 1.57**i
      this.waves.set([Math.cos(dir)*k,Math.sin(dir)*k,rng()*TAU,0.46*0.64**i],i*4)
    }
  }

  // Signed bed elevation also feeds salinity and wetness in the material.
  bed(x:number,z:number){
    const s=this.spec, w=this.waves
    let u=x*this.inv, v=z*this.inv
    const down = this.shear*(u*this.air.x+v*this.air.z)
    u-=down*this.air.x
    v-=down*this.air.z
    const a=u+s.warp*(0.19*noise(u*1.65,v*1.65,s.seed+2)+0.085*Math.sin(v*4.3+w[2]))
    const b=v+s.warp*(0.17*noise(v*1.88,-u*1.88,s.seed+3)+0.077*Math.sin(u*4.9+w[6]))
    let p=0
    for(let i=0;i<24;i+=4) p+=Math.sin(a*w[i]+b*w[i+1]+w[i+2])*w[i+3]
    const long=noise(u*.77,v*.77,s.seed+4)
    const fluting=noise(a*5.2,b*5.2,s.seed+5)
    const fine=noise(a*14.3,b*14.3,s.seed+6)
    // Interference creates broad pans, curling lips, and terraces of
    // resistant material. Warp the fracture band before depositing the cap.
    const rough=(1-s.erosion)*(0.137*fluting+0.047*fine)
    const raw=p+0.42*long-s.basin+rough
    if(raw<=0) return raw*this.heightScale*.45
    const bank=raw*raw/(0.44 + raw)
    const stratum=smooth(.19,.62,raw)
    const shelf=stratum*(.71+.16*long)+.18*bank+.055*smooth(.65,1.1,raw)
    const high=smooth(.46,.97,raw)*(1-s.erosion)
    const crest=high*(.21*fluting+.085*fine+.23*long)
    return this.heightScale*(mix(bank,shelf,s.hardness)+crest)
  }

  height(x:number,z:number){ return Math.max(0,this.bed(x,z)) }
  normal(x:number,z:number,out:V3){
    const d=.32
    return unit(set(out,this.height(x-d,z)-this.height(x+d,z),2*d,this.height(x,z-d)-this.height(x,z+d)))
  }
  grip(x:number,z:number,n:V3){
    const s=this.spec
    const crust=smooth(-.035,.13,this.bed(x,z)/(this.heightScale||1))
    return s.friction*(1+(1-s.hardness)*2.65*crust+.55*(1-n.y))
  }
  // Buoyant cores seeded by local heating. Each core tilts with the
  // prevailing wind. A wider annulus returns cooler air toward the valley.
  thermal(x:number,z:number,y:number){
    const s=this.spec
    const span=0.56*s.wavelength
    const lean = y*0.022*s.wind
    const u=(x-lean*this.air.x)/span, v=(z-lean*this.air.z)/span
    const i=Math.floor(u),j=Math.floor(v)
    let up=0
    for(let m=i-1;m<=i+1;m++)for(let n=j-1;n<=j+1;n++){
      const h=cell(s.seed+17,m,n)
      const dx=u-m-.18-((h&1023)/1024)*.64, dz=v-n-.18-((h>>>10&1023)/1024)*.64
      const q=dx*dx+dz*dz
      if(q>.65)continue
      const r=q*(10+((h>>>20)&63)*.21)
      up+=(.66+(h>>>26)/120)*(Math.exp(-r)-.255*Math.exp(-.32*r))*smooth(.65,.39,q)
    }
    return up*this.heating
  }
  windAt(x:number,y:number,z:number,out:V3){
    const a=this.air,s=this.spec
    if(s.wind===0 && this.heating===0)return set(out,0,0,0)
    const u=x*this.inv,v=z*this.inv
    const altitude=Math.max(0,y-this.height(x,z))
    const wave=Math.sin(6.7*u+3.1*v+.009*y+this.waves[2])
    const cross=Math.sin(9.2*v-4.1*u+.014*y+this.waves[6])
    const h=9+altitude*.16
    const dx=(this.height(x+h,z)-this.height(x-h,z))/(2*h)
    const dz=(this.height(x,z+h)-this.height(x,z-h))/(2*h)
    // Split horizontal wind at a ridge between deflection and orographic lift.
    const reach=1/(1+altitude/65)
    const flow=s.wind*(1+0.19*wave+0.12*cross)*(1-.17*reach)
    const curl=s.wind*(.32*cross-.11*wave)
    let wx=a.x*flow-a.z*curl, wz=a.z*flow+a.x*curl
    const climb=(dx*wx+dz*wz)/(1+dx*dx+dz*dz)
    wx-=.77*reach*dx*climb
    wz-=.77*reach*dz*climb
    const thermal=this.thermal(x,z,y)*(1-smooth(105,330,altitude))
    const vertical=thermal+1.65*climb*reach+.093*wave*s.wind
    return set(out,wx,vertical,wz)
  }

  // Select a view on the actual field. Nothing here changes the landscape.
  launch(): Launch {
    const rng=random(this.spec.seed^0xbadc0de)
    const n=v3(), wind=v3()
    let best=-Infinity, result={x:0,y:this.height(0,0),z:0,yaw:0}
    const air=this.wing>.5
    for(let i=0;i<380;i++){
      const x=Math.round((rng()-.5)*1400),z=Math.round((rng()-.5)*1400)
      const y=this.height(x,z)
      this.normal(x,z,n)
      if(i>2 && (n.y<.977 || (!air&&y>1)))continue
      this.windAt(x,y+3,z,wind)
      for(let j=0;j<10;j++){
        const yaw=(j+rng()*.4)*TAU/10
        const fx=Math.sin(yaw),fz=-Math.cos(yaw)
        const sample=(d:number,q=0)=>this.height(x+d*fx-q*fz,z+d*fz+q*fx)
        const left=sample(105,-63),right=sample(105,63),front=sample(125)
        let score=0
        if(air){
          score=0.45*y+1.3*(y-sample(55))+.35*(y-front)+.35*(left+right)-Math.abs(sample(8)-y)*3
          score+=4*wind.y-2*dot(wind,set(n,fx,0,fz))
        }else{
          score=Math.min(left+right,97)*.47+Math.min(sample(245),54)*.35-2*front-4*sample(54)-12*y
          score+=Math.min(16,sample(55,-24)+sample(55,24))-.8*sample(16)
        }
        if(score>best){best=score; result={x,y,z,yaw}}
      }
    }
    return result
  }
}
