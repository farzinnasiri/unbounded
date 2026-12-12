Pod::Spec.new do |s|
  s.name           = 'Tactile'
  s.version        = '1.0.0'
  s.summary        = 'Unbounded contact feedback'
  s.description    = 'Short Core Haptics patterns driven by the traversal simulation.'
  s.author         = 'Unbounded'
  s.homepage       = 'https://github.com/farzinnasiri/unbounded'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: 'https://github.com/farzinnasiri/unbounded.git' }
  s.frameworks     = 'CoreHaptics'
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
