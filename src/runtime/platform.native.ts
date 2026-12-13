import { Platform, TurboModuleRegistry } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import * as Haptics from 'expo-haptics'

const tactile =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<{
        readout?(): { supported: number; started: number; failed: number }
        pulse(intensity: number, sharpness: number, tail: number): void
        stop(): void
      }>('Tactile')
    : null
export const hapticApi = () => (tactile ? 'Core Haptics' : 'Expo Haptics')
export const hapticReadout = () => tactile?.readout?.() ?? null
export function pulse(intensity: number, sharpness: number, tail: number) {
  if (tactile) return tactile.pulse(intensity, sharpness, tail)
  const style = Haptics.ImpactFeedbackStyle
  void Haptics.impactAsync(
    intensity > 0.71 ? style.Heavy : intensity > 0.42 ? style.Medium : style.Light,
  ).catch(() => {})
}
export function stopPulse() {
  tactile?.stop()
}
// Preserve the native audio session until the first intentional touch.
export const warmAudio = false
export function openSound() {
  if (!TurboModuleRegistry.get('AudioAPIModule'))
    throw Error('Install the current Unbounded development build for audio.')
  const { AudioManager, AudioContext } =
    require('react-native-audio-api') as typeof import('react-native-audio-api')
  AudioManager.setSystemOptions({ ios: { category: 'ambient', mode: 'default' } })
  return new AudioContext({ latencyHint: 'interactive' })
}
