import { fromByteArray } from 'base64-js'
import type { AudioContext as NativeAudio } from 'react-native-audio-api'
import { ContactCues, Resonance, type Cue } from '../core/feedback'
import { makeVoices } from '../core/voices'
import { HZ, neutral } from '../core/sim'
import { Soundscape } from './sound'
import type { Segment } from './probe'
import type { Game } from './game'
import { readReplay, type RecordedReport } from './replay'

// Development-only browser export. Re-run the ticks in a fresh simulation
// and schedule the same controls on a sample clock. A slow video encoder never
// stretches the pitch of the wind. No mutation of the interactive session.
export async function soundtrack(game: Game, segments: Segment[], report?: RecordedReport) {
  if (typeof OfflineAudioContext === 'undefined') throw Error('Use web for offline audio export')
  const frames = segments.reduce((n, x) => n + x.ticks, 0)
  if (
    frames < 1 ||
    frames > 60 * HZ ||
    !segments.every((s) => Number.isSafeInteger(s.ticks) && s.ticks > 0)
  )
    throw Error('Expected between one tick and sixty seconds')
  const sim = game.sim.fromStart(),
    cues = new ContactCues(),
    fields = new Resonance()
  if (report) {
    const run = readReplay(report, sim.p, 0)
    if (JSON.stringify(run.world) !== JSON.stringify(sim.world.spec))
      throw Error('Load the recording world before rendering sound')
    run.play(sim)
  }
  const origin = sim.tick
  const rate = 48000,
    count = Math.round((frames * rate) / HZ)
  const context = new OfflineAudioContext(2, count, rate)
  const graph = new Soundscape(context as unknown as NativeAudio, makeVoices())
  const events: { tick: number; cue: Cue; strength: number }[] = []
  graph.level(game.options.volume, 0)
  const play = (cue: Cue, strength: number, tick: number) => {
    events.push({ tick, cue, strength })
    graph.cue(cue, strength, tick, sim.p.tune, (tick - origin) / HZ)
  }
  let tune = sim.p.tune
  for (const s of segments) {
    tune = s.input?.tune ?? tune
    const input = { ...neutral(tune), ...s.input }
    for (let i = 0; i < s.ticks; i++) {
      sim.step(input, report ? 1 : game.options.sensitivity)
      cues.update(sim, play)
      if ((sim.tick - origin) % 4 === 0)
        graph.update(fields.sample(sim), sim.world.spec.seed, (sim.tick - origin) / HZ)
    }
  }
  graph.level(0, Math.max(0, frames / HZ - 0.065))
  const buffer = await context.startRendering()
  const pcm = new Int16Array(count * 2),
    energy: number[] = []
  let peak = 0
  for (let side = 0; side < 2; side++) {
    const source = buffer.getChannelData(side)
    for (let i = 0; i < count; i++) {
      const n = source[i],
        second = Math.floor(i / rate)
      energy[second] = (energy[second] ?? 0) + n * n
      peak = Math.max(peak, Math.abs(n))
      pcm[i * 2 + side] = Math.round(32767 * n)
    }
  }
  return {
    rate,
    peak,
    events,
    distance: sim.distance,
    rms: energy.map((n) => Math.sqrt(n / (2 * rate))),
    pcm: fromByteArray(new Uint8Array(pcm.buffer)),
  }
}
