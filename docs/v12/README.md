# Long Range FPV V12 — landscape realism pass

This is an integrated scenery update to the existing civilian FPV game, not a replacement map or flight model. It extends the first V12 experiment across all seven requested areas. All images are actual game rendering, with the HUD hidden.

| Area | Implemented |
| --- | --- |
| Mountain geometry | Offline hydraulic transport and deposition, thermal talus redistribution, and wind erosion over the existing world and horizon. All three packed heights updated consistently; no added runtime simulation. |
| Lighting and atmosphere | 360° photographic sky derived from an actual 4K CC0 HDRI, separate directional sun, hemispheric indirect lighting with measured sky irradiance tint, updated baked horizon occlusion, two-band altitude-dependent aerial perspective. Existing display-referred framebuffer. |
| Geological materials | Stone/scree/soil/grass/snow based on slope, altitude and coherent mineral regions, correctly anchored triplanar scans and normal maps; rocky strata and wetness. |
| Woodland | 791,722 packed ecological tree positions and 276,741 packed hierarchical stand records, original source meshes for near trees, textured side/zenith silhouettes for wider views, hierarchical groups in the distance and bounded instancing; no flight or collision changes. |
| Terrain texture scale | Existing CC0 scanned texture arrays, plus 1024px source-derived near scans, independent macro and fine detail; mipmap gradients and quality-bounded sampling. |
| Ocean, coast and waterfalls | Depth/view-dependent water color, shallows, Fresnel response, broken shoreline foam, wet beach, varied moving waterfall flow and pool spray. Existing wave geometry and spectrum retained. |
| Camera optics | Directional edge AA replaces isotropic softening; mild lens distortion, less vignette, detail-preserving peripheral speed smear and highlight rolloff. No extra full-screen pass. |

The original shoreline/seabed, launch grounds and waterfall courses remain intact; all terrain changes are baked offline. No changes to the flight model, input controls, music, map extent or stored settings. The reduced-detail preset/low adaptive scale uses compact terrain and ocean rings with the same closest spacing and lower vertex counts.

## Matched production renderer views

Each comparison uses the same absolute camera position, orientation, lens, time of day, quality and animation time. These frames are actual WebGL draw streams executed in native Mesa GLES, not AI-generated images or Blender mockups.

- [Snow Summit](summit-before-after.jpg)
- [Grass Ridge](ridge-before-after.jpg)
- [Cliff Dive](cliff-before-after.jpg)
- [Crescent Bay](bay-before-after.jpg)
- [Forested valley](forest-low-before-after.jpg)

## Reproducibility and provenance

- [Terrain erosion and guards](terrain-erosion.md) and [bake statistics](terrain-erosion-bake.json)
- [Terrain materials](terrain-materials.md), [scanned near materials](near-material-sources.json)
- [Photographic sky source](sky-source.json)
- [Vegetation geometry/material sources](vegetation-sources.json), with MIT license files
- [Native software renderer measurements](benchmark.json) — not hardware FPS; Windows integrated graphics still needs device validation.

The high-detail native software median of the five scene medians moved from 115.31 ms to 144.38 ms at 1280×720; the Performance comparison at 832×468 moved from 86.55 ms to 57.98 ms with the compact mesh and bounded material/vegetation detail. These are software-renderer timings, not hardware FPS, and concurrency/CPU load can influence them. [Performance measurements](benchmark-performance.json).

Validation: 40,000 flight steps; 98,568 rock samples; 291,192 water samples; 27 foliage scenarios; 481 daylight states; 9 linked GLES shader pairs; 8,531 high-detail and 7,744 Performance native GLES commands without GL errors. The terrain-specific guards and seam checks are documented above.

Native replay tests the actual output of the production render path on a headless EGL GLES context. For physical PC performance use the in-game Adaptive or Performance mode and measure frame stability on that device.
