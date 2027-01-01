import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadHelper() {
  const h = await createHarness();
  try {
    return await h.load('src/powersync/trip-end-time.ts');
  } finally {
    h.dispose();
  }
}

test('TRIP-END-01 leaves open-ended trips untouched', async () => {
  const m = await loadHelper();
  assert.equal(m.resolveExtendedTripEndTime(null, '2026-12-30T20:00:00.000Z'), null);
  assert.equal(m.resolveExtendedTripEndTime('', '2026-12-30T20:00:00.000Z'), null);
});

test('TRIP-END-02 ignores timestamps earlier than or equal to current end time', async () => {
  const m = await loadHelper();
  const end = '2026-12-30T18:00:00.000Z';
  assert.equal(m.resolveExtendedTripEndTime(end, '2026-12-30T17:59:59.000Z'), null);
  assert.equal(m.resolveExtendedTripEndTime(end, end), null);
  assert.equal(m.resolveExtendedTripEndTime(end, 'not-a-date'), null);
  assert.equal(m.resolveExtendedTripEndTime(end, null), null);
});

test('TRIP-END-03 extends ended_time when image timestamp passes trip end time', async () => {
  const m = await loadHelper();
  const end = '2026-12-30T18:00:00.000Z';
  const later = '2026-12-30T21:15:30.000Z';
  assert.equal(m.resolveExtendedTripEndTime(end, later), later);
});
