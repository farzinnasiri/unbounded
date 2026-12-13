import { synthesize } from './atlas'
import {
  travelers,
  type Attire,
  type Family,
  type Signature,
  type Options,
  preferences,
  defaults,
  signature,
} from './config'
import type { Simulation } from './sim'
import { clamp } from './math'

export type Spot = {
  x: number
  z: number
  yaw: number
  altitude: number
  reserve?: number
  tune: number
  vx: number
  vy: number
  vz: number
}
export type Page = { world: Signature; last?: Spot; mark?: Spot }
export type Journal = {
  current: Family | number
  visits: Page[]
  pages: Record<Family, Page>
  options: Options
  hud: 'hidden' | 'fps' | 'full'
}
// The two named starting worlds always have their own slots. Generated
// worlds have a small MRU. Prefer evicting an unmarked stopover.
export const VISITS = 12
export function pageFor(book: Journal, s: Signature) {
  return s.atlas === undefined ? book.pages[s.family] : book.visits.find((p) => p.world.atlas === s.atlas)
}
export function currentPage(book: Journal) {
  return typeof book.current === 'number'
    ? (book.visits.find((p) => p.world.atlas === book.current) ?? book.pages.salt)
    : book.pages[book.current]
}
// A web link can select a destination and a traveler. Treat them like
// taps on the sheet so a bookmark never overwrites an edited world.
export function arrival(book: Journal, key: string | null, traveler: string | null) {
  let page: Page = currentPage(book)
  if (key === 'salt' || key === 'wind') page = book.pages[key]
  else if (key && /^\d{1,10}$/.test(key) && Number(key) <= 0xffffffff) {
    const world = synthesize(Number(key))
    page = pageFor(book, world) ?? { world }
  }
  return {
    page,
    traveler:
      traveler && Object.hasOwn(travelers, traveler) ? (traveler as Attire) : book.options.traveler,
  }
}
export function remember(book: Journal, s: Signature, spot: Spot) {
  const page = pageFor(book, s) ?? { world: s }
  if (s.atlas !== undefined && book.visits[0] !== page) {
    const i = book.visits.indexOf(page)
    if (i !== -1) book.visits.splice(i, 1)
    book.visits.unshift(page)
    if (book.visits.length > VISITS) {
      let last = VISITS
      for (let j = VISITS; j > 0; j--)
        if (!book.visits[j].mark) {
          last = j
          break
        }
      book.visits.splice(last, 1)
    }
  }
  if (page.world.seed !== s.seed) page.mark = undefined
  page.world = s
  page.last = spot
  book.current = s.atlas ?? s.family
  return page
}
export const storageKey = 'unbounded:traverse:1'
export function currentSpot(sim: Simulation): Spot {
  const { p, world } = sim
  const { x, z, y, yaw, tune, vx, vy, vz } = p
  return {
    x,
    z,
    yaw,
    tune,
    reserve: p.reserve,
    altitude: Math.max(0, y - world.height(x, z)),
    vx,
    vy,
    vz,
  }
}

export function restoreSpot(sim: Simulation, s: Spot) {
  const y = sim.world.height(s.x, s.z) + s.altitude
  sim.place({ x: s.x, y, z: s.z, yaw: s.yaw }, { x: s.vx, y: s.vy, z: s.vz })
  sim.p.tune = sim.previous.tune = s.tune
  sim.p.reserve = sim.previous.reserve = s.reserve ?? 1
  // Resume a glide at the saved trim rather than furling the wing for
  // the first second, which would turn every restore into a dive.
  // A high mark can be on a stone roof. Altitude is relative to
  // the bed, whereas clearance is relative to this support surface.
  if (sim.p.clearance > 0.3) {
    sim.p.spread = sim.previous.spread =
      sim.p.immersion > 0.52
        ? 0.31 + 0.43 * s.tune
        : s.tune * clamp((sim.world.spec.density * sim.world.spec.lift - 0.18) / 1.28)
    sim.p.airTime = sim.previous.airTime = 0.5
    sim.p.airborneBlend = sim.previous.airborneBlend = 1
  } else if (!s.altitude) sim.p.grounded = sim.previous.grounded = true
}

function checkedSpot(s?: Spot) {
  if (!s) return
  const { x, z, yaw, tune, altitude, vx, vy, vz } = s
  if (
    ![x, z, yaw, tune, altitude, vx, vy, vz].every(Number.isFinite) ||
    tune < 0 ||
    tune > 1 ||
    altitude < 0 ||
    altitude > 1e5 ||
    Math.hypot(vx, vy, vz) > 300 ||
    Math.max(Math.abs(x), Math.abs(z)) > 1e8
  )
    return
  const reserve =
    typeof s.reserve === 'number' && Number.isFinite(s.reserve) ? clamp(s.reserve) : undefined
  return { x, z, yaw, tune, altitude, vx, vy, vz, reserve }
}
export function readJournal(json: string | null): Journal {
  const book: Journal = {
    current: 'salt',
    visits: [],
    hud: 'fps',
    pages: { salt: { world: defaults.salt }, wind: { world: defaults.wind } },
    options: { ...preferences },
  }
  if (!json) return book
  try {
    const j = JSON.parse(json) as Journal
    if (j.current === 'wind') book.current = 'wind'
    if (j.hud === 'hidden' || j.hud === 'full') book.hud = j.hud
    const o = j.options
    if (o) {
      const acceptable = {
        volume: [0, 1],
        sensitivity: [0.35, 2],
        fov: [45, 85],
        follow: [0.68, 1.6],
        bank: [0, 2],
        distance: [400, 2000],
        resolution: [0.45, 1.35],
      }
      for (const key of Object.keys(acceptable) as (keyof typeof acceptable)[]) {
        if (Number.isFinite(o[key]))
          book.options[key] = clamp(o[key], acceptable[key][0], acceptable[key][1])
      }
      if (o.traveler === 'sirocco' || o.traveler === 'kite') book.options.traveler = o.traveler
      if (o.quality === 'eco' || o.quality === 'balanced') book.options.quality = o.quality
      if (typeof o.adaptive === 'boolean') book.options.adaptive = o.adaptive
      if (typeof o.haptics === 'boolean') book.options.haptics = o.haptics
      if (typeof o.reducedMotion === 'boolean') book.options.reducedMotion = o.reducedMotion
    }
    for (const f of ['salt', 'wind'] as const) {
      const page = j.pages?.[f]
      if (page?.world?.family !== f || page.world.atlas !== undefined) continue
      try {
        book.pages[f] = {
          world: signature(page.world),
          last: checkedSpot(page.last),
          mark: checkedSpot(page.mark),
        }
      } catch {
        /* Ignore only the damaged world. */
      }
    }
    if (Array.isArray(j.visits)) {
      for (const item of j.visits.slice(0, VISITS)) {
        try {
          const world = signature(item?.world)
          if (world.atlas !== undefined && !pageFor(book, world))
            book.visits.push({ world, mark: checkedSpot(item.mark), last: checkedSpot(item.last) })
        } catch {
          /* Preserve the other destinations. */
        }
      }
      if (typeof j.current === 'number' && book.visits.some((page) => page.world.atlas === j.current))
        book.current = j.current
    }
  } catch {
    /* A stale or truncated save must never block launch. */
  }
  return book
}
