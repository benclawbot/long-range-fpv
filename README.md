[![Long Range FPV • Snow Summit to Crescent Bay](docs/hero.jpg)](https://long-range-fpv.benclawbot.chatgpt.site/)

# Long Range FPV

[**Play in your browser**](https://long-range-fpv.benclawbot.chatgpt.site/) · [Games & simulations](https://project-house.benclawbot.chatgpt.site/#/games/long-range-fpv)

Choose a spot on the 32.8 × 16.4 km map and fly freely. The five numbered launches trace a possible descent from Snow Summit through Rock Saddle, Grass Ridge and Cliff Dive to Crescent Bay. Tap elsewhere on the map to create a custom launch. There are no checkpoints or timers.

## In flight

These are actual frames from the game's renderer, captured offscreen with the HUD hidden. The summit, woodland, coast and surf captures show V12; the other two are archived views. The banner uses the original Snow Summit launch artwork.

| 01 · Snow Summit | 02 · Rock Saddle |
| --- | --- |
| [![Snowy spine above the ocean](docs/summit.jpg)](docs/summit.jpg) | [![Approaching a rocky crest](docs/saddle.jpg)](docs/saddle.jpg) |
| **03 · Grass Ridge, low pass** | **04 · Cliff Dive** |
| [![A few metres above the grass](docs/grass.jpg)](docs/grass.jpg) | [![Turning toward the crescent beach](docs/cove.jpg)](docs/cove.jpg) |
| **05 · Crescent Bay** | **Off route · Western range** |
| [![Skimming a breaking wave](docs/surf.jpg)](docs/surf.jpg) | [![Snowfields and peaks in afternoon light](docs/range.jpg)](docs/range.jpg) |

## V12 · Eroded landscapes, woodland, light and coastal optics

Seven coordinated scenery upgrades: offline hydraulic, thermal and wind erosion; a photographic sky with coherently calibrated daylight and atmospheric depth; strata and slope-aware multiscale materials; ecologically placed, instanced forests with aerial canopy levels; depth-aware coast, water and waterfalls; directional edge antialiasing and restrained speed optics. The original coastline, launch grounds, waterfall routes, flight model, sound and controller settings are preserved. [Matched before/after engine screenshots and regression report](docs/v12/README.md).

## V20 · Plunging surf crests and lip spray

Selected depth- and slope-qualified nearshore crests now overturn via a single connected, horizontally displaced ocean mesh, with a curved lip and a smooth lower return. Foam gathers at the actual lip and impact transition; ballistic spray originates from the moving crease rather than random surface points. Deep ocean and shoreline swash are retained. This is a bounded visual approximation inspired by real-time breaking-wave research, not a full fluid or surf-collision solver. Original flight controls and conservative sea clearance are unchanged.

[Research, before/after and temporal evidence](docs/v20/surf-plunging-waves.md).

## V19 · Hydraulic waterfall direction and terrain material continuity

Four cascades now use a terrain-derived, gravity-driven baked hydraulic profile, with monotonically descending water levels and a shared travel-time coordinate controlling the sheet, droplets and CPU fallback animation. Fixed the old time-dependent phase reversal and local uphill terrain-following. [Waterfall research, tests and evidence](docs/v19/waterfall-hydraulics.md), [matched views](docs/v19/waterfall-before-after.jpg), [temporal frames](docs/v19/waterfall-temporal.jpg).

Alpine terrain now blends the existing scanned rock, scree, vegetation and snow through smoother slope-, elevation-, moisture- and geology-driven transitions. Medium-scale structures and finer triplanar scan detail replace giant mottled mineral patches. [Terrain comparisons and metrics](docs/v19/terrain/README.md). Geometry, ocean simulation, and V18 flight controls are unchanged.

Combined desktop (8,694 GLES commands) and compact (5,055 commands) scene replays linked all ten shaders with zero GL errors; maximum texture unit 21. Physical-device performance is not measured.

## V18 · Continuous waterfall surfaces and manual Acro throttle

Four cascades now use depth-tested moving water rather than a painted terrain ribbon, layered turbulent whitewater and separate wet banks, with fine impact spray. [Matched in-engine before/after](docs/v18/waterfall-v18-before-after.jpg), [render metrics and caveats](docs/v18/WATERFALL-V18.md).

Acro launches at 0% throttle instead of automatic hover trim. Standard spring-centred joypads adjust and hold the selected power; touch and radio input keep their absolute throttle levers. Original Mode 2 yaw/pitch/roll, rates, camera, and simulation dynamics remain unchanged. [Control regression and reference](docs/v18/acro-throttle.md).

## V17 · Fine waterfall and surf particles

Four waterfalls now have GPU stream droplets, gravity-driven splashes, and soft impact mist; clear wet-water shading reflects the calibrated sky and sun. Coastal breaking swell also emits windblown droplets and shallow-impact mist without changing V16 wave geometry or the original flight controls. [Actual native before/after frames and verification](docs/v17/README.md).

## V16 · Ocean swell and varied scanned terrain

Larger, irregular wave sets roll into Crescent Bay. The last metres of each wave dissipate into variable swash and thick lace-like foam, with smaller fingers and wet sand left behind. The GPU wave surface and original game surface-clearance sampling still share one spectrum. Nine additional CC0 photographic terrain scans distinguish mineral faces, forest floor, meadow, snow and wet/dry beach within the existing texture array. No changes to the original flight controls or camera. [V16 evidence and sources](docs/v16/README.md).

## V15 · Original controls restored

V15 restores the exact original Mode 2 controller, stick arbitration, rates, flight clock and settings from V11. The experimental alternative throttle mode is removed. The V12 scenery and V14 throttle gauge/forest crossfades remain.

## V14 · Throttle instrument and continuous woodland LOD

A compact live throttle meter occupies the lower-right HUD, moving above touch controls when they are active. The woodland renderer keeps stable tree identities, adds projected-size hysteresis and crossfades old/new detail with complementary depth-writing coverage over 0.52 seconds. Bounded transition headroom prevents abrupt eviction. Unchanged buffer slots persist; near and far selection update independently. See [validation](docs/v14/forest-continuity.json) and [matched software CPU measurements](docs/v14/forest-performance.json).

## First flight

On a phone, turn to landscape for more space between the sticks. Press **Fly now** to request full screen. If the browser blocks the request, the game fills the available window and the pause menu offers another try. Tap once to enable audio if your browser pauses the score.

Acro starts with forward speed. Center the right stick to stop rotating. The drone keeps its angle until you steer it back. Add throttle to hold height in a bank. For a gentler first flight, choose **Assisted** to enable self-leveling.

| Input | Touch or standard gamepad | Keyboard |
| --- | --- | --- |
| Throttle | Left stick up and down | W / S |
| Yaw | Left stick left and right | A / D |
| Pitch | Right stick forward to dive | ↑ / ↓ |
| Roll | Right stick left and right | ← / → |
| Pause or resume | Pause or Start | P |
| Restart at launch | Reset or Y / Triangle | R |
| Level and hover | — | Space |
| Choose a launch | Launch map or D-pad left and right in the menu | M in flight |

Hold Shift for fine keyboard turns. Touch throttle holds its last position in Acro. Acro starts at zero throttle. On a spring-centered gamepad, push up/down to adjust the held throttle; release to keep the selected power. A non-standard RC radio input retains direct absolute throttle. Press a gamepad button to connect. A / Cross starts or resumes flight.

## Save a setup

1. Open **Flight settings → Acro rates**. Choose Long range, Cinematic, Betaflight or Freestyle, or tune the center sensitivity, maximum rotation speed and expo of each axis. Adjust throttle hover position, throttle expo and deadband. Press **Apply rates**.
2. Adjust the camera tilt, field of view, time, blur, launch point, flight mode, graphics, frame target, telemetry, full screen, joypad and audio mix. The current setup saves automatically in this browser. Once terrain loads, drag Camera tilt to preview the flight view at the launch point or paused position. The mount rotates from 15° down to 90° up relative to the airframe, leaving flight controls unchanged.
3. Choose one of three slots and press **Save settings** for a separate snapshot. Confirm before overwriting. **Load** restores it. Loading a launch point while paused changes the next reset location.
4. **Transfer settings** exports or imports the current setup as JSON. Choose local music again on a new device. The file stays in the original browser’s IndexedDB. Clearing site data can erase local profiles and music.

## Rendering and flight model

The game targets 60 FPS on mobile and desktop. Adaptive graphics adjusts resolution, material sampling, sea spray and forest budgets. In a constrained budget, the compact terrain and wave rings retain the finest spacing but transition to coarser levels sooner. Choose 30 FPS for a steadier frame budget or Performance for reduced effects. Actual throughput depends on the device. CPU in the readout means WebGL 2 is unavailable and the simplified fallback is running.

The physics loop runs at 240 Hz. It integrates body-axis angular rates, rotor lag, thrust, gravity and directional drag. The curve implementation follows [Betaflight Actual rates](https://betaflight.com/docs/wiki/guides/current/Rate-Calculator). The aircraft uses an approximate long-range quad model with a 4.2 to 1 thrust-to-weight ratio. The terrain and sea enforce minimum clearance. This is a free-flight simulator with no crash damage.

### How the landscape holds together

- Terrain and ocean use nested grids. Their outside vertices line up with the next coarser ring, even when the drone crosses a grid boundary.
- Elevation uses 1/16 m samples. The shader fetches four packed values and interpolates at high precision to avoid spikes where a byte rolls over.
- Three grids sample rock scans at 0.375 m, 1.5 m and 6 m spacing. The outer grid retains the relief through 720 m before fading it out by 1,296 m. Terrain transitions interpolate between fixed 3D endpoints. Large outcrops join the ground directly. Small stones use a closed mesh with shared seams and poles.
- Rock, vegetation, snow and sand blend with elevation, slope and ground cover. Three-axis texture projection keeps detail on vertical faces. Baked sky visibility and local sun shadows approximate indirect and direct lighting.
- The ocean, spray and drone clearance use the same wave spectrum. Shallow troughs ease toward the seabed, leaving at least 28% of the local water depth beneath the surface. A thin layer of foam runs up the sand. [See the Crescent Bay low pass at 94 km/h, 6 m above the sea](docs/shoreline.jpg).
- The horizon panorama, sunlight and haze follow the selected time of day. Speed increases the blur at the edges of the view.

### Code map

| Area | Entry points |
| --- | --- |
| Menus, inputs and the render loop | [game.js](dist/game.js), [controller.js](dist/controller.js), [timing.js](dist/timing.js) |
| Drone and environment | [world.js](dist/world.js), [dynamics.js](dist/dynamics.js), [rates.js](dist/rates.js), [ocean.js](dist/ocean.js) |
| Rendering | [render.js](dist/render.js), [shaders.js](dist/shaders.js), [geology.js](dist/geology.js), [software.js](dist/software.js) |
| Map, settings and audio | [map.js](dist/map.js), [settings.js](dist/settings.js), [audio.js](dist/audio.js) |

## Run and test

From the project root, serve the included files over HTTP. No package installation or build step is required to play.

```sh
python3 -m http.server 8000 --directory dist
```

Visit [localhost](http://localhost:8000/) in a current browser with WebGL 2 and DecompressionStream. For hosting, publish the contents of `dist/` on HTTPS and preserve the relative media paths. Opening the HTML directly from disk can block module and terrain requests.

### Verification

- `node tests/flight.mjs` uses Node 24 to exercise all five launches, controls, frame pacing, save slots, mesh integrity and wave clearance.
- `node tests/geometry.mjs` checks closed edges, packed heights, terrain streaming and matched grid boundaries.
- `node tests/shore.mjs` checks wave clearance above the seabed across the coast, six low passes and a 12-second run along Crescent Bay.
- `python3 tests/check-shaders.py` compiles and links the nine shader programs on Linux with EGL and GLES 3.

### Optional asset rebuild

For the V12 erosion pass, use the exact original V11 media as input; [reproduction and validation](docs/v12/terrain-erosion.md). Do not apply the erosion pass twice to already-weathered heights. The original map baker writes intermediate files to `/tmp`. On Linux with a C++17 compiler, OpenMP, Node.js and ImageMagick installed, the following commands replace the packaged map files.

```sh
g++ -O3 -std=c++17 -fopenmp landscape.cpp -o /tmp/fpv-landscape
/tmp/fpv-landscape
node pack.mjs
```

The optional Blender script `tests/pack-rocks.py` expects the four original 1K glTF files and matching binary buffers in `/tmp/geo`, named by their asset IDs. Run it with `blender -b -P tests/pack-rocks.py` from the project root.

## Troubleshooting

- **Silent launch** — Tap the game once to allow playback. Music, rotors and wind are enabled by default. The browser may require a gesture before starting audio or full screen.
- **No controller input** — Press a button after connecting a standard gamepad, check the joypad setting and bring the game tab into focus.
- **Slow frames** — Try Adaptive or Performance, or choose a 30 FPS cap. The CPU fallback uses simpler shading and has a lower performance ceiling.
- **Missing settings** — Profiles belong to the current browser and origin. Export a setup before switching devices or clearing site data.

## Credits

- Barlow Condensed by the Barlow Project Authors, [SIL Open Font License 1.1](dist/media/OFL.txt).

- [Snowline to Surf](https://suno.com/song/96208a49-1759-48d9-9bc0-4d1f5ffa2f06), take two by xen_masta on Suno.
- [Drone rotor loop](https://freesound.org/people/qubodup/sounds/854382/) by qubodup from a DJI Mini 2 recording by Sadiquecat, CC0.
- [Soaring Clouds](https://freesound.org/people/bruce965/sounds/464108/) by bruce965, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Looped, layered and modulated with airspeed.
- Terrain textures and simplified scans from [Poly Haven](https://polyhaven.com/), CC0. [Boulder 01](https://polyhaven.com/a/boulder_01), [Rock Face 01](https://polyhaven.com/a/rock_face_01), [Mountainside](https://polyhaven.com/a/mountainside) and [Coastal Cliff 04](https://polyhaven.com/a/coastal_cliff_04).


## Waterfall routes

Look left of the initial heading from Snow Summit, Rock Saddle, Grass Ridge and Cliff Dive. Grass Ridge has the closest cascade, about 250 m north of launch. The water follows the terrain with animated foam and plunge pools. WebGL adds spray on higher detail settings. Rock and meadow textures vary across the slopes using fixed world-space projections and varying material weights.

### V21 — Desktop visual roadmap
Independent scene resolution and GPU timing; real HDR highlight headroom with conservative fallback, optional filmic grade, atmospheric haze, long-distance terrain shadows, camera appearances, moonlit night and finer grass. The original Acro input, camera mapping, baked terrain and water dynamics are protected. See the [ranked roadmap and validation](docs/v21/master-roadmap-ledger.md).
