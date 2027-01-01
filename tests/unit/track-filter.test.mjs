import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadFilter() {
  const h = await createHarness();
  try {
    return await h.load('src/map/track-filter.ts');
  } finally {
    h.dispose();
  }
}

test('TRACK-01 normalizes legacy modes and defaults to balanced', async () => {
  const m = await loadFilter();
  assert.equal(m.default_tracking_mode, 'balanced');
  assert.equal(m.normalizeTrackingMode('best'), 'high');
  assert.equal(m.normalizeTrackingMode('saver'), 'balanced');
  assert.equal(m.normalizeTrackingMode('low'), 'low');
  assert.equal(m.normalizeTrackingMode('balanced'), 'balanced');
  assert.equal(m.normalizeTrackingMode('high'), 'high');
  assert.equal(m.normalizeTrackingMode('unknown'), 'balanced');
  assert.equal(m.normalizeTrackingMode(null), 'balanced');
});

test('TRACK-02 rejects invalid coords, null island, and low accuracy fixes', async () => {
  const m = await loadFilter();
  const s0 = m.createEmptyTrackFilterState();
  const t0 = 1_700_000_000_000;

  const bad_null_island = m.evaluateTrackFix(
    s0,
    { latitude: 0, longitude: 0, accuracy: 5, altitude: null, speed: null, timestamp_ms: t0 },
    'balanced',
  );
  assert.equal(bad_null_island.accept, false);
  assert.equal(bad_null_island.reason, 'invalid_coords');

  const bad_acc = m.evaluateTrackFix(
    s0,
    { latitude: 37.7749, longitude: -122.4194, accuracy: 200, altitude: null, speed: null, timestamp_ms: t0 },
    'balanced',
  );
  assert.equal(bad_acc.accept, false);
  assert.equal(bad_acc.reason, 'low_accuracy');
});

test('TRACK-03 drops stationary jitter and accepts real movement', async () => {
  const m = await loadFilter();
  const t0 = 1_700_000_000_000;

  const first = m.evaluateTrackFix(
    m.createEmptyTrackFilterState(),
    { latitude: 37.7749, longitude: -122.4194, accuracy: 10, altitude: null, speed: null, timestamp_ms: t0 },
    'balanced',
  );
  assert.equal(first.accept, true);
  assert.equal(first.new_segment, true);

  // ~5m jitter inside deadband (balanced min_move_m = 15m)
  const jitter = m.evaluateTrackFix(
    first.next_state,
    { latitude: 37.77494, longitude: -122.4194, accuracy: 10, altitude: null, speed: null, timestamp_ms: t0 + 15_000 },
    'balanced',
  );
  assert.equal(jitter.accept, false);
  assert.equal(jitter.reason, 'stationary');

  // ~60m move accepted cleanly
  const moved = m.evaluateTrackFix(
    jitter.next_state,
    { latitude: 37.77545, longitude: -122.4194, accuracy: 10, altitude: null, speed: null, timestamp_ms: t0 + 35_000 },
    'balanced',
  );
  assert.equal(moved.accept, true);
  assert.equal(moved.new_segment, false);
});

test('TRACK-04 rejects single teleport spike and recovers on second confirming fix', async () => {
  const m = await loadFilter();
  const t0 = 1_700_000_000_000;

  const first = m.evaluateTrackFix(
    m.createEmptyTrackFilterState(),
    { latitude: 37.7749, longitude: -122.4194, accuracy: 10, altitude: null, speed: null, timestamp_ms: t0 },
    'balanced',
  );
  assert.equal(first.accept, true);

  // ~11km jump in 5 seconds -> held pending
  const spike = m.evaluateTrackFix(
    first.next_state,
    { latitude: 37.8749, longitude: -122.4194, accuracy: 12, altitude: null, speed: null, timestamp_ms: t0 + 5_000 },
    'balanced',
  );
  assert.equal(spike.accept, false);
  assert.equal(spike.reason, 'spike_pending');

  // Second fix ~30m away from the jumped spot confirms genuine relocation
  const confirm = m.evaluateTrackFix(
    spike.next_state,
    { latitude: 37.8752, longitude: -122.4194, accuracy: 12, altitude: null, speed: null, timestamp_ms: t0 + 12_000 },
    'balanced',
  );
  assert.equal(confirm.accept, true);
  assert.equal(confirm.new_segment, true);
});

test('TRACK-05 rejects out-of-order timestamps and flags new segment after time gap', async () => {
  const m = await loadFilter();
  const t0 = 1_700_000_000_000;

  const first = m.evaluateTrackFix(
    m.createEmptyTrackFilterState(),
    { latitude: 37.7749, longitude: -122.4194, accuracy: 10, altitude: null, speed: null, timestamp_ms: t0 },
    'balanced',
  );

  const stale = m.evaluateTrackFix(
    first.next_state,
    { latitude: 37.7756, longitude: -122.4194, accuracy: 10, altitude: null, speed: null, timestamp_ms: t0 - 10_000 },
    'balanced',
  );
  assert.equal(stale.accept, false);
  assert.equal(stale.reason, 'stale_timestamp');

  const after_gap = m.evaluateTrackFix(
    first.next_state,
    { latitude: 37.7756, longitude: -122.4194, accuracy: 10, altitude: null, speed: null, timestamp_ms: t0 + 6 * 60_000 },
    'balanced',
  );
  assert.equal(after_gap.accept, true);
  assert.equal(after_gap.new_segment, true);
});

test('TRACK-06 predicts motion state and formats accuracy cleanly', async () => {
  const m = await loadFilter();
  assert.equal(m.predictMotionState({ enabled: false, speed_mps: 3, has_fix: true }), 'off');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: null, has_fix: false }), 'searching');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 0.2, has_fix: true }), 'stationary');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 1.4, has_fix: true }), 'walking');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 2.6, has_fix: true }), 'walking');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 4.5, has_fix: true }), 'cycling');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 6.1, has_fix: true }), 'cycling');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 7.0, has_fix: true }), 'driving');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 18, has_fix: true }), 'driving');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 125, has_fix: true }), 'driving');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 138.9, has_fix: true }), 'flying');
  assert.equal(m.predictMotionState({ enabled: true, speed_mps: 200, has_fix: true }), 'flying');
  assert.equal(
    m.predictMotionState({ enabled: true, speed_mps: null, has_fix: true, reason: 'stationary' }),
    'stationary',
  );
  assert.equal(m.formatAccuracyText(null), '—');
  assert.equal(m.formatAccuracyText(7.6), '±8m');
  assert.equal(m.getAccuracyTone(10), 'good');
  assert.equal(m.getAccuracyTone(28), 'fair');
  assert.equal(m.getAccuracyTone(60), 'weak');
});

test('TRACK-07 profiles keep pauses_automatically false so our state machine controls sleep/wake', async () => {
  const m = await loadFilter();
  for (const mode of ['low', 'balanced', 'high']) {
    assert.equal(m.tracking_profiles[mode].pauses_automatically, false, `${mode} must not auto-pause`);
  }
});

test('TRACK-08 applies motion-state accuracy ranges for display and GPS filtering', async () => {
  const m = await loadFilter();
  assert.equal(m.formatMotionAccuracyRange('stationary'), '±3–7m');
  assert.equal(m.formatMotionAccuracyRange('walking'), '±5–10m');
  assert.equal(m.formatMotionAccuracyRange('cycling'), '±5–10m');
  assert.equal(m.formatMotionAccuracyRange('driving'), '±30–100m');
  assert.equal(m.formatMotionAccuracyRange('flying'), '±500–1000m');
  assert.equal(m.formatMotionAccuracyRange('searching'), '—');
  assert.equal(m.formatMotionAccuracyRange('off'), '—');

  assert.deepEqual(m.getEffectiveTrackingBounds('high', 'walking'), {
    max_accuracy_m: 35,
    min_move_m: 5,
  });
  assert.deepEqual(m.getEffectiveTrackingBounds('high', 'cycling'), {
    max_accuracy_m: 35,
    min_move_m: 10,
  });
  assert.deepEqual(m.getEffectiveTrackingBounds('high', 'driving'), {
    max_accuracy_m: 100,
    min_move_m: 30,
  });
  assert.deepEqual(m.getEffectiveTrackingBounds('balanced', 'flying'), {
    max_accuracy_m: 1000,
    min_move_m: 500,
  });

  const t0 = 1_700_000_000_000;
  // Driving accepts an 80m fix that would normally be rejected by high (35m cap).
  const driving_fix = m.evaluateTrackFix(
    m.createEmptyTrackFilterState(),
    { latitude: 37.7749, longitude: -122.4194, accuracy: 80, altitude: null, speed: 20, timestamp_ms: t0 },
    'high',
    'driving',
  );
  assert.equal(driving_fix.accept, true);

  // Flying accepts a 700m cabin fix and skips a 120m move (< 500m deadband).
  const flying_first = m.evaluateTrackFix(
    m.createEmptyTrackFilterState(),
    { latitude: 37.7749, longitude: -122.4194, accuracy: 700, altitude: null, speed: 220, timestamp_ms: t0 },
    'balanced',
    'flying',
  );
  assert.equal(flying_first.accept, true);

  const flying_small = m.evaluateTrackFix(
    flying_first.next_state,
    { latitude: 37.7760, longitude: -122.4194, accuracy: 600, altitude: null, speed: 220, timestamp_ms: t0 + 10_000 },
    'balanced',
    'flying',
  );
  assert.equal(flying_small.accept, false);
  assert.equal(flying_small.reason, 'stationary');
});
