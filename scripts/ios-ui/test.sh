#!/usr/bin/env bash
# Drive the actual installed simulator build via XCUITest. Called by
# sim-smoke.sh only after the standalone startup observations are on disk.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PROFILE:-}" == simulator-internal ]]
udid=$1
out="$PWD/build/smoke/controls"
readReport="$PWD/scripts/ios-ui/report.py"
work="$RUNNER_TEMP/ios-ui"
mkdir -p "$out" "$work"
cp scripts/ios-ui/{project.rb,Traversal.swift} "$work/"
cd "$work"
if ! ruby -rxcodeproj -e 'puts Xcodeproj::VERSION' 2>/dev/null; then
  export GEM_HOME="$work/gems"
  gem install --no-document --version 1.27.0 xcodeproj
fi
ruby project.rb
# Run the two rides separately so the pasteboard is only sampled after
# XCUITest has confirmed the game's own Copy action. No host clipboard access.
function exportObservations() {
  local ride=$1
  if [[ -d "$ride.xcresult" ]]; then
    local dir="$out/$ride"
    mkdir -p "$dir"
    xcrun xcresulttool export attachments --path "$ride.xcresult" --output-path "$work/$ride" || return 0
    find "$work/$ride" -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.heic' -o -name manifest.json \) -exec cp {} "$dir/" \;
  fi
}
function runRide() {
  local ride=$1 test=$2
  if ! xcodebuild test-without-building "${settings[@]}" \
    -only-testing:"GameControls/Traversal/$test" -resultBundlePath "$work/$ride.xcresult" \
    | tee "$work/$ride.log" | grep -E 'error:|failed|Test Case|passed|succeeded|SUCCEEDED'
  then
    exportObservations "$ride"
    return 1
  fi
  exportObservations "$ride"
  if [[ "$ride" != video ]]; then
    xcrun simctl pbpaste "$udid" | python3 "$readReport" "$ride" "$out/$ride-report.json"
  fi
}

settings=(-scheme GameControls -project GameControls.xcodeproj
  -configuration Debug -destination "platform=iOS Simulator,id=$udid"
  -parallel-testing-enabled NO -derivedDataPath "$work/derived" -jobs 2
  CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO COMPILER_INDEX_STORE_ENABLE=NO)
xcodebuild build-for-testing "${settings[@]}" | tee "$work/build.log" | grep -Ei 'error:|failed|succeeded'
runRide salt testSaltPrint
runRide wind testWindLoom

if [[ "${RECORD:-false}" == true ]]; then
  xcrun simctl io "$udid" recordVideo --codec=h264 "$out/traversal.mp4" > "$work/record.log" 2>&1 &
  recorder=$!
  function finishCapture() {
    kill -INT "$recorder" 2>/dev/null || true
    wait "$recorder" || true
  }
  trap finishCapture EXIT
  runRide video testRecording
  finishCapture
  trap - EXIT
  if [[ ! -s "$out/traversal.mp4" ]]; then
    tail -10 "$work/record.log"
    exit 1
  fi
  # Cold XCUITest startup can cost minutes of idle video. Keep the
  # actual test plus a generous margin. A missing duration keeps all
  # footage, and a codec failure preserves the original movie.
  start=0
  keep=$(awk '/Test Case.*testRecording.*passed \([0-9.]+ seconds/ {
    sub(/.*passed \(/,""); print int($1)+25; exit
  }' "$work/video.log")
  if [[ "$keep" =~ ^[0-9]+$ ]] && duration=$(xcrun swift -e '
      import AVFoundation
      let movie = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
      let seconds = try await movie.load(.duration)
      print(Int(CMTimeGetSeconds(seconds)))
    ' "$out/traversal.mp4") && [[ "$duration" =~ ^[0-9]+$ ]] && (( duration > keep )); then
    start=$((duration-keep))
  fi
  # Seeking into a long Simulator GOP during a transcode can produce
  # "Cannot Decode" on virtual Macs. Cut the container without decoding
  # first, then transcode from the start of that self-contained clip.
  movie="$out/traversal.mp4"
  if (( start > 0 )) && avconvert -s "$movie" -o "$work/tail.mp4" -p PresetPassthrough \
      --start "$start" --replace && [[ -s "$work/tail.mp4" ]]; then
    movie="$work/tail.mp4"
  fi
  if avconvert -s "$movie" -o "$work/traversal-small.mp4" -p Preset1280x720 --replace \
      && [[ -s "$work/traversal-small.mp4" ]]; then
    movie="$work/traversal-small.mp4"
  fi
  if [[ "$movie" != "$out/traversal.mp4" ]]; then
    mv "$movie" "$out/traversal.mp4"
  fi
fi
