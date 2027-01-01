import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadMachine() {
  const h = await createHarness();
  try {
    return await h.load('src/map/track-state-machine.ts');
  } finally {
    h.dispose();
  }
}

test('SM-01 scales distance interval inside mode ranges by user accuracy and custom overrides', async () => {
  const m = await loadMachine();
  assert.equal(m.resolveModeDistanceInterval('still', 'high'), 0);
  assert.equal(m.resolveModeDistanceInterval('walking', 'high'), 5);
  assert.equal(m.resolveModeDistanceInterval('walking', 'balanced'), 10);
  assert.equal(m.resolveModeDistanceInterval('walking', 'low'), 15);
  assert.equal(m.resolveModeDistanceInterval('driving', 'high'), 50);
  assert.equal(m.resolveModeDistanceInterval('driving', 'balanced'), 100);
  assert.equal(m.resolveModeDistanceInterval('driving', 'low'), 150);
  assert.equal(m.resolveModeDistanceInterval('flying', 'high'), 10_000);
  assert.equal(m.resolveModeDistanceInterval('flying', 'low'), 50_000);

  // Custom overrides clamp safely inside the mode's allowed range.
  assert.equal(m.resolveModeDistanceInterval('driving', 'balanced', { driving: 120 }), 120);
  assert.equal(m.resolveModeDistanceInterval('driving', 'balanced', { driving: 999 }), 150);
  assert.equal(m.resolveModeDistanceInterval('walking', 'high', { walking: 1 }), 5);
});

test('SM-02 requires 2-of-3 wake verification when motion permission is granted', async () => {
  const m = await loadMachine();
  const base = 1_700_000_000_000;
  let state = m.createInitialAdaptiveState();

  const one = m.recordWakeSignal(state, 'geofence', base, { motion_permission_granted: true });
  assert.equal(one.should_wake, false);
  assert.deepEqual(one.active_signals, ['geofence']);
  state = one.next_state;

  // Stale signal outside wake window does not form consensus.
  const stale = m.recordWakeSignal(state, 'motion', base + m.wake_signal_window_ms + 5_000, {
    motion_permission_granted: true,
  });
  assert.equal(stale.should_wake, false);

  // Second fresh signal inside window wakes GPS.
  const two = m.recordWakeSignal(stale.next_state, 'cell_wifi', base + m.wake_signal_window_ms + 10_000, {
    motion_permission_granted: true,
  });
  assert.equal(two.should_wake, true);
  assert.equal(two.next_state.tracking_state, 'moving');
});

test('SM-03 falls back to geofence exit when motion permission is denied', async () => {
  const m = await loadMachine();
  const res = m.recordWakeSignal(m.createInitialAdaptiveState(), 'geofence', 1000, {
    motion_permission_granted: false,
  });
  assert.equal(res.should_wake, true);
  assert.equal(res.reason, 'wake_geofence_fallback');
});

test('SM-04 applies shorter stop countdown for walking (35s) and 1-2 min (90s) for driving', async () => {
  const m = await loadMachine();
  const t0 = 1_700_000_000_000;

  let walk_state = {
    ...m.createInitialAdaptiveState(),
    tracking_state: 'moving',
    active_mode: 'walking',
  };
  walk_state = m.stepAdaptiveStateMachine(walk_state, {
    now_ms: t0,
    speed_kmh: 0,
    motion_activity: 'stationary',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  }).next_state;
  assert.equal(walk_state.tracking_state, 'moving');

  const walk_done = m.stepAdaptiveStateMachine(walk_state, {
    now_ms: t0 + 36_000,
    speed_kmh: 0,
    motion_activity: 'stationary',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  });
  assert.equal(walk_done.entered_stationary, true);
  assert.equal(walk_done.next_state.active_mode, 'still');

  // Red-light check for driving: 60s must NOT turn GPS off yet (1-2 min / 90s hold).
  let drive_state = {
    ...m.createInitialAdaptiveState(),
    tracking_state: 'moving',
    active_mode: 'driving',
  };
  drive_state = m.stepAdaptiveStateMachine(drive_state, {
    now_ms: t0,
    speed_kmh: 0,
    motion_activity: 'stationary',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  }).next_state;
  const red_light = m.stepAdaptiveStateMachine(drive_state, {
    now_ms: t0 + 60_000,
    speed_kmh: 0,
    motion_activity: 'stationary',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  });
  assert.equal(red_light.entered_stationary, false);
  assert.equal(red_light.next_state.tracking_state, 'moving');

  const parked = m.stepAdaptiveStateMachine(red_light.next_state, {
    now_ms: t0 + 91_000,
    speed_kmh: 0,
    motion_activity: 'stationary',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  });
  assert.equal(parked.entered_stationary, true);
});

test('SM-05 enforces mode hysteresis and handles Flying enter/exit with barometer', async () => {
  const m = await loadMachine();
  const base = 1_700_000_000_000;
  let state = {
    ...m.createInitialAdaptiveState(),
    tracking_state: 'moving',
    active_mode: 'walking',
    baseline_pressure_hpa: 1013,
  };

  // Single driving reading does not flip immediately (hysteresis = 2).
  const first = m.stepAdaptiveStateMachine(state, {
    now_ms: base,
    speed_kmh: 55,
    motion_activity: 'automotive',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  });
  assert.equal(first.changed_mode, false);
  assert.equal(first.next_state.active_mode, 'walking');

  const second = m.stepAdaptiveStateMachine(first.next_state, {
    now_ms: base + 5_000,
    speed_kmh: 58,
    motion_activity: 'automotive',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  });
  assert.equal(second.changed_mode, true);
  assert.equal(second.next_state.active_mode, 'driving');

  // Flying enters on pressure drop + speed >= 180 km/h (after hysteresis).
  const f1 = m.stepAdaptiveStateMachine(second.next_state, {
    now_ms: base + 60_000,
    speed_kmh: 520,
    motion_activity: 'unknown',
    pedometer_steps_per_min: 0,
    pressure_hpa: 820,
  });
  const f2 = m.stepAdaptiveStateMachine(f1.next_state, {
    now_ms: base + 70_000,
    speed_kmh: 820,
    motion_activity: 'unknown',
    pedometer_steps_per_min: 0,
    pressure_hpa: 800,
  });
  assert.equal(f2.next_state.active_mode, 'flying');

  // Flying exits once pressure stabilizes and speed < 100 km/h (or ground motion).
  const l1 = m.stepAdaptiveStateMachine(f2.next_state, {
    now_ms: base + 300_000,
    speed_kmh: 35,
    motion_activity: 'automotive',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  });
  const l2 = m.stepAdaptiveStateMachine(l1.next_state, {
    now_ms: base + 310_000,
    speed_kmh: 25,
    motion_activity: 'automotive',
    pedometer_steps_per_min: 0,
    pressure_hpa: 1013,
  });
  assert.equal(l2.next_state.active_mode, 'driving');
});
