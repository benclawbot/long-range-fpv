# Long Range FPV V21 — ranked visual roadmap

Scope: visual rendering of the existing fictional 32.8 × 16.4 km landscape.
The original radio/gamepad, Acro flight dynamics, throttle arbitration,
camera mapping and terrain geometry remain protected. No new real-world flight,
radio, navigation or guidance functionality is introduced.

| Rank | Result | Evidence / follow-up |
|---:|---|---|
| 1 | Existing + improved budget | 13 camera-centred geomorphing clipmap rings, fixed edge morphs, GPU-timed independent scene resolution. No disruptive CDLOD rewrite. |
| 2 | Existing | Baked world, coast and distant elevation data, erosion and terrain masks. Fictional geography intentionally retained; surveyed real-world DEM pyramid is not represented as implemented. |
| 3 | Existing | 80–125° configurable virtual FOV, original camera tilt and speed-dependent optical flow; defaults unchanged. |
| 4 | Implemented optional | Digital HD, simulated analog film and recorded wide appearance. Default Digital was pixel-identical in isolated matched graphics tests. |
| 5 | Existing + improved | Existing telemetry and throttle gauge retained; optional clean recording readouts, never hidden by default. |
| 6 | Cosmetic only | Optional analog video styling. No signal/radio/coverage simulation or real-world navigation functionality. |
| 7 | Optional desktop | Approximate spectral atmospheric LUT, coherent sunlight, new valley haze; shader-default specialized to omit the atlas and extra sampler. Validated native matched views. |
| 8 | Existing | Scanned terrain material array, land-use masks, erosion and world-anchored detail retained. No invented real geographic land-cover attribution. |
| 9 | Existing; rejected experiment | Distant outer clipmap and camera-relative projection already present. Far-only curvature trial was visually negligible; kept original geometry/projection rather than adding divergence. |
| 10 | Optional desktop | Non-periodic cloud shading and thin localized valley mist; higher software cost, default off. Not full volumetric scattering. |
| 11 | Optional desktop | 436 m near shadow plus independent cached 3 km and 12 km terrain shadow bands in a 2560² depth atlas. Same sampler; extra refresh passes only. Fallback at unsupported texture-size cap. |
| 12 | Existing | 791,722 compact tree roots in 256 m cells, stable hysteretic crossfades between detail tiers. Geometry and lighting remain consistent. |
| 13 | Deferred | No geographically mapped structures claimed for the fictional terrain; authored scale cues retained. |
| 14 | Implemented | Genuine RGBA16F linear HDR when supported; neutral photographic shoulder and optional Filmic grade with bounded light adaptation. RGBA8 fallback verified pixel-identical against V20 solar view in isolated test. Not full ACES/AgX or measured exposure. |
| 15 | Existing + optional | Original speed blur and prop overlay; optional analog cosmetic texture, reduced-motion setting honored. No new physical camera/flight mapping. |
| 16 | Existing | Fictional scene obstacles and scale cues; no collision/flight modifications. |
| 17 | Existing | V20 true curved breaking waves and V19 gravity-directed waterfall hydraulics. Original source/geometry and regression evidence retained. |
| 18 | Implemented | Two curved tapered grass ribbons per cluster replacing pointed strips, varied shaded pigments; +5,000 triangles at highest near-ground detail, no draw or sampler additions. |
| 19 | Existing / deferred | Existing animated water, wind and woodland scenery. New wildlife density and settlement life require separate authored design and budgets. |
| 20 | Implemented optional | Scenic night preset, moon and stars independent of the original clock and flight settings. |

## Cross-cutting efficiency and AA

Independent output/scene resolution, native desktop tiers, asynchronous GPU timers,
no-timer rollback tests, capability-aware HDR and optional BC7 terrain-color
storage. Two color maps use 16,777,280 bytes instead of ~67.1 MB with RGBA8 mips
(~48 MiB saved). Nine native matched/moving views: worst PSNR 52.52 dB, max
mean RGB error 0.231/255. The 16 MB optional extra download and lack of a
physical integrated-GPU benchmark warrant default-off. Source maps remain.

Increased cap-aware anisotropy for terrain material samples; existing directional
AA retained. High-speed 75%-scale sharpening test worsened both spatial and
temporal reference errors. No RCAS or TAAU is claimed; a valid temporal system
requires motion vectors, history rejection and disocclusion validation.

Native Mesa and Chromium software rendering demonstrate execution/correctness,
not actual PC or mobile FPS. Report physical hardware FPS only after measuring
it on the device. Original source/hash regression gates run before publication.
