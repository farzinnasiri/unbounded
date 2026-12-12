import { PerspectiveCamera, RenderTarget, Scene, Vector3, WebGPURenderer, UnsignedByteType } from 'three/webgpu'
import { type Pose } from '../core/sim'
import type { V3 } from '../core/math'
import type { World } from '../core/world'
import type { DebugFlags, Options } from '../core/config'
import { Terrain } from './terrain'
import { Traveler } from './traveler'
import { Pigments } from './materials'
import { ChaseCamera } from './camera'

const axis=new Vector3(0,1,0)
const forward=new Vector3()

export class Landscape {
  readonly scene=new Scene()
  readonly camera=new ChaseCamera()
  readonly terrain:Terrain
  readonly pigments:Pigments
  readonly traveler:Traveler
  private readonly reflection=new RenderTarget(1,1,{type:UnsignedByteType,depthBuffer:true})
  private readonly virtual=new PerspectiveCamera()
  private mirrored=false
  constructor(readonly world:World) {
    const m=this.pigments=new Pigments(world,this.reflection.texture)
    this.terrain=new Terrain(world,m.terrain)
    this.traveler=new Traveler(world,m)
    this.scene.add(this.traveler.mesh,this.terrain.root,m.dome)
  }
  resize(width:number,height:number,quality:Options['quality']){
    const scale=quality==='ultra'?.53:quality==='balanced'?.39:.27
    this.reflection.setSize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)))
  }
  prepare(p:Pose,wind:V3,time:number,o:Options,flags:DebugFlags,aspect:number,dt:number){
    const m=this.pigments
    this.camera.update(this.world,p,o,dt,aspect)
    const cam=this.camera.lens
    const focus=this.camera.manual?cam.position:p
    this.terrain.update(focus.x,focus.z,o.distance)
    m.update(focus.x,focus.z,time,o.distance,flags)
    m.dome.scale.setScalar(cam.far*.89)
    m.dome.position.copy(cam.position)
    this.traveler.update(p,wind,time)
  }
  private mirror(enabled:boolean){
    const c=this.camera.lens
    const m=this.pigments
    if(enabled){
      const virtual=this.virtual
      virtual.copy(c)
      virtual.position.reflect(axis)
      c.getWorldDirection(forward)
      virtual.up.set(0,1,0).applyQuaternion(c.quaternion).reflect(axis).negate()
      virtual.lookAt(forward.reflect(axis).add(virtual.position))
      virtual.updateMatrixWorld()
    }
    this.terrain.setMaterial(enabled?m.reflected:m.terrain)
    m.dome.position.copy(enabled?this.virtual.position:c.position)
  }
  async warm(renderer:WebGPURenderer){
    if(this.world.spec.family==='salt'){
      this.mirror(true)
      renderer.setRenderTarget(this.reflection)
      try{await renderer.compileAsync(this.scene,this.virtual)}
      finally{renderer.setRenderTarget(null);this.mirror(false)}
    }
    await renderer.compileAsync(this.scene,this.camera.lens)
  }
  draw(renderer:WebGPURenderer,o:Options,frame:number,force=false){
    renderer.info.reset()
    if(this.world.spec.family==='salt' && (force||!this.mirrored||o.quality==='ultra'||frame%2===0)){
      this.mirror(true)
      renderer.setRenderTarget(this.reflection)
      try{renderer.render(this.scene,this.virtual);this.mirrored=true}
      finally{renderer.setRenderTarget(null);this.mirror(false)}
    }
    renderer.render(this.scene,this.camera.lens)
  }
  dispose(){
    this.scene.clear()
    this.terrain.dispose()
    this.traveler.dispose()
    this.pigments.dispose()
    this.reflection.dispose()
  }
}
