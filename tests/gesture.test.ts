import { expect, it } from 'vitest'
import { type Attire, defaults, preferences } from '../src/core/config'
import { Simulation, neutral, DT } from '../src/core/sim'
import { print, setFeet } from '../src/core/stance'
import { synthesize } from '../src/core/atlas'
import { World } from '../src/core/world'
import { Rig } from '../src/render/rig'
import { ChaseCamera } from '../src/render/camera'

const flat = { relief: 0, undercut: 0, wind: 0, convection: 0, basin: -0.8 }
const at = { x: 0, y: 0, z: 0, yaw: 0 }
function stage(world: World, y: number, along: number, descent = 0) {
  const sim = new Simulation(world, { ...at, y }, 0.84)
  sim.place({ ...at, y }, { x: 0, y: -descent, z: -along })
  const camera = new ChaseCamera()
  const rig = new Rig()
  function draw(style: Attire) {
    camera.update(world, sim.p, preferences, 1 / 60, 402 / 874)
    rig.pose(world, sim.p, sim.wind, sim.n, sim.tick * DT, camera.lens, style)
  }
  return { sim, camera, rig, draw }
}

it('reads takeoff, tuck, reach, compression and recovery in a running jump', () => {
  const { sim, rig, camera, draw } = stage(new World({ ...defaults.salt, ...flat, density: 0 }), 0, 14)
  const head = rig.head.clone()
  const height = () => {
    draw('sirocco')
    const h = rig.head
    return rig.worldPoint(head, sim.p, h.x, h.y, h.z).project(camera.lens).y / 2
  }
  const start = height()
  let move = 0,
    push = 0,
    tuck = 0,
    reach = 0,
    lowest = 5,
    lead = 0
  for (let i = 0; i < 240; i += 2) {
    for (let k = 0; k < 2; k++) sim.step({ ...neutral(), jump: true })
    move = Math.max(move, height() - start)
    push = Math.max(push, rig.action.push)
    if (i < 65) {
      tuck = Math.max(tuck, rig.action.tuck)
      lead = Math.max(lead, rig.limbs[1].ankle3.y - rig.limbs[0].ankle3.y)
    }
    if (i > 116) reach = Math.max(reach, rig.action.reach)
    if (sim.p.grounded) lowest = Math.min(lowest, rig.pelvis.y)
  }
  expect(push).toBeGreaterThan(0.9)
  expect(move).toBeGreaterThan(0.055)
  expect(move).toBeLessThan(0.21)
  expect(tuck).toBeGreaterThan(0.9)
  expect(lead).toBeGreaterThan(0.43)
  expect(reach).toBeGreaterThan(0.38)
  expect(lowest).toBeLessThan(0.82)
  expect(rig.pelvis.y - lowest).toBeGreaterThan(0.085)
})

it('changes the actual line of action in a dive without moving the pilot on orbit', () => {
  const { sim, rig, draw, camera } = stage(new World({ ...defaults.wind, ...flat }), 214, 17, 14)
  for (let i = 0; i < 440; i++) sim.step({ ...neutral(0.75), drive: 1 })
  const p = sim.p
  for (const style of ['ibis', 'sirocco', 'kite'] as const) {
    draw(style)
    expect(rig.action.dive).toBeGreaterThan(0.8)
    expect(rig.head.y).toBeLessThan(rig.pelvis.y - 0.09)
    const [a, b] = rig.limbs
    const rightLead = b.ankle3.y - a.ankle3.y
    if (style === 'ibis') {
      expect(a.ankle3.x).toBeGreaterThan(b.ankle3.x)
      expect(Math.abs(rightLead)).toBeLessThan(0.07)
    }
    if (style === 'sirocco') {
      expect(rightLead).toBeLessThan(-0.15)
      expect(a.hand3.z).toBeLessThan(rig.head.z - 0.1)
    }
    if (style === 'kite') expect(rightLead).toBeGreaterThan(0.34)
    const head = rig.head.clone(),
      hand = a.hand3.clone(),
      foot = b.ankle3.clone()
    const { x, y, z } = p
    for (let i = 0; i < 16; i++) {
      camera.manual = {
        eye: { x: x + 7 * Math.sin(i), y: y + 3 * Math.sin(i * 3), z: z + 7 * Math.cos(i) },
        target: { x, y: y + 1, z },
      }
      draw(style)
      expect(
        head.distanceTo(rig.head) + hand.distanceTo(a.hand3) + foot.distanceTo(b.ankle3),
      ).toBeLessThan(1e-8)
    }
    camera.manual = null
  }
})

it('keeps the feet and head apart during a fast, level approach, before the dive', () => {
  const w = new World(synthesize(3452207199)),
    s = new Simulation(w, w.launch(), 0.5)
  const c = new ChaseCamera(),
    r = new Rig()
  const input = { ...neutral(0.5), drive: 1, burst: true }
  const screen = r.brow.clone()
  let shortest = Infinity
  for (let i = 0; i < 400; i++) {
    s.step(input)
    s.step(input)
    const p = s.p
    c.update(w, p, preferences, 1 / 60, 402 / 874)
    if (i < 110) continue
    for (const style of ['sirocco', 'ibis', 'kite'] as const) {
      r.pose(w, p, s.wind, s.n, s.tick * DT, c.lens, style)
      const point = (q: typeof r.head) => r.worldPoint(screen, p, q.x, q.y, q.z).project(c.lens)
      const { x, y } = point(r.head)
      let span = 0
      for (const leg of r.limbs) {
        const ankle = point(leg.ankle3)
        span = Math.max(span, Math.hypot((ankle.x - x) * 201, (ankle.y - y) * 437))
      }
      shortest = Math.min(shortest, span)
    }
  }
  expect(shortest).toBeGreaterThan(50)
})
it('clears the trailing ankles before a steep chase dive hides the shoulders', () => {
  const w = new World(defaults.wind)
  const sim = new Simulation(w, w.launch(), 0.79)
  const c = new ChaseCamera(),
    r = new Rig()
  const input = { ...neutral(0.79), jump: true, drive: 1 }
  const screen = r.brow.clone()
  let shortest = 874,
    maxRate = 0
  let previous = 0
  for (let frame = 0; frame <= 345; ++frame) {
    if (frame) {
      sim.step(input)
      sim.step(input)
    }
    const p = sim.p
    c.update(w, p, preferences, 1 / 60, 402 / 874)
    const pitch = Math.asin(screen.subVectors(c.lens.position, c.target).normalize().y)
    if (frame > 0) maxRate = Math.max(maxRate, 60 * Math.abs(pitch - previous))
    previous = pitch
    if (frame < 79) continue
    for (const style of ['sirocco', 'kite', 'ibis'] as const) {
      r.pose(w, p, sim.wind, sim.n, sim.tick * DT, c.lens, style)
      const point = (q: typeof r.head) => r.worldPoint(screen, p, q.x, q.y, q.z).project(c.lens)
      const { x, y } = point(r.head)
      let span = 0
      for (const leg of r.limbs) {
        const ankle = point(leg.ankle3)
        span = Math.max(span, Math.hypot((ankle.x - x) * 201, (ankle.y - y) * 437))
      }
      shortest = Math.min(shortest, span)
    }
  }
  expect(shortest).toBeGreaterThan(63)
  expect(maxRate).toBeLessThan(1.7)
})

it('draws a swift pull and an extended glide underwater with a furled mantle', () => {
  const { sim, rig, draw } = stage(new World({ ...defaults.wind, ...flat, tide: 65 }), 27, 7)
  const forward = { ...neutral(0.5), drive: 1 }
  let longest = 0,
    recovery = 0,
    width = 0,
    strokes = 0,
    last = 0
  for (let i = 0; i < 450; i++) {
    sim.step(forward)
    draw('kite')
    const { action: a, limbs: l } = rig
    width = Math.max(width, rig.fold)
    longest = Math.max(longest, rig.chest.z - l[1].hand3.z)
    recovery = Math.max(recovery, l[1].hand3.z - rig.chest.z)
    if (last < 0.7 && a.pull >= 0.7) strokes++
    last = a.pull
  }
  expect(longest).toBeGreaterThan(0.5)
  expect(recovery).toBeGreaterThan(0.39)
  expect(width).toBeLessThan(0.45)
  expect(strokes).toBeGreaterThanOrEqual(2)
})

it('sculls at rest, rolls the shoulders through a crawl and leaves a surface wake', () => {
  const w = new World({ ...defaults.salt, ...flat, tide: 30, temperature: 12, drag: 0.8, density: 0 })
  const rest = stage(w, 28.5, 0)
  rest.draw('sirocco')
  expect(rest.rig.action.scull).toBe(1)
  expect(rest.rig.head.y - rest.rig.pelvis.y).toBeGreaterThan(0.61)
  const { sim, draw, rig } = stage(w, 28.92, 5)
  let right = 0,
    left = 0,
    strokes = 0
  for (let i = 0; i < 270; i++) {
    sim.step({ ...neutral(0.74), drive: 0.76 })
    if (sim.p.immersion < 0.62 || sim.p.immersion > 0.87) continue
    draw('sirocco')
    const [a, b] = rig.limbs
    const diff = b.hand3.z - a.hand3.z
    left = Math.max(left, diff)
    right = Math.max(right, -diff)
    expect(rig.action.crawl).toBeGreaterThan(0.8)
    expect(rig.pelvis.y + sim.p.y).toBeLessThan(w.sea + 0.04)
    expect(rig.head.z).toBeLessThan(rig.pelvis.z - 0.48)
    if (sim.trace.count && sim.trace.ago(0).wake > 0.35 && sim.p.planing < 0.1) strokes++
    draw('ibis')
    expect(rig.action.crawl).toBe(0)
    expect(Math.abs(a.hand3.z - b.hand3.z)).toBeLessThan(0.33)
    draw('kite')
    expect(rig.action.coil).toBeGreaterThan(0.8)
  }
  expect(strokes).toBeGreaterThan(125)
  expect(Math.min(left, right)).toBeGreaterThan(1)
  sim.place({ ...at, y: 17 }, { x: 0, y: 0, z: -6 })
  for (let i = 0; i < 6; i++) sim.step(neutral(0.5))
  expect(sim.trace.ago(0).wake).toBe(0)
})

it('keeps swimming on a seabed contact and leaves no running prints', () => {
  const world = new World({ ...defaults.salt, ...flat, tide: 22, temperature: 12 })
  const { sim, rig, draw } = stage(world, 0, 4)
  for (let i = 0; i < 180; i++) {
    sim.step({ ...neutral(0.1), drive: 1 })
    if (i < 64) continue
    draw('sirocco')
    expect(sim.p.grounded).toBe(true)
    expect(rig.action.swim).toBeGreaterThan(0.9)
    expect(rig.chest.z).toBeLessThan(rig.pelvis.z - 0.42)
    expect(rig.limbs[0].ankle3.z).toBeGreaterThan(rig.pelvis.z + 0.29)
    expect(sim.trace.marks.count).toBe(0)
  }
})

it('carries a knee out of the water and holds the dive in profile over a deep pool', () => {
  const w = new World({
    ...defaults.salt,
    ...flat,
    tide: 26,
    temperature: 13,
    gravity: 6.85,
    density: 1.3,
    lift: 0.6,
  })
  const { sim, rig, camera, draw } = stage(w, 24, 4, -10)
  let height = 0,
    above = false,
    reach = 0,
    knee = 0,
    frames = 0,
    minSpan = Infinity
  const projected = rig.brow.clone()
  for (let i = 0; i < 5 * 60; i++) {
    const input = { ...neutral(0.52), jump: i < 28, drive: i < 28 ? 0.76 : sim.p.vy < 1.6 ? 0.9 : 0 }
    sim.step(input)
    sim.step(input)
    draw('kite')
    const p = sim.p,
      h = p.y - w.sea
    if (h > 0) above = true
    else if (above) break
    if (h > height) height = h
    if (rig.action.emerge > 0.65) {
      knee = Math.max(knee, rig.limbs[1].ankle3.y - rig.limbs[0].ankle3.y)
      reach = Math.max(reach, rig.limbs[0].hand3.y - rig.head.y)
    }
    if (h > 1 && p.vy < 0 && rig.action.dive > 0.8) {
      frames++
      const px = 437 / Math.tan((camera.lens.fov * Math.PI) / 360)
      for (const style of ['sirocco', 'ibis', 'kite'] as const) {
        rig.pose(w, p, sim.wind, sim.n, sim.tick * DT, camera.lens, style)
        let span = 0
        for (const limb of rig.limbs) {
          const foot = limb.ankle3
          rig.project(projected, foot.x, foot.y, foot.z)
          span = Math.max(span, Math.hypot(projected.x - rig.brow.x, projected.y - rig.brow.y))
        }
        minSpan = Math.min(minSpan, (span * px) / rig.eye.z)
      }
    }
  }
  expect(height).toBeGreaterThan(5)
  expect(knee).toBeGreaterThan(0.31)
  expect(reach).toBeGreaterThan(0.23)
  expect(frames).toBeGreaterThan(15)
  expect(minSpan).toBeGreaterThan(70)
})

it('keeps each supporting boot on its print through the walk and sprint', () => {
  const w = new World({
    ...defaults.salt,
    ...flat,
    temperature: 28,
    precipitation: 0,
    salinity: 0,
    density: 0,
    friction: 0,
  })
  for (const pace of [3, 6, 10]) {
    const { sim } = stage(w, 0, pace)
    const feet = [print(), print()]
    const mark = [0, 0],
      phase = [-1, -1],
      strikes = [0, 0]
    let drift = 0,
      heel = 0
    for (let tick = 0; tick < 236; tick++) {
      // Hold speed fixed so each sample tests the same point in the gait blend.
      sim.p.vz = -pace
      sim.step({ ...neutral(), drive: 0.6 })
      if (tick < 48) continue
      const p = sim.p
      setFeet(w, p, sim.n, feet[0], feet[1])
      for (let i = 0; i < 2; ++i) {
        const foot = feet[i],
          stride = p.gait / (2 * Math.PI) + i * 0.5
        heel = Math.max(heel, foot.lift)
        const support = Math.round(stride)
        if (Math.abs(stride - support) > 0.12) continue
        expect(foot.lift).toBeLessThan(0.001)
        if (support !== phase[i]) {
          mark[i] = foot.z
          strikes[i]++
          phase[i] = support
        }
        drift = Math.max(drift, Math.abs(foot.z - mark[i]))
      }
    }
    expect(Math.min(...strikes)).toBeGreaterThanOrEqual(2)
    expect(drift).toBeLessThan(0.02)
    expect(heel).toBeGreaterThan(pace === 3 ? 0.22 : 0.56)
  }
})

it('compresses into a sprint and leads the loaded pullout with the wrists', () => {
  function take(spec: typeof defaults.salt, tune: number) {
    const world = new World(spec)
    const s = new Simulation(world, world.launch(), tune)
    const r = new Rig(),
      c = new ChaseCamera()
    return (ticks: number, input: Partial<ReturnType<typeof neutral>>) => {
      for (let t = 0; t < ticks; t++) s.step({ ...neutral(tune), ...input })
      c.update(world, s.p, preferences, 1 / 60, 402 / 874)
      r.pose(world, s.p, s.wind, s.n, s.tick * DT, c.lens, 'sirocco')
      return r
    }
  }
  const sprint = take(defaults.salt, 0.38)
  const standing = sprint(0, {}).head.y
  const low = sprint(167, { burst: true, drive: 1 })
  expect(low.action.race).toBeGreaterThan(0.85)
  expect(standing - low.head.y).toBeGreaterThan(0.42)
  expect(low.limbs[0].hand3.z - low.head.z).toBeGreaterThan(0.59)
  const soaring = take(defaults.wind, 0.79)(242, { jump: true, burst: true, tune: 0.74 })
  expect(soaring.action.climb).toBeGreaterThan(0.8)
  expect(soaring.action.sweepWing).toBeGreaterThan(0.65)
  const flight = take(defaults.wind, 0.79)
  flight(590, { drive: 1, tune: 0.78 })
  const flare = flight(120, { drive: -0.82, tune: 1 })
  expect(flare.action.cup).toBeGreaterThan(0.86)
  expect(flare.action.sweepWing).toBeLessThan(0.08)
  expect(flare.limbs[0].hand3.y).toBeGreaterThan(flare.head.y + 0.1)
})

it('holds the brim and the clasp in world space, then clears both on a jump', () => {
  const { sim, rig, draw } = stage(new World({ ...defaults.salt, ...flat }), 0, 0)
  const tip = rig.head.clone()
  for (let i = 0; i < 343; i++) sim.step(neutral())
  expect(sim.p.settled).toBe(1)
  const before = { ...sim.p }
  for (const style of ['sirocco', 'ibis', 'kite'] as const) {
    draw(style)
    expect(rig.hold).toBe(1)
    expect(rig.look).toBe(1)
    const arm = rig.limbs[+(style !== 'sirocco')]
    expect(arm.elbow3.distanceTo(arm.shoulder3)).toBeCloseTo(0.356, 5)
    expect(arm.elbow3.distanceTo(arm.hand3)).toBeCloseTo(0.356, 5)
    tip.subVectors(arm.hand3, arm.elbow3).setLength(0.081).add(arm.hand3)
    if (style === 'ibis') expect(tip.distanceTo(rig.brim.grip)).toBeLessThan(0.001)
    if (style === 'sirocco') expect(tip.distanceTo(rig.clasp)).toBeLessThan(0.03)
    if (style === 'kite') expect(arm.hand3.x - rig.chest.x).toBeGreaterThan(0.49)
  }
  expect(sim.p).toEqual(before)
  sim.step({ ...neutral(), jump: true })
  expect(sim.p.vy).toBeGreaterThan(4)
  for (let i = 0; i < 20; i++) sim.step(neutral())
  draw('ibis')
  expect(rig.hold).toBe(0)
  expect(rig.look).toBe(0)
})

it('steps through a standing or running jump, then transfers weight over the leading foot', () => {
  for (const speed of [0, 20]) {
    const { sim, rig, draw } = stage(new World({ ...defaults.salt, ...flat }), 0, speed)
    const input = { ...neutral(0.38), drive: 1, jump: true }
    sim.step(input)
    expect(sim.p.grounded).toBe(false)
    expect(sim.p.takeoff).toBeCloseTo(speed)
    for (let i = 0; i < 240 && !sim.p.grounded; i++) sim.step(input)
    draw('sirocco')
    expect(sim.p.grounded).toBe(true)
    const spread = () => rig.limbs[0].ankle3.z - rig.limbs[1].ankle3.z
    const contact = rig.pelvis.y
    expect(spread()).toBeGreaterThan(0.47)
    for (let i = 0; i < 9; i++) sim.step(input)
    draw('sirocco')
    expect(spread()).toBeGreaterThan(0.48)
    expect(rig.pelvis.y).toBeLessThan(contact - 0.1)
    for (let i = 0; i < 55; i++) sim.step(input)
    expect(sim.p.touchdown).toBeLessThan(0.04)
  }
})

it('brings a boot forward before a shallow landing without taking support from the air', () => {
  const w = new World({ ...defaults.salt, ...flat, tide: 26, temperature: 12, density: 0 })
  const { sim } = stage(w, w.sea + 1.6, 42, 4)
  let shift = 0
  while (sim.tick < 90) {
    const above = sim.p.y > w.sea
    sim.step(neutral(0.73))
    if (above) {
      expect(sim.p.planing).toBe(0)
      expect(sim.forces.plane.y).toBe(0)
      shift = Math.max(shift, sim.p.skimStance)
    }
  }
  expect(shift).toBeGreaterThan(0.46)
  expect(sim.p.planing).toBeGreaterThan(0.8)
})

it('keeps the elbow on the same side of each arm through a full swim cycle', () => {
  const w = new World({ ...defaults.salt, ...flat, tide: 36, temperature: 13 })
  const { sim, draw, rig } = stage(w, 13, 4)
  for (let tick = 0; tick < 160; tick++) sim.step({ ...neutral(0.5), drive: 1 })
  const before = rig.limbs.map((arm) => arm.elbow3.clone())
  for (const style of ['sirocco', 'ibis', 'kite'] as const) {
    let fastest = 0
    for (let tick = 0; tick < 355; tick++) {
      sim.step({ ...neutral(0.5), drive: 1 })
      draw(style)
      for (const [k, arm] of rig.limbs.entries()) {
        if (tick > 0) fastest = Math.max(fastest, arm.elbow3.distanceTo(before[k]))
        before[k].copy(arm.elbow3)
      }
    }
    expect(sim.p.immersion).toBeGreaterThan(0.9)
    expect(fastest).toBeLessThan(0.15)
  }
})
