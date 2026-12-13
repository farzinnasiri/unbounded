# Unbounded

[Play in a WebGPU browser](https://unbounded.farzin-nasiri.workers.dev) · [Test on iPhone](docs/PHONE.md) · [Architecture](docs/ARCHITECTURE.md) · [Replays and measurements](docs/TESTING.md)

A movement game for iPhone and the web. Skate under a rock arch, ride a ridge into the air or dive below the surface. The game opens in Salt Print. Tap the world name to choose a traveler or discover another world. Everything you see and hear is generated on the device.

<p align="center">
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=734&amp;traveler=sirocco"><img src="docs/shots/arch.webp" alt="Sirocco crossing Vero Salt beneath a wind-cut arch" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=wind&amp;traveler=ibis"><img src="docs/shots/wind.webp" alt="Ibis spreading a red wing over Wind Loom" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=5&amp;traveler=kite"><img src="docs/shots/sea.webp" alt="Kite swimming through Amlis Sea" width="31%"></a>
</p>

Select a frame to open that world. These are in-game replays with the controls hidden. The web links also work after the offline pack is installed.

## Take a first ride

| Start | Try this from **Return to start** |
| --- | --- |
| [Sirocco · Vero Salt](https://unbounded.farzin-nasiri.workers.dev/?world=734&traveler=sirocco) | Hold straight forward for about 11 seconds. Look up as you pass under the arch. |
| [Ibis · Wind Loom](https://unbounded.farzin-nasiri.workers.dev/?world=wind&traveler=ibis) | Hold **Jump** to unfurl the wing and catch the current. Gold threads rise, green cross the canyon and blue sink. Push forward to dive. Pull back briefly to trade speed for height. |
| [Kite · Amlis Sea](https://unbounded.farzin-nasiri.workers.dev/?world=5&traveler=kite) | Slide down and swim into the kelp. Lift the slider, hold **Kick** and watch the waterline as you break the surface. Tap **Kick** against a steep shore to push away from it. |

For a ride that crosses both water and sky, open [Kite · Neki Sea](https://unbounded.farzin-nasiri.workers.dev/?world=6534&traveler=kite). Hold **Kick**. Keep the same thumb down after it becomes **Jump**. Leave the stick alone and watch the sea drop away. After climbing, push forward to dive.

<p align="center">
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=salt&amp;traveler=sirocco"><img src="docs/shots/salt.webp" alt="A blue wake on Salt Print" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=40&amp;traveler=ibis"><img src="docs/shots/ice.webp" alt="Ibis skating across a frozen basin" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=47&amp;traveler=kite"><img src="docs/shots/snow.webp" alt="Kite descending a snowfield" width="31%"></a>
</p>

## Controls

**Steer with your left thumb.** Nudge to walk. Push all the way up to accelerate, then release to coast. On Salt Print, turn across the flat and aim up the far bank. On ice, leave space for a wider turn. Pull back to check speed or hold **Brake** to stop. In flight, braking flares the wing.

**Tune with your right thumb.** Slide up or down for fine control, tap a point on the track, or tap either label to go straight to that end. The slider holds its setting when released. It controls how much the edge bites, how wide the wing opens or how much the mantle lifts you through water. Tap **Jump** to clear a lip. Hold to catch air on worlds with enough lift. A jump needs a surface to push against.

**Look around** by dragging outside the controls. At rest the camera holds the view. In motion it eases back behind you. Switch between Sirocco, Ibis and Kite from the world sheet at any time. They share the same movement physics and retain your position and speed.

**Keyboard and mouse** support WASD or arrows to steer, Q/E or the wheel to tune, Space to jump or kick, Shift/B to brake and a mouse drag to orbit. M opens worlds, L opens the lab and R returns to the start.

Touch a control to start the synth. Use the native iPhone build for the full haptic response. Turn off Silent Mode for sound. The browser uses Web Audio and vibration where available.

## Find a world again

Tap the world name, then **New world** to roll a set of laws or **Enter code** to revisit a discovery. Try **5** for a sea, **6** for a hot caldera, **40** for skating and **47** for downhill snow. Cold, wind, fluid depth and thermal activity can coexist. Each world code is an unsigned 32-bit integer.

- A **world code** generates a complete set of laws. A **terrain seed** changes the land under the current laws. Salt Print and Wind Loom have their own slots with default seeds 421 and 136. Entering those numbers as codes generates different worlds.
- The journal keeps both starting worlds and the 12 most recent discoveries, preferring to retain marked places. **Mark this spot** saves a return point with momentum. Selecting a visited world restores your last spot and any edits. For longer-term use, save your code and export the edited world as JSON.
- **FPS → World → Reset → Apply world** loads current defaults. This matters for earlier saves that predate regional uplift or arches. Back up edited laws first. Changing a seed clears the previous mark.

## Run locally

Use Node 24 or newer and pnpm 12.16.1. On a clean clone run `make install` once. The browser and the phone use the same TypeScript game loop and shaders.

| Command | Result |
| --- | --- |
| `make web` | Opens Metro in a browser on port 8081. Use `make web PORT=8194` for another port. |
| `make expo-dev` | Starts a LAN Metro server with Portless for the installed iOS development client. |
| `make start` | Starts LAN Metro directly. |
| `make build-web` | Produces a standalone offline-capable site in `dist/`. |
| `make check` | Type checks and tests the field, simulation, controls, camera and tile topology. |
| `make qa` | Exercises the running development game in local Chrome. Use the same `PORT` as Metro. |
| `make qa-discover` | Tests entering a code, changing worlds, restoring marks and resuming after reload. |
| `make qa-wardrobe` | Captures all three travelers at rest, in motion, in profile, in flight and from the front. |
| `make qa-journey` then `make route-book` | Scrub an offline map of a ride and its captured frames. The report uses FFmpeg and includes a separate camera visibility check. |
| `make replay REPORT=ride.json` | Renders the last manual movement from a copied run report against local Metro. |
| `make help` | Lists profiling, replay and device build commands. |

Use current Safari or Chrome with WebGPU enabled. WebGPU needs HTTPS or localhost. A plain HTTP LAN IP on a phone will usually fail. For a disconnected browser session, open the deployed page online first, let the offline pack install, and reopen it in the same browser. On iPhone, the signed Internal app includes the entire game. The Dev app needs Metro. Expo Go lacks the native WebGPU module.

## Experiment

Tap the FPS indicator, or choose **Field lab** from the world menu. The lab pauses play.

- **World** edits the seed and physical laws. **Apply world** commits the changes. **JSON** copies or imports the complete signature. To reproduce an opening view, apply the signature and choose **Return to start**.
- **View** adjusts resolution, automatic scaling, draw distance, steering, follow distance, banking, field of view and reduced motion. Volume and haptics are here too.
- **Debug** switches the in-game display between Off, FPS and Live. Toggle collision, surface normals, wind, motion, chunks and level of detail independently.
- **Stats** shows the current forces, timings and geometry counts. Tap **Run 30 s test** to replay a standard ride from the start. Use **Copy run report** before resuming. Your original location, momentum and trace are preserved. For a manual run, clear the trace, resume play and return to Stats after your ride. The average and slow-frame counts cover the full ride. The graph and percentiles cover recent frames. A manual report includes the last 29 to 30 seconds of thumb commands once its history fills. Only the explicit copy action exports it. Keep the report private. No telemetry leaves the device automatically.

The [architecture guide](docs/ARCHITECTURE.md) maps each field to the code that simulates and draws it. The [test notes](docs/TESTING.md) cover the development API, timing evidence and remaining hardware checks.

## Scope

This is a traversal study. The generator combines a streamed height field with three-dimensional rock arches. It has finite precision and a bounded range of landforms. Ocean currents and aerodynamics use approximate forces. The sea has a mean collision surface with an animated optical layer. Traveler silhouettes are drawn around moving joints and cloth. Close inspection can reveal drawing seams, especially at extreme camera angles. A world code can be revisited in this generator version. Future changes to the field equations can change the view.
