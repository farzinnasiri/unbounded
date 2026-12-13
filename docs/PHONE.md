# Testing on a phone

For playtesting, install **Unbounded Internal** with its private QR. Scan in Camera, open the page in Safari, tap **Install** and check the Home Screen. The game and sound ship in the app. No Metro session, Xcode or network connection is needed to play.

For live code changes, use **Unbounded Dev** with Metro. Both variants include a native WebGPU module that Expo Go lacks.

| Command | What it produces |
| --- | --- |
| `make build-ios-dev` | Unbounded Dev for the registered iPhone. The development client connects to Metro. |
| `make build-ios-internal` | Unbounded Internal for the same phone. The release build includes the game and runs offline. |
| `make build-ios-sim` | An unsigned arm64 Simulator app in GitHub Actions. |
| `make test-ios-sim` | A Release run on a fresh Simulator, with native touch tests, audio checks, screenshots and one 30-second report per world in `simulator-observations`. |
| `make build-android-dev` | A development APK in GitHub Actions. |
| `make build-android-internal` | An offline test APK in GitHub Actions. |

Dev and Internal install side by side and keep separate saves. The LAN commands use the dedicated `unbounded-dev` scheme so Metro opens the Dev app when both are installed. Both Android builds use the Expo template's test key. There is no store submission.

## iPhone

The following steps build the live development version. For Internal, substitute `make build-ios-internal` in step 2 and stop after installation.

1. On the Mac, run `make credentials` to check the two active profiles, signing identity and install service. This does not start a build or publish anything.
2. Push the commit to `main`, then run `make build-ios-dev`. Only pushed files are built. Keep the command running through signing and publication.
3. Scan the private install QR with Camera. Open the page in Safari, tap Install, and let the app finish installing. If iOS asks, enable Developer Mode in Settings → Privacy & Security, restart and confirm.
4. On the same Wi-Fi, run `make expo-dev` and scan **Metro’s QR**. This second code opens the running project in Unbounded Dev. Allow local network access. If Portless is unavailable, use `make start`.
5. Rebuild the client after changing native dependencies or configuration. JavaScript and asset edits normally arrive directly through Metro.

Both builds have a procedural stereo instrument. Turn off Silent Mode, turn up the phone and move the left pad. Slide the right thumb control and feel for small pulses. Tap Jump, hold Brake, then try a landing and a turn on ice. Turn **FPS → View → Haptics** off to isolate the sound. Enabling haptics again gives a test pulse. **Stats → Audio & touch** shows the available API, the native count of successful and failed pattern starts since launch on supported iOS hardware, and the largest sampled audio signal level since the last clear. That reading is upstream of the physical speaker, mute switch and volume buttons.

For a disconnected test, run `make build-ios-internal` and install the app using its own QR. Close Metro, enable Airplane Mode, launch Unbounded Internal, play, quit and relaunch. Check that the world and progress survive.

Use `make builds` to find GitHub run IDs. If a cloud build succeeded and the local step was interrupted, use `make build-ios-dev BUILD=<run-id>` or `make build-ios-internal BUILD=<run-id>` at the matching commit within one day. The private link and terminal QR are saved in `~/.config/unbounded/install-<run-id>.txt` with a scannable PNG beside it. Anyone with the link can download the IPA, which contains the provisioning profile. Keep the file and QR private.

If tapping Install leaves the page unchanged, open the private page in Safari outside any embedded browser. If a diagnostics page stays on **1/3**, the tap reached the page but the service has yet to see a manifest request. Retry on cellular or another network before rebuilding. **2/3** means a manifest request arrived, and **3/3** means a package request arrived. Only the Home Screen and a successful launch confirm installation. A second private QR ending in `-direct.png` contains the exact installer action. Try it with Camera if the device recognizes the link. Keep both codes private. Leave the existing app installed to preserve its local data.

The publisher checks the manifest bundle ID and bundle version against the signed app and compares the downloaded IPA with the local SHA-256. The install service uses its version field for the Apple manifest, so the script sends the build number in that field and stores the marketing version separately. These checks cannot confirm the system prompt on a phone.

## First two crossings

Use **Worlds → Enter code**, then **Return to start** if you've visited the address before. Keep the phone upright.

1. In **1799** hold only **Surge** until the label changes to **Cross** and the ice opens onto a mountain sky. Keep holding through the ring. Try the same passage without Surge to stay on the ice.
2. In **3452207199**, push the stick all the way up and hold **Surge** at the same time. Keep both steady through the opening, about seven seconds. Let go of both when the gold rim opens, then steer around the spheres.
3. Hold the world name in play to cross directly to a different discovery. Tap the name to return to any recent world. An address you’ve already visited may resume mid-flight.

## Try the three travelers

Tap the world name and select Sirocco, Ibis or Kite. Change travelers mid-ride, reopen the sheet, then quit and relaunch. Check that the selected traveler and position survive. The portraits change posture, gesture timing, costume, ink contours and cloth cut. The controls and physics stay the same.

For a repeatable comparison choose **Enter code** and type 734, then **Return to start**. Ride straight at the rock opening and drag above the thumb controls to look up. For a second test, choose Wind Loom and hold Jump. In Amlis Sea (code 5), pull the slider down to dive and hold Kick with the slider up to surface. For a continuous transition from swimming to gliding, enter 6534 and hold **Kick** for about 18 seconds. The rising air can carry the wing high above the sea. Drag upward with a second finger to look down. The [first rides](../README.md#take-a-first-ride) link to the web equivalents.

## Take a measurement

Use Internal for device timing. Tap **FPS → Stats → Run 30 s test**. When the report appears, tap **Copy run report** before **Resume**. The report stays local unless you choose to share it. Test each world once on a cool phone and again after sustained play. Keep the same seed, physical laws, view settings and motion sensitivity when comparing. The report identifies interruptions and any resolution changes. For a longer test, clear the trace and ride normally. Stats keeps the mean submission rate, active time and counts of intervals over 25 and 50 ms across the entire sample, including after the last 1,800 intervals have wrapped. For a live frame graph and local forces, turn on **Debug → Live**. To hide every reading choose **Off**. The world menu still opens the lab.

**For a handling issue**, open **FPS → Stats** as soon as it happens. Choose **Copy run report** before restarting, changing the world or clearing the trace. Save the text as a private JSON file. The report includes up to 30 seconds of normalized controls as well as a simulation checkpoint. On the Mac, use [the replay command](TESTING.md#replay-a-manual-phone-ride) against a local development session to produce a clip or inspect a particular tick.

### Simulator evidence

`make test-ios-sim` builds an unsigned Release app on a fresh public macOS runner. An isolated XCUITest target runs the two measured rides in turn. When `RECORD=true`, a separate gesture pass selects each traveler, orbits the camera, adjusts the slider, jumps in moving air, swims in world 5, visits Remel Lattice and holds Surge in Sanaï Ice. The screenshot immediately after the hold can precede the arrival. Inspect the end of the video to confirm whether the ring carried the traveler into Kylis Sky. It uses the on-screen Copy button after each ride and reads the simulated device pasteboard after the test exits. The [validator](../scripts/ios-ui/report.py) checks for a release report with the right family, seed, recipe, tick count, nonzero output, no recoveries and the expected timing history. The GitHub artifact contains data from the fresh Simulator only. A physical phone never publishes reports through this workflow.

The gesture test scans the painted handle in the screenshot until it reaches each end of the slider. It uses portrait coordinates for the reference Simulator size. If the control proportions or palette change, adjust the measurement in [Traversal.swift](../scripts/ios-ui/Traversal.swift) and the web bounds check in [qa.mjs](../scripts/qa.mjs) together.

## How builds work

The manual `eas-build.yml` workflow accepts the React Native Deploy 0.3.0 dispatch format. It builds the selected profile from the checked-in `eas.json` on standard GitHub-hosted runners in the public upstream repository. It cannot pick a larger runner from dispatch input. The public application archive contains only an unsigned iOS app or Android test APK. Simulator checks also publish their observations. Both artifacts expire after one day.

The Mac checks the workflow, commit and app identity before signing. It retrieves the matching ad hoc profile from Apple, opens a temporary keychain, signs the embedded frameworks and app, verifies the IPA, and publishes it to the existing install service under a new random link. It then follows the phone’s install manifest and compares the downloaded IPA’s SHA-256 checksum with the signed file. No Apple key, device list, signing profile, install token, signed IPA or install link is supplied to GitHub. Starting the Actions workflow by itself only compiles the app.

## Mac setup

Use Node 24 or newer, the pinned pnpm version, Portless 0.15.6, Python 3.12 or newer, and authenticated `gh`, `rnd` 0.3.0 and `asc` 5.15.0 CLIs. The Mac uses the system signing tools. Xcode and native project generation run on GitHub.

Keep `~/.config/unbounded/` private (mode 0700). Its `phone.json` file (mode 0600) has four fields.

| Field | Value |
| --- | --- |
| `origin` | HTTPS origin of the existing React Native Deploy install service without a trailing slash |
| `tokenFile` | Absolute path to its existing upload token file |
| `identity` | Absolute path to the distribution PKCS#12 file |
| `passwordFile` | Absolute path to the corresponding password file |

Use one active iOS ad hoc profile per app, named `Unbounded Dev Ad Hoc` and `Unbounded Internal Ad Hoc`. Each must include the same distribution certificate and the intended registered phone. The scripts never register or revoke certificates, apps or devices.
