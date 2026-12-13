import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { synthesize } from '../src/core/atlas'
import { type Attire, defaults, preferences } from '../src/core/config'
import { RideRecorder } from '../src/core/recording'
import { DT, HZ, Simulation } from '../src/core/sim'
import { World } from '../src/core/world'
import { ChaseCamera } from '../src/render/camera'
import { Rig } from '../src/render/rig'
import { makeMotionProbe } from './roam'

// Motion in the traveler's own frame removes translation down the slope
// and heading changes. A large value is a frame to inspect, not proof of
// an error. Brief hard impacts can legitimately move a wrist very quickly.
const joints = ['knee3', 'ankle3', 'elbow3', 'hand3'] as const
const travelers: Attire[] = ['ibis', 'sirocco', 'kite']
const seconds = Number(process.env.QA_SECONDS ?? 60)
const worlds: string[] = (process.env.QA_ONLY ?? 'salt,wind,5,6,40,47,1799,6534,7882,13298,19195').split(
  ',',
)
const output = process.env.QA_OUT ?? 'artifacts/motion'
if (!Number.isInteger(seconds) || seconds < 1 || seconds > 1200)
  throw Error('Use 1 to 1200 whole seconds')
mkdirSync(output, { recursive: true })

function audit(id: string) {
  const spec = id === 'salt' || id === 'wind' ? defaults[id] : synthesize(Number(id))
  const w = new World(spec)
  const s = new Simulation(w, w.launch(), 0.38)
  const riders = travelers.map((traveler) => ({ traveler, rig: new Rig(), previous: new Rig() }))
  const camera = new ChaseCamera()
  const drive = makeMotionProbe(spec)
  let worst = { metres: -1, traveler: travelers[0], tick: 0, joint: '', side: '' }
  let over15cm = 0,
    over30cm = 0
  const histogram = new Uint32Array(2001)
  for (let tick = 0; tick < seconds * HZ; tick++) {
    s.step(drive(s))
    camera.update(w, s.p, preferences, DT, 402 / 874)
    for (const pair of riders) {
      const { traveler, rig, previous } = pair
      rig.pose(w, s.p, s.wind, s.n, s.tick * DT, camera.lens, traveler)
      if (tick > 0)
        for (let k = 0; k < 2; k++) {
          const limb = rig.limbs[k],
            last = previous.limbs[k]
          for (const joint of joints) {
            const d = limb[joint].distanceTo(last[joint])
            if (!Number.isFinite(d)) throw Error(`${id} invalid ${joint} at tick ${s.tick}`)
            histogram[Math.min(2000, Math.round(d * 1000))]++
            if (d > 0.15) over15cm++
            if (d > 0.3) over30cm++
            if (d > worst.metres)
              worst = {
                metres: d,
                traveler,
                tick: s.tick,
                joint: joint.slice(0, -1),
                side: k ? 'right' : 'left',
              }
          }
        }
      pair.previous = rig
      pair.rig = previous
    }
  }
  if (s.recoveries) throw Error('Unexpected physics recovery in ' + id)
  const comparisons = (seconds * HZ - 1) * joints.length * 2 * travelers.length
  let count = 0
  const p99mm = histogram.findIndex((bin) => (count += bin) >= comparisons * 0.99)
  // Reproduce the worst sample with a short recording the ordinary browser
  // report reader can play. Include two seconds of run-in to settle the lens.
  const replay = new Simulation(w, w.launch(), 0.38),
    input = makeMotionProbe(spec)
  const recorder = new RideRecorder()
  const start = Math.max(0, worst.tick - 2 * HZ)
  while (replay.tick < worst.tick + HZ) {
    const next = input(replay)
    if (replay.tick >= start) recorder.write(replay, next, 1)
    replay.step(next)
  }
  const details = {
    world: spec,
    replay: recorder.export(),
    options: { traveler: worst.traveler },
    distanceM: replay.distance,
    pose: replay.p,
    worst,
  }
  writeFileSync(join(output, id + '.json'), JSON.stringify(details))
  return {
    id,
    comparisons,
    p99mm,
    over15cm,
    over30cm,
    peakMm: Math.round(worst.metres * 1000),
    at: worst.tick,
    traveler: worst.traveler,
    side: worst.side,
    joint: worst.joint,
  }
}
const summary = worlds.map((key) => {
  if (!/^(?:salt|wind|[0-9]+)$/.test(key)) throw Error('Use salt, wind or an unsigned world code')
  return audit(key)
})
console.table(summary)
writeFileSync(join(output, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(
  'Replay the largest change for an address with make replay REPORT=' + join(output, '<id>.json'),
)
