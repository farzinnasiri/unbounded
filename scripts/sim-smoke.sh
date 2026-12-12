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
    # The first device may be a two-display iPhone Duo.
    available = [p for p in phones if p["isAvailable"] and p["name"].startswith("iPhone") and "Duo" not in p["name"]]
    if available:
        best = min(available, key=lambda p: p["name"] != "iPhone 18 Pro")
        print(best["name"], runtime, file=sys.stderr)
        print(best["udid"])
        sys.exit(0)
sys.exit("No iOS runtime installed")')
xcrun simctl boot "$udid"
trap 'xcrun simctl shutdown "$udid" || true' EXIT
xcrun simctl bootstatus "$udid" -b
codesign --force --deep --sign - "$SIM_APP"
xcrun simctl install "$udid" "$SIM_APP"
bundle=$(plutil -extract CFBundleIdentifier raw "$SIM_APP/Info.plist")
xcrun simctl launch "$udid" "$bundle"
# Project only the app's own errors into the public diagnostic artifact.
# This is a fresh unsigned simulator install with no accounts or signing keys.
collect() {
  xcrun simctl spawn "$udid" log show --style compact --last 12m \
    --predicate 'process == "UnboundedInternal" AND (messageType == error OR messageType == fault)' \
    | tail -100 > "$out/app-errors.txt" || true
  xcrun simctl shutdown "$udid" || true
}
trap collect EXIT
sleep 9
xcrun simctl io "$udid" screenshot "$out/launch.png"
sleep 12
xcrun simctl io "$udid" screenshot "$out/settled.png"
bash scripts/ios-ui/test.sh "$udid"
# XCUITest already asserted app liveness. It may terminate the app
# automatically after the suite has finished.
xcrun simctl terminate "$udid" "$bundle" || true
