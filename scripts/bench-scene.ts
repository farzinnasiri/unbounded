import { synthesize } from '../src/core/atlas'
import { World } from '../src/core/world'
import { Simulation, neutral, DT } from '../src/core/sim'
import { defaults, preferences, debugFlags } from '../src/core/config'
import { Landscape } from '../src/render/scene'
declare function timer(): number
declare function print(...args: any[]): void
let start = timer()
const span = (msg: string) => {
  const a = timer()
  print(msg, (a - start).toFixed(2))
  start = a
}
// Run from the release Hermes benchmark, without rendering. These
// measurements include traversal, streaming and scene updates only.
for (const family of ['salt', 'wind', 19195, 3452207199, 3271682946, 2853008715] as const) {
  const w = new World(typeof family === 'number' ? synthesize(family) : defaults[family])
  const sim = new Simulation(w, w.launch(), w.sea > 1 ? 0.5 : w.wing > 0.5 ? 0.79 : 0.38)
  span(family + ' launch ms')
  const a = new Landscape(w)
  span('create ms')
  a.prepare(sim.p, sim, 0, preferences, debugFlags, 0.46, 0)
  span('prepare ms')
  const data: number[][] = [[], [], [], [], [], []]
  const input = neutral(sim.p.tune)
  let count = 0
  for (let k = 0; k < 1200; k++) {
    const t = k / 60
    input.drive = family === 'salt' ? 1 : t < (typeof family === 'number' ? 7 : 3) ? 1 : 0.06
    input.burst = typeof family === 'number' && t < 5
    input.steer = t < (typeof family === 'number' ? 7 : 2) ? 0 : 0.46 * Math.sin(t * 0.8 - 2)
    let t0 = timer()
    sim.step(input)
    sim.step(input)
    let t1 = timer()
    a.prepare(sim.p, sim, sim.tick * DT, preferences, debugFlags, 0.46, 1 / 60)
    let t2 = timer()
    a.scene.updateMatrixWorld()
    let t3 = timer()
    const samples = [t1 - t0, t2 - t1, t3 - t2, t3 - t0]
    for (let j = 0; j < 4; j++) data[j].push(samples[j])
    data[a.terrain.lastGenerated ? 4 : 5].push(t2 - t1)
    count += a.terrain.lastGenerated
  }
  span('20s CPU ms')
  print('moved', Math.round(sim.distance), 'm generated', count)
  data.forEach((v, i) => {
    v.sort((a, b) => a - b)
    print(
      ['simulation', 'prepare', 'matrices', 'frame', 'stream', 'ordinary'][i],
      v.length,
      ...[0.5, 0.95, 0.99, 1].map((p) => v[Math.floor((v.length - 1) * p)]?.toFixed(2)),
    )
  })
  a.dispose()
  start = timer()
}
