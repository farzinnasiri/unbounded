import { Vector3, type PerspectiveCamera } from 'three/webgpu'
import type { V3 } from '../core/math'
import type { Pose } from '../core/sim'
import type { World } from '../core/world'
import type { Attire } from '../core/config'
import type { Pigments } from './materials'
import { Rig } from './rig'
import { Ink } from './ink'
import { fingers, collar, portrait, wrap } from './costume'
import { Hood } from './hood'
import { Tailor } from './tailor'
import { Mantle } from './mantle'

// All three drawings share the same limb lengths, ground probes and lift.
// Physical depth orders the strokes. Only the positions change on orbit.
export class Traveler {
  private readonly brush: Ink
  private readonly tailor: Tailor
  readonly mesh: Ink['mesh']
  private readonly rig = new Rig()
  private readonly hood = new Hood()
  private readonly mantle = new Mantle()
  readonly tips = this.mantle.tips
  // Local to the heading. The wake follows a different boot position
  // in each drawing, without changing collision or recorded poses.
  readonly blade = new Vector3()
  readonly fingers = new Vector3()
  constructor(
    readonly world: World,
    readonly palette: Pigments,
  ) {
    this.brush = new Ink(palette)
    this.tailor = new Tailor(this.brush, this.rig)
    this.mesh = this.brush.mesh
  }
  update(p: Pose, wind: V3, normal: V3, time: number, cam: PerspectiveCamera, style: Attire = 'ibis') {
    const r = this.rig,
      b = this.brush
    this.mesh.quaternion.copy(cam.quaternion)
    this.mesh.position.set(p.x, p.y + 0.012, p.z)
    r.pose(this.world, p, wind, normal, time, cam, style)
    for (let i = 0; i < 2; i++) {
      const f = r.limbs[i].foot
      this.palette.soles[i].value.set(f.x, f.z, f.y)
    }
    if (p.planing > 0.01) {
      const shoe = r.limbs[1]
      this.blade
        .copy(shoe.ankle3)
        .addScaledVector(shoe.direction, style === 'sirocco' ? 0.133 : style === 'ibis' ? 0.21 : 0.189)
      const low = r.limbs[r.limbs[0].hand3.y < r.limbs[1].hand3.y ? 0 : 1]
      this.fingers
        .subVectors(low.hand3, low.elbow3)
        .setLength(style === 'sirocco' ? 0.106 : 0.085)
        .add(low.hand3)
    } else {
      this.blade.set(0, 0, 0)
      this.fingers.set(0, 4, 0)
    }
    const design = style === 'sirocco' ? 0 : style === 'ibis' ? 1 : 2
    b.begin(design)
    b.cutAndLoad.value.set(design, p.burst)
    this.palette.fabric.value.set(r.fold, r.phase * 0.42, p.wetness, p.reserve)
    b.eye.value.copy(r.eye)
    this.tailor.tunic(style)
    for (let k = 0; k < 2; k++) {
      this.tailor.leg(k, style)
      this.tailor.arm(k, style)
      fingers(b, r, k, style)
    }
    wrap(b, r, style)
    this.mantle.draw(b, r, p, style)
    portrait(b, r, style, this.hood)
    collar(b, r, style)
    this.mantle.ribbon(b, r, style, false)
    if (style === 'kite') this.mantle.ribbon(b, r, style, true)
    b.finish()
  }
  dispose() {
    this.brush.dispose()
  }
}
