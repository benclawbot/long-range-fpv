# V21 desktop visual foundation

The release keeps Digital HD and the fictional mountain/coast world unchanged in
identity. Adaptive is the safe default, High targets the 1080p class, Ultra has
a capped desktop pixel budget. The engine uses its own async GPU timer where
available; no gameplay FPS overlay. Neutral tone rendering is the default.
Photo grade, physical atmosphere and long shadows are optional; turn the latter
two on in Settings and reload. They are desktop-only. BC7 terrain color
compression is separately opt-in and only shown on compatible hardware.
Night is a scenic toggle, not a change to the original clock range or controls.

See the [20-rank implementation ledger](master-roadmap-ledger.md). The protected
original Acro, controller, rates, timing and camera checks are in
`tests/original-controls.mjs`, `tests/acro-throttle.mjs` and the other game tests.
GPU budget invariants: `node tests/graphics-foundation.mjs`.
Native visual fixtures: `tests/trace-render.mjs` / `tests/replay-render.py`.
These use real draw calls/shaders and actual game assets; software render
timings do not establish physical-PC frame rates. All original asset credits
and licenses remain; optional Basis transcoder includes its Apache 2.0 license
and Three.js package copyright/MIT notice.
