#!/usr/bin/env bash
# Runs only on an ephemeral public Actions machine. The two images and
# Metal name distinguish an app startup issue from a host without a GPU.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PROFILE:-}" == simulator-internal ]]
out=build/smoke
mkdir -p "$out"
xcrun swift -e 'import CoreGraphics; import Metal; print(MTLCreateSystemDefaultDevice()?.name ?? "No Metal device")' | tee "$out/graphics.txt"
udid=$(xcrun simctl list -j devices available | python3 -c '
import json, sys
for runtime, phones in reversed(list(json.load(sys.stdin)["devices"].items())):
    if ".iOS-" not in runtime:
        continue
    for phone in phones:
        if phone["name"].startswith("iPhone") and phone["isAvailable"]:
            print(phone["udid"])
            sys.exit(0)
sys.exit("No iOS runtime installed")')
xcrun simctl boot "$udid"
trap 'xcrun simctl shutdown "$udid" || true' EXIT
xcrun simctl bootstatus "$udid" -b
codesign --force --deep --sign - "$SIM_APP"
xcrun simctl install "$udid" "$SIM_APP"
bundle=$(plutil -extract CFBundleIdentifier raw "$SIM_APP/Info.plist")
xcrun simctl launch "$udid" "$bundle"
sleep 9
xcrun simctl io "$udid" screenshot "$out/launch.png"
sleep 12
xcrun simctl io "$udid" screenshot "$out/settled.png"
# Fail on a process crash. WebGPU availability can be read from the two
# frames. A software simulator isn't a source of physical frame timings.
xcrun simctl terminate "$udid" "$bundle"
