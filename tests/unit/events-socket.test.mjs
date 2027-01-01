import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadSocketLogic() {
  const h = await createHarness();
  try {
    return await h.load('src/backend/socket/events-socket.logic.ts');
  } finally {
    h.dispose();
  }
}

async function loadDeviceCodec() {
  const h = await createHarness();
  try {
    return await h.load('src/backend/api/user-devices.codec.ts');
  } finally {
    h.dispose();
  }
}

test('EVENTS-01 builds /events namespace URL cleanly', async () => {
  const m = await loadSocketLogic();
  assert.equal(m.buildEventsSocketUrl('https://api.example.com'), 'https://api.example.com/events');
  assert.equal(m.buildEventsSocketUrl('https://api.example.com/// '), 'https://api.example.com/events');
});

test('EVENTS-02 parses valid notification payloads and extracts trip_id', async () => {
  const m = await loadSocketLogic();
  assert.equal(m.parseSocketNotification(null), null);
  assert.equal(m.parseSocketNotification('hi'), null);
  assert.equal(m.parseSocketNotification({ title: '  ', body: '' }), null);

  const parsed = m.parseSocketNotification({
    title: ' New trip update ',
    body: ' A new card was added. ',
    data: { trip_id: 'trip-123' },
  });
  assert.deepEqual(parsed, {
    title: 'New trip update',
    body: 'A new card was added.',
    data: { trip_id: 'trip-123' },
  });
  assert.equal(m.extractNotificationTripId(parsed.data), 'trip-123');
  assert.equal(m.extractNotificationTripId(undefined), null);
});

test('DEVICES-01 sends top-level platform and push_token and parses nullable response fields', async () => {
  const m = await loadDeviceCodec();
  assert.deepEqual(
    m.sanitizeDeviceBody({
      device_id: '11111111-1111-4111-8111-111111111111',
      platform: ' ios ',
      push_token: ' ExponentPushToken[abc123] ',
      extra: { os_version: '18.2' },
    }),
    {
      device_id: '11111111-1111-4111-8111-111111111111',
      platform: 'ios',
      push_token: 'ExponentPushToken[abc123]',
      extra: { os_version: '18.2' },
    },
  );

  assert.deepEqual(
    m.parseUserDeviceRecord({
      device_id: '11111111-1111-4111-8111-111111111111',
      user_id: 'user-1',
      platform: 'ios',
      push_token: null,
      extra: {},
    }),
    {
      device_id: '11111111-1111-4111-8111-111111111111',
      user_id: 'user-1',
      platform: 'ios',
      push_token: null,
      extra: {},
    },
  );
});
