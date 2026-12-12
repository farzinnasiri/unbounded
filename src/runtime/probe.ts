import { Vector3 } from 'three/webgpu'
import { DT, type Input } from '../core/sim'
import { v3, type V3 } from '../core/math'
import { signature, type Signature } from '../core/config'
import type { Viewpoint } from '../render/camera'
import type { Game } from './game'

export type Segment={ticks:number;input?:Partial<Input>}
export function attachProbe(game:Game){
  const state=()=>({
    tick:game.sim.tick,world:{...game.land.world.spec},pose:{...game.sim.p},input:{...game.controls.input},
    distance:game.sim.distance,wind:{...game.sim.wind},normal:{...game.sim.n},
    forces:JSON.parse(JSON.stringify(game.sim.forces)),suspended:game.suspended,
    view: {eye:game.land.camera.lens.position.toArray(),target:game.land.camera.target.toArray()},
  })
  const advance=(ticks:number,inputs?:Partial<Input>)=>{
    if(!Number.isInteger(ticks)||ticks<0||ticks>216000)throw Error('Invalid tick count')
    game.play(false)
    const s=game.sim
    const input={drive:0,steer:0,tune:game.controls.input.tune,brake:false,...inputs}
    game.controls.input.tune=input.tune
    for(let i=0;i<ticks;i++){
      s.step(input,game.options.sensitivity)
      if(i%2===1)game.land.camera.update(s.world,s.p,game.options,DT*2,game.land.camera.lens.aspect)
    }
    game.refresh()
    return state()
  }
  const api={
    state,advance,
    pause:()=>game.play(false),resume:()=>game.play(true),
    reset:()=>game.restart(),
    load:async(value:Signature)=>game.load(signature(value)),
    seed:async(seed:number)=>game.load(signature({...game.land.world.spec,seed})),
    replay:(steps:Segment[])=>{game.play(false);game.restart();for(const part of steps)advance(part.ticks,part.input);return state()},
    camera:(v:Viewpoint|null)=>{game.land.camera.reset();game.land.camera.manual=v;game.refresh()},
    project:(p:V3)=>{
      const q=new Vector3().copy(p).project(game.land.camera.lens)
      return {x:.5+q.x*.5,y:.5-q.y*.5,visible:Math.abs(q.x)<=1&&Math.abs(q.y)<=1&&q.z>=0&&q.z<=1}
    },
    inspect:(x:number,z:number,y=game.land.world.height(x,z)+1)=>{
      const w=game.land.world,n=w.normal(x,z,v3())
      return {bed:w.bed(x,z),height:w.height(x,z),normal:n,wind:w.windAt(x,y,z,v3()),friction:w.grip(x,z,n)}
    },
    metrics:()=>game.metrics.report(),startMetrics:()=>game.metrics.reset(),
    capture:()=>{
      game.refresh()
      const el=game.context.canvas
      if('toDataURL' in el)return el.toDataURL('image/png')
      return {tick:game.sim.tick,view:state().view}
    }
  }
  const g=globalThis as typeof globalThis & {__unbounded?:typeof api}
  g.__unbounded=api
  return ()=>{if(g.__unbounded===api)delete g.__unbounded}
}
