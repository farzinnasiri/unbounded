import type { ExpoConfig } from 'expo/config'

const variant = process.env.APP_VARIANT ?? 'development'
const suffix = variant === 'production' ? '' : variant === 'internal' ? '.internal' : '.dev'
const id = 'com.oooflabs.unbounded' + suffix
const config: ExpoConfig = {
  name: 'Unbounded' + (suffix === '.dev' ? ' Dev' : suffix ? ' Internal' : ''),
  slug: 'unbounded',
  scheme: 'unbounded' + suffix.replace('.', '-'),
  version: '0.1.0',
  icon: './assets/icon.png',
  orientation: 'portrait',
  userInterfaceStyle: 'dark',
  backgroundColor: '#0a2531',
  ios: {
    bundleIdentifier: id,
    buildNumber: process.env.GITHUB_RUN_NUMBER ?? '1',
    supportsTablet: false,
    infoPlist: { ITSAppUsesNonExemptEncryption: false, CADisableMinimumFrameDurationOnPhone: true },
  },
  android: { package: id },
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    'react-native-webgpu',
    ['expo-dev-client', { launchMode: 'most-recent', addGeneratedScheme: variant === 'development' }],
  ],
  updates: { enabled: false },
}
export default config
