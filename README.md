# Unbounded

[Play in a WebGPU browser](https://unbounded.farzin-nasiri.workers.dev) · [Test on iPhone](docs/PHONE.md) · [World experiments](docs/TRAVERSAL.md) · [Architecture](docs/ARCHITECTURE.md) · [Replays and measurements](docs/TESTING.md)

A portrait game about carrying momentum between worlds. Carve across salt, skim a melt channel or fold the wing into a dive. Hold Surge through a gold ring and see which laws change on the other side. The world, the traveler and the sound are generated on the device.

<p align="center">
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=19195&amp;traveler=sirocco"><img src="docs/shots/floes.webp" alt="Sirocco skimboarding across a melt channel in Reren Floes" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=3452207199&amp;traveler=ibis"><img src="docs/shots/lattice.webp" alt="Ibis approaching a passage through a recursive lattice above a copper sea" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=2853008715&amp;traveler=kite"><img src="docs/shots/prism.webp" alt="Kite gliding below an eclipse on Sami Prism" width="31%"></a>
</p>

Select a picture to open that world. The pictures are frames from the game with the controls hidden. The web links also work after the offline pack is installed.

## Take a first ride

The game opens in Salt Print. Tap the world name to choose a traveler or swipe through Discover. For a fresh run in a world you’ve visited, choose **Return to start**.

| Start | Try this |
| --- | --- |
| [Sirocco · Sanaï Ice](https://unbounded.farzin-nasiri.workers.dev/?world=1799&traveler=sirocco) | Hold only **Surge**. The first gold ring carries you into Kylis Sky in about three seconds. Let go as the wing opens. |
| [Ibis · Remel Lattice](https://unbounded.farzin-nasiri.workers.dev/?world=3452207199&traveler=ibis) | Push straight forward and hold **Surge** together for about seven seconds. Stay on course through the window. Release both as the horizon opens into Samel Orrery, then bank around a moon. |
| [Kite · Neki Sea](https://unbounded.farzin-nasiri.workers.dev/?world=6534&traveler=kite) | Leave the stick alone. Hold **Kick** even as the label changes. Look down as the current lifts you, then push forward to dive. |
| [Sirocco · Reren Floes](https://unbounded.farzin-nasiri.workers.dev/?world=19195&traveler=sirocco) | Push straight forward with the slider near halfway. Skim the channel and pop off the surface. Try a low slider setting on the next entry to plunge instead. |
| [Ibis · Wind Loom](https://unbounded.farzin-nasiri.workers.dev/?world=wind&traveler=ibis) | Catch the rising gold strands. Fold the wing into a dive, then pull back briefly to trade speed for height. |
| [Kite · Amlis Sea](https://unbounded.farzin-nasiri.workers.dev/?world=5&traveler=kite) | Swim through the reef with the current. Press toward a low shelf and tap **Vault** when you can reach the lip. |

<p align="center">
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=salt&amp;traveler=sirocco"><img src="docs/shots/salt.webp" alt="Sirocco's hand skimming Salt Print in a low carve" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=wind&amp;traveler=ibis"><img src="docs/shots/wind.webp" alt="Ibis spreading a red wing over Wind Loom" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=5&amp;traveler=kite"><img src="docs/shots/sea.webp" alt="Kite swimming through Amlis Sea" width="31%"></a>
</p>

## Controls

**Steer with your left thumb.** Nudge to walk. Push all the way up to accelerate, then release to coast. Pull back to check speed or hold **Brake** to stop. In flight, braking flares the wing and pulling back raises the nose. Full forward commits to a dive, even while holding Catch.

**Tune with your right thumb.** Slide up or down for fine control, tap a point on the track, or tap either label to go straight to that end. The slider holds its setting. It controls how much the edge bites, how wide the wing opens or how much the mantle lifts you through a liquid. Tap **Jump** to clear a lip. Hold to catch air on worlds with enough lift.

**Spend the mantle’s charge.** Hold **Surge** to accelerate. To launch and boost with a single thumb, slide from Jump up to Surge. Release Surge and carve, skim, dive or ride a current to recharge. Watch the gold around the button and along the cloth.

**Cross worlds.** Hold Surge through a gold circle when it says **Cross**. Coast through to stay here. Hold the world name for another discovery from wherever you are. A first visit carries your motion. A return visit restores your last spot.

**Look around** by dragging outside the controls. At rest the camera holds the view. In motion it eases back behind you. Switch between Sirocco, Ibis and Kite from the world sheet. They share the same movement physics and retain your position and speed.

**Keyboard and mouse** support WASD or arrows to steer, Q/E or the wheel to tune, Space to jump or kick, F for Surge, Shift/B to brake and a mouse drag to orbit. N crosses into a new world, M opens worlds, L opens the lab and R returns to the start.

Touch a control to start the synth. Use the native iPhone build for the full haptic response. Turn off Silent Mode for sound. The browser uses Web Audio and vibration where available.

## Find a world again

Tap the world name, then **New world** to roll a set of laws or **Enter code** to revisit a discovery. Try [**3271682946**](https://unbounded.farzin-nasiri.workers.dev/?world=3271682946&traveler=sirocco) to feel local gravity around a cluster of moons or [**3489661085**](https://unbounded.farzin-nasiri.workers.dev/?world=3489661085&traveler=kite) to jump in a vacuum. Other addresses combine heat, turbulence, fractured terrain, ice and open liquid. Each world code is an unsigned 32-bit integer.

- A **world code** generates a complete set of laws. A **terrain seed** changes the land under the current laws. Salt Print and Wind Loom have their own slots with default seeds 421 and 136. Entering those numbers as codes generates different worlds.
- The journal keeps both starting worlds and the 12 most recent discoveries, preferring to retain marked places. **Mark this spot** saves a return point with momentum. Selecting a visited world restores your last spot and any edits. For longer-term use, save your code and export the edited world as JSON.
- **FPS → World → Reset → Apply world** loads current defaults. This matters for earlier saves that predate faults, local gravity or independent fluid properties. Back up edited laws first. Changing a seed clears the previous mark.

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
| `make qa-space` | Compare the game and reference simulation across six recursive worlds, including local gravity, collision and GPU heights. |
| `make qa-threshold` | Coast through a ring, cross with Surge and replay the Sanaï Ice route with one touch. |
| `make qa-figures` | Inspect each traveler in six actions from eight angles. |
| `make qa-wardrobe` | Captures all three travelers at rest, in motion, in profile, in flight and from the front. |
| `make qa-journey` then `make route-book` | Scrub an offline map of a ride and its captured frames. The report uses FFmpeg and includes a separate camera visibility check. |
| `make qa-endurance` | Steer through 20 worlds with the network disabled after launch. Verify every report against the local solver. |
| `make replay REPORT=ride.json` | Renders the last manual movement from a copied run report against local Metro. |
| `make help` | Lists profiling, replay and device build commands. |

Use current Safari or Chrome with WebGPU enabled. WebGPU needs HTTPS or localhost. A plain HTTP LAN IP on a phone will usually fail. For a disconnected browser session, open the deployed page online first, let the offline pack install, and reopen it in the same browser. On iPhone, the signed Internal app includes the entire game. The Dev app needs Metro. Expo Go lacks the native WebGPU module.

## Experiment

Tap the FPS indicator, or choose **Field lab** from the world menu. The lab pauses play.

- **World** edits the seed and physical laws. **Apply world** commits the changes. **JSON** copies or imports the complete signature. To reproduce an opening view, apply the signature and choose **Return to start**.
- **World → Shape of space** controls recursive solids, orbital clusters and attraction. **Fluid** adjusts depth, density, drag and freezing point. See [the field experiments](docs/TRAVERSAL.md) for controlled comparisons.
- **View** adjusts resolution, automatic scaling, draw distance, steering, follow distance, banking, field of view and reduced motion. Volume and haptics are here too.
- **Debug** switches the in-game display between Off, FPS and Live. Toggle collision, surface normals, wind, motion, chunks and level of detail independently.
- **Stats** shows the current forces, timings and geometry counts. Tap **Run 30 s test** to replay a standard ride from the start. Use **Copy run report** before resuming. Your original location, momentum and trace are preserved. For a manual run, clear the trace, resume play and return to Stats after your ride. The average and slow-frame counts cover the full ride. The graph and percentiles cover recent frames. A manual report includes the last 29 to 30 seconds of thumb commands once its history fills. Only the explicit copy action exports it. Keep the report private. No telemetry leaves the device automatically.

The [architecture guide](docs/ARCHITECTURE.md) maps each field to the code that simulates and draws it. The [test notes](docs/TESTING.md) cover the development API, timing evidence and remaining hardware checks.

## Scope

This is a traversal study. The generator combines streamed terrain with undercut rock, recursive solids or satellite clusters. Recursion depth, draw distance and numeric precision are finite. The new forces and materials are stylized. The engine does not model molecular chemistry, arbitrary topologies or full fluid dynamics. The sea has a mean collision surface with an animated optical layer. Traveler silhouettes are drawn around moving joints and cloth. Close inspection can reveal drawing seams and abrupt limb motion, especially in tight collisions or at extreme camera angles. A world code can be revisited in this generator version. Future changes to the field equations can change the view.
