# Testing on a phone

Unbounded uses a native WebGPU module. Install its development client before connecting to Metro. Expo Go does not include that module.

| Command | What it produces |
| --- | --- |
| `make build-ios-dev` | Unbounded Dev for the registered iPhone. The development client connects to Metro. |
| `make build-ios-internal` | Unbounded Internal for the same phone. The release build includes the game and runs offline. |
| `make build-ios-sim` | An unsigned arm64 Simulator app in GitHub Actions. |
| `make build-android-dev` | A development APK in GitHub Actions. |
| `make build-android-internal` | An offline test APK in GitHub Actions. |

Dev and Internal install side by side and keep separate saves. Both Android builds use the Expo template's test key. There is no store submission.

## iPhone

1. On the Mac, run `make credentials` to check the two active profiles, signing identity and install service. This does not start a build or publish anything.
2. Push the commit to `main`, then run `make build-ios-dev`. Only pushed files are built. Keep the command running through signing and publication.
3. Scan the private install QR with Camera. Open the page in Safari, tap Install, and let the app finish installing. If iOS asks, enable Developer Mode in Settings → Privacy & Security, restart and confirm.
4. On the same Wi-Fi, run `make expo-dev` and scan **Metro’s QR**. This second code opens the running project in Unbounded Dev. Allow local network access. If Portless is unavailable, use `make start`.
5. Rebuild the client after changing native dependencies or configuration. JavaScript and asset edits normally arrive directly through Metro.

For a disconnected test, run `make build-ios-internal` and install the app using its own QR. Close Metro, enable Airplane Mode, launch Unbounded Internal, play, quit and relaunch. Check that the world and progress survive.

Use `make builds` to find GitHub run IDs. If a cloud build succeeded and the local step was interrupted, use `make build-ios-dev BUILD=<run-id>` or `make build-ios-internal BUILD=<run-id>` at the matching commit within one day. The private link and terminal QR are saved in `~/.config/unbounded/install-<run-id>.txt` with a scannable PNG beside it. Anyone with the link can download the IPA, which contains the provisioning profile. Keep the file and QR private.

## How builds work

The manual `eas-build.yml` workflow accepts the React Native Deploy 0.3.0 dispatch format. It builds the selected profile from the checked-in `eas.json` on standard GitHub-hosted runners in the public upstream repository. It cannot pick a larger runner from dispatch input. The public artifact contains only an unsigned iOS app or Android test APK and expires after one day.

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
