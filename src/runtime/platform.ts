import type { AudioContext as MobileContext } from 'react-native-audio-api'

// Constructing the browser audio device can block the main thread.
export const warmAudio = true

// Only use the Web Audio subset available in the native graph.
export function openSound(): MobileContext {
  return new AudioContext({ latencyHint: 'interactive' }) as unknown as MobileContext
}
export function pulse(intensity: number, _sharpness: number, tail: number) {
  // Safari on iPhone doesn't expose vibration to web content.
  if (intensity > 0.49 && typeof navigator.vibrate === 'function')
    navigator.vibrate(Math.round(9 + tail * 128))
}
export function stopPulse() {
  if (typeof navigator.vibrate === 'function' && navigator.userActivation?.hasBeenActive)
    navigator.vibrate(0)
}
export const hapticReadout = (): { supported: number; started: number; failed: number } | null => null
export const hapticApi = () => (typeof navigator.vibrate === 'function' ? 'Vibration API' : 'unavailable')
