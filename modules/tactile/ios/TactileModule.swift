import CoreHaptics
import ExpoModulesCore
import Foundation

// No calls into the haptics server on the animation or main thread. Each
// cue has its own short tail. No haptic can be left running on suspension.
private final class ContactPlayer: @unchecked Sendable {
  private let queue = DispatchQueue(label: "unbounded.tactile", qos: .userInteractive)
  private var engine: CHHapticEngine?
  private var last: CHHapticPatternPlayer?
  private let supported = CHHapticEngine.capabilitiesForHardware().supportsHaptics

  // Inspection never waits for engine.start(), which can block on the
  // haptics server. Counts cover this launch, including the test ride.
  private let lock = NSLock()
  private var started = 0
  private var failed = 0
  func readout() -> [String: Int] {
    lock.lock()
    defer { lock.unlock() }
    return ["supported": supported ? 1 : 0, "started": started, "failed": failed]
  }

  func strike(_ intensity: Float, _ sharpness: Float, _ tail: Double) {
    guard supported else { return }
    queue.async { [self] in
      do {
        if engine == nil {
          let e = try CHHapticEngine()
          e.playsHapticsOnly = true
          e.isAutoShutdownEnabled = true
          e.resetHandler = { [weak self] in self?.release() }
          engine = e
        }
        guard let engine else { return }
        // Idempotent while running, also handles a previous idle shutdown.
        try engine.start()
        let pressure = max(0, min(1, intensity))
        let edge = max(0, min(1, sharpness))
        let attack = CHHapticEvent(eventType: .hapticTransient, parameters: [
          CHHapticEventParameter(parameterID: .hapticIntensity, value: pressure),
          CHHapticEventParameter(parameterID: .hapticSharpness, value: edge)
        ], relativeTime: 0)
        var events = [attack]
        if tail > 0.008 {
          let duration = min(0.16, tail)
          events.append(CHHapticEvent(eventType: .hapticContinuous, parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 0.49 * pressure),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: edge * 0.42),
            CHHapticEventParameter(parameterID: .decayTime, value: Float(duration * 0.74))
          ], relativeTime: 0.009, duration: duration))
        }
        let pattern = try CHHapticPattern(events: events, parameters: [])
        let player = try engine.makePlayer(with: pattern)
        try player.start(atTime: CHHapticTimeImmediate)
        last = player
        lock.withLock { started += 1 }
      } catch {
        lock.withLock { failed += 1 }
        // Interruptions can invalidate the audio server connection.
        // On the next physical event make a fresh one.
        last = nil
        engine = nil
      }
    }
  }

  func release() {
    queue.async { [self] in
      last = nil
      engine?.stop(completionHandler: nil)
      engine = nil
    }
  }
}

public class TactileModule: Module {
  private let contacts = ContactPlayer()
  public func definition() -> ModuleDefinition {
    Name("Tactile")
    Function("readout") { self.contacts.readout() }
    Function("pulse") { (intensity: Double, sharpness: Double, tail: Double) in
      self.contacts.strike(Float(intensity), Float(sharpness), tail)
    }
    Function("stop") { self.contacts.release() }
    OnAppEntersBackground { self.contacts.release() }
    OnDestroy { self.contacts.release() }
  }
}
