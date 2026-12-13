import type {
  AudioBuffer,
  AudioContext,
  AudioParam,
  GainNode,
  AnalyserNode,
} from 'react-native-audio-api'
import { sampleRate, type Waves } from '../core/voices'
import { clamp } from '../core/math'
import type { Cue, Resonance } from '../core/feedback'

type Voice = keyof Waves
const stroke: Record<Cue, Voice> = {
  move: 'tap',
  cross: 'lift',
  well: 'chime',
  tune: 'brass',
  detent: 'brass',
  jump: 'tap',
  burst: 'lift',
  brake: 'tap',
  land: 'land',
  splash: 'splash',
  breach: 'splash',
  step: 'step',
  chime: 'chime',
  crush: 'crush',
  sizzle: 'sizzle',
  open: 'catch',
  catch: 'catch',
  edge: 'grit',
  drop: 'catch',
  lift: 'lift',
}

// Keep interpolation on the device audio thread. Avoid writing a new
// automation point when controls are stationary or a voice is asleep.
class Dial {
  private last = Infinity
  constructor(
    readonly control: AudioParam,
    readonly tolerance = 0.0008,
  ) {}
  set(v: number, t: number, lag: number) {
    if (Math.abs(this.last - v) <= this.tolerance && !(v === 0 && this.last)) return
    this.last = v
    this.control.setTargetAtTime(v, t, lag)
  }
}

class Band {
  readonly amplitude: Dial
  readonly pitch: Dial
  readonly balance: Dial
  constructor(ctx: AudioContext, buffer: AudioBuffer, output: GainNode, offset: number, q: number) {
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      amp = ctx.createGain(),
      pan = ctx.createStereoPanner()
    src.buffer = buffer
    src.loop = true
    filter.type = 'bandpass'
    filter.Q.value = q
    amp.gain.value = 0
    src.connect(filter)
    filter.connect(amp)
    amp.connect(pan)
    pan.connect(output)
    this.amplitude = new Dial(amp.gain)
    this.pitch = new Dial(filter.frequency, 2.4)
    this.balance = new Dial(pan.pan, 0.018)
    src.start(0, offset)
  }
  play(t: number, hz: number, volume: number, pan: number, lag = 0.046) {
    this.amplitude.set(volume, t, lag)
    if (volume > 0.0002) {
      this.pitch.set(hz, t, 0.072)
      this.balance.set(clamp(pan, -0.88, 0.88), t, 0.085)
    }
  }
}

class Harmonic {
  readonly amplitude: Dial
  readonly pitch: Dial
  constructor(ctx: AudioContext, output: GainNode) {
    const string = ctx.createOscillator(),
      level = ctx.createGain()
    level.gain.value = 0
    string.type = 'sine'
    string.connect(level)
    level.connect(output)
    this.amplitude = new Dial(level.gain, 0.00025)
    this.pitch = new Dial(string.frequency, 0.08)
    string.start()
  }
  play(t: number, hz: number, level: number) {
    this.amplitude.set(level, t, 0.108)
    if (level > 0) this.pitch.set(hz, t, 0.12)
  }
}

// One graph shared between native output, Web Audio and the offline QA
// renderer. The noise table only supplies excitation, never a mixed loop.
export class Soundscape {
  readonly meter: AnalyserNode
  private readonly table = {} as Record<Voice, AudioBuffer>
  private readonly master: GainNode
  private readonly volume: Dial
  private readonly cutoff: Dial
  private readonly rumble: Band
  private readonly air: Band
  private readonly cut: Band
  private readonly silk: Band
  private readonly stream: Band
  private readonly reed: Harmonic
  private readonly fifth: Harmonic
  private readonly levels: GainNode[]
  private readonly wave = new Float32Array(512)
  private cursor = 0
  peak = 0
  constructor(
    readonly ctx: AudioContext,
    waves: Waves,
  ) {
    for (const name of Object.keys(waves) as Voice[]) {
      const data = waves[name]
      const b = ctx.createBuffer(1, data.length, sampleRate)
      b.getChannelData(0).set(data)
      this.table[name] = b
    }
    const bus = (this.master = ctx.createGain())
    bus.gain.value = 0
    this.volume = new Dial(bus.gain)
    // Soft saturation bounds overlapping landings, gusts and the brass rim.
    const soft = ctx.createWaveShaper()
    const curve = new Float32Array(1025)
    for (let i = 0; i < curve.length; i++) curve[i] = 0.78 * Math.tanh((i / 512 - 1) * 1.32)
    soft.curve = curve
    this.meter = ctx.createAnalyser()
    this.meter.fftSize = 512
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 17950
    filter.Q.value = -0.8
    this.cutoff = new Dial(filter.frequency, 12)
    bus.connect(filter)
    filter.connect(soft)
    soft.connect(this.meter)
    this.meter.connect(ctx.destination)
    this.levels = Array.from({ length: 8 }, () => {
      const gain = ctx.createGain()
      gain.connect(this.master)
      return gain
    })
    const air = this.table.noise
    this.rumble = new Band(ctx, air, bus, 0.031, 0.78)
    this.air = new Band(ctx, air, bus, 0.581, 1.3)
    this.cut = new Band(ctx, air, bus, 1.07, 0.62)
    this.silk = new Band(ctx, air, bus, 1.79, 3.8)
    this.stream = new Band(ctx, air, bus, 2.43, 0.88)
    this.reed = new Harmonic(ctx, bus)
    this.fifth = new Harmonic(ctx, bus)
  }
  level(value: number, t = this.ctx.currentTime) {
    this.volume.set(clamp(value), t, value > 0 ? 0.025 : 0.009)
  }
  cue(kind: Cue, strength: number, tick: number, tune: number, t = this.ctx.currentTime) {
    const source = this.ctx.createBufferSource()
    const level = this.levels[this.cursor++ % this.levels.length]
    const voice = stroke[kind]
    source.buffer = this.table[voice]
    const variation = 1 + 0.09 * Math.sin(tick * 5.91)
    source.playbackRate.value =
      kind === 'well'
        ? 0.338
        : kind === 'cross'
          ? 0.86 + 0.21 * tune
          : kind === 'burst'
            ? 1.42
            : kind === 'breach'
              ? 1.67
              : voice === 'brass'
                ? 0.68 + 0.55 * tune
                : kind === 'drop'
                  ? 1.39
                  : kind === 'catch'
                    ? 0.74
                    : kind === 'brake'
                      ? 0.63
                      : variation
    level.gain.setValueAtTime(strength * (kind === 'detent' ? 0.42 : 0.84), t)
    source.connect(level)
    source.start(t)
    // An octave sweeps up through a fifth as the horizon opens. Use
    // the same brass and wind resonators, with gravity setting pitch.
    if (kind === 'cross') {
      const rate = source.playbackRate.value
      source.playbackRate.setValueAtTime(rate * 0.51, t)
      source.playbackRate.exponentialRampToValueAtTime(rate, t + 0.52)
      const bell = this.ctx.createBufferSource()
      const overtone = this.levels[this.cursor++ % this.levels.length]
      bell.buffer = this.table.brass
      bell.playbackRate.value = rate * 0.746
      overtone.gain.setValueAtTime(strength * 0.43, t + 0.25)
      bell.connect(overtone)
      bell.start(t + 0.25)
    }
  }
  update(f: Resonance, seed: number, t = this.ctx.currentTime) {
    const slow = 0.5 + 0.5 * Math.sin(0.31 * t + 0.3 * Math.sin(0.71 * t) + (seed % 31))
    const gust = 0.78 + 0.12 * Math.sin(t * 1.41) + 0.1 * slow
    const thread = 0.56 + 0.26 * Math.sin(f.flutter * 3.1) + 0.18 * Math.cos(f.flutter * 5.84)
    const chop = 0.76 + 0.12 * Math.sin(f.flutter * 4.9) + 0.12 * Math.sin(f.flutter * 1.3)
    const wind = f.air,
      edge = f.slip,
      loaded = f.pressure
    // A soft low wake becomes a broad stereo rush as velocity increases.
    // The slack at dive entry suppresses the loaded cloth harmonics. The
    // high band blooms just above terrain and the lower tone returns at pullout.
    // Closing the air pocket removes the hiss at the surface. Pressure
    // remains audible as a slower breath that follows the swimming stroke.
    const damping = clamp(2.31 + 0.83 * f.impedance, 2.36, 3.98)
    this.cutoff.set(17950 * Math.exp(-damping * f.water), t, 0.047)
    this.rumble.play(
      t,
      113 + 152 * wind + 68 * f.high + 36 * slow - 54 * f.melt * f.ground - 39 * f.water,
      (0.046 * f.atmosphere +
        0.085 * f.flow +
        0.44 * wind +
        0.19 * f.dive +
        0.14 * loaded +
        0.16 * f.melt * f.ground +
        0.185 * f.water +
        0.17 * f.stroke +
        0.077 * f.draft) *
        gust,
      -0.18 * f.turn,
      0.075,
    )
    this.air.play(
      t,
      522 + 1074 * wind + 638 * f.high + 93 * gust,
      (0.009 * f.atmosphere + 0.025 * f.flow + 0.143 * wind + 0.072 * f.high + 0.097 * f.dive) * gust,
      0.43 + 0.28 * f.turn,
    )
    this.stream.play(
      t,
      1770 + 2450 * wind + 522 * f.rush,
      (0.006 * f.atmosphere + 0.026 * wind + 0.076 * f.rush + 0.046 * f.dive) * chop,
      -0.47 + 0.31 * f.turn,
    )
    this.cut.play(
      t,
      (686 +
        1160 * f.brine +
        2520 * f.ice +
        993 * f.melt -
        242 * f.powder +
        (2233 - 1390 * f.powder) * edge) *
        (1 + 0.11 * chop),
      ((0.061 + 0.018 * f.brine + 0.105 * f.powder + 0.043 * f.melt) * f.ground + 0.171 * edge) * chop,
      -0.79 * f.turn,
      0.025,
    )
    this.silk.play(
      t,
      326 + 629 * loaded + 380 * wind + 121 * thread,
      f.cloth * (0.19 + 0.23 * loaded) * thread * (1 - 0.64 * f.dive),
      0.5 * f.turn,
      0.016,
    )
    // The string in the hem bends down near attractive masses, up
    // under repulsion. This cue survives the loss of air in a vacuum.
    const warp = Math.abs(f.gravityBend)
    const tonic =
      146.83 *
      f.ratio *
      (1 - 0.263 * f.gravityBend) *
      (1 + 0.5 * f.release + 0.13 * f.high) *
      (1 - 0.335 * f.water) *
      (1 + 0.012 * Math.sin(0.43 * t) + 0.06 * loaded + 0.037 * edge)
    const body =
      0.042 * warp +
      0.004 * slow * f.flow +
      0.019 * f.release +
      0.012 * edge +
      0.031 * loaded +
      0.018 * f.lift +
      0.022 * f.water +
      0.024 * f.stroke
    this.reed.play(t, tonic, body)
    this.fifth.play(
      t,
      tonic * 1.501,
      0.021 * warp + 0.34 * body + 0.027 * f.draft + 0.021 * f.lift * (0.63 + 0.37 * slow),
    )
  }
  samplePeak() {
    this.meter.getFloatTimeDomainData(this.wave)
    for (let i = 0; i < this.wave.length; i++) this.peak = Math.max(this.peak, Math.abs(this.wave[i]))
  }
}
