import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadQueue() {
  const h = await createHarness();
  try {
    return await h.load('src/map/track-batch-logic.ts');
  } finally {
    h.dispose();
  }
}

function makeItem(id, queued_at_ms, trip_id = 'trip-1') {
  return {
    id,
    owner_id: 'user-1',
    trip_id,
    latitude: 37.7749,
    longitude: -122.4194,
    recorded_at: new Date(queued_at_ms).toISOString(),
    queued_at_ms,
  };
}

test('TRACK-BATCH-01 flushes on count, age, or force (never when empty)', async () => {
  const q = await loadQueue();
  const base = 1_700_000_000_000;

  assert.equal(q.shouldFlushTrackBatch([], base), false);
  assert.equal(q.shouldFlushTrackBatch([], base, { force: true }), false);

  const few_fresh = [makeItem('a', base), makeItem('b', base + 1000)];
  assert.equal(q.shouldFlushTrackBatch(few_fresh, base + 30_000), false);
  assert.equal(q.shouldFlushTrackBatch(few_fresh, base + 30_000, { force: true }), true);

  // Oldest point hitting max age (2 min) triggers flush.
  assert.equal(
    q.shouldFlushTrackBatch(few_fresh, base + q.track_batch_max_age_ms),
    true,
  );

  // Reached max points (20) triggers flush immediately even when fresh.
  const full = Array.from({ length: q.track_batch_max_points }, (_, i) =>
    makeItem(`p-${i}`, base + i * 100),
  );
  assert.equal(q.shouldFlushTrackBatch(full, base + 5_000), true);
});

test('TRACK-BATCH-02 parses safely, deduplicates IDs, and caps chunks at 100', async () => {
  const q = await loadQueue();
  const base = 1_700_000_000_000;
  const raw = JSON.stringify([
    makeItem('id-1', base),
    makeItem('id-1', base + 10),
    { broken: true },
    makeItem('id-2', base + 20),
  ]);
  const parsed = q.parsePendingTrackBatch(raw);
  assert.equal(parsed.length, 2);
  assert.deepEqual(
    parsed.map((item) => item.id),
    ['id-1', 'id-2'],
  );
  assert.deepEqual(q.parsePendingTrackBatch('not-json'), []);

  const many = Array.from({ length: 120 }, (_, i) => makeItem(`c-${i}`, base + i));
  const chunk = q.takeTrackBatchChunk(many);
  assert.equal(chunk.length, 100);

  const remaining = q.removePendingTrackCardsByIds(
    many,
    chunk.map((item) => item.id),
  );
  assert.equal(remaining.length, 20);
  assert.equal(remaining[0].id, 'c-100');
});
