import { add, angle, approach, clamp, dot, length, mix, scale, set, smooth, unit, v3, type V3 } from './math'
import type { Environment, Launch } from './world'

// Coordinates are metres, seconds, Y up. Yaw 0 looks along -Z. Positive steering turns right.
export const HZ=120
export const DT=1/HZ
export type Input={ steer:number; drive:number; tune:number; brake:boolean }
export const neutral=(tune=.4):Input=>({steer:0,drive:0,tune,brake:false})
export type Pose = {
  x:number;y:number;z:number;vx:number;vy:number;vz:number
  yaw:number;roll:number;pitch:number;spread:number; gait:number;landing:number;airTime:number
  grounded:boolean; tune:number; turn:number
}
function pose(spawn:Launch, tune:number):Pose {
  return {...spawn,vx:0,vy:0,vz:0,grounded:true,tune,turn:0,roll:0,pitch:0,spread:0,gait:0,landing:0,airTime:0}
}
export const speed=(p:Pose)=>Math.sqrt(p.vx*p.vx+p.vy*p.vy+p.vz*p.vz)
export function interpolate(a:Pose,b:Pose,t:number,out:Pose){
  for(const key of poseKeys)out[key]=mix(a[key],b[key],t)
  out.yaw=a.yaw+angle(b.yaw-a.yaw)*t
  out.grounded=b.grounded
  return out
}
const poseKeys=['x','y','z','vx','vy','vz','roll','pitch','spread','gait','landing','airTime','tune','turn'] as const
const finite=(p:Pose)=>poseKeys.every(k=>Number.isFinite(p[k]))&&Number.isFinite(p.yaw)&&speed(p)<350

// Rotate the air-relative velocity toward a banked lift normal. Exact rotation
// prevents the kinetic energy gain of explicit Euler applied to a normal force.
export function aerodynamics(world:Environment, p:Pose, wind:V3, v:V3, pitchInput:number, lift:V3, drag:V3){
  const s=world.spec
  const x=v.x-wind.x,y=v.y-wind.y,z=v.z-wind.z
  const air=Math.sqrt(x*x+y*y+z*z)
  const horizontal=Math.sqrt(x*x+z*z)
  set(lift,0,0,0);set(drag,0,0,0)
  if(air<1e-6||s.density===0)return
  const angleOfAttack=clamp(.83 - .67*pitchInput - .92*y/air,.11,1.35)
  const cl=s.lift*angleOfAttack
  // Effective half-area per unit mass for a 65 kg traveler. Body drag remains when tucked.
  const loading=s.density*.044*p.spread
  const accel=loading*cl*air*air
  if(horizontal>1e-6 && accel>0){
    const phi=DT*Math.min(3.2,accel/air)
    const cs=Math.cos(p.roll),sn=Math.sin(p.roll)
    const nx=(-x*y/air*cs-z*sn)/horizontal
    const ny=horizontal/air*cs
    const nz=(-z*y/air*cs+x*sn)/horizontal
    const sa=air*Math.sin(phi), ca=Math.cos(phi)-1
    set(lift,(ca*x+sa*nx)/DT,(ca*y+sa*ny)/DT,(ca*z+sa*nz)/DT)
    add(v,lift,DT)
  }
  const k=s.drag*(s.density*.00097+loading*(.027+.068*cl*cl))
  const f=-k*air/(1+DT*k*air)
  set(drag,(v.x-wind.x)*f,(v.y-wind.y)*f,(v.z-wind.z)*f)
  add(v,drag,DT)
}

export class Simulation {
  readonly p:Pose
  readonly previous:Pose
  readonly frame:Pose
  readonly wind=v3()
  readonly n=v3(0,1,0)
  readonly forces={ gravity:v3(), lift:v3(), drag:v3(), contact:v3(), drive:v3(), friction:v3(), carve:v3() }
  private readonly v=v3()
  private readonly d=v3()
  private readonly next=v3()
  private readonly anchor:Launch
  private readonly launch:Launch
  private readonly initialTune:number
  tick=0
  recoveries=0
  distance=0
  constructor(readonly world:Environment, start:Launch, tune=.42){
    this.launch={...start}
    this.anchor={...start}
    this.initialTune=tune
    this.p=pose(start,tune)
    this.previous={...this.p}
    this.frame={...this.p}
    this.sample()
  }
  private sample(){
    const {x,y,z}=this.p
    this.world.normal(x,z,this.n)
    this.world.windAt(x,y+.9,z,this.wind)
  }
  place(location:Launch,velocity=v3()){
    const y=this.world.height(location.x,location.z)
    const initial=pose(location,this.initialTune)
    initial.y=Math.max(location.y,y)
    initial.grounded=initial.y<=y+.0001 && velocity.y<=0
    initial.vx=velocity.x; initial.vy=velocity.y; initial.vz=velocity.z
    if(!finite(initial))throw new Error('Invalid pose')
    Object.assign(this.p,initial)
    Object.assign(this.previous,initial)
    this.sample()
  }
  recover(){
    this.place(this.anchor)
    this.recoveries++
  }
  restart(){
    this.place(this.launch)
    Object.assign(this.anchor,this.launch)
    this.tick=0
    this.distance=0
    this.recoveries=0
    for(const f of Object.values(this.forces))set(f,0,0,0)
  }

  step(input:Input, sensitivity=1){
    const p=this.p, f=this.forces, w=this.world, s=w.spec, n=this.n, v=this.v
    if(!finite(p))this.recover()
    Object.assign(this.previous,p)
    this.tick++
    const steering=clamp((input.steer||0)*sensitivity,-1,1)
    const drive=clamp(input.drive||0,-1,1)
    p.tune=approach(p.tune,clamp(Number.isFinite(input.tune)?input.tune:this.initialTune),12,DT)
    p.turn=approach(p.turn,steering,10,DT)
    p.landing*=Math.exp(-DT*7)
    set(v,p.vx,p.vy,p.vz)
    set(f.gravity,0,-s.gravity,0)
    set(f.contact,0,0,0); set(f.drive,0,0,0); set(f.carve,0,0,0); set(f.friction,0,0,0)
    this.sample()

    const sp=length(v)
    const airspeed=Math.hypot(v.x-this.wind.x,v.y-this.wind.y,v.z-this.wind.z)
    const tissue=smooth(.15,1.45,s.density*s.lift)
    const opening=p.grounded?smooth(1.7,7.8,sp)*smooth(2,7,airspeed):1
    const area=(.045+.955*p.tune)*tissue
    p.spread=approach(p.spread,input.brake?0:opening*area,p.grounded?7:4,DT)
    const edge=p.tune*(1-.82*tissue)
    const bank=(p.grounded?.68*smooth(.2,9,sp):1.12)*p.turn
    p.roll=approach(p.roll,bank,p.grounded?7.2:4.7,DT)
    const pitchInput=p.grounded?0:drive*smooth(.15,1.15,p.airTime)
    const braking=input.brake||drive<-.06
    if(p.grounded){
      // A hard edge redirects a glide. A skidding turn rotates the body
      // before the velocity catches up. Steering never sets the speed.
      const turnRate=mix(2.85,.54+1.01*edge,smooth(0,18,sp))
      p.yaw=angle(p.yaw+DT*p.turn*turnRate)
      const bearing=Math.atan2(v.x,-v.z)
      const delta=angle(p.yaw-bearing)
      if(sp>1e-5){
        const maxTurn=DT*(1.15+edge*2+2*smooth(10,0,sp))
        const carve=clamp(delta*(2.5+edge*12)*DT,-maxTurn,maxTurn)
        const dir=unit(set(this.d, Math.sin(bearing+carve),0,-Math.cos(bearing+carve)))
        dir.y=-(n.x*dir.x+n.z*dir.z)/n.y
        scale(unit(dir),sp)
        set(f.carve,(dir.x-v.x)/DT,(dir.y-v.y)/DT,(dir.z-v.z)/DT)
        set(v,dir.x,dir.y,dir.z)
      }
      const d=set(this.d,Math.sin(p.yaw),0,-Math.cos(p.yaw))
      d.y=-(d.x*n.x+d.z*n.z)/n.y
      unit(d)
      // Short gestures walk. Full pushes can sustain a run up a bank.
      const throttle= Math.max(0,drive)
      const target=2.2*throttle+24*throttle**2
      const power=input.brake?0:Math.min(11.8*throttle,Math.max(0,(target-dot(v,d))*3))
      add(f.drive,d,power)
      add(v,f.drive,DT)
    }else{
      // Velocity leads the camera and scout in flight, with a small wind
      // correction. Only aerodynamic forces can turn an unsupported body.
      const ax=v.x-this.wind.x*p.spread*.78, az=v.z-this.wind.z*p.spread*.78
      if(ax*ax+az*az>1)p.yaw=angle(p.yaw+angle(Math.atan2(ax,-az)-p.yaw)*(1-Math.exp(-DT*6)))
    }

    // Strang split for ballistic motion. Ground impulses are tangent
    // projections. Normal reaction vanishes on a convex lip or at takeoff.
    const beforeY=v.y
    if(!p.grounded)v.y-=s.gravity*DT*.5
    aerodynamics(w,p,this.wind,v,pitchInput,f.lift,f.drag)
    let support=false
    if(p.grounded){
      const aeroN=dot(v,n)/DT
      add(v,n,-dot(v,n))
      const here=w.height(p.x,p.z)
      const ahead=w.height(p.x+DT*v.x,p.z+DT*v.z)
      const curve=2*(ahead-here-v.y*DT)*n.y/(DT*DT)
      const reaction=s.gravity*n.y+curve-aeroN
      if(reaction>0){
        support=true
        const grip=w.grip(p.x,p.z,n)
        const brake=input.brake?1:Math.max(0,-drive)
        const drag=grip*reaction*(1+edge*1.35)+brake*(16+sp*.36)+Math.abs(p.turn)*edge*.026*sp
        const friction=Math.min(length(v)/DT,drag)
        if(friction>0){
          add(f.friction,v,-friction/length(v))
          add(v,f.friction,DT)
        }
        // Static contact can hold a resting foot on a modest incline;
        // it cannot dissipate momentum until the traveler has stopped.
        const still=length(v)<1e-5&&drive<=.01
        if(still && (braking||Math.sqrt(Math.max(0,1-n.y*n.y))<Math.max(.20,grip))){
          set(v,0,0,0)
          set(f.contact,0,s.gravity,0)
        }else this.slide(reaction)
      }else{
        add(v,n,aeroN*DT)
        v.y-=s.gravity*DT*.5
      }
    }
    if(!support){
      p.x+=v.x*DT;p.y+=v.y*DT;p.z+=v.z*DT
      v.y-=s.gravity*DT*.5
      const ground=w.height(p.x,p.z)
      if(p.y<=ground){
        const normal=w.normal(p.x,p.z,this.next)
        const inward=Math.min(0,dot(v,normal))
        add(f.contact,normal,-inward/DT)
        add(v,normal,-inward)
        // Do not turn a penetration correction into potential energy.
        const v2=dot(v,v)
        if(v2>0)scale(v,Math.sqrt(Math.max(0,1-2*s.gravity*(ground-p.y)/v2)))
        p.y=ground
        if(!p.grounded)p.landing=clamp(-inward*.095)
        support=true
      }
    }
    p.grounded=support
    p.airTime=support?0:p.airTime+DT
    p.vx=v.x;p.vy=v.y;p.vz=v.z
    if(!finite(p)){this.recover();return}
    const vertical=support?v.y:mix(beforeY,v.y,.5)
    p.pitch=approach(p.pitch,Math.atan2(vertical,Math.max(2,Math.hypot(v.x,v.z))),9,DT)
    const stride=length(v)*DT
    if(support)p.gait+=Math.min(.18,stride*3.35)
    this.distance+=stride
    if(support && n.y>.86 && this.tick%60===0){
      this.anchor.x=p.x;this.anchor.y=p.y;this.anchor.z=p.z;this.anchor.yaw=p.yaw
    }
  }

  private slide(reaction:number){
    const {p,world:w,v,n}=this
    const g=w.spec.gravity
    const v2=dot(v,v)
    // Midpoint tangent motion. Balance actual height change against kinetic
    // energy rather than integrating a guessed slope through a curved cell.
    const gx=g*n.y*n.x, gz=g*n.y*n.z
    const x=p.x+(v.x+gx*DT*.5)*DT,z=p.z+(v.z+gz*DT*.5)*DT
    const y=w.height(x,z)
    const remaining=v2+2*g*(p.y-y)
    if(remaining<=0){set(v,0,0,0);return}
    const newNormal=w.normal(x,z,this.next)
    v.x+=gx*DT;v.z+=gz*DT
    v.y=-(newNormal.x*v.x+newNormal.z*v.z)/newNormal.y
    scale(unit(v),Math.sqrt(remaining))
    add(this.forces.contact,n,reaction)
    p.x=x;p.y=y;p.z=z
  }
}

// No wall clock reads in the simulation. The caller records any lost time.
export class Clock {
  remainder=0
  dropped=0
  advance(seconds:number,step:()=>void){
    const elapsed=Math.max(0,seconds)
    this.dropped+=Math.max(0,elapsed-.1)
    this.remainder+=Math.min(elapsed,.1)
    let ticks=0
    while(this.remainder+1e-10>=DT){
      this.remainder-=DT
      step()
      ticks++
    }
    if(this.remainder<0)this.remainder=0
    return ticks
  }
  get alpha(){return this.remainder/DT}
}
