#!/usr/bin/env bash
# Drive the actual installed simulator build via XCUITest. Called by
# sim-smoke.sh only after the standalone startup observations are on disk.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PROFILE:-}" == simulator-internal ]]
udid=$1
out="$PWD/build/smoke/controls"
work="$RUNNER_TEMP/ios-ui"
mkdir -p "$out" "$work"
cp scripts/ios-ui/{project.rb,Traversal.swift} "$work/"
cd "$work"
if ! ruby -rxcodeproj -e 'puts Xcodeproj::VERSION' 2>/dev/null; then
  export GEM_HOME="$work/gems"
  gem install --no-document --version 1.27.0 xcodeproj
fi
ruby project.rb
# Save named screenshots even if a later gesture fails. Xcode places
# full-size PNGs or HEICs in this directory together with manifest.json.
function exportObservations() {
  if [[ -d Test.xcresult ]]; then
    xcrun xcresulttool export attachments --path Test.xcresult --output-path "$work/observations" || return 0
    find observations -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.heic' -o -name manifest.json \) -exec cp {} "$out/" \;
  fi
}
trap exportObservations EXIT
xcodebuild test -scheme GameControls -project GameControls.xcodeproj \
  -configuration Debug -destination "platform=iOS Simulator,id=$udid" \
  -parallel-testing-enabled NO -derivedDataPath "$work/derived" \
  -resultBundlePath "$work/Test.xcresult" -jobs 2 \
  CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO COMPILER_INDEX_STORE_ENABLE=NO \
  | tee "$work/test.log" | grep -E 'error:|failed|Test Case|passed|succeeded|SUCCEEDED'
