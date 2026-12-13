import { ContactCues, Resonance, type Cue } from '../core/feedback'
import type { TouchCue } from '../core/controls'
import type { Options } from '../core/config'
import { makeVoices } from '../core/voices'
import type { Simulation } from '../core/sim'
import { Soundscape } from './sound'
import { hapticApi, hapticReadout, openSound, pulse, stopPulse, warmAudio } from './platform'

// [intensity, sharpness, tail in seconds]. Continuous wind belongs in
// sound. The hand feels changes in force, with quiet between contacts.
const pattern: Partial<Record<Cue, readonly [number, number, number]>> = {
  move: [0.54, 0.41, 0],
  burst: [1, 0.41, 0.095],
  cross: [0.85, 0.22, 0.19],
  well: [0.77, 0.13, 0.177],
  jump: [0.94, 0.78, 0.035],
  brake: [0.91, 0.37, 0.051],
  tune: [0.59, 0.78, 0],
  detent: [0.69, 0.96, 0],
  edge: [0.65, 0.62, 0.042],
  land: [1, 0.34, 0.139],
  crush: [0.76, 0.13, 0.114],
  chime: [0.65, 0.96, 0.012],
  sizzle: [0.8, 0.61, 0.087],
  breach: [0.77, 0.67, 0.062],
  splash: [0.92, 0.56, 0.091],
  open: [0.68, 0.67, 0.046],
  lift: [0.53, 0.39, 0.071],
  catch: [0.9, 0.26, 0.116],
  drop: [0.43, 0.72, 0],
}
let waves: ReturnType<typeof makeVoices> | undefined

export class Feedback {
  private contacts = new ContactCues()
  private sound?: Soundscape
  private device?: ReturnType<typeof openSound>
  private motion = new Resonance()
  private counts: Partial<Record<Cue, number>> = {}
  private saved?: { counts: Partial<Record<Cue, number>>; peak: number; contacts: ContactCues }
  private unlocked = false
  private pending = false
  private paused = true
  private suspendTimer?: ReturnType<typeof setTimeout>
  private lastSound = -1
  private lastPulse = -1000
  private lastDial = -1000
  private error?: string
  private tune = 0
  private dead = false
  constructor(readonly options: Options) {}
  prepare() {
    waves ??= makeVoices()
    // Request a silent device during boot. Sources, gain and resume
    // are still exclusively unlocked by a deliberate user gesture.
    if (warmAudio && this.options.volume && !this.sound && !this.device && !this.dead) {
      try {
        this.device = openSound()
        if (this.device.state === 'running') void this.device.suspend().catch(() => {})
      } catch {
        // Some browsers require device creation in the gesture itself.
      }
    }
  }
  private failure = (err: unknown) => {
    this.pending = false
    this.error = String(err).slice(0, 164)
  }
  private resume() {
    if (!this.unlocked || this.dead || this.pending || !this.options.volume) return
    if (this.suspendTimer !== undefined) {
      clearTimeout(this.suspendTimer)
      this.suspendTimer = undefined
    }
    try {
      if (!this.sound) {
        const context = this.device ?? openSound()
        this.device = undefined
        try {
          this.sound = new Soundscape(context, (waves ??= makeVoices()))
        } catch (e) {
          void context.close().catch(() => {})
          throw e
        }
      }
      this.sound.level(this.options.volume)
      const ctx = this.sound.ctx
      if (ctx.state !== 'running') {
        this.pending = true
        void ctx
          .resume()
          .then(() => {
            this.pending = false
            this.error = undefined
            if (this.paused) this.sound?.level(0)
          })
          .catch(this.failure)
      }
    } catch (err) {
      this.failure(err)
    }
  }
  unlock() {
    this.unlocked = true
    if (!this.paused) this.resume()
  }
  beginRide() {
    this.paused = false
    this.unlock()
  }
  touch(kind: TouchCue, tick: number, tune: number) {
    this.tune = tune
    if (this.paused || this.dead) return
    if (kind !== 'detent') this.unlock()
    if (kind === 'detent') {
      if (tick - this.lastDial < 7) return
      this.lastDial = tick
    }
    this.play(
      kind,
      kind === 'brake' || kind === 'burst' || kind === 'jump' ? 0.72 : kind === 'detent' ? 0.44 : 0.37,
      tick,
    )
  }
  private play = (kind: Cue, strength: number, tick: number) => {
    if (this.paused || this.dead || strength < 0.02) return
    this.counts[kind] = (this.counts[kind] ?? 0) + 1
    if (this.sound && this.options.volume) {
      try {
        this.sound.cue(kind, strength, tick, this.tune)
      } catch (err) {
        this.failure(err)
      }
    }
    const spec = pattern[kind]
    if (!this.options.haptics || !spec) return
    const elapsed = tick - this.lastPulse
    if (elapsed < 8 && kind !== 'land' && kind !== 'splash' && kind !== 'brake' && kind !== 'jump') return
    this.lastPulse = tick
    // The hardware can be disabled or temporarily unavailable.
    try {
      pulse(spec[0] * strength, spec[1], spec[2] * strength)
    } catch {
      /* Optional connection */
    }
  }
  testHaptics(on: boolean) {
    // Settings are only reachable while play is paused. Preview an
    // impulse without changing the saved cue history.
    try {
      if (on) pulse(0.78, 0.63, 0.055)
      else stopPulse()
    } catch {
      /* A missing actuator must not block the rest of the lab. */
    }
  }
  private lastThreshold = -1000
  threshold(s: Simulation) {
    if (s.tick >= this.lastThreshold && s.tick - this.lastThreshold < 240) return
    this.lastThreshold = s.tick
    this.play('chime', 0.62, s.tick)
  }
  cross(s: Simulation) {
    this.tune = s.world.spec.gravity / 13
    this.play('cross', 0.81, s.tick)
  }
  step(s: Simulation) {
    this.tune = s.p.tune
    this.contacts.update(s, this.play)
  }
  continuePlay() {
    if (!this.paused) return
    this.paused = false
    this.resume()
  }
  frame(s: Simulation) {
    if (!this.sound) return
    if (!this.options.volume) {
      this.sound.level(0)
      return
    }
    if (s.tick - this.lastSound < 4 && s.tick >= this.lastSound) return
    if (Math.floor(this.lastSound / 24) !== Math.floor(s.tick / 24)) {
      try {
        this.sound.samplePeak()
      } catch (err) {
        this.failure(err)
      }
    }
    this.lastSound = s.tick
    try {
      this.sound.level(this.options.volume)
      this.sound.update(this.motion.sample(s), s.world.spec.seed)
    } catch (err) {
      this.failure(err)
    }
  }
  pause() {
    this.paused = true
    this.lastSound = this.lastPulse = this.lastDial = -1000
    if (this.options.haptics) stopPulse()
    if (!this.sound || this.dead) return
    const audio = this.sound
    try {
      audio.level(0)
    } catch (err) {
      this.failure(err)
    }
    if (this.suspendTimer !== undefined) clearTimeout(this.suspendTimer)
    this.suspendTimer = setTimeout(() => {
      this.suspendTimer = undefined
      if (this.paused || this.options.volume === 0) void audio.ctx.suspend().catch(this.failure)
    }, 82)
  }
  beginSample() {
    this.counts = {}
    if (this.sound) this.sound.peak = 0
  }
  beginTrial() {
    this.saved = { counts: this.counts, peak: this.sound?.peak ?? 0, contacts: this.contacts }
    this.contacts = new ContactCues()
    this.beginSample()
  }
  endTrial() {
    if (!this.saved) return
    this.counts = this.saved.counts
    this.contacts = this.saved.contacts
    if (this.sound) this.sound.peak = this.saved.peak
    this.saved = undefined
  }
  report() {
    const engine = this.sound
    const motor = hapticReadout()
    return {
      state: this.error
        ? 'error'
        : this.options.volume === 0
          ? 'muted'
          : (engine?.ctx.state ?? 'waiting'),
      sampleRate: engine?.ctx.sampleRate ?? null,
      peak: engine?.peak ?? 0,
      error: this.error,
      haptics: !this.options.haptics ? 'off' : motor?.supported === 0 ? 'unavailable' : hapticApi(),
      coreHaptics: motor,
      cues: { ...this.counts },
    }
  }
  dispose() {
    if (this.suspendTimer !== undefined) clearTimeout(this.suspendTimer)
    this.dead = true
    if (this.device) void this.device.close().catch(() => {})
    this.device = undefined
    if (this.sound) void this.sound.ctx.close().catch(() => {})
    this.sound = undefined
  }
}
