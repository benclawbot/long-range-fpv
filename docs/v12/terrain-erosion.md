# Terrain erosion, geology and baked lighting

The prior terrain already had procedural ridges, fractal gullies and glacial cirques, but no runoff/sediment exchange, thermal mass transfer or wind deposition. This pass starts from the exact original V11 elevation packs (commit `98b8510b8256cad1eccfe6bb7ef7f277cd7bbe17`) rather than replacing the world layout.

- A continuous 16 m world erosion grid and a 64 m extended-horizon grid are computed once, offline. Nine hydraulic passes distribute rainfall downhill over weighted neighboring directions. Water carries sediment, erodes exposed material when carrying capacity exceeds sediment, and deposits excess when the slope decreases. Flow is topologically ordered to keep tributaries connected. Excavation, deposition and exported sediment are recorded per pass.
- Eight thermal/weathering passes move loose material down slopes above an elevation-dependent angle of repose, conservatively between neighboring cells. Five aeolian passes remove exposed dry crest material and deposit fines in the lee of the prevailing WSW wind. These are approximate landscape-shaping processes, not measured climatic timescales or geotechnical predictions.
- The same world-coordinate delta is sampled by all three native height packs (8 m playable world, 3 m coast, 64 m horizon), smoothly blended across both terrain boundaries. Only the delta is lightly filtered. It is quantized to the existing 1/16 m height layout with no added runtime draw calls, geometry subdivisions, or texture units.
- Original coastline/seabed and all original height samples at or below 24 m are unchanged bit-for-bit. Smooth guard collars preserve the five launch grounds and four existing waterfall courses. All changes are baked into the existing elevation assets and used through the original terrain loading path. No flight controls or dynamics changed.
- Slope, local rock strata, incision and deposition derive the mineral/scree/alpine color variations; still-green grassy biome and bright snow channels preserve existing material mask semantics. The updated normals, horizon-occlusion and sky visibility plus baked color map are derived from the resulting height fields, using original directional lighting's bake. All albedo JPEGs retain the original 4:4:4 chroma sampling.

## Reproduce

```sh
# checkout/extract the original V11 media separately (don't erode a derived pack twice)
python tools/bake-erosion.py /path/to/original-v11/dist/media
python tests/terrain-erosion.py /path/to/original-v11/dist/media
```

Requires NumPy, Pillow, C++17 and OpenMP. No additional tools or dependencies are needed at game runtime. See the generated [bake statistics](terrain-erosion-bake.json) and [regression tests](terrain-erosion-tests.txt).

Modeling reference: O. Šťava, B. Beneš, M. Brisbin and J. Křivánek, [Interactive Terrain Modeling Using Hydraulic Erosion](https://www.cs.purdue.edu/cgvlab/www/publications/Stava08SCA/), SCA 2008. The implementation here is independently authored and simplified; it does not import third-party code or assets.
