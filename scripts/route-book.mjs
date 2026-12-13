// Build a small self-contained contact sheet from make qa-journey.
// No Dev server, GPU, install credentials or live game required to read it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chartTitle } from '../src/core/atlas.ts'
import { HZ, Simulation } from '../src/core/sim.ts'
import { World } from '../src/core/world.ts'
import { sightlines } from './sightlines.ts'

const dir = process.env.QA_OUT ?? 'artifacts/browser'
const files = (await readdir(dir)).filter((f) => /^(?:salt|wind|\d+)-route\.json$/.test(f))
assert(files.length, 'No completed rides. Run make qa-journey first with the same QA_OUT.')
const album = []
const views = {}
const round = (n) => Math.round(n * 10) / 10

for (const file of files) {
  const name = file.split('-')[0]
  const { route, summary, trace } = JSON.parse(await readFile(path.join(dir, file), 'utf8'))
  const first = trace[0]
  const w = new World(first.world)
  assert.equal(String(first.world.atlas ?? first.world.family), name)
  assert(first.tick === 0 && trace.length >= 2)
  const sim = new Simulation(w, w.launch(), first.pose.tune)
  const sight = sightlines(w, first.options)
  const samples = [],
    stops = [],
    cells = new Set()
  const record = () => {
    const { x, y, z, grounded, immersion } = sim.p
    cells.add(Math.floor(x / 170) + ',' + Math.floor(z / 170))
    // Four observations a second draw the line. The bigger dots are
    // actual captures. Never infer an image from the nearest frame.
    samples.push([round(x), round(z), round(y), immersion > 0.5 ? 2 : grounded ? 0 : 1])
    const f = trace[stops.length]
    if (f?.tick !== sim.tick) return
    assert.deepEqual(sim.p, f.pose, 'Stale capture for ' + name + ' at tick ' + sim.tick)
    const time = sim.tick / HZ
    const input = path.join(dir, name + '-' + String(time).padStart(4, '0') + '.png')
    const pic = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-threads',
      '1',
      '-filter_threads',
      '1',
      '-i',
      input,
      '-vf',
      "scale='min(iw,470)':-2",
      '-c:v',
      'libwebp',
      '-quality',
      '81',
      '-threads',
      '1',
      '-f',
      'webp',
      'pipe:1',
    ])
    stops.push({
      time,
      index: samples.length - 1,
      km: sim.distance / 1000,
      speed: round(f.speed),
      rise: round(f.wind.y),
      clearance: round(f.agl),
      material: f.surface.material,
      depth: round(w.sea - y),
      cells: cells.size,
      pic: pic.toString('base64'),
    })
  }
  record()
  for (const segment of route) {
    for (let i = 0; i < segment.ticks; i++) {
      sim.step(segment.input)
      sight.sample(sim)
      if (sim.tick % (HZ / 4) === 0) record()
    }
  }
  assert.equal(stops.length, trace.length)
  assert.deepEqual(sim.p, summary.finalPose)
  assert.equal(sim.distance, summary.distance)
  assert.equal(sim.recoveries, 0)
  album.push({ name, title: chartTitle(first.world), traveler: first.options.traveler, stops, samples })
  views[name] = sight.report
  const hidden = sight.report.joints.map((joint) => joint.blocked).join('/')
  console.log(
    name,
    stops.length,
    'images',
    cells.size,
    'cells at 4 Hz',
    hidden,
    'blocked head/chest/hip samples',
  )
}
const order = (name) => (name === 'wind' ? -2 : name === 'salt' ? -1 : Number(name))
album.sort((a, b) => order(a.name) - order(b.name))
const template = await readFile(new URL('./route-book.html', import.meta.url), 'utf8')
const data = JSON.stringify(album).replaceAll('<', '\\u003c')
const out = path.join(dir, 'Routes.html')
const slot = /\/\*captures\*\/\s*null/
assert.match(template, slot)
await writeFile(
  out,
  template.replace(slot, () => data),
)
await writeFile(path.join(dir, 'Sightlines.json'), JSON.stringify(views, null, 2) + '\n')
console.log(out)
