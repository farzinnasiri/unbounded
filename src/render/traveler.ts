import type { PerspectiveCamera } from 'three/webgpu'
import type { V3 } from '../core/math'
import type { Pose } from '../core/sim'
import type { World } from '../core/world'
import type { Attire } from '../core/config'
import type { Pigments } from './materials'
import { Rig } from './rig'
import { Ink } from './ink'
import { arm, collar, leg, portrait, tunic, wrap } from './costume'
import { Mantle } from './mantle'

// All three drawings share the same limb lengths, ground probes and lift.
// The view determines brush order. Body strokes and the sail use one mesh.
export class Traveler {
  private readonly brush: Ink
  readonly mesh: Ink['mesh']
  private readonly rig = new Rig()
  private readonly mantle = new Mantle()
  readonly tips = this.mantle.tips
  constructor(
    readonly world: World,
    readonly palette: Pigments,
  ) {
    this.brush = new Ink(palette)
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
    const near = +(r.side > 0.025),
      far = 1 - near
    const facing = r.view < -0.09,
      profile = Math.abs(r.side) > 0.51
    const sailFirst = r.backView < -0.09 || (profile && r.backView < 0.29)
    const design = style === 'sirocco' ? 0 : style === 'ibis' ? 1 : 2
    b.begin(design * 16 + near + +facing * 2 + +profile * 4 + +sailFirst * 8)
    b.style.value = design
    this.palette.fabric.value.set(r.fold, r.phase * 0.42)
    b.eye.value.copy(r.eye)
    if (sailFirst) {
      this.mantle.draw(b, r, p, style)
      if (style !== 'ibis') this.mantle.ribbon(b, r, style, false)
    }
    leg(b, r, far, style, false)
    leg(b, r, near, style, true)
    arm(b, r, far, style)
    tunic(b, r, style)
    if (!profile) arm(b, r, near, style)
    if (!sailFirst) wrap(b, r, style)
    if (!sailFirst) this.mantle.draw(b, r, p, style)
    if (sailFirst) wrap(b, r, style)
    if (profile) arm(b, r, near, style)
    if (!sailFirst && style !== 'ibis') this.mantle.ribbon(b, r, style, false)
    if (style === 'kite') this.mantle.ribbon(b, r, style, true)
    portrait(b, r, style)
    collar(b, r, style)
    if (style === 'ibis') this.mantle.ribbon(b, r, style, false)
    b.finish()
  }
  dispose() {
    this.brush.dispose()
  }
}
