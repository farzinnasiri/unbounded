# Generate an independent UI test target on the ephemeral runner. The app
# is already installed. No modifications to Expo's generated project.
require 'xcodeproj'
name = 'GameControls'
project = Xcodeproj::Project.new("#{name}.xcodeproj")
target = project.new_target(:ui_test_bundle, name, :ios, '18.0')
target.add_file_references([project.main_group.new_file('Traversal.swift')])
target.build_configurations.each do |config|
  config.build_settings.merge!(
    'SWIFT_VERSION' => '5.0',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.oooflabs.unbounded.test.controls',
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'TARGETED_DEVICE_FAMILY' => '1',
    'CODE_SIGNING_STYLE' => 'Automatic'
  )
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(nil, target)
scheme.save_as(project.path, name, true)
