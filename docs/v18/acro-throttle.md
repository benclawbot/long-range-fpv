# Acro throttle: no implicit hover

## Observed regression
V17's Acro constructor initialized the simulated craft using an automatic tilt-compensated hover trim. Additionally, the standard browser gamepad's spring-centred left Y axis was treated as an absolute throttle lever; at its centre the existing custom throttle curve produced 32% output, overriding a manually selected lower value. Neither is appropriate for the user's intended manual Acro mode.

The original Mode 2 axis order (left X yaw, left Y throttle, right X roll, right Y pitch), signs, yaw/pitch/roll rates, camera, motor model, time-step and settings are retained byte-for-byte where unchanged. No autopilot or controller firmware is involved; this is browser simulator input only.

## Behaviour
- All fresh Acro launches and Reset flight initialize commanded throttle and simulated motor state at zero, while retaining the existing position, attitude and launch speed.
- A conventional standard-mapped spring-centred gamepad's left Y axis changes the virtual throttle lever; its centre holds the chosen command. The dead zone prevents neutral drift. Push down until zero; push up to full command. This is an adapter for a spring-centred controller, not a claim that an actual RC radio integrates throttle.
- Touch remains a latched absolute lever, keyboard W/S retains its relative throttle adjustment, and a non-standard-mapped RC radio remains an absolute input. The existing curve, rate control and explicit Space level/hover recovery are unchanged.
- Assisted mode still behaves as before. No automatic hover is imposed in Acro at launch.

Primary references for Acro semantics: [PX4 Acro multicopter guide](https://docs.px4.io/main/en/flight_modes/acro_mc), [Betaflight Modes](https://betaflight.com/docs/wiki/guides/current/Modes). These distinguish manual thrust and angular rate control from altitude/attitude stabilization. The spring-pad adapter is a simulator UX decision.

## Regression verification
Run `node tests/acro-throttle.mjs`: tests the real production start/reset function, controls arbitration, touch events, real simulator Drone and fixed-step FlightClock; verifies five launches at zero, zero drift at neutral, zero-to-full command and back, hold after release, all original yaw/pitch/roll signs, direct RC mapping, keyboard and latched touch. The existing flight suite validates 40,000 steps, 16,000 ocean clearance steps and deterministic fixed-rate replay. The original-controls hash suite guards the controller, rates, dynamics, timing, settings, camera and intentionally updated throttle arbitration.

Physical joypad feel and axis resolution must still be tested on the user's own device.
