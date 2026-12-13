import { describe, expect, it } from 'vitest'
import { type BufferAttribute, Quaternion, Vector3 } from 'three/webgpu'
import { Rig } from '../src/render/rig'
import { synthesize } from '../src/core/atlas'
import { Traveler } from '../src/render/traveler'
import { debugFlags, defaults, preferences } from '../src/core/config'
import { rideInput } from '../src/core/ride'
import { Simulation, DT, neutral } from '../src/core/sim'
import { World } from '../src/core/world'
import { Landscape } from '../src/render/scene'
import { ChaseCamera } from '../src/render/camera'
import { makeMotionProbe, makeRider } from '../scripts/roam'
import { v3 } from '../src/core/math'

describe('portrait view on steep approaches', () => {
  it('unfolds before fast impacts and slides free limbs across the rock without flipping a joint', () => {
    // These are contacts found by the scripted motion audit. Each
    // window used to turn a knee or elbow over in a single tick.
    // Start 38 ticks before each contact. A distant change to the launch
    // site or currents should not steer the rider out of these test cases.
    for (const { code, from, velocity, tune, steer, airTime, burst } of [
      {
        code: 7882,
        from: { x: 137.033, y: 29.093, z: -206.97, yaw: 0.326 },
        velocity: { x: 13.027, y: 6.342, z: -38.574 },
        tune: 0.758,
        steer: 0.188,
        airTime: 0.208,
        burst: true,
      },
      {
        code: 7882,
        from: { x: -168.89, y: 25.141, z: -265.414, yaw: 2.437 },
        velocity: { x: 3.133, y: -0.708, z: 1.461 },
        tune: 0.62,
        steer: 0.122,
        airTime: 5.617,
        burst: false,
      },
      {
        code: 40,
        from: { x: 716.752, y: 2.441, z: -459.488, yaw: 0.574 },
        velocity: { x: 35.627, y: 4.161, z: -54.335 },
        tune: 0.148,
        steer: -0.507,
        airTime: 0.442,
        burst: true,
      },
      {
        code: 47,
        from: { x: -649.562, y: 4.393, z: 239.806, yaw: 0.109 },
        velocity: { x: 4.962, y: 31.44, z: -37.366 },
        tune: 0.596,
        steer: 0.191,
        airTime: 0.1,
        burst: false,
      },
    ] as const) {
      const world = new World(synthesize(code))
      const s = new Simulation(world, from, tune)
      s.place(from, velocity)
      s.p.airTime = airTime
      s.p.turn = steer
      const brake = s.p.immersion > 0.9
      const input = { ...neutral(tune), drive: 0.02, steer, jump: !brake, brake, burst }
      const tick = 38
      const camera = new ChaseCamera()
      let rig = new Rig(),
        prev = new Rig(),
        peak = 0,
        guard = 0
      while (s.tick < tick + 8) {
        s.step(input)
        if (s.tick < tick - 6) continue
        camera.update(world, s.p, preferences, DT, 0.46)
        rig.pose(world, s.p, s.wind, s.n, s.tick * DT, camera.lens, 'sirocco')
        guard = Math.max(guard, s.p.guard)
        for (let i = 0; i < 2; ++i) {
          const l = rig.limbs[i]
          expect(l.elbow3.distanceTo(l.hand3)).toBeCloseTo(0.356, 5)
          expect(l.elbow3.distanceTo(l.shoulder3)).toBeCloseTo(0.356, 5)
          expect(l.knee3.distanceTo(l.hip3)).toBeCloseTo(0.49, 5)
          expect(l.knee3.distanceTo(l.socket3)).toBeCloseTo(0.49, 5)
          if (s.tick > tick - 6)
            for (const joint of ['knee3', 'elbow3', 'hand3', 'ankle3'] as const)
              peak = Math.max(peak, l[joint].distanceTo(prev.limbs[i][joint]))
        }
        const tmp = prev
        prev = rig
        rig = tmp
      }
      expect(guard).toBeGreaterThan(0.67)
      expect(peak).toBeLessThan(0.24)
    }
  })
  it('decelerates the swimmer into a scull when an ice wall arrests a stroke', () => {
    const w = new World(synthesize(28062))
    const pos = { x: 40.783, y: 25.17, z: -319.755, yaw: 1 }
    const s = new Simulation(w, pos, 0.677)
    s.place(pos, { x: 4.474, y: -2.817, z: -4.429 })
    Object.assign(s.p, { pitch: -0.408, turn: 0.282, airTime: 26.767, guard: 0.205 })
    const camera = new ChaseCamera(),
      rig = new Rig(),
      before = new Vector3()
    let hit = false,
      peak = 0
    for (let i = 0; i < 70; ++i) {
      s.step({ ...neutral(0.701), steer: 0.276 })
      camera.update(w, s.p, preferences, DT, 0.46)
      before.copy(rig.chest)
      rig.pose(w, s.p, s.wind, s.n, s.tick * DT, camera.lens, 'sirocco')
      if (s.p.plant > 0 && !hit) {
        expect(rig.action.scull).toBeLessThan(0.12)
        hit = true
      }
      if (i > 20) peak = Math.max(peak, before.distanceTo(rig.chest))
    }
    expect(hit).toBe(true)
    expect(peak).toBeLessThan(0.084)
    expect(rig.action.scull).toBeGreaterThan(0.46)
  })

  it('turns the knee out of a bridge pier when a steep bank pins the other side', () => {
    const w = new World(synthesize(40))
    const sim = new Simulation(w, w.launch(), 0.38)
    const ride = makeRider(w.spec)
    const { p } = sim
    const contact = v3()
    for (let i = 0; i < 2400; ++i) {
      sim.step(ride(sim))
      if (w.arches!.gap(p.x, p.y, p.z, contact) < 0.018 && w.normal(p.x, p.z, contact, p.y).y < 0.57)
        break
    }
    const n = w.normal(p.x, p.z, v3(), p.y)
    const camera = new ChaseCamera()
    camera.update(w, p, preferences, -1, 402 / 874)
    const r = new Rig()
    const joint = new Vector3()
    const normal = v3()
    expect(w.arches!.gap(p.x, p.y, p.z, normal)).toBeLessThan(0.03)
    expect(n.y).toBeLessThan(0.57)
    for (const style of ['sirocco', 'ibis', 'kite'] as const) {
      r.pose(w, p, w.windAt(p.x, p.y + 0.9, p.z, sim.wind), n, sim.tick * DT, camera.lens, style)
      for (const l of r.limbs) {
        for (const point of [l.knee3, l.elbow3, l.shoulder3, l.hand3]) {
          r.worldPoint(joint, p, point.x, point.y, point.z)
          expect(w.arches!.gap(joint.x, joint.y, joint.z, normal)).toBeGreaterThan(0.05)
          expect(joint.y).toBeGreaterThan(w.height(joint.x, joint.z))
        }
        joint.copy(l.ankle3).y += 0.058
        expect(l.knee3.distanceTo(joint)).toBeCloseTo(0.49, 5)
      }
    }
  })
  it('folds the wing before a cliff touch and stays clear while pushing away', () => {
    // At 831.3 s of the 20-minute Wind Loom route this bank has a grade
    // of about 9:1. Altitude under the boots can increase by four metres
    // while the shoulder is still within half a metre of the same wall.
    const w = new World(defaults.wind)
    const start = { x: -2634.378, y: 69.704, z: 743.45, yaw: 1.1185 }
    const sim = new Simulation(w, start, 0.826)
    sim.place(start, v3(10.807, -5.97, -1.893))
    Object.assign(sim.p, { airborneBlend: 1, airTime: 12.75, spread: 0.836, pitch: -0.497, roll: -0.194 })
    const camera = new ChaseCamera()
    const rig = new Rig()
    const joint = new Vector3()
    let last = 0,
      fastest = 0,
      closest = Infinity,
      tight = 0,
      after = 0
    const input = { steer: -0.491, drive: 0.02, brake: false, tune: 0.701 }
    for (let i = 0; i < 80; i++) {
      sim.step(input)
      sim.step(input)
      const { p, n } = sim
      camera.update(w, p, preferences, 1 / 60, 402 / 874)
      for (const style of ['sirocco', 'ibis', 'kite'] as const) {
        rig.pose(w, p, sim.wind, n, sim.tick * DT, camera.lens, style)
        for (const q of [rig.head, rig.chest, rig.pelvis]) {
          rig.worldPoint(joint, p, q.x, q.y, q.z)
          const gap = (joint.y - w.height(joint.x, joint.z)) * n.y
          closest = Math.min(closest, gap)
        }
      }
      if (i) fastest = Math.max(fastest, Math.abs(last - rig.fold))
      last = rig.fold
      if (p.clearance * n.y < 0.28) {
        tight++
        expect(rig.fold).toBeLessThan(0.23)
        expect(sim.trace.ago(0).wing).toBeLessThan(0.05)
      }
      if (sim.impactTick > 0) after = Math.max(after, rig.fold)
    }
    expect(sim.impactSpeed).toBeGreaterThan(7)
    expect(closest).toBeGreaterThan(0.12)
    expect(tight).toBeGreaterThan(5)
    expect(fastest).toBeLessThan(0.17)
    expect(after).toBeGreaterThan(0.75)
  })
  it('makes room for the head when the opposite ice bank is within half a metre', () => {
    const w = new World(synthesize(40))
    // At 1106.17 s the normal below the left boot points into another
    // wall. Both shoulders should stay in the narrow gap between faces.
    const pos = { x: -33.59006, y: 15.2551, z: 606.63193, yaw: -1.80617 }
    const s = new Simulation(w, pos, 0.577)
    s.place(pos, v3(-3.17, -12.14, -1.68))
    Object.assign(s.p, {
      airTime: 4.84,
      airborneBlend: 1,
      roll: 0.108,
      landing: 0.547,
      turn: 0.279,
      pitch: -1.296,
    })
    const n = v3(-0.731, 0.369, -0.574)
    const c = new ChaseCamera(),
      rig = new Rig(),
      q = new Vector3()
    c.update(w, s.p, preferences, 1 / 60, 402 / 874)
    for (const style of ['sirocco', 'ibis', 'kite'] as const) {
      rig.pose(w, s.p, s.wind, n, 1106.18, c.lens, style)
      expect(rig.wall).toBeGreaterThan(0.9)
      for (const joint of [rig.head, rig.chest, rig.pelvis]) {
        rig.worldPoint(q, s.p, joint.x, joint.y, joint.z)
        expect(q.y - w.height(q.x, q.z)).toBeGreaterThan(0.5)
      }
    }
  })
  it('tucks the upper body clear of the arch pier even when the boots fit underneath', () => {
    const w = new World(defaults.salt)
    const sim = new Simulation(w, w.launch(), 0.38)
    const ride = makeRider(w.spec),
      camera = new ChaseCamera(),
      rig = new Rig()
    const q = new Vector3(),
      normal = v3()
    let close = 0
    // At 76.68 s this left the head inside the pier for over a second.
    while (sim.tick < 80 * 120) {
      sim.step(ride(sim))
      if (sim.tick % 2 !== 0 || sim.tick < 76 * 120) continue
      const { p } = sim
      camera.update(w, p, preferences, 1 / 60, 402 / 874)
      rig.pose(w, p, sim.wind, sim.n, sim.tick / 120, camera.lens, 'sirocco')
      if (w.arches!.gap(p.x, p.y + 1.63, p.z, normal) < 0.3) close++
      for (const joint of [rig.head, rig.chest, rig.pelvis]) {
        rig.worldPoint(q, p, joint.x, joint.y, joint.z)
        expect(w.arches!.contains(q.x, q.y, q.z)).toBe(false)
      }
    }
    expect(close).toBeGreaterThan(10)
  })
  // The salt lip at 58.6 s and the canyon wall at 52.5 s used to rotate
  // the view 44 and 29 degrees in a single frame. The first bank on 421
  // also let the rear foot cross the front foot in screen space.
  for (const [family, seed] of [
    ['salt', 421],
    ['salt', 1957],
    ['wind', 1],
  ] as const) {
    it('holds a clear, stable view across ' + family + ' ' + seed, () => {
      const field = new World({ ...defaults[family], seed })
      const sim = new Simulation(field, field.launch(), family === 'wind' ? 0.79 : 0.38)
      const scene = new Landscape(field)
      const { camera, traveler, pigments } = scene
      const { lens } = camera
      const last = new Quaternion()
      const origin = new Vector3()
      const foot = new Vector3()
      const projected = (side: number) => {
        const { x, y, z } = pigments.soles[side].value
        return foot.set(x, z, y).project(lens).x
      }
      let maxAngle = 0,
        tightest = Infinity,
        available = Infinity,
        bootSpan = Infinity
      for (let frame = 0; frame < 60 * 60; frame++) {
        const input = rideInput(family, Math.floor(frame / 30))
        sim.step(input)
        sim.step(input)
        const p = sim.p
        camera.update(field, p, preferences, 1 / 60, 402 / 874)
        if (frame) maxAngle = Math.max(maxAngle, last.angleTo(lens.quaternion))
        last.copy(lens.quaternion)
        const eye = lens.position
        tightest = Math.min(tightest, eye.y - field.height(eye.x, eye.z))
        if (frame % 3 !== 0) continue
        traveler.update(p, sim.wind, sim.n, sim.tick / 120, lens)
        if (p.grounded && p.airborneBlend < 0.02) {
          bootSpan = Math.min(bootSpan, projected(1) - projected(0))
        }
        // The illustration plane is parallel to the lens. Project just
        // its lateral extremes to bound the hem through every edge change.
        const g = traveler.mesh.geometry
        const positions = g.getAttribute('position'),
          indices = g.getIndex()!
        origin.copy(traveler.mesh.position).applyMatrix4(lens.matrixWorldInverse)
        const halfFrame = -origin.z / lens.projectionMatrix.elements[0]
        for (let i = 0; i < g.drawRange.count; i++) {
          available = Math.min(
            available,
            halfFrame - Math.abs(origin.x + positions.getX(indices.getX(i))),
          )
        }
      }
      scene.dispose()
      expect((maxAngle * 180) / Math.PI).toBeLessThan(3)
      expect(tightest).toBeGreaterThan(0.1)
      expect(available).toBeGreaterThan(0)
      expect(bootSpan).toBeGreaterThan(0)
    })
  }
})

it('emits salt on a vertical landing and leaves the ripple at the point of impact', () => {
  const w = new World({ ...defaults.salt, wind: 0, density: 0, convection: 0 })
  const start = w.launch()
  const sim = new Simulation(w, start)
  const scene = new Landscape(w)
  const draw = () => scene.prepare(sim.p, sim, sim.tick * DT, preferences, debugFlags, 402 / 874, 1 / 60)
  draw()
  const amount = () => scene.passage.flecks.mesh.geometry.instanceCount
  const rest = amount()
  expect(start.y).toBe(0)
  expect(scene.pigments.impact.value.w).toBe(0)
  sim.place({ ...start, y: 5 })
  const input = neutral()
  while (!sim.p.grounded && sim.tick < 240) sim.step(input)
  expect(sim.impactSpeed).toBeGreaterThan(9)
  for (let i = 0; i < 10; i++) sim.step(input)
  draw()
  expect(sim.trace.ago(0).foot).toBe(0)
  expect(amount()).toBeGreaterThan(rest)
  const pulse = scene.pigments.impact.value
  expect(pulse.w).toBeGreaterThan(0.8)
  const radius = pulse.z
  const push = { ...input, drive: 1 }
  for (let i = 0; i < 35; i++) sim.step(push)
  draw()
  expect(pulse.x).toBeCloseTo(start.x)
  expect(pulse.y).toBeCloseTo(start.z)
  expect(pulse.z).toBeGreaterThan(radius)
  expect(Math.hypot(pulse.x - sim.p.x, pulse.y - sim.p.z)).toBeGreaterThan(0.1)
  for (let i = 0; i < 70; i++) sim.step(push)
  draw()
  expect(pulse.w).toBe(0)
  sim.restart()
  expect(sim.impactSpeed).toBe(0)
  scene.dispose()
})

it('settles into a loaded turn on either edge without dipping the hem into the salt', () => {
  const w = new World({ ...defaults.salt, relief: 0, wind: 0, density: 0, basin: -0.8, hardness: 0 })
  const start = { x: 0, y: 0, z: 0, yaw: 0 }
  const sim = new Simulation(w, start, 1)
  sim.place(start, { x: 0, y: 0, z: -25 })
  const scene = new Landscape(w)
  const { traveler, camera } = scene
  const g = traveler.mesh.geometry
  const points = g.getAttribute('position'),
    cut = g.getAttribute('cut'),
    ix = g.getIndex()!
  const heights: number[] = []
  let hem = Infinity,
    last = 0,
    step = 0
  for (let frame = 0; frame < 300; frame++) {
    const steer = frame < 30 ? 0 : frame < 120 ? 1 : frame < 210 ? -1 : 0
    const input = { ...neutral(1), drive: 0.96, steer }
    sim.step(input)
    sim.step(input)
    const p = sim.p
    camera.update(w, p, preferences, 1 / 60, 402 / 874)
    traveler.update(p, sim.wind, sim.n, sim.tick / 120, camera.lens)
    let top = -Infinity
    for (let i = 0; i < g.drawRange.count; i++) {
      const index = ix.getX(i)
      const y = points.getY(index)
      top = Math.max(top, y)
      if (cut.getY(index) >= 0) {
        // Undo the view-plane projection, as the footing shader does,
        // before checking clearance against the horizontal brine.
        const x = points.getX(index),
          z = points.getZ(index)
        const v = traveler.mesh.position.clone().sub(camera.lens.position)
        const eye = v.applyQuaternion(camera.lens.quaternion.clone().invert()).negate()
        const actual = new Vector3(x, y, 0).lerp(eye, z / eye.z).applyQuaternion(camera.lens.quaternion)
        hem = Math.min(hem, actual.y + 0.012)
      }
    }
    heights.push(top)
    if (frame > 0) step = Math.max(step, Math.abs(top - last))
    last = top
    if (frame === 119 || frame === 209) {
      expect(p.carveLoad * steer).toBeGreaterThan(0.9)
      const soles = scene.pigments.soles
      const trailing = soles[steer === 1 ? 0 : 1].value
      expect(Math.hypot(trailing.x - p.x, trailing.y - p.z)).toBeGreaterThan(0.46)
    }
  }
  expect(heights[119]).toBeLessThan(heights[29] - 0.21)
  expect(heights[209]).toBeLessThan(heights[29] - 0.21)
  expect(heights[299]).toBeGreaterThan(heights[119] + 0.21)
  expect(step).toBeLessThan(0.075)
  expect(hem).toBeGreaterThan(0.01)
  expect(Math.abs(sim.p.carveLoad)).toBeLessThan(0.01)
  scene.dispose()
})

it('previews grip and opening at rest and sheds tuning dust even at zero ground speed', () => {
  for (const family of ['salt', 'wind'] as const) {
    const world = new World({
      ...defaults[family],
      relief: 0,
      wind: 0,
      density: family === 'salt' ? 0 : 2.7,
      convection: 0,
    })
    const start = { x: 0, y: 0, z: 0, yaw: 0 }
    const s = new Simulation(world, start, 0)
    const scene = new Landscape(world)
    const draw = () => {
      scene.prepare(s.p, s, s.tick * DT, preferences, debugFlags, 402 / 874, 1 / 60)
      const [a, b] = scene.pigments.soles
      if (family === 'salt') return a.value.distanceTo(b.value)
      const g = scene.traveler.mesh.geometry,
        cut = g.getAttribute('cut'),
        pos = g.getAttribute('position'),
        ix = g.getIndex()!
      let min = Infinity,
        max = -Infinity
      for (let j = 0; j < g.drawRange.count; j++) {
        const i = ix.getX(j)
        if (Math.abs(cut.getY(i) - 0.75) > 0.02) continue
        min = Math.min(min, pos.getX(i))
        max = Math.max(max, pos.getX(i))
      }
      return max - min
    }
    const before = draw()
    for (let i = 0; i < 8; i++) s.step(neutral(0))
    for (let i = 0; i < 8; i++) s.step(neutral(1))
    draw()
    const emitted = scene.passage.flecks.mesh.geometry.instanceCount
    for (let i = 0; i < 120; i++) s.step(neutral(1))
    const after = draw()
    expect(s.distance).toBe(0)
    expect(after - before).toBeGreaterThan(0.13)
    expect(emitted).toBeGreaterThan(scene.passage.flecks.mesh.geometry.instanceCount)
    scene.dispose()
  }
})

it('keeps the crest over the spine through a dive, hard flare and loaded turns', () => {
  const w = new World(defaults.wind),
    sim = new Simulation(w, w.launch(), 0.79)
  const scene = new Landscape(w),
    rig = new Rig()
  const { traveler, camera } = scene
  const local = new Vector3(),
    relative = new Vector3(),
    axis = new Vector3()
  let nearest = Infinity,
    samples = 0
  for (let i = 0; i < 1450; i += 12) {
    const input = {
      ...neutral(0.94),
      drive: i < 245 ? 0 : i < 528 ? 1 : i < 760 ? -0.78 : 0.19,
      jump: i < 191,
      steer: i < 528 ? 0 : Math.cos(i * 0.009) * 0.813,
      burst: i > 523 && i < 754,
    }
    for (let n = 0; n < 12; n++) sim.step(input)
    const p = sim.p,
      time = sim.tick * DT
    camera.update(w, p, preferences, 0.1, 0.46)
    for (const style of ['sirocco', 'ibis', 'kite'] as const) {
      rig.pose(w, p, sim.wind, sim.n, time, camera.lens, style)
      if (rig.fold < 0.89 || rig.glide < 0.8 || rig.action.dive > 0.03) continue
      traveler.update(p, sim.wind, sim.n, time, camera.lens, style)
      const g = traveler.mesh.geometry,
        pos = g.getAttribute('position'),
        uv = g.getAttribute('cut')
      axis.subVectors(rig.pelvis, rig.chest)
      // The centre seam, from just behind the collar to the bottom
      // of the printed crest. Invert the projection as in the shader.
      let count = 0
      for (let j = 0; j < g.drawRange.count && count < 12; j++) {
        const v = g.index!.getX(j)
        if (uv.getY(v) < 0.04 || uv.getY(v) > 0.64 || Math.abs(uv.getX(v)) > 0.01) continue
        if (uv.getY(v) < (count + 0.9) / 20) continue
        count++
        local.set(pos.getX(v), pos.getY(v), 0).lerp(rig.eye, pos.getZ(v) / rig.eye.z)
        relative
          .set(0, 0, 0)
          .addScaledVector(rig.right, local.x)
          .addScaledVector(rig.up, local.y)
          .addScaledVector(rig.back, local.z)
          .sub(rig.chest)
        const along = axis.dot(relative) / axis.lengthSq()
        const distance = relative.addScaledVector(axis, -Math.min(1, Math.max(0, along))).length()
        nearest = Math.min(nearest, distance)
        samples++
      }
      expect(count).toBe(12)
    }
  }
  expect(samples).toBeGreaterThan(1800)
  expect(nearest).toBeGreaterThan(0.155)
  scene.dispose()
})

it('changes only positions on orbit, repainting exactly once per costume change', () => {
  const w = new World(defaults.wind)
  const sim = new Simulation(w, w.launch(), 0.79)
  const scene = new Landscape(w)
  const { traveler, camera } = scene
  const g = traveler.mesh.geometry
  const p = sim.p
  const revision = (key: string) => (g.attributes[key] as BufferAttribute).version
  let reused = 0,
    repainted = 0
  for (let frame = 0; frame < 900; frame++) {
    const input = rideInput('wind', Math.floor(frame / 30))
    sim.step(input)
    sim.step(input)
    camera.update(w, p, preferences, 1 / 60, 402 / 874)
    const last = revision('cut')
    const style = frame < 300 ? 'ibis' : frame < 600 ? 'sirocco' : 'kite'
    const draw = (t: Traveler) => t.update(p, sim.wind, sim.n, sim.tick * DT, camera.lens, style)
    draw(traveler)
    const version = revision('cut')
    expect(g.index!.version).toBe(version)
    expect(revision('dye')).toBe(version)
    expect(revision('position')).toBe(frame + 1)
    if (last === version) reused++
    else repainted++
    if (last === version && frame % 43 !== 0) continue
    // A one-frame drawing cannot inherit colours or connectivity from a
    // previous pose. Compare the live prefix, ignoring the unused buffer.
    const reference = new Traveler(w, scene.pigments)
    draw(reference)
    const fresh = reference.mesh.geometry
    const count = fresh.drawRange.count
    expect(g.drawRange.count).toBe(count)
    let vertices = 0
    for (let i = 0; i < count; i++) vertices = Math.max(vertices, 1 + fresh.index!.getX(i))
    const same = (a: ArrayLike<number>, b: ArrayLike<number>, length: number) => {
      for (let i = 0; i < length; i++) if (a[i] !== b[i]) return false
      return true
    }
    expect(same(g.index!.array, fresh.index!.array, count)).toBe(true)
    for (const key of ['cut', 'dye']) {
      const a = g.attributes[key],
        b = fresh.attributes[key]
      expect(same(a.array, b.array, vertices * b.itemSize)).toBe(true)
    }
    reference.dispose()
  }
  expect(repainted).toBe(3)
  expect(reused).toBe(897)
  scene.dispose()
})

it('carries the elbow around the shoulder on release and keeps the chin up before touching a reef', () => {
  for (const [seed, traveler, frame] of [
    [19287, 'sirocco', 812],
    [53973, 'ibis', 1099],
    [50119, 'sirocco', 966],
  ] as const) {
    const world = new World(synthesize(seed)),
      s = new Simulation(world, world.launch(), 0.38)
    const input = makeMotionProbe(world.spec)
    const cam = new ChaseCamera(),
      rig = new Rig()
    const hand = new Vector3(),
      elbow = new Vector3()
    let peak = 0
    while (s.tick < frame + 4) {
      s.step(input(s))
      if (s.tick < frame - 4) continue
      cam.update(world, s.p, preferences, DT, 0.46)
      rig.pose(world, s.p, s.wind, s.n, s.tick * DT, cam.lens, traveler)
      const right = rig.limbs[1]
      if (s.tick > frame - 4)
        peak = Math.max(peak, right.hand3.distanceTo(hand), right.elbow3.distanceTo(elbow))
      elbow.copy(right.elbow3)
      hand.copy(right.hand3)
    }
    expect(peak, String(seed)).toBeLessThan(0.27)
  }
})
it('links the drawn wake to the working toe in a skim, independent of steering and costume', () => {
  const w = new World({
    ...defaults.salt,
    tide: 26,
    temperature: 13,
    wind: 0,
    relief: 24,
    undercut: 0,
    density: 0,
    convection: 0,
  })
  const launch = { x: 0, z: 0, y: w.sea + 0.17, yaw: 0 }
  const land = new Landscape(w)
  const rig = new Rig()
  for (const steer of [-1, 0, 0.35, 1]) {
    const s = new Simulation(w, launch, 0.55)
    s.place(launch, v3(0, -2, -30))
    for (let i = 0; i < 160; i++) s.step({ ...neutral(0.55), steer })
    expect(s.p.planing).toBeGreaterThan(0.97)
    for (const traveler of ['ibis', 'sirocco', 'kite'] as const) {
      land.prepare(s.p, s, s.tick * DT, { ...preferences, traveler }, debugFlags, 402 / 874, -1)
      const p = s.p
      rig.pose(w, p, s.wind, s.n, s.tick * DT, land.camera.lens, traveler)
      const leg = rig.limbs[1]
      const toe = leg.ankle3
        .clone()
        .addScaledVector(
          leg.direction,
          traveler === 'sirocco' ? 0.237 : traveler === 'ibis' ? 0.21 : 0.189,
        )
      expect(Math.abs(toe.y + p.y + 0.012 - w.sea)).toBeLessThan(0.028)
      const track = land.passage.tracks.mesh.geometry.getAttribute('position')
      const mark = new Vector3()
      rig.worldPoint(mark, p, toe.x, toe.y, toe.z)
      expect(Math.hypot(track.getX(2) - mark.x, track.getZ(2) - mark.z)).toBeLessThan(
        traveler === 'sirocco' ? 0.11 : 0.002,
      )
      if (traveler === 'sirocco' && Math.abs(steer) > 0.99) {
        expect(land.traveler.fingers.y + p.y - w.sea).toBeLessThan(0.02)
      }
      if (traveler === 'ibis') expect(rig.pelvis.y + p.y - w.sea).toBeGreaterThan(0.91)
      if (traveler === 'kite') expect(rig.limbs[0].ankle3.y + p.y - w.sea).toBeGreaterThan(0.51)
    }
  }
  land.dispose()
})

it('keeps joint lengths and ground contact consistent across turns, dives and costumes', () => {
  const rig = new Rig()
  for (const spec of [defaults.salt, defaults.wind, synthesize(5), synthesize(6), synthesize(40)]) {
    const world = new World(spec)
    const s = new Simulation(world, world.launch(), world.sea ? 0.5 : 0.79)
    const camera = new Landscape(world)
    let error = 0,
      planted = 0,
      stretch = 0
    for (let i = 0; i < 600; i++) {
      const input = rideInput(spec.family, Math.floor(i / 30))
      input.jump = i > 260 && i < 335
      s.step(input)
      s.step(input)
      camera.camera.update(world, s.p, preferences, 1 / 60, 402 / 874)
      for (const style of ['sirocco', 'ibis', 'kite'] as const) {
        rig.pose(world, s.p, s.wind, s.n, s.tick * DT, camera.camera.lens, style)
        error = Math.max(error, Math.abs(rig.head.distanceTo(rig.chest) - 0.184))
        for (const limb of rig.limbs) {
          const side = limb === rig.limbs[0] ? -1 : 1
          const hip = rig.pelvis
            .clone()
            .add(new Vector3(0.083, Math.sin(rig.lean) * 0.035, -0.019).multiplyScalar(side))
          const ankle = limb.ankle3.clone()
          ankle.y += 0.058
          error = Math.max(
            error,
            Math.abs(limb.knee3.distanceTo(hip) - 0.49),
            Math.abs(limb.knee3.distanceTo(ankle) - 0.49),
            Math.abs(limb.elbow3.distanceTo(limb.hand3) - 0.356),
            Math.abs(limb.elbow3.distanceTo(limb.shoulder3) - 0.356),
          )
          stretch = Math.max(stretch, limb.hand3.distanceTo(limb.shoulder3))
          if (s.p.grounded) {
            const target = limb === rig.limbs[0] ? s.trace.ago(0).a : s.trace.ago(0).b
            planted = Math.max(
              planted,
              Math.abs(s.p.x + ankle.x * rig.cy - ankle.z * rig.sy - target.x),
              Math.abs(s.p.y + ankle.y - 0.098 - target.y),
              Math.abs(s.p.z + ankle.x * rig.sy + ankle.z * rig.cy - target.z),
              Math.abs(limb.foot.y - target.y),
              Math.abs(limb.foot.x - target.x),
              Math.abs(limb.foot.z - target.z),
            )
          }
        }
      }
    }
    expect(error).toBeLessThan(1e-6)
    expect(stretch).toBeLessThan(0.708)
    expect(planted).toBeLessThan(1e-6)
    camera.dispose()
  }
})

it('sews the fastening into the same point on the moving sash at every angle', () => {
  const w = new World(defaults.salt)
  const sim = new Simulation(w, w.launch(), 0.38)
  const scene = new Landscape(w)
  const { traveler, camera } = scene
  const g = traveler.mesh.geometry,
    points = g.getAttribute('position'),
    cut = g.getAttribute('cut')
  const rig = new Rig()
  const pin = new Vector3()
  let sample = -1
  for (let tick = 0; tick < 650; tick++) {
    sim.step({ ...neutral(0.38), drive: tick > 360 ? 1 : 0, jump: tick === 451 })
    if (tick % 8 !== 0) continue
    const { p } = sim
    const a = (tick * Math.PI) / 96
    camera.manual = {
      eye: {
        x: p.x + 2.7 * Math.sin(a),
        z: p.z + 2.7 * Math.cos(a),
        y: p.y + 1.55 + 0.67 * Math.sin(a * 0.41),
      },
      target: { x: p.x, y: p.y + 1, z: p.z },
    }
    camera.update(w, p, preferences, -1, 402 / 874)
    rig.pose(w, p, sim.wind, sim.n, sim.tick * DT, camera.lens, 'sirocco')
    traveler.update(p, sim.wind, sim.n, sim.tick * DT, camera.lens, 'sirocco')
    if (sample === -1) {
      for (let i = 0; i < points.count; i++)
        if (cut.getX(i) === 4.25 && cut.getY(i) === 0.25) {
          sample = i
          break
        }
      expect(sample).toBeGreaterThan(0)
    }
    const s = rig.clasp
    rig.project(pin, s.x, s.y, s.z)
    expect(
      Math.hypot(pin.x - points.getX(sample), pin.y - points.getY(sample), pin.z - points.getZ(sample)),
    ).toBeLessThan(0.0001)
    expect(rig.claspFace.length()).toBeCloseTo(1)
  }
  scene.dispose()
})
