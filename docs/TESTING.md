# Testing traversal

## Run the game

Use `make install`, then `make web`. A development build of the web game exposes `globalThis.__unbounded` in the console. It is also available in the JavaScript debugger of the native Dev client. The release builds retain the on-screen field lab. They omit the global controller.

The browser harness connects to the running Metro URL. It uses `playwright-core` with an existing Chrome installation, with no bundled browser download. Set `CHROME` to an alternate executable. If a matching Playwright WebKit is installed, set `QA_BROWSER=webkit` for the renderer and field tests. Simultaneous touch and clipboard checks use Chrome. The recording command additionally needs a matching Playwright ffmpeg binary. The recording and film commands use system `ffmpeg` with libx264 and AAC.

Run with one browser at a time. Use the same `PORT` as Metro or supply `QA_URL`. The output goes to `artifacts/browser/` by default. Change `QA_OUT` to keep comparisons separate.

| Command | What it exercises |
| --- | --- |
| `make check` | Fixed steps with six display rates, energy balance, launch and landing, lift, idle, recovery, controller identity, save validation, camera clearance, portrait silhouette, boot placement, cue hysteresis, terrain continuity and edge topology. |
| `QA_SECONDS=1200 make qa-motion` | Compare Node with Chrome across seven 20-minute simulations, without a renderer or Metro. Repeat with `QA_BROWSER=webkit`. Defaults to 120 seconds. |
| `make bench` | 20 simulated minutes per family in Node. Checks penetration, finite velocity and recoveries. No graphics. |
| `make bench-hermes` | 1,200 scene updates per family on macOS, with simulation, mesh preparation, streaming and matrix timings. Downloads a checksum-pinned Hermes release into a temporary directory. Uses Apple command line tools. No draw or presentation. |
| `make qa` | A first touch and live audio, real keyboard input, restart, replay, projection of the active surface, GPU readback, both world changes and screenshots. |
| `make qa-links` | Open the Sirocco, Ibis and Kite web links and check the selected world, traveler and unrelated query parameters. |
| `make qa-discover` | Select four generated worlds, revisit a mark, enter an address, reject invalid input, roll a new world and reload. |
| `make qa-journey` | Travel for two minutes in each preset and four discoveries, save a frame every ten seconds and match the Node pose and distance exactly. Use `QA_CODES=40,47,5,40,734,6,47 QA_SECONDS=150` to exercise repeated changes in WebKit. |
| `make route-book` | Verify completed journey traces and embed the maps and captured frames in a single offline `Routes.html` file. Writes a separate `Sightlines.json` with the camera checks. Requires FFmpeg with WebP encoding. |
| `make qa-wardrobe` | Compare front, back, profile, carve and flight views across all three travelers. Use `QA_ORBITS=1` for 48 views in all. |
| `make qa-arches` | Approach rock openings from both sides, probe the free space, and ride under arches on three different codes. |
| `make qa-tide` | Swim, dive, kick, fall back into the sea and keep the same pointer held across a change from Kick to Jump in world 6534. |
| `make qa-surfaces` | Compare contact, pressed tracks and airborne spray on powder, brine, ice, stone and molten ground. |
| `make qa-ui` | Two concurrent touches, braking and release, marking and revisiting, controls, bad and good JSON, quality, debug overlays, saving, copying a timing report, test camera, both screenshot paths, live sound levels and a muted and unmuted one-second audio export. |
| `make qa-trial` | Run both 30-second rides through the Stats UI. Assert cancel, return, copy, exact tick count and agreement with the development replay. |
| `make qa-stress` | Repeated loads with different laws, seeds, locations, draw distances and detail levels. Compares CPU and GPU samples and hashes a repeat view on the same backend. |
| `QA_SECONDS=28 QA_DPR=3 make profile` | Display-paced ride at 402 × 874 CSS pixels. Records input, wall time, frame percentiles, final position and periodic timing windows. |
| `QA_ROAM=1 QA_DPR=3 QA_SECONDS=1200 make profile` | Display-paced endurance runs with a route generated from contact and steering. Allow at least 40 minutes. Inspect the 20-second windows and memory estimates. |
| `QA_SEEDS=421,136,7 make atlas` | Captures comparable frames for each seed and family. |
| `make record` | 25 fps browser video with the controls visible and real touch events dispatched to the app. Includes a world change and the live stereo mix. The `.mp4` combines the `.webm` capture with the page output. Sound and picture clocks are aligned to the start of each gesture sequence. |
| `QA_TAKE=ascent make record` | Use two simulated fingers to ride from water to air, pan above the sea, dive, then open the mantle. Saves a live recording and checkpoints in development. |
| `make replay REPORT=ride.json` | Read a manual Stats report locally. Make an MP4 with regenerated audio, stills, a list of physical sound events and a record of the replayed state. |
| `make film` | Two 18-second 30 fps clips of fixed-tick replays, with stereo sound, PNG stills, audio cue logs and input logs. No HUD. Four 120 Hz physics steps per frame. |
| `QA_TAKE=voyage make film` | Record Sirocco, Ibis and Kite across seven places. Limit the list with `QA_CODES=734,wind,5`. Set `QA_CODES=6534` for 18 seconds on the same held button, without steering. |
| `QA_TAKE=walk QA_STILLS=0,30,45,60,90,120 make film` | Contact and gait review without opening a video encoder. |
| `QA_URL=https://unbounded.farzin-nasiri.workers.dev pnpm run qa production` | Verify the public build omits the development API, switch worlds, disable the network and reload. |
| `make test-ios-sim` | Launch a release build on a fresh iPhone Simulator. XCUITest pushes the pad, switches families, runs both 30-second tests, copies their JSON and checks for a nonzero audio peak. Inspect `simulator-observations` for screenshots, system errors and reports. |

Use `make test-ios-sim RECORD=true` to include a native Simulator video. [Simulator recording](https://developer.apple.com/library/archive/documentation/IDEs/Conceptual/iOS_Simulator_Guide/InteractingwiththeiOSSimulator/InteractingwiththeiOSSimulator.html) starts after the timing tests, for a separate XCUITest session. It selects Sirocco, Ibis and Kite, orbits, steers on salt, adjusts the slider, jumps, glides, dives and swims. The test samples the actual handle in each end-position capture. The workflow tries to trim the cold start and reduce the recording size. A conversion failure keeps the source footage. The recording is for inspecting touch, framing and transitions. Use the JSON from the first two sessions to evaluate cadence.

For a single family set `QA_FAMILY=salt` or `QA_FAMILY=wind`. Use `QA_SEED` for one seed. `QA_SMALL=1` saves CSS-sized screenshots. `QA_DESKTOP=1` selects 1180 × 736. `QA_ADAPTIVE=0`, `QA_QUALITY=ultra` and `QA_RESOLUTION=1` fix the quality settings in timing runs. Use `QA_NO_AIR=1` or `QA_NO_CLOUDS=1` to isolate the cost of a layer. Do not compare frame times across recordings, headless CPU benchmarks and native release play.

### Inspect a long ride

Use a fresh output directory to keep the captures from one revision together. With Metro on port 8081, this example visits both presets, a sea with a strong updraft, an arch crossing, ice, snow, a hot caldera and a coastal sea.

```sh
export QA_OUT=artifacts/survey
QA_SMALL=1 QA_BROWSER=webkit QA_CODES=6534,734,40,47,6,5 QA_SECONDS=1200 QA_INTERVAL=60 make qa-journey
make route-book
```

Open `artifacts/survey/Routes.html` locally. The document contains all the supplied images. Only **Play world** leaves it. A square marks the start and a white dot marks the current position. Select a thumbnail, tap the path or use the height graph to scrub through time. A map tap jumps to the nearest captured time on that stretch. Colours show contact, air and immersion. The surface readout identifies the ground beneath the traveler, even when it is below the water.

[The report builder](../scripts/route-book.mjs) re-simulates the saved inputs and checks every captured pose, including the final distance and the recovery count. It measures the number of distinct 170 m grid cells touched at four observations a second. A route can cover a long distance circling the same valley. Cell count gives a second way to spot that. The pilot reacts to ground contact, so applying it to different physics can produce different inputs. Use recorded commands for a fixed-input comparison. These tests run faster than playback and cannot establish displayed frame rates.

The [camera check](../scripts/sightlines.ts) poses the saved traveler at 60 Hz with the chase camera and a 402 × 874 viewport. At each sample it tests 21 points along the lines from the head, chest and pelvis to the lens against terrain and rock arches. In `Sightlines.json`, `blocked` counts obstructed samples, `longest` counts the longest consecutive run, and `sinceTick` marks the first physics tick of that run. `turnTick` locates the largest change of view angle. Divide a tick by 120 to find its time in seconds. Use these events to choose frames for visual inspection. A clear sample can still have a clipped wingtip or hat brim, and the test cannot detect drawing or material errors.

## Reproduce a turn

From the first Salt Print launch, use the development console with the menu closed.

```js
const game = globalThis.__unbounded
game.pause()
const world = game.state().world
await game.load({ ...world, seed: 421 })
game.options({ traveler: 'sirocco', quality: 'ultra', adaptive: false, resolution: 1 })
const inputs = [
  { ticks: 338, input: { drive: 1, tune: 0.68 } },
  { ticks: 82, input: { steer: 0.79, drive: 0.46, tune: 0.77 } }
]
const turn = game.replay(inputs)
const {x, y, z} = turn.pose
const field = game.inspect(x, z, y + 0.9)
await game.submitted()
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

- `state()` returns a snapshot with tick, world, player pose, controls, distance, speed, ground clearance, wind, normal, forces and view. Angles are radians except camera FOV and wind bearing. `inspect(x, z, y?)` samples the field in map order, with optional elevation last. It returns the bed, supported height, optional rock interval, material blend, solar vector, optics, sea level, depth and wind.
- `discover(40)` opens a generated ice world. `load(signature)` replaces the current world, and `seed(n)` changes the terrain while holding its laws fixed. Await each before sampling. The signature must include all the values in [config.ts](../src/core/config.ts). `place({x,y,z,yaw}, {x,y,z})` moves the player with an optional world-space velocity.
- `advance(n, input)` pauses, runs a specified number of ticks from the current state and draws. `replay(segments)` starts at the launch and submits the final image. `submitted()` waits for outstanding GPU work to finish. Await it between forced frames in fast inspection loops. Steering is signed right, drive is signed forward and tune runs from 0 to 1. Brake and jump are booleans. A held jump becomes a kick in liquid. Omitted controls are neutral except tune, which persists.
- `rehearse(segments)` runs the inputs on the normal display loop and returns the last scheduled tick. Afterward the game returns to live control. For a benchmark use `rehearse(segments, { pauseAtEnd: true })`. It submits the final pose and pauses at exactly the last tick, even when a display callback spans the end of the route. Use `pause()`, `resume()`, `reset()` and `metrics()` to sample or restart. `startMetrics()` clears the timing sample window.
- `options(patch)` sets view and quality preferences. Try `{ traveler: "sirocco" }`, `{ traveler: "ibis" }` or `{ traveler: "kite" }`. `flags({wind:true, normals:true})` changes debug layers. `atmosphere(showWind, showClouds)` toggles the two Wind Loom layers. `project(point)` returns normalized screen coordinates with a top-left origin. Its visibility check tests the frustum, without an occlusion query.
- `soundtrack(segments)` runs a separate simulation from launch and schedules the same audio graph in an offline context. It returns base64 signed 16-bit stereo PCM, a cue list, per-second RMS, peak level and distance. Exports are limited to 60 seconds. They include physics sounds. The live recording also includes touch sounds. A video encoder can spend more than one second producing a second of footage.
- `capture()` returns a PNG data URL without the React overlay. Web reads the current canvas. Native uses a temporary render target and readback. `capture(true)` exercises the target path in a browser. `compareTerrain()` reads sparse samples from the GPU height buffer and compares those vertices with the CPU equation. `compareSunlight()` compares a sampled terrain horizon with the CPU field. `impressions()` counts bed, roof and shadow pixels. Leave readbacks out of performance tests.

For reproducible images, use the same GPU backend, build, viewport, seed, camera, quality, input history and tick. A matching image hash on one backend says nothing about bit identity on another GPU. Use a numerical tolerance for GPU field readbacks. The CPU motion comparison is stricter.

### Why there are two replay checks

A glancing impact can magnify a tiny rounding difference into a different subsequent contact. On discovery 40, a two-minute route once differed by more than five metres between Node and Chrome. [The numeric functions](../src/core/numeric.ts) now use fixed argument reduction and polynomial evaluation on the relevant domains. The game keeps the operations in binary64. The faster native GPU functions still shade the image.

- [Motion checks](../scripts/trajectories.ts) hash 14 values from each simulation tick, including position, velocity, orientation, support state, trim, stride and accumulated distance. The test compares cumulative fingerprints once a second. `make bench-hermes` also builds a release bytecode copy for the Mac and compares it with Node.
- [Journey](../scripts/qa.mjs) drives the full game from the development controller. It advances the camera and draws along the way. It compares final poses and distances with [the independent Node run](../scripts/roam.ts). Neither test measures the display rate.

### Check the renderer after a Three upgrade

The main scene, mirror and weather targets use linear sRGB. Three's render-context lookup and pipeline key do not use the same fields. A mismatch here once caused the sky, rocks and traveler to recreate render pipelines at every reflection. `make qa` counts both synchronous and asynchronous creation at the browser WebGPU boundary and verifies that ten consecutive forced views reuse their existing pipelines. Run it in both engines, then check a longer journey. Increasing the number of shader modules alone would miss this failure.

### Reproduce a transition between two media

In [Neki Sea](https://unbounded.farzin-nasiri.workers.dev/?world=6534&traveler=kite), hold Kick from the opening view. The thumb stays in the same place while the action changes to Jump. The [fluid test](../tests/fluid.test.ts) checks that the swimmer leaves the sea after one to three seconds, climbs more than 150 m from the start in 18 seconds and has no jump or stroke thrust above the water. It then suppresses local flow and repeats from the same point. The still-air rise must stay below 16 m.

The control experiment deliberately keeps the bed fixed. Turning down the wind law in the lab also changes how the field forms. That can change the terrain, the depth of the launch and the air passing over it.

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

**Submitted** counts scene submissions after the 60 Hz pacing gate. **Simulation** counts 120 Hz steps. **Animation callbacks** counts callbacks before pacing and can exceed submissions. A blocked frame can skip simulation time after the catch-up limit. These counts do not measure display scan-out or React UI refresh. GPU timestamp support is optional. When available, the app requests a render-pass timing every 15 submissions. The last visible value can be older than the current frame. Reports with `timing.gpuScope` set to `render-pass-span` time the interval from the earliest render start to the latest finish. Older builds summed the individual durations and double-counted overlap on some GPUs. Keep those data sets separate. The timing excludes independent terrain compute and OS compositing. Individual pass distributions in `gpuPassMs` can overlap. Adding their percentiles does not give a frame time. A dash means unavailable.

The trace retains the latest 1,800 timed submissions. The summary in `timing.session` counts the complete sample, omitting time paused, with separate counters for intervals over 25 ms and 50 ms. The latter is a subset of the former. **Clear trace** starts a fresh sample. The report also includes feedback event counts, sample rate, the largest periodically sampled output value and the haptic backend. CPU draw includes scene preparation, streaming, Three submission and the native present call. `timing.slowestDraw` keeps the tick, tile count, render size and CPU stages together for the slowest scene submission in the entire sample. `tileDispatchMs` covers encoding height updates, `offscreenMs` covers the mirror or atmospheric pass, and `mainMs` covers the final scene. These three durations are parts of `encodeMs`. A long CPU call can include waiting on a queue. The largest values in separate percentile rows can come from different frames. GPU and CPU overlap, so adding their times double-counts concurrent work. Tracked GPU memory covers known buffers and textures. It excludes process memory, driver caches and the browser itself.

Use [the signed Internal build](PHONE.md) to compare devices. Set the same seed, return to the start, clear the trace, ride, then use **Stats → Copy run report**. Note battery state, low power mode and temperature alongside each report. Repeat with adaptive resolution off before attributing a difference to a shader. Only hardware testing can establish sustained on-device frame pacing, energy use, thermal throttling and touch feel.

## Measurements from this milestone

The rendering budget at 60 Hz is 16.67 ms. Reported rates count frames submitted by the game. A panel refresh, a JavaScript callback and a simulation tick measure different things. All timings in the short tests are in milliseconds. Use the same build and path for a device comparison.

### Public web build

The production page at [82dc2d6](https://github.com/farzinnasiri/unbounded/tree/82dc2d6a1d7dadb9b5f8db254e3ddbaf113f4feb) ran in headless Chrome 159 on an M4 MacBook Air with the Metal backend, a 402 × 874 CSS viewport and a pixel ratio of 3. **Run 30 s test** used Ibis, Ultra, automatic resolution and the traversal-2 inputs. Both runs completed 3,600 physics ticks. The offline pack restarted with networking disabled in Chrome and WebKit.

| 30-second ride | Salt Print | Wind Loom |
| --- | ---: | ---: |
| Distance in metres | 634.22 | 350.91 |
| Submissions / s | 60.00 | 60.00 |
| Intervals over 25 ms | 0 | 0 |
| Intervals over 50 ms | 0 | 0 |
| p95 interval | 16.70 | 16.70 |
| Worst interval | 16.80 | 16.80 |
| p95 simulation CPU | 0.30 | 0.30 |
| p95 draw CPU | 3.20 | 3.10 |
| Median sampled GPU span | 13.66 | 13.93 |
| p95 sampled GPU span | 14.58 | 14.55 |
| Final pixels | 1206 × 2622 | 1206 × 2622 |
| Lowest sampled scale | 100% | 100% |

### iOS Simulator

The [release test](https://github.com/farzinnasiri/unbounded/actions/runs/49074274724) used a fresh iOS 27.2 Simulator with a virtual Metal device. Both rides completed 3,600 ticks. The audio graph produced a nonzero signal. Both final positions and distances matched the browser reports exactly. GPU timestamps were unavailable. The Simulator logs included Core Audio and UIKit diagnostics whose messages the logging tool could not decode. A nonzero signal verifies the mixer, while speaker output and haptics still need a device check. Recording ran in a separate session after the timing tests.

| 30-second ride | Salt Print | Wind Loom |
| --- | ---: | ---: |
| Distance in metres | 634.22 | 350.91 |
| Submissions / s | 54.51 | 53.27 |
| Intervals over 25 ms | 130 | 179 |
| Intervals over 50 ms | 17 | 14 |
| p95 interval | 33.34 | 33.34 |
| Worst interval | 116.66 | 83.29 |
| p95 simulation CPU | 2.64 | 2.53 |
| p95 draw CPU | 20.19 | 22.00 |
| p95 present call | 1.19 | 1.43 |
| Final pixels | 965 × 2098 | 724 × 1573 |
| Lowest sampled scale | 80% | 60% |

Both Simulator rides fell short of the 60 Hz target even at reduced resolution. The gesture test also measured the centre of the painted slider handle at 91.0% and 78.7% of the screen height after tapping Drift and Grip. These are samples from one virtual machine. Other jobs can run on different hardware, and the same job can contend for host resources. The field lab in the signed iOS build is the way to measure the actual phone.

### Continuous rendering

The M4 Mac also ran the development game at [82dc2d6](https://github.com/farzinnasiri/unbounded/tree/82dc2d6a1d7dadb9b5f8db254e3ddbaf113f4feb). The endurance test uses the default trim and a generated route for each world, with live audio and a single headless Chrome session. It ran at ordinary display cadence for 40 minutes in total. The shorter release tests above use a separate input sequence.

| 20-minute ride | Salt Print | Wind Loom |
| --- | ---: | ---: |
| Distance in km | 23.66 | 16.16 |
| Physics ticks | 144,000 | 144,000 |
| Submissions | 71,993 | 71,993 |
| Submissions / s | 59.994 | 59.994 |
| Intervals over 25 ms | 10 | 10 |
| Intervals over 50 ms | 0 | 0 |
| Worst interval in ms | 33.40 | 33.40 |
| Scale | 100% | 80–100% |
| Window p95 draw CPU in ms | 2.8–3.7 | 2.8–3.5 |
| Window p95 GPU span in ms | 14.11–15.40 | 12.69–14.98 |
| Tracked GPU resources in MiB | 39.2 | 30.5–39.2 |
| Sampled JS heap in MiB | 31.6–54.4 | 32.8–64.4 |
| Recoveries | 0 | 0 |

The full-run counters include every timed submission. The ranges use a sample every 20 seconds. Each timing window retains at most 1,800 submissions, so adjacent windows overlap. GPU readings occur every fifteenth submission where available. Heap samples come from Chrome. The estimates omit driver allocations, code and other process memory. A single ride cannot establish battery cost or long-term thermal behaviour.

### Separate CPU and field checks

- The Node-only 20-minute movement test starts with trim at 0.40 and 0.80. The rendering tests use 0.38 and 0.79, which is enough to change a series of contacts on a long route. The Node test covered 23.21 km on salt and 16.67 km in wind with zero recoveries. It spent 75.8% and 12.9% of each route grounded, respectively. Peak speeds reached 48.48 and 35.02 m/s. The longest continuous flight on the wind route lasted 99.3 seconds.
- Across Salt Print, Wind Loom and discoveries 5, 6, 40, 47 and 734, Node, Chrome and WebKit matched all per-second motion fingerprints in 20 simulated minutes per world. That is 1,008,000 steps per engine. The macOS Hermes comparison covered two minutes per world. A hash can miss a difference. The separate journey check also compared final pose and path length directly.
- A release Hermes 260318099.0.5 benchmark on the Mac ran 1,200 scene updates per world. The p95 CPU time for two steps, scene preparation and matrix updates together was 2.62 ms on salt and 2.58 ms in wind. It omits GPU commands, presentation and the React Native host.
- A WebKit readback survey checked 30 placements per preset, including a location over 25 km from the origin. Maximum near-ring CPU/GPU vertex height differences were under 1.4 mm. The largest differences in the outer rings were 8.2 cm on salt and 26.7 cm in wind. These are vertex comparisons. At distances between vertices, the visible triangles introduce additional approximation.
- A six-world WebKit diagnostic initially counted 568 synchronous pipeline creations. Matching the colour space of the reflection, weather and main passes brought the same diagnostic down to 28. Asynchronous warm-up is counted separately. The regression test now requires zero new pipeline creations across the repeated views.
- In eight accelerated 20-minute WebKit rides, 168 saved poses matched independent replays exactly. With four position samples per second on a fixed 170 m grid, Wind Loom entered 42 cells and Salt Print 98. The same pilot entered just 10 cells in Amlis Sea. It rarely swam hard on that run. A separate steep-shore test on that sea covers the deliberate kick away from rock.
- A Salt Print stress test starts at (490.591, 0, 426.229) facing −0.47 radians, at 20 m/s along the heading. With full right steering, drive −0.2 and trim 0.9, the [earlier solver](https://github.com/farzinnasiri/unbounded/tree/e7ffb3129b9623d950357e0ab4bb6e85764429dd) changed vertical speed from +12.60 to −7.58 m/s between ticks 42 and 44. The current one went from +3.52 to +3.35 m/s. The [sharp spur regression](../tests/physics.test.ts) checks that the heading change stays bounded, the traveler clears the ground and the turn makes progress. This approach tests one sharp crest, so the suite also includes [rock impacts](../tests/arches.test.ts) and [shoulder clearance](../tests/portrait.test.ts).
- On those eight routes the [camera check](../scripts/sightlines.ts) sampled 576,000 poses at 60 Hz. The three sampled sight lines stayed clear of the bed and rock arches. The largest change in viewing angle in one step was 3.80° in Wind Loom at 874.38 seconds. This test checks a small set of joints. It leaves out fabric, plant occlusion and interpolation between ticks.
