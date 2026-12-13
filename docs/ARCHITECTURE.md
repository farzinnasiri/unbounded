# How Unbounded works

A world is a set of equations and coefficients. Salt Print and Wind Loom are two hand-chosen inputs. The Discover strip generates other inputs. Each goes through the same simulation, drawing and sound systems on the device.

## Where to start

| Change | Source |
| --- | --- |
| World parameters, validity ranges and presets | [config.ts](../src/core/config.ts) |
| Generate, revisit and name a world | [atlas.ts](../src/core/atlas.ts), [journal.ts](../src/core/journal.ts), [Destinations.tsx](../src/ui/Destinations.tsx) |
| Sample height, normal, grip and wind at a point | [world.ts](../src/core/world.ts) |
| Regional geology and undercuts | [province.ts](../src/core/province.ts), [rock sections](../src/core/arches.ts), [arch rendering](../src/render/arches.ts) |
| Snow, ice, melt and buoyancy | [surface.ts](../src/core/surface.ts), [fluid.ts](../src/core/fluid.ts) |
| Motion, contact and wing forces | [sim.ts](../src/core/sim.ts) |
| Controller semantics and touch layout | [controls.ts](../src/core/controls.ts), [Pad.tsx](../src/ui/Pad.tsx) |
| Frame pacing, suspension and GPU ownership | [game.ts](../src/runtime/game.ts), [metrics.ts](../src/runtime/metrics.ts), [timer.ts](../src/render/timer.ts) |
| Terrain tiles, GPU height evaluation and boundary stitching | [terrain.ts](../src/render/terrain.ts), [elevation.ts](../src/render/elevation.ts) |
| Draw order, mirror and lighting | [scene.ts](../src/render/scene.ts), [materials.ts](../src/render/materials.ts) |
| Sky, water and local growth | [optics.ts](../src/core/optics.ts), [sunlight.ts](../src/render/sunlight.ts), [ocean.ts](../src/render/ocean.ts), [waterLight.ts](../src/render/waterLight.ts), [littoral.ts](../src/render/littoral.ts) |
| Skeleton and cloth | [stance.ts](../src/core/stance.ts), [rig.ts](../src/render/rig.ts), [costume.ts](../src/render/costume.ts), [mantle.ts](../src/render/mantle.ts), [ink.ts](../src/render/ink.ts) |
| View, constraint solver and posing | [camera.ts](../src/render/camera.ts), [boom.ts](../src/render/boom.ts), [traveler.ts](../src/render/traveler.ts) |
| Wake history and surface strokes | [trace.ts](../src/core/trace.ts), [passage.ts](../src/render/passage.ts), [marks.ts](../src/core/marks.ts), [impressions.ts](../src/render/impressions.ts) |
| Audio and haptic responses | [contact cues](../src/core/feedback.ts), [voice synthesis](../src/core/voices.ts), [mix](../src/runtime/sound.ts), [device feedback](../src/runtime/feedback.ts), [iOS module](../modules/tactile/ios) |
| Wind and cloud rendering | [air.ts](../src/render/air.ts), [clouds.ts](../src/render/clouds.ts) |
| On-device test ride and fixed gesture sequence | [trial.ts](../src/runtime/trial.ts), [ride.ts](../src/core/ride.ts) |
| Manual run recording and development playback | [recording.ts](../src/core/recording.ts), [replay.ts](../src/runtime/replay.ts), [take.mjs](../scripts/take.mjs) |
| Diagnostics, test control and repeatable observations | [Lab.tsx](../src/ui/Lab.tsx), [probe.ts](../src/runtime/probe.ts), [TESTING.md](TESTING.md) |

## Addresses and laws

A version 4 signature contains a terrain seed, a family, 23 scalar laws and an optional discovery code. The parser accepts finite values within the published ranges. The coordinate system uses metres, seconds and Y up. A bearing of zero points along −Z and 90° points along +X.

A discovery code in 0…4,294,967,295 seeds a sequence of formation properties. Gravity and temperature affect gas retention. Heating, rotation, pressure and available volatiles influence the wind and atmospheric circulation. Rock strength, geological stress, age, erosion and geothermal activity influence relief and undercutting. Cold and salinity affect whether available water can form a sea. The result is an ordinary editable signature. The region name describes the result. It never picks a physics routine. These relationships are stylized approximations for traversal.

A code starts with a matching terrain seed. Changing the seed alone keeps the laws fixed. Use the complete signature to share an edited world. The version describes the data format. It cannot guarantee the same image after a change to the generator or renderer. Older saves acquire the missing surface laws from their preset. Pre-v3 addresses keep zero regional uplift, and pre-v4 addresses keep zero undercutting. Reset in the lab regenerates the preset or discovery from the current equations.

The two preset slots and up to 12 discoveries are held in a local journal. Visiting a discovery moves it to the front. When the journal fills, the oldest unmarked discovery goes first. If every older page has a mark, the oldest of them is evicted. Last positions and marks preserve motion and trim with height relative to the ground. A restored spot starts a new transient trail. Use a fresh replay for frame comparisons. Browser arrivals can select a code or preset and a traveler. They reuse local edits and saved poses, then remove only those two URL parameters so a reload can follow later choices.

## From a seed to a landscape

1. Six seeded harmonics interfere inside a warped domain. Wind bearing, density and speed set the large-scale shear. Smooth lattice noise perturbs resistant beds. Gravity compresses loose relief more than hard rock. A larger regional field folds, lifts and erodes the landscape and forms volcanic bowls.
2. The signed elevation before surface clipping is the **bed**. Negative beds fill to a datum. Temperature, precipitation, salt, geothermal heat, altitude and slope determine local brine, ice, powder, melt and exposed stone. The same variables change friction, edge response, surface colour, roughness, spray and the sound of contact.
3. In suitable rock, a spatial hash generates undercut formations. A bounded 13 × 13 cache keeps the local cells. Each arch uses 80 longitudinal sections with elliptical cross sections. The render mesh samples those sections, while collision and wind query the section between samples. A horizontal point can now have a floor, the underside of an arch and an upper walking surface. Passing a height to `World.height` lets the caller select the supported layer. `arches.column` exposes the rock interval. The section returned by a field query is scratch storage. Copy values needed after the next query.
4. Solar heating sets the strength of tilted thermal cores and descending return flow. The local slope steers part of the wind along a ridge and part upwards. A cliff can block wind even where the ground under the traveler is level. In dense air the field therefore samples ahead at two distances set by the wavelength and compares these heights with one sample upwind. A high face slows the approaching wind and turns it upwards. The flow sinks more gently on the far side. Above the crest this contribution disappears. Openings concentrate the flow. Wing, cloth, local streamlines, clouds and particles respond to that field. In water, the current changes with depth and topography.
5. The launch search scores real positions and headings for a readable approach, open ice, a submerged shelf or a slope. It leaves the land unchanged. The controller supplies no automatic drive. An arbitrary set of laws may produce a difficult starting position.

Erosion is a static approximation. The airflow and current are sampled vector fields. Channels do not evolve and the engine does not solve the full fluid equations.

<p align="center">
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=6534&amp;traveler=kite"><img src="shots/crest.webp" alt="Kite riding from Neki Sea into the wind" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=6&amp;traveler=sirocco"><img src="shots/caldera.webp" alt="Sirocco above a thermal vent in Kyla Caldera" width="31%"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=40&amp;traveler=ibis"><img src="shots/ice.webp" alt="Ibis skating across a frozen shelf in Miono Ice" width="31%"></a>
</p>

The same simulation supports a launch from water into rising air, gliding over hot terrain and skating over ice. Each picture opens the corresponding discovery.

## Simulation

`src/core` runs without React, Three or the DOM. A 120 Hz accumulator advances the simulation, with at most 100 ms of catch-up after a stall. Excess time is recorded as dropped. The display interpolates between the previous and current poses, taking the short arc across the yaw boundary. Touch identifiers and keyboard state live in a mutable controller. React draws the controls, menu and sampled HUD.

### Support and steering

The left pad supplies a bounded drive force. Light pressure walks and full pressure sustains a run. Releasing it removes the drive. The vertical slider changes edge coupling and friction. Steering rotates the velocity in the tangent plane before transferring it to the next normal. Contact accounts for actual height changes when computing the new speed. Powder has higher lateral bite and speed-dependent plough resistance. Ice has less grip and a lateral skating stroke. Stone and molten material dissipate more energy. A coat of liquid brine lets the traveler carry speed across the pan.

Curvature, gravity and aerodynamic load determine when contact releases. A small compliance suppresses microscopic hops. A buffered jump spends one impulse on takeoff. Holding the button can open the wing. Sustained altitude requires airflow or a trade of kinetic energy. On a near-vertical face the traveler slides, can push away and cannot stand still with full traction. Hard landings search for the first crossing of the surface. The arch solver checks the traveler's vertical extent, resolves the inward normal component and spends the remaining motion along a pier. Position corrections account for work against gravity. A valid supported point can serve as a recovery location if state becomes invalid.

### Air and water

Air density, lift and slider position determine how far the fabric opens. Relative air velocity sets aerodynamic pressure. A bank rotates the lift normal, a dive reduces incidence and pulling back increases it. Brake flares the fabric broadside for drag. The wing unloads as a climb steepens. A pressure limit feathers it to avoid turning a pull into an accidental loop. Lift turns the air-relative velocity without increasing its magnitude. Quadratic drag reduces it. Two gravity half-steps and a midpoint displacement keep unpowered still-air flight stable. Wind, ground drive and jumping can supply energy. Gravity converts height into speed. Force readouts are accelerations in m/s².

A positive liquid inventory can create a navigable sea. Immersion ramps across the body around the mean surface height. Trim changes displaced volume, forward pressure adds a directed stroke, Kick adds upward thrust, and resistance acts on velocity relative to the current. Air and water forces change continuously at the interface. Kick authority disappears as the traveler emerges. A swimmer who presses Kick with both feet against a steep shore gets one impulse along the surface normal. A second push requires releasing the control and a fresh foothold. The ripples are optical. A plane supplies the water level used by the integrator.

### Traces

A 53-section history at 60 Hz stores the quick wake, spray and wingtip strands. Each boot independently deposits pigment using load, contact material, speed, sideslip and impact. Lift a foot and its track breaks. [Marks](../src/core/marks.ts) retains at most 1,280 stroke segments on a separate clock. A short-lived cut in brine gives way to longer pressure grooves in ice and snow. The renderer projects these marks into a local target shared with the cast shadow. Upper and lower tracks are stored separately so a trail on a bridge cannot appear on the ground below.

## Rendering

[Expo](https://docs.expo.dev/develop/development-builds/introduction/) hosts the application. The native entry imports the WebGPU bindings before Three reads the GPU globals. [react-native-webgpu](https://wcandillon.github.io/react-native-webgpu/docs/integrations/three-js) supplies a native canvas and display-paced callbacks. Web uses a browser GPU canvas. Both paths use Three's WebGPU renderer, TSL and custom WGSL. There is no WebView, external texture download or simulation server.

### Streaming

A square of eight by eight tiles follows the traveler. Each tile has 24 × 24 cells at 0.15625 m pitch. Outer rings double the spacing, remove the central four by four tiles and snap in two-tile increments. The default 1,250 m draw distance needs 400 patches. The largest setting needs 448. Frustum tests include a reflected view when needed. The renderer batches the visible tiles into one instanced draw per pass.

A compute pass evaluates new slots. Every tile shares world coordinates and includes a two-sample halo. Outer vertices converge to the parent triangle before the grid changes. A per-instance border mask stitches odd edge vertices onto the coarser neighbour. The CPU evaluator uses double precision for collision, and the GPU kernel uses float32. Between vertices the triangle approximates the continuous field. The boot probes interpolate the nearest rendered triangles to place the soles. Modify the CPU and GPU evaluators together and run the [readback survey](TESTING.md) after changing a field equation.

Rocks use their own section meshes so a person can travel under, around and over them. A rolling grid of small patches places plants, ice crystals, basalt and submerged fronds from the nearby slope, exposure, surface and immersion. The patches renew gradually and the stream reuses their buffers. Only a small neighbourhood of this detail is visible. The small growth is decorative and bends as the traveler passes.

### Ink and light

A reusable paper texture supplies filtered marks at four scales. Altitude, slope, direct light and bed exposure set colour bands and etched contours. The dome and distant terrain sample the same sky along a viewing ray, including cloud pigment and volcanic haze. [Water and air](../src/render/waterLight.ts) filter light according to the distance travelled through each medium. A swimmer sees air behind the water. A traveler flying over an island sees water behind the air. Compositing the two in that order keeps the shore from looking pasted on the water. The rock and the sea sheet use the same aerial haze and ridge shadow. The surface sheet and rock use horizontal range for that fade, so an updraft cannot expose the edge of the streamed seabed. Suspended dust and water pigments vary with the local laws. A sun-aligned scan stores horizon height and blocker distance. A second projection accounts for arches and their openings. The floor, sea, rocks, clouds and traveler sample the same local light.

Wet basins use a reduced-size reflected view with a tilted virtual camera and a depth mask. Real and mirrored travelers use the same pose. A landing in brine sends a pair of receding rings out from the impact position. The initial strength uses the incoming normal speed. The radius follows the shallow-water speed for an effective 47 cm layer at local gravity. A sea also applies absorption and scattered light along the underwater portion of each viewing ray. Caustics, drifting bubbles and rippling refraction reveal motion above the swimmer.

An offscreen 768 × 768 texture holds nearby pressed tracks and the projected traveler silhouette. The ground shader limits the lookup to the affected footprint. Contact and cast shadow follow the articulated body and wing. The marks are pigment and shading on the surface. Collision geometry stays unchanged.

Wind streamlines integrate in both directions from stable spatial cells. For one of every four strands the placement pass tests four positions against the actual field and takes the strongest rise. This makes updrafts easier to see. Warm, damp valley floors grow reeds that bend with that same wind. Their roots land on the fine terrain lattice. Bare ice and saturated salt flats stay open. Each station stores three vector coefficients for the curved section across its width. The vertex shader reconstructs the ribs. One instanced draw per veil pass uses visible strands, sorted back to front. Travel time along each curve drives the moving highlights. Cloud tufts use humidity and projected lighting. Newly entered cells are woven gradually. [Weather](../src/render/weather.ts) draws the overlapping veils with a dedicated depth pass using the same terrain and rock geometry. Ink, dust and rock keep their full resolution.

### Traveler and camera

Sirocco has a sun disc, asymmetric sail, exposed arms and indigo trousers. Ibis has a broad hat, crescent, pennant and a long folded mantle. The hat and the pennant share the projected crown point, so they stay connected when the camera orbits. Kite has a pointed hood, suspended halo, gold lining and two streamers. The choice is a view option. The simulation sees the same traveler mass, reach and wing response.

A shared rig poses the feet, pelvis, knees, spine, head, shoulders, elbows and hands. The leading knee compresses and the trailing leg extends as the body banks. Load and support determine stance. The arm and leg solvers preserve segment length. A planted foot limits hip height. Near an arch, the signed distance to the local tangent plane at shoulder height tells the rig when to duck and which shoulder to pull back. The neck turns with the gaze while keeping a fixed distance between the upper spine and head. A variable-width brush tessellates garment and anatomy strokes into a reused indexed buffer. The drawing keeps joint depth for terrain occlusion and changes as the camera moves around the figure. The time to contact uses velocity into the slope. The boots return to the same contact points that draw the tracks while the mantle can still be open. It follows hand and shoulder anchors, and the lift at each tip follows the local span of the taper. Wind, lateral acceleration, speed and trim change the hem, pleat shading, pennants and wing tension. Each costume uses a distinct cut. The figure is one draw per view.

A cliff can leave several metres of clearance below the feet and very little room beside the shoulder. The rig projects vertical clearance onto the surface normal and uses the closing speed to fold the mantle before contact. In a narrow cut, a second height sample limits the lean toward the opposite bank. The wing trails use the same fold. Steep impacts throw a bounded spray of grit from the point of contact, carried by wind and gravity.

The camera follows a filtered blend of facing and velocity, then anticipates the current turn. During a glancing approach to a cliff, the camera looks along the face in the direction of the traveler's cross-slope speed. A held drag or reduced motion disables this prediction. Dragging the open scene orbits freely. At rest it holds the chosen angle. In motion it recentres after a short delay. Terrain samples guard the eye-to-shoulder segment. Near an arch, obstructed intervals of camera elevation define candidate views over, through or around the rock. Prediction and turn limits reduce sudden changes in scale. The view widens with speed and acceleration. A landing uses the same compression envelope as the knees. Air-relative motion stretches sparse peripheral flecks while the centre stays sharp. Reduced motion removes dynamic field of view, roll, the landing impulse and the strongest speed cues.

### GPU lifetime and timing

**Lifetime.** [App.tsx](../App.tsx) owns a single game session. Start and world changes warm shaders and draw the first frame before exposing controls. Menus and backgrounding stop the simulation and cancel active touches. Scene disposal releases buffer attributes, materials, targets, geometry and compute state. Graphics quality and adaptive resolution affect rendering only. The lab separates animation callbacks, physics ticks, render submissions, sampled GPU spans and estimates of tracked GPU memory.

**GPU timing.** The renderer samples [WebGPU timestamps](https://www.w3.org/TR/webgpu/#timestamp) every fifteenth submission when the device supports them. On the M4, some of the final colour pass overlaps the world pass. Summing individual durations counted that overlap twice and caused needless resolution drops. The [timer](../src/render/timer.ts) subtracts the earliest start from the latest finish in a single submission. It allows one asynchronous readback at a time and ignores results that arrive after a reset. The span includes gaps between render passes and excludes independent terrain compute and OS presentation. The report also includes per-pass measurements under `gpuPassMs` when available. They overlap and cannot be summed.

The timer temporarily installs timestamp writes on the active renderer through Three 0.187's `initTimestampQuery` hook. It leaves compute descriptors untouched by timing and restores the original hook after the draw. On a Three upgrade, verify that the active passes at each quality still yield timestamps. If the hook or the device feature is missing, Stats shows an unavailable reading and the resolution controller uses submission cadence.

## Sound and touch

The simulation exposes the load in multiples of gravity, signed lateral acceleration, speed change and normal impact velocity. These drive the drawing, camera, contact cues, sound and haptics. The input controller supplies separate engagement and detent events. The slider follows relative vertical travel. A tap sets a level directly. Only a completed touch can commit a tap, so a system cancellation cannot change the tune. Releasing a drag keeps the setting. The jump and brake buttons engage separately. Each pointer retains its assigned role, so crossing over a second control does not steal it.

[ContactCues](../src/core/feedback.ts) runs at 120 Hz. It uses separate engage and release conditions for the leading edge, dive, lift, canopy opening and pullout. A landing is measured against the ground normal. A tangential skim and a hard fall onto the same slope should sound different. A minimum interval and a ground check keep a long turn or a thermal at touchdown from retriggering on every tick.

[Soundscape](../src/runtime/sound.ts) uses the common subset of Web Audio and [React Native Audio API](https://docs.swmansion.com/react-native-audio-api/docs/other/compatibility/). The game synthesizes source buffers at startup, including coloured noise, brass, grit, steps and cloth. Five filtered layers follow airspeed, proximity, slip, material and tension. A pair of harmonic voices responds to pressure and lift. Sparse cue sources reuse eight gain nodes. Controls update at most 30 times per simulation second. The audio thread interpolates between them. The master has a soft limiter and a sampled peak meter. The iOS audio session uses [ambient mode](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/ambient). The graph starts on player input, fades for the menu, suspends in the background and closes with the game. There are no downloaded tracks or microphone inputs.

The [iOS tactile module](../modules/tactile/ios) runs [Core Haptics](https://developer.apple.com/documentation/corehaptics/chhapticengine) on a serial queue. A detent has a sharp transient, a pullout has more weight and a substantial impact adds a short soft tail. Hardware feedback can be switched off independently of sound. Expo Haptics supplies the native fallback. The web path checks for vibration support. A dispatched cue or a simulator screenshot cannot verify what a player feels.

## Repeatable rides

The lab's test uses the player's current world and view options. A fresh simulation, timing window and fixed clock share the existing landscape and GPU resources. The test replays half-second thumb positions selected by simulation tick. The last display frame can span the end of the sequence, so simulation stops at exactly tick 3,600. The normal save path skips the temporary simulation. Resume and Cancel both restore the original player, trail and timing history. The camera re-centres as play resumes. Copied reports identify the gesture recipe and include a sample of resolution, tracked memory and submission cadence for each second.

During normal play a separate local ring buffer holds four double-precision controls per simulation tick and a checkpoint each second. It occupies about 113 KiB plus 30 short pose records. A manual copy keeps the oldest intact checkpoint and compresses identical inputs into runs. A development client can step from that checkpoint without reapplying steering sensitivity. A test ride uses its published gesture recipe instead and leaves the manual history alone. A report contains neither touch coordinates nor a recording of the screen, microphone or keyboard.

## Engineering references

The short path from scene to repeatable test follows the development examples in [Purrkour](https://expo.dev/blog/purrkour-webgpu-typegpu-game-expo-three-days). Its development hook suggested exposing state, projection and repeatable control from the running game. The [TILANG engineering discussion](https://www.reddit.com/r/threejs/comments/1xnak45/i_built_a_scooter_math_battle_through_bali_in/) informed the spatial batching, reduced-size mirror and shader warm-up experiments. Studying [Bone Tide](https://reczkok.github.io/typegpu-adventure/) informed the pass budgeting and pixel limits. The measurements in this repository come from Unbounded itself.

The [Burnout 3 track designers](https://blog.playstation.com/archive/2017/08/31/classic-levels-deconstructed-burnout-3-takedowns-blistering-alpine-track/) describe how landmarks passing through peripheral vision amplify speed. A [study of perceived velocity in racing games](https://eudl.eu/pdf/10.1007/978-3-319-55834-9_14) found that a wider field of view increased perceived speed in its test, while strong blur reduced it. Those results motivated the peripheral spray and dynamic lens. We keep the centre crisp enough to judge the next rise. Speed in an open basin is still a playtest question.

[Snowman's discussion of cape braking](https://builtbysnowman.medium.com/the-creative-minds-behind-layas-horizon-1386695e33af) suggested giving flight a usable slow control. Unbounded applies drag to the opened wing and retains the slider setting when the thumb lifts. [Nicolas Fournel's wind synthesis example](https://media.gdcvault.com/gdc10/slides/Fournel_Nicolas_ProceduralAudioForVideoGames.pdf#page=25) informed the filtered noise sources. Apple's sessions on [audio and haptics](https://developer.apple.com/videos/play/wwdc2019/810/) and [handheld controls](https://developer.apple.com/videos/play/meet-with-apple/243/) informed the timing of the pulses and placement of both pads.
