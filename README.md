# Unbounded

[Play in a WebGPU browser](https://unbounded.farzin-nasiri.workers.dev) · [Test on iPhone](docs/PHONE.md) · [Architecture](docs/ARCHITECTURE.md) · [Replays and measurements](docs/TESTING.md)

Two places to explore with three illustrated travelers. The game opens directly in Salt Print on the first visit. Touch either control to start the sound. Tap the world name in the upper left to travel to Wind Loom. A return visit restores your last position and momentum in each world.

<p align="center">
  <img src="docs/shots/salt.webp" alt="The traveler leaning into a turn above a narrow blue cut in the brine" width="31%">
  <img src="docs/shots/crest.webp" alt="Clearing a salt ridge above a basin" width="31%">
  <img src="docs/shots/wind.webp" alt="The crimson cloak opens above the Wind Loom canyon" width="31%">
</p>

These are frames from the game. Terrain, light, air, marks and the traveler are drawn at runtime. The shots omit the touch controls.

## Take a first ride

### Salt Print · 421

Nudge the left pad to walk. Push all the way up for a few seconds and release. Steer across the flat, then point up a bank. Slide **Grip** up to give the edge more bite. Slide down to drift wide. Pull back to slow down, brake to stop and jump to clear a lip.

### Wind Loom · 136

Tap jump or push off the ledge. Release the stick as the cloak opens. Gold threads mark rising air, green carries you across the canyon and blue sinks. For a steeper dive from **Return to start**, leave the slider at its default, push straight forward for six seconds, pull all the way back for a second and release. A late pull can brush the ridge. The wing needs airspeed to pull out. Slide up to spread the fabric or down to tuck. Hold the brake to flare and slow down. On an older save, **FPS → World → Reset → Apply world** loads the current preset and replaces the old seed. Copy your old signature first if you want to keep it.

### Both thumbs

Start on the lower left to steer. A light push walks. A full push runs or dives. The right slider stays where you leave it. Jump and brake have separate buttons. Drag anywhere clear of the controls to look around. The camera holds still at rest, then follows you again as you move. Change between **Sirocco**, **Ibis** and **Kite** in the world sheet. They share the same movement and your choice stays on this device.

### Keyboard and mouse

Use **WASD** or **arrows** to move, **Q/E** or the wheel to tune and **Space** to jump. Hold **Shift** or **B** to brake or flare. Drag the scene with the mouse to orbit. **M** opens worlds, **L** opens the lab and **R** returns to the start.

For the full haptic response, use the native iPhone build. The iOS mix respects Silent Mode. The browser uses Web Audio and vibration where available.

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
| `make qa-wardrobe` | Captures all three travelers at rest, in motion, in profile, in flight and from the front. |
| `make replay REPORT=ride.json` | Renders the last manual movement from a copied run report against local Metro. |
| `make help` | Lists profiling, replay and device build commands. |

Use current Safari or Chrome with WebGPU enabled. WebGPU needs HTTPS or localhost. A plain HTTP LAN IP on a phone will usually fail. For a disconnected browser session, open the deployed page online first, let the offline pack install, and reopen it in the same browser. On iPhone, the signed Internal app includes the entire game. The Dev app needs Metro. Expo Go lacks the native WebGPU module.

## Experiment

Tap the FPS indicator, or choose **Field lab** from the world menu. The lab pauses play.

- **World** edits the seed and physical laws. **Apply world** commits the changes. **JSON** copies or imports the complete signature. To reproduce an opening view, apply the signature and choose **Return to start**.
- **View** adjusts resolution, automatic scaling, draw distance, steering, follow distance, banking, field of view and reduced motion. Volume and haptics are here too.
- **Debug** switches the in-game display between Off, FPS and Live. Toggle collision, surface normals, wind, motion, chunks and level of detail independently.
- **Stats** shows the current forces, timings and geometry counts. Tap **Run 30 s test** to replay a standard ride from the start. Use **Copy run report** before resuming. Your original location, momentum and trace are preserved. For a manual run, clear the trace, resume play and return to Stats after your ride. The average and slow-frame counts cover the full ride. The graph and percentiles cover recent frames. A manual report includes the last 29 to 30 seconds of thumb commands once its history fills. Only the explicit copy action exports it. Keep the report private. No telemetry leaves the device automatically.

**Mark this spot** saves one return point per world. **New seed** replaces that family's current world and clears its mark. Save interesting signatures first. A signature describes the laws and seed. It excludes position and camera preferences.

## Scope

This is a traversal study. Both regions use a streamed height field, so caves and overhangs are outside the current model. The traveler uses a posed skeleton with perspective-projected brush strokes. A full orbit changes the drawing, including which garment layers are visible. Coordinates have finite precision. Very long journeys and extreme settings can show surface error. See the [test notes](docs/TESTING.md) for what has been measured and what remains to check on hardware.
