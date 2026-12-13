# Traversal field notes

A good test of a discovery is whether you choose a different line through it on the next attempt. An especially useful pair is [Sanaï Ice](https://unbounded.farzin-nasiri.workers.dev/?world=1799&traveler=sirocco) and [Remel Lattice](https://unbounded.farzin-nasiri.workers.dev/?world=3452207199&traveler=ibis). In one, accelerate straight across the mirror. In the other, keep the nose down over a folded bed. Both have a reachable opening that carries you somewhere else if you keep Surge engaged. The challenge is to read the next horizon before spending the rest of the charge.

<p align="center">
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=734&amp;traveler=sirocco"><img width="31%" src="shots/arch.webp" alt="The glint of a ring under a rock bridge"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=wind&amp;traveler=kite"><img width="31%" src="shots/dive.webp" alt="Kite curling into a dive in Wind Loom"></a>
  <a href="https://unbounded.farzin-nasiri.workers.dev/?world=3271682946&amp;traveler=sirocco"><img width="31%" src="shots/orrery.webp" alt="A cluster of satellites over a blue mirror"></a>
</p>

## Three experiments

### Find the skim speed

Open [Sami Prism](https://unbounded.farzin-nasiri.workers.dev/?world=2853008715&traveler=kite). A low freezing point keeps the ocean liquid in a very cold world. At an eighth of the reference density, the fluid provides little support at low speed. Approach shallowly with trim halfway up. Try crossing on stored momentum, then repeat with Surge. To change only the liquid, open **FPS → World → Fluid**, change **Fluid density** to 1.00× and apply. The temperature, gravity, terrain seed and light remain the same. Reset in the lab to return to the original signature.

For an exact comparison, `make qa-space` enters the liquid eight centimetres above its mean level at x = z = 0. The traveler faces −Z, descends at 1.5 m/s and applies trim 0.6 from the first tick. Neither the stick nor Surge contributes thrust. Chrome and WebKit produced the following results after 240 ticks. Height is measured at the feet.

| Forward entry speed | Relative density | Height after two seconds | Result |
| ---: | ---: | ---: | --- |
| 20 m/s | 0.128× | −6.41 m | Underwater |
| 30 m/s | 0.128× | −0.17 m | Skimming |
| 20 m/s | 1.000× | −0.09 m | Skimming |

Fluid density changes displacement and dynamic pressure. Fluid drag controls how much speed is lost to relative flow. The freezing point, salinity and temperature determine whether there is liquid to enter. The model abstracts these properties. It has no chemical species, boiling curve or pressure-dependent phase diagram.

### Reverse the pull

Open [Velis Orrery](https://unbounded.farzin-nasiri.workers.dev/?world=3271682946&traveler=sirocco). Fly past one side of the nearest large sphere. Follow the small strokes to find the rising arc. In **World → Shape of space**, flip the sign of **Attraction**, leaving **Roundness** and **Recursion** alone. Repeat the flyby from the start. The field bends the trajectory the other way. The orbital air current retains its direction.

To isolate the pull, reduce air density and wind to zero. [Zami Lattice](https://unbounded.farzin-nasiri.workers.dev/?world=3489661085&traveler=kite) already has no air. Build speed on a surface and jump. The wing has no medium to load against. In a separate [still-air test](../tests/recursion.test.ts) the sign of the well changes the deflection while the total of kinetic energy, background potential and local potential stays within 10⁻⁷ J/kg over two seconds.

### Compare three ways to leave the ground

- In [Reren Floes](https://unbounded.farzin-nasiri.workers.dev/?world=19195&traveler=sirocco), meet the shelf from below at swimming speed. Push toward a low edge. When **Vault** appears, tap it. Watch the leading hand and trailing knee. On a tall vertical face the same contact can push you away.
- In [Neki Sea](https://unbounded.farzin-nasiri.workers.dev/?world=6534&traveler=kite), hold Kick from the opening view. The water stops pushing after the breach. A local current takes over. Turn off wind and convection, repeat and compare the peak height.
- In [Wind Loom](https://unbounded.farzin-nasiri.workers.dev/?world=wind&traveler=ibis), dive under a ridge and pull back to convert speed to altitude. Ride the warm strokes of rising air. Try braking during the same pull to feel the loss of speed.

## Drawing motion

The footage review called out three failures. During a jump the feet looked planted and the camera followed the head too closely. During a dive the wing folded while the legs hung vertically. In water the open sail hid most of the stroke. The revised performance starts with a line through the hips, shoulders and head, then solves where the hands, feet and cloth can reach.

| Traveler | Weight and movement | Shape to look for |
| --- | --- | --- |
| Sirocco | Shoulder first, compresses into a carve, one hand low, outside leg driving through | A sun-marked sail with a broken trailing edge and dark lining |
| Ibis | Rides a long edge, gathers the ankles in the air, opens into a broad bank | Disc brim, crescent and a single long pennant |
| Kite | Leads with the hips, tucks the legs into a hook and opens quickly | Short folded poncho, tipped hood and a split tail |

![Ibis, Sirocco and Kite seen at rest, carving, jumping, diving, gliding and swimming](shots/travelers.webp)

Rows show Ibis, Sirocco and Kite. Each column uses the same physical state for all three travelers. These are crops from `make qa-figures`. The test camera can orbit while the pose remains fixed.

They use identical controls and physical coefficients. A change of appearance keeps the rider's speed and the world's response. Different poses and cuts carry the acting. Changing the camera reprojects the same skeleton, contact points and cloth. Depth-tested ink, tapered outlines and broad light planes keep a drawn silhouette from the rear and the side. The art is generated at runtime. There is no character texture pack, motion capture file or pre-rendered landscape.

[Sony Pictures Imageworks on linework](https://www.imageworks.com/our-craft/feature-animation/movies/spider-man-spider-verse) informed the use of marks attached to a moving rig. [Naughty Dog on analog climbing](https://blog.playstation.com/?p=370798) informed the choice to find a reachable handhold. [Giant Squid on the underwater camera](https://giantsquidstudios.com/Camera-Control-in-ABZU) informed the decision to offset a steep dive from the line of sight. The camera, contact and input continue to update while a drawn pose holds.

## What to look for on a phone

Try a tall jump on ice, a tight bank against a cliff, a close pass under a deck and a dive back through a waterline. Drag the view around the traveler as you do it. The main risks are a sudden elbow or knee reversal, a piece of cloth crossing the body, camera compression near a wall, or a gap while the GPU prepares a new world. A short crossing temporarily holds an image of the departing landscape. The destination runs live. The formations themselves are stationary.

The most useful evidence for a bad turn is **FPS → Stats → Copy run report** immediately afterward. A manual report keeps about the last 30 seconds in the current world. For problems at a crossing, also record the display and note the departing code. See [testing](TESTING.md) for replay and [architecture](ARCHITECTURE.md) for the air, contact and drawing paths.
