# Testing traversal

## Run the game

Use `make install`, then `make web`. A development build of the web game exposes `globalThis.__unbounded` in the console. It is also available in the JavaScript debugger of the native Dev client. The release builds retain the on-screen field lab. They omit the global controller.

The browser harness connects to the running Metro URL. It uses `playwright-core` with an existing Chrome installation, with no bundled browser download. Set `CHROME` to an alternate executable. If a matching Playwright WebKit is installed, set `QA_BROWSER=webkit` for the renderer and field tests. Simultaneous touch and clipboard checks use Chrome. The recording command additionally needs a matching Playwright ffmpeg binary. Both recording commands need system `ffmpeg` with libx264 and AAC.

Run with one browser at a time. Use the same `PORT` as Metro or supply `QA_URL`. The output goes to `artifacts/browser/` by default. Change `QA_OUT` to keep comparisons separate.

| Command | What it exercises |
| --- | --- |
| `make check` | Fixed steps with six display rates, energy balance, launch and landing, lift, idle, recovery, controller identity, save validation, camera clearance, portrait silhouette, boot placement, cue hysteresis, terrain continuity and edge topology. |
| `make bench` | 20 simulated minutes per family in Node. Checks penetration, finite velocity and recoveries. No graphics. |
| `make bench-hermes` | 1,200 scene updates per family on macOS, with simulation, mesh preparation, streaming and matrix timings. Downloads a checksum-pinned Hermes release into a temporary directory. Uses Apple command line tools. No draw or presentation. |
| `make qa` | A first touch and live audio, real keyboard input, restart, replay, projection of the active surface, GPU readback, both world changes and screenshots. |
| `make qa-ui` | Two concurrent touches, braking and release, marking and revisiting, controls, bad and good JSON, quality, debug overlays, saving, copying a timing report, test camera, both screenshot paths, live sound levels and a muted and unmuted one-second audio export. |
| `make qa-trial` | Run both 30-second rides through the Stats UI. Assert cancel, return, copy, exact tick count and agreement with the development replay. |
| `make qa-stress` | Repeated loads with different laws, seeds, locations, draw distances and detail levels. Compares CPU and GPU samples and hashes a repeat view on the same backend. |
| `QA_SECONDS=28 QA_DPR=3 make profile` | Display-paced ride at 402 × 874 CSS pixels. Records input, wall time, frame percentiles, final position and periodic timing windows. |
| `QA_SECONDS=180 make profile` | A longer run at 2×. Inspect the 20-second windows and memory estimates. |
| `QA_SEEDS=421,136,7 make atlas` | Captures comparable frames for each seed and family. |
| `make record` | 25 fps browser video with the controls visible and real touch events dispatched to the app. Includes a world change and the live stereo mix. The `.mp4` combines the `.webm` capture with the page output. Sound and picture clocks are aligned to the start of each gesture sequence. |
| `make replay REPORT=ride.json` | Read a manual Stats report locally. Make an MP4 with regenerated audio, stills, a list of physical sound events and a record of the replayed state. |
| `make film` | Two 18-second 30 fps clips of fixed-tick replays, with stereo sound, PNG stills, audio cue logs and input logs. No HUD. Four 120 Hz physics steps per frame. |
| `QA_TAKE=walk QA_STILLS=0,30,45,60,90,120 make film` | Contact and gait review without opening a video encoder. |
| `QA_URL=https://unbounded.farzin-nasiri.workers.dev pnpm run qa production` | Verify the public build omits the development API, switch worlds, disable the network and reload. |
| `make test-ios-sim` | Launch a release build on a fresh iPhone Simulator. XCUITest pushes the pad, switches families, runs both 30-second tests, copies their JSON and checks for a nonzero audio peak. Inspect `simulator-observations` for screenshots, system errors and reports. |

Use `make test-ios-sim RECORD=true` to include a native Simulator video. [Simulator recording](https://developer.apple.com/library/archive/documentation/IDEs/Conceptual/iOS_Simulator_Guide/InteractingwiththeiOSSimulator/InteractingwiththeiOSSimulator.html) starts after the timing tests, for a separate XCUITest session. It steers on salt, brakes, switches worlds and dives. The recording is for inspecting touch, framing and transitions. Use the JSON from the first two sessions to evaluate cadence.

For a single family set `QA_FAMILY=salt` or `QA_FAMILY=wind`. Use `QA_SEED` for one seed. `QA_SMALL=1` saves CSS-sized screenshots. `QA_DESKTOP=1` selects 1180 × 736. `QA_ADAPTIVE=0`, `QA_QUALITY=ultra` and `QA_RESOLUTION=1` fix the quality settings in timing runs. Use `QA_NO_AIR=1` or `QA_NO_CLOUDS=1` to isolate the cost of a layer. Do not compare frame times across recordings, headless CPU benchmarks and native release play.

## Reproduce a turn

From the first Salt Print launch, use the development console with the menu closed.

```js
const game = globalThis.__unbounded
game.pause()
const world = game.state().world
await game.load({ ...world, seed: 421 })
game.options({ quality: 'ultra', adaptive: false, resolution: 1 })
const inputs = [
  { ticks: 338, input: { drive: 1, tune: 0.68 } },
  { ticks: 82, input: { steer: 0.79, drive: 0.46, tune: 0.77 } }
]
const turn = game.replay(inputs)
const {x, y, z} = turn.pose
const field = game.inspect(x, z, y + 0.9)
const frame = await game.capture()
const differences = await game.compareTerrain()
const audio = await game.soundtrack(inputs) // development web only
game.camera({ eye: {x: x+4, y: y+6, z: z+5}, target: {x, y: y+1, z}, fov: 50 })
const screen = game.project({x, y: y+1, z})
game.camera(null)
game.reset()
game.startMetrics()
const endTick = game.rehearse(inputs)
```

- `state()` returns a snapshot with tick, world, player pose, controls, distance, speed, ground clearance, wind, normal, forces and view. Angles are radians except camera FOV and wind bearing. `inspect(x, z, y?)` samples the field in map order, with optional elevation last.
- `load(signature)` replaces the current world, and `seed(n)` regenerates it. Await either before sampling. The signature must include all the values in [config.ts](../src/core/config.ts). `place({x,y,z,yaw}, {x,y,z})` moves the player with an optional world-space velocity.
- `advance(n, input)` pauses, runs a specified number of ticks from the current state and draws. `replay(segments)` resets to the launch position first. Steering is signed right, drive is signed forward, tune runs from 0 to 1 and brake is boolean. Omitted steer, drive and brake are neutral. Tune persists.
- `rehearse(segments)` runs the inputs on the normal display loop and returns the last scheduled tick. Afterward the game returns to live control. Use `pause()`, `resume()`, `reset()` and `metrics()` to sample or restart. `startMetrics()` clears the timing sample window.
- `options(patch)` sets view and quality preferences. `flags({wind:true, normals:true})` changes debug layers. `atmosphere(showWind, showClouds)` toggles the two Wind Loom layers. `project(point)` returns normalized screen coordinates with a top-left origin. Its visibility check tests the frustum, without an occlusion query.
- `soundtrack(segments)` runs a separate simulation from launch and schedules the same audio graph in an offline context. It returns base64 signed 16-bit stereo PCM, a cue list, per-second RMS, peak level and distance. Exports are limited to 60 seconds. They include physics sounds. The live recording also includes touch sounds. A video encoder can spend more than one second producing a second of footage.
- `capture()` returns a PNG data URL without the React overlay. Web reads the current canvas. Native uses a temporary render target and readback. `capture(true)` exercises the target path in a browser. `compareTerrain()` reads sparse samples from the GPU height buffer and compares those vertices with the CPU equation. Neither readback belongs in a performance test.

For reproducible images, use the same GPU backend, build, viewport, seed, camera, quality, input history and tick. A matching image hash on one backend says nothing about bit identity on another GPU. Use a numerical tolerance for field and pose comparisons across devices.

## Replay a manual phone ride

While playing normally, pause with **FPS → Stats → Copy run report** right after the event. Save the JSON on the Mac. It contains the device model, settings, recent timings and up to 30 seconds of movement. Keep it outside version control. To isolate one gesture, use **Clear trace** before the gesture. A benchmark report identifies the standard route and has no manual clip.

In a terminal with Metro already running, use the matching `PORT`. The rendering command connects to localhost in a fresh browser context. It passes the world, controls, checkpoint and settings to the page. It keeps device metadata in the local script. It writes media and state into `QA_OUT`.

```sh
QA_OUT=artifacts/turn make replay PORT=8081 REPORT="$HOME/Downloads/ride.json"
# Optional 30 fps stills for a recording at least two seconds long
QA_OUT=artifacts/inspection QA_STILLS=0,30,60 make replay REPORT="$HOME/Downloads/ride.json"
```

Alternatively use `await game.replayReport(report)` in a fresh development session, or pass an integer second argument to stop after that many ticks relative to the checkpoint. Replay pauses play and replaces the current world if it differs. The report already accounts for steering sensitivity. The camera, particles and cloth history before the checkpoint are unavailable. They settle again after playback starts. Physics-driven sounds are regenerated. The clip omits touch clicks and HUD graphics. Recording starts at the latest reset or first complete retained second. The last sample includes the end pose even for a fractional video frame. Compare the logged end-position error as well as the picture. Differences in builds or math libraries can cause diverging paths, especially after long trajectories or a grazing landing.

## Compare phone and browser

Tap **FPS → Stats → Run 30 s test**. The test starts from the current world's original launch and uses the active laws and view settings. It feeds the same [input recipe](../src/core/ride.ts) as the first 30 seconds of `make profile`. The only automatic movement is during this opt-in test. Cancel leaves it immediately. Copy the report before resuming. Return to the game to recover your own position and momentum. Repeat on the same seed, sensitivity and quality. On a clean production web install, `QA_URL=https://unbounded.farzin-nasiri.workers.dev QA_DPR=3 pnpm run qa trial-site` drives both tests through the public UI without the development console.

## Interpret the phone HUD

**Submitted** counts scene submissions after the 60 Hz pacing gate. **Simulation** counts 120 Hz steps. **Animation callbacks** counts callbacks before pacing and can exceed submissions. A blocked frame can skip simulation time after the catch-up limit. These counts do not measure display scan-out or React UI refresh. GPU timestamp support is optional. When available, the app requests a render-pass timing every 15 submissions. The last visible value can be older than the current frame. Reports with `timing.gpuScope` set to `render-pass-span` time the interval from the earliest render start to the latest finish. Older builds summed the individual durations and double-counted overlap on some GPUs. Keep those data sets separate. The timing excludes the terrain compute dispatch and OS compositing. A dash means unavailable.

The trace retains the latest 1,800 timed submissions. The summary in `timing.session` counts the complete sample, omitting time paused, with separate counters for intervals over 25 ms and 50 ms. The latter is a subset of the former. **Clear trace** starts a fresh sample. The report also includes feedback event counts, sample rate, the largest periodically sampled output value and the haptic backend. CPU draw includes scene preparation, streaming, Three submission and the native present call. `timing.slowestDraw` keeps the tick, tile count, render size and CPU stages together for the slowest scene submission in the entire sample. `tileDispatchMs` covers encoding height updates, `offscreenMs` covers the mirror or atmospheric pass, and `mainMs` covers the final scene. These three durations are parts of `encodeMs`. A long CPU call can include waiting on a queue. The largest values in separate percentile rows can come from different frames. GPU and CPU overlap, so adding their times double-counts concurrent work. Tracked GPU memory covers known buffers and textures. It excludes process memory, driver caches and the browser itself.

Use [the signed Internal build](PHONE.md) to compare devices. Set the same seed, return to the start, clear the trace, ride, then use **Stats → Copy run report**. Note battery state, low power mode and temperature alongside each report. Repeat with adaptive resolution off before attributing a difference to a shader. Only hardware testing can establish sustained on-device frame pacing, energy use, thermal throttling and touch feel.

## Measurements from this milestone

The corrected web measurements use [7f2b606](https://github.com/farzinnasiri/unbounded/tree/7f2b606). Browser timing, a virtual iPhone and the CPU-only harness answer different questions.

### Production web on a MacBook Air M4

The public site ran the built-in 30-second test in headless Chrome 159 on Apple Metal. The viewport was 402 × 874 CSS pixels with 3× requested resolution. Both runs started on Ultra with automatic resolution enabled. The harness pressed the same buttons as a user and copied the release game's own reports. It checked the development probe was absent.

| Measurement | Salt Print 421 | Wind Loom 136 |
| --- | ---: | ---: |
| Distance | 643.62 m | 311.61 m |
| Physics steps | 3,600 | 3,600 |
| Timed submissions | 1,801 | 1,801 |
| Mean submission rate | 60.00 Hz | 60.00 Hz |
| Submission interval p95 / p99 | 16.80 / 16.80 ms | 16.70 / 16.80 ms |
| Simulation CPU p95 | 0.20 ms | 0.20 ms |
| Drawing CPU p95 | 2.70 ms | 2.70 ms |
| GPU render span p50 / p95 | 10.12 / 10.99 ms | 7.38 / 8.96 ms |
| Slowest sampled GPU span | 11.32 ms | 9.96 ms |
| Final render size | 1,206 × 2,622 | 1,206 × 2,622 |
| Final draw calls / triangles | 17 / 178,727 | 16 / 165,019 |
| Final tracked GPU resources | 33.17 MiB | 33.21 MiB |

The percentile window contains the last 1,800 submissions and 120 GPU readings. The test stops on the first display frame that completes all simulation ticks, which took about 30.016 seconds here. Both worlds kept full scale across all 30 one-second observations, with no submission intervals over 25 ms. Every sampled render span was below 16.67 ms. The result does not establish a sustained frame rate or battery life on an iPhone.

The release site also passed an offline restart in Chrome and Playwright WebKit 27.2. The harness loaded Salt Print online, switched to Wind Loom, disabled networking and reloaded. Development checks exercised first-tap sound in both browser engines. Chrome also passed simultaneous two-finger gestures, keyboard restart and immediate movement, both screenshot paths, camera placement, control release, saving, restoring, invalid configuration rejection and the six debug overlays.

### Simulation and terrain

- `make bench` simulated 20 minutes in each world. Salt Print travelled 23.75 km and spent 77.90% of its time grounded. Wind Loom travelled 14.07 km and spent 31.35% grounded. Its longest flight was 31.23 seconds. Both completed without a recovery. These distances are path lengths.
- A WebKit readback survey checked 30 placements per family, changing the seed, laws, time, camera origin and detail. Near the usual origin, the largest difference between the CPU field and a sampled finest-grid GPU vertex was 1.73 mm on salt and 3.93 mm in wind. Across all levels and positions, including a deliberate jump to (−25,000, 31,219) m, the worst case was 10.38 cm. These figures measure vertex evaluation. Interpolation between samples introduces additional error on steep faces.
- Across those reloads, revisiting each default launch at the same tick produced the same image hash on that backend. Each view held at most 352 terrain patches. Changing GPU, pixel size or quality can change an image.
- `make bench-hermes` used release Hermes 260318099.0.5 on the Mac. Over 1,200 updates per family the median cost of preparing a frame that crossed into new tiles was 1.84 ms and 2.01 ms respectively. The earlier CPU tile generator had medians above 60 ms on the same host. Moving height evaluation to WebGPU removes that synchronous CPU work. This benchmark excludes compute execution, draw submission and presentation.
