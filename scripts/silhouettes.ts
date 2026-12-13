import { mkdirSync, writeFileSync } from 'node:fs'
import { encode } from 'fast-png'
import { PerspectiveCamera } from 'three/webgpu'
import { defaults, type Signature } from '../src/core/config'
import { neutral, Simulation, DT, type Input } from '../src/core/sim'
import { World } from '../src/core/world'
import { Landscape } from '../src/render/scene'

// Phone-size mask of the actual triangles, before pigment, fog and scenery.
// No browser or GPU needed. Left to right, an orbit in eighth turns.
// Each block shows Ibis, Sirocco, Kite with identical physics and lens.
const options = { relief: 0, undercut: 0, uplift: 0, wind: 0, convection: 0, basin: -0.8 }
const salt = { ...defaults.salt, ...options }
const wind = { ...defaults.wind, ...options }
const water = { ...wind, tide: 44 }
const styles = ['ibis', 'sirocco', 'kite'] as const
const width = 8 * 248
const height = 3 * 232
const out = process.env.QA_OUT || 'artifacts/silhouettes'
mkdirSync(out, { recursive: true })
const eye = new PerspectiveCamera(49, 1, 0.1, 300)
const elevation = Number(process.env.QA_TILT || 0.12)
const factor = 46

function sheet(
  name: string,
  spec: Signature,
  y: number,
  along: number,
  down: number,
  steps: [number, Partial<Input>][],
) {
  const w = new World(spec)
  const scene = new Landscape(w)
  const sim = new Simulation(w, { x: 0, z: 0, y, yaw: 0 }, 0.85)
  sim.place({ x: 0, z: 0, y, yaw: 0 }, { x: 0, y: -down, z: -along })
  for (const [n, input] of steps) for (let i = 0; i < n; i++) sim.step({ ...neutral(0.85), ...input })
  const p = sim.p
  const data = new Uint8Array(width * height).fill(251)
  for (const [row, style] of styles.entries()) {
    for (let col = 0; col < 8; col++) {
      const yaw = p.yaw + (Math.PI / 4) * col
      eye.position.set(p.x - 7 * Math.sin(yaw), p.y + 1 + elevation * 7, p.z + 7 * Math.cos(yaw))
      eye.lookAt(p.x, p.y + 1, p.z)
      eye.updateMatrixWorld()
      const t = scene.traveler
      t.update(p, sim.wind, sim.n, sim.tick * DT, eye, style)
      const g = t.mesh.geometry
      const ix = g.getIndex()!
      const a = g.getAttribute('position')
      const X = (i: number) => col * 248 + 124 + factor * a.getX(ix.getX(i))
      const Y = (i: number) => row * 232 + 159 - factor * a.getY(ix.getX(i))
      // Fill the union, with either winding. All coordinates in the ink
      // buffer are already projected onto the plane through the feet.
      for (let j = 0; j < g.drawRange.count; j += 3) {
        const ax = X(j),
          bx = X(j + 1),
          cx = X(j + 2),
          ay = Y(j),
          by = Y(j + 1),
          cy = Y(j + 2)
        const xmax = Math.max(ax, bx, cx),
          ymax = Math.max(ay, by, cy)
        for (let y = Math.ceil(Math.min(ay, by, cy)); y <= ymax; y++)
          for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= xmax; x++) {
            const ab = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
            const bc = (cx - bx) * (y - by) - (cy - by) * (x - bx)
            const ca = (ax - cx) * (y - cy) - (ay - cy) * (x - cx)
            if (Math.min(ab, bc, ca) >= 0 || Math.max(ab, bc, ca) <= 0) data[y * width + x] = 17
          }
      }
    }
  }
  writeFileSync(out + '/' + name + '.png', encode({ width, height, channels: 1, depth: 8, data }))
  scene.dispose()
}

sheet('rest', salt, 0, 0, 0, [[97, {}]])
sheet('carve', salt, 0, 24, 0, [[128, { steer: 1, drive: 1 }]])
sheet('jump', salt, 0, 14, 0, [[44, { jump: true }]])
sheet('sail', wind, 175, 16, 2, [[135, {}]])
sheet('dive', wind, 175, 18, 19, [[378, { drive: 1 }]])
sheet('bank', wind, 175, 28, 5, [[160, { drive: 0.14, steer: 0.93 }]])
sheet('swim', water, 17, 7, 0, [[184, { drive: 1, tune: 0.5 }]])
