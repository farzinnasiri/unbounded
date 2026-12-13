import {
  BufferGeometry,
  BufferAttribute,
  DynamicDrawUsage,
  LineSegments,
  LineBasicNodeMaterial,
} from 'three/webgpu'
import { type DebugFlags } from '../core/config'
import { clamp, v3 } from '../core/math'
import type { Pose, Simulation } from '../core/sim'
import { BASE } from './terrain'

const normal = v3(),
  air = v3()
const colors = {
  mesh: 0x072d61,
  crown: 0x00d7e8,
  ceiling: 0xffc159,
  normal: 0xff7c36,
  breeze: 0x15dfce,
  up: 0xffbf22,
  down: 0x1066f9,
  velocity: 0xff2054,
  aim: 0xffffff,
}

// One line draw, allocated only when requested. Only the diagnostic buffer
// uses through-surface lines, so a failed ground contact is still visible.
export class Inspector {
  private readonly points = new Float32Array(36000)
  private readonly rgb = new Float32Array(36000)
  private length = 0
  private readonly geometry = new BufferGeometry()
  private readonly material = new LineBasicNodeMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.87,
    depthTest: false,
    depthWrite: false,
  })
  readonly mesh = new LineSegments(this.geometry, this.material)
  constructor() {
    this.geometry.setAttribute('position', new BufferAttribute(this.points, 3).setUsage(DynamicDrawUsage))
    this.geometry.setAttribute('color', new BufferAttribute(this.rgb, 3).setUsage(DynamicDrawUsage))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 9
  }
  private point(x: number, y: number, z: number, rgb: number) {
    const i = this.length
    this.points[i] = x
    this.points[i + 1] = y
    this.points[i + 2] = z
    this.rgb[i] = (rgb >> 16) ** 2 / 65025
    this.rgb[i + 1] = ((rgb >> 8) & 255) ** 2 / 65025
    this.rgb[i + 2] = (rgb & 255) ** 2 / 65025
    this.length += 3
  }
  private line(x: number, y: number, z: number, xx: number, yy: number, zz: number, rgb: number) {
    this.point(x, y, z, rgb)
    this.point(xx, yy, zz, rgb)
  }
  private arrow(x: number, y: number, z: number, dx: number, dy: number, dz: number, color: number) {
    const length = Math.hypot(dx, dy, dz)
    if (length < 0.012) return
    const a = x + dx,
      b = y + dy,
      c = z + dz
    this.line(x, y, z, a, b, c, color)
    const edge = clamp(1.02 / length, 0.043, 0.23)
    const f = edge * 0.46
    const horizontal = Math.hypot(dx, dz)
    const tx = horizontal > 0.05 ? -dz / horizontal : 1,
      tz = horizontal > 0.05 ? dx / horizontal : 0
    for (let i = -1; i <= 1; i += 2)
      this.line(
        a,
        b,
        c,
        a - dx * edge + tx * length * f * i,
        b - dy * edge,
        c - dz * edge + tz * length * f * i,
        color,
      )
  }
  update(sim: Simulation, p: Pose, flags: DebugFlags) {
    this.length = 0
    const w = sim.world
    if (flags.collision || flags.normals) {
      const cx = Math.round(p.x / BASE),
        cz = Math.round(p.z / BASE)
      for (let i = -14; i <= 14; i++)
        for (let j = -14; j <= 14; j++) {
          const x = (cx + i) * BASE,
            z = (cz + j) * BASE
          const y = w.height(x, z) + 0.014
          if (flags.collision) {
            const a = w.height(x + BASE, z) + 0.014,
              b = w.height(x, z + BASE) + 0.014
            this.line(x, y, z, x + BASE, a, z, colors.mesh)
            this.line(x, y, z, x, b, z + BASE, colors.mesh)
            this.line(x + BASE, a, z, x, b, z + BASE, colors.mesh)
          }
          if (flags.normals && i % 3 === 0 && j % 3 === 0) {
            w.normal(x, z, normal)
            this.arrow(x, y, z, normal.x, normal.y, normal.z, colors.normal)
          }
          // Keep the bed visible below the crossing. Every second grid
          // point also shows both sides of any solid suspended above it.
          if (i & 1 || j & 1) continue
          const c = w.arches?.column(x, z, p.y)
          if (!c || c.top < y) continue
          const { bottom, top } = c
          if (flags.normals && i % 6 === 0 && j % 6 === 0) {
            c.normal(top, normal)
            this.arrow(x, top, z, normal.x, normal.y, normal.z, colors.normal)
            if (bottom > y) {
              c.normal(bottom, normal)
              this.arrow(x, bottom, z, normal.x, normal.y, normal.z, colors.normal)
            }
          }
          if (flags.collision)
            for (let k = 0; k < 2; k++) {
              const xx = x + (k === 0 ? 2 * BASE : 0),
                zz = z + (k === 1 ? 2 * BASE : 0)
              const adjacent = w.arches?.column(xx, zz, p.y)
              if (!adjacent) continue
              this.line(x, top, z, xx, adjacent.top, zz, colors.crown)
              if (bottom > y) this.line(x, bottom, z, xx, adjacent.bottom, zz, colors.ceiling)
            }
        }
    }
    if (flags.wind) {
      const cx = Math.round(p.x / 9),
        cz = Math.round(p.z / 9)
      for (let i = -6; i <= 6; i++)
        for (let j = -6; j <= 6; j++)
          for (let k = 0; k < 2; k++) {
            const x = (cx + i) * 9,
              z = (cz + j) * 9
            const y = Math.max(w.height(x, z) + 1, p.y + 1) + k * 9
            if (w.arches?.contains(x, y, z)) continue
            w.windAt(x, y, z, air)
            this.arrow(
              x,
              y,
              z,
              0.49 * air.x,
              0.49 * air.y,
              0.49 * air.z,
              air.y > 1 ? colors.up : air.y < -1 ? colors.down : colors.breeze,
            )
          }
    }
    if (flags.motion) {
      this.arrow(p.x, p.y + 0.25, p.z, 0.32 * p.vx, 0.32 * p.vy, 0.32 * p.vz, colors.velocity)
      this.arrow(p.x, p.y + 0.34, p.z, 2.4 * Math.sin(p.yaw), 0, -2.4 * Math.cos(p.yaw), colors.aim)
      const { lift, drag } = sim.forces
      this.arrow(p.x, p.y + 1, p.z, lift.x * 0.24, lift.y * 0.24, lift.z * 0.24, colors.up)
      this.arrow(p.x, p.y + 1, p.z, drag.x * 0.42, drag.y * 0.42, drag.z * 0.42, colors.normal)
    }
    this.geometry.setDrawRange(0, this.length / 3)
    this.geometry.attributes.position.needsUpdate = true
    this.geometry.attributes.color.needsUpdate = true
  }
  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}
