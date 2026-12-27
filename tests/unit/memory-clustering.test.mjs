import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadClustering() {
  const h = await createHarness();
  try {
    return await h.load('src/map/memory-clustering.ts');
  } finally {
    h.dispose();
  }
}

test('CLUSTER-01 merges memories within range and keeps distant ones separate', async () => {
  const m = await loadClustering();
  const memories = [
    { id: 'a', latitude: 37.7749, longitude: -122.4194, uri: 'file:///a.jpg', captured_at: '2026-12-20T10:00:00Z' },
    // ~55m away from 'a'
    { id: 'b', latitude: 37.7754, longitude: -122.4194, uri: 'file:///b.jpg', captured_at: '2026-12-20T11:00:00Z' },
    // ~2.5km away from 'a'
    { id: 'c', latitude: 37.7975, longitude: -122.4194, uri: 'file:///c.jpg', captured_at: '2026-12-20T12:00:00Z' },
  ];
  const batches = m.clusterMemoriesByRange(memories, 200);
  assert.equal(batches.length, 2);
  const merged = batches.find((b) => b.items.length === 2);
  assert.ok(merged);
  assert.equal(merged.primary.id, 'b'); // newest with media
  assert.deepEqual(
    merged.items.map((item) => item.id),
    ['b', 'a'],
  );
  // Centroid sits halfway between a and b.
  assert.ok(Math.abs(merged.latitude - 37.77515) < 0.0001);
});

test('CLUSTER-02 skips empty track dots and prefers items with media as primary', async () => {
  const m = await loadClustering();
  const memories = [
    { id: 'track-1', latitude: 37.7749, longitude: -122.4194, is_track_point: true },
    { id: 'photo-1', latitude: 37.7749, longitude: -122.4194, uri: 'file:///photo.jpg', captured_at: '2026-12-20T09:00:00Z' },
    { id: 'note-only', latitude: 37.77492, longitude: -122.4194, uri: null, captured_at: '2026-12-20T10:00:00Z' },
  ];
  const batches = m.clusterMemoriesByRange(memories, 100);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].items.length, 2);
  assert.equal(batches[0].primary.id, 'photo-1');
});

test('CLUSTER-03 zoom radius shrinks as user zooms in and stays clamped', async () => {
  const m = await loadClustering();
  const zoomed_out = m.clusterRadiusMetersForZoom(10, 37);
  const mid_zoom = m.clusterRadiusMetersForZoom(14, 37);
  const zoomed_in = m.clusterRadiusMetersForZoom(19, 37);
  assert.ok(zoomed_out > mid_zoom);
  assert.ok(mid_zoom > zoomed_in);
  assert.equal(m.clusterRadiusMetersForZoom(22, 37), m.min_cluster_radius_meters);
  assert.equal(m.clusterRadiusMetersForZoom(0, 0), m.max_cluster_radius_meters);
});

test('CLUSTER-04 formatBatchCount caps at 99+', async () => {
  const m = await loadClustering();
  assert.equal(m.formatBatchCount(3), '3');
  assert.equal(m.formatBatchCount(99), '99');
  assert.equal(m.formatBatchCount(120), '99+');
  assert.equal(m.formatBatchCount(0), '0');
});
