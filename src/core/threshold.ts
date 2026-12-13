import type { Arch, ArchField } from './arches'
import type { World } from './world'
import type { Input, Pose } from './sim'
import { hash, mix, type V3 } from './math'

// A passage is a disc cut through the throat of a real arch. The rim
// runs a little into the ground so skaters can cross as well as flyers.
// The same plane, centre and radius feed the ink and the swept test.
export type Threshold = V3 & {
  ax: number
  az: number
  radius: number
  code: number
}
export function threshold(world: World, arch: Arch, key: number): Threshold | undefined {
  // Leave plain windows between crossings. The parent cell is stable on
  // both sides of the arch, independent of visits or travel direction.
  if ((key & 255) >= 137) return
  const { ax, az, sections } = arch
  const mid = (sections.length / 3 - 1) / 2
  const x = arch.x - az * sections[3 * mid],
    z = arch.z + ax * sections[3 * mid]
  const floor = Math.max(world.height(x, z), world.sea)
  const roof = sections[3 * mid + 1] - sections[3 * mid + 2]
  let radius = Math.min(37, 0.53 * arch.span, 0.505 * (roof - floor))
  // On both sides of a tilted span stop the ring below the abutments.
  for (let k = 1; k < mid && k * arch.spacing < radius; ++k) {
    const left = 3 * (mid - k),
      right = 3 * (mid + k)
    const head =
      Math.min(sections[left + 1] - sections[left + 2], sections[right + 1] - sections[right + 2]) - floor
    if (head < 0.74 * radius + Math.sqrt(radius * radius - (k * arch.spacing) ** 2))
      radius = k * arch.spacing
  }
  if (radius < 6.4) return
  const address = hash(key + 0x6bb333d1)
  const code = address === world.spec.atlas ? (address + 1) >>> 0 : address
  return { x, y: floor + 0.74 * radius, z, ax, az, radius, code }
}

function local(field: ArchField, x: number, z: number) {
  return field.get(Math.floor(x / field.pitch), Math.floor(z / field.pitch)).threshold
}

// The rider still has to hold Surge while actually passing through the
// gold line. Coasting, braking, stopping inside, and threading the outer
// part of an opening never move anyone to another world.
export function threaded(field: ArchField, a: V3, b: V3, intent: Input) {
  if (!intent.burst || intent.brake) return
  const g = local(field, b.x, b.z)
  if (!g) return
  const d0 = (a.z - g.z) * g.ax - (a.x - g.x) * g.az
  const d1 = (b.z - g.z) * g.ax - (b.x - g.x) * g.az
  if (d0 === 0 || d0 * d1 > 0) return
  const t = d0 / (d0 - d1)
  const dx = (mix(a.x, b.x, t) - g.x) * g.ax + (mix(a.z, b.z, t) - g.z) * g.az
  const dy = mix(a.y, b.y, t) + 0.91 - g.y
  if (dx * dx + dy * dy < g.radius * g.radius) return g
}

// Contextual label for the shared Surge control. Look along the velocity
// vector; a rider behind a pier or departing the gate needn't see it.
export function approaching(field: ArchField, p: Pose) {
  const g = local(field, p.x, p.z)
  if (!g) return
  const x = g.x - p.x,
    y = g.y - p.y - 0.91,
    z = g.z - p.z
  const d = z * g.ax - x * g.az
  const normal = p.vz * g.ax - p.vx * g.az
  if (Math.abs(d) > 96 || Math.abs(y) > g.radius + 55) return
  const lateral = x * g.ax + z * g.az
  const eta = d * normal > 0 ? Math.min(1.32, d / normal) : 0
  if (!eta && (Math.abs(d) > 11 || Math.abs(normal) > 2)) return
  const aim = lateral - eta * (p.vx * g.ax + p.vz * g.az)
  const rise = y - eta * p.vy
  const reach = 1.17 * g.radius + 3.2 + 0.19 * Math.abs(d)
  if (aim * aim + rise * rise < reach * reach) return g
}
