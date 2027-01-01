import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadStickerIndex() {
  const h = await createHarness();
  try {
    return await h.load('src/stickers/sticker-index.ts');
  } finally {
    h.dispose();
  }
}

test('STICKER-01 validates PNG filenames safely', async () => {
  const m = await loadStickerIndex();
  assert.equal(m.isValidStickerFileName('cs-1234_ab.png'), true);
  assert.equal(m.isValidStickerFileName('../escape.png'), false);
  assert.equal(m.isValidStickerFileName('photo.jpg'), false);
  assert.equal(m.isValidStickerFileName('nested/dir.png'), false);
  assert.equal(m.isValidStickerFileName(''), false);
});

test('STICKER-02 parses valid sticker entries and drops malformed or duplicate items', async () => {
  const m = await loadStickerIndex();
  assert.deepEqual(m.parseCustomStickerIndex(null), []);
  assert.deepEqual(m.parseCustomStickerIndex('{bad json'), []);
  assert.deepEqual(m.parseCustomStickerIndex('{"not":"array"}'), []);

  const raw = JSON.stringify([
    {
      id: 'cs-1',
      label: '  Latte   art  ',
      file_name: 'cs-1.png',
      border: 'thick',
      cutout_applied: true,
      created_at: '2026-12-27T01:00:00.000Z',
    },
    {
      id: 'cs-1',
      label: 'Duplicate',
      file_name: 'cs-dup.png',
      border: 'clean',
      cutout_applied: false,
      created_at: '2026-12-27T01:01:00.000Z',
    },
    {
      id: 'cs-bad',
      label: 'Traversal',
      file_name: '../secret.png',
      border: 'die_cut',
      cutout_applied: true,
      created_at: '2026-12-27T01:02:00.000Z',
    },
    {
      id: 'cs-2',
      label: '',
      file_name: 'cs-2.png',
      border: 'unknown_style',
      cutout_applied: 0,
      created_at: '',
    },
  ]);

  const parsed = m.parseCustomStickerIndex(raw);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, 'cs-1');
  assert.equal(parsed[0].label, 'Latte art');
  assert.equal(parsed[0].border, 'thick');
  assert.equal(parsed[0].cutout_applied, true);
  assert.equal(parsed[1].id, 'cs-2');
  assert.equal(parsed[1].label, 'Sticker 2');
  assert.equal(parsed[1].border, 'die_cut');
  assert.equal(parsed[1].cutout_applied, false);
});

test('STICKER-03 prependCustomSticker caps list and evicts oldest entries', async () => {
  const m = await loadStickerIndex();
  const existing = Array.from({ length: m.max_custom_stickers }, (_, i) => ({
    id: `cs-${i}`,
    label: `S${i}`,
    file_name: `cs-${i}.png`,
    border: 'die_cut',
    cutout_applied: true,
    created_at: '2026-12-27T01:00:00.000Z',
  }));
  const newest = {
    id: 'cs-new',
    label: 'New',
    file_name: 'cs-new.png',
    border: 'thick',
    cutout_applied: false,
    created_at: '2026-12-27T02:00:00.000Z',
  };
  const { items, evicted } = m.prependCustomSticker(existing, newest);
  assert.equal(items.length, m.max_custom_stickers);
  assert.equal(items[0].id, 'cs-new');
  assert.equal(evicted.length, 1);
  assert.equal(evicted[0].id, `cs-${m.max_custom_stickers - 1}`);
});

test('STICKER-04 removeCustomStickerById removes matching entry cleanly', async () => {
  const m = await loadStickerIndex();
  const list = [
    {
      id: 'cs-a',
      label: 'A',
      file_name: 'cs-a.png',
      border: 'clean',
      cutout_applied: true,
      created_at: '2026-12-27T01:00:00.000Z',
    },
    {
      id: 'cs-b',
      label: 'B',
      file_name: 'cs-b.png',
      border: 'die_cut',
      cutout_applied: false,
      created_at: '2026-12-27T01:01:00.000Z',
    },
  ];
  const miss = m.removeCustomStickerById(list, 'missing');
  assert.equal(miss.removed, null);
  assert.equal(miss.items.length, 2);

  const hit = m.removeCustomStickerById(list, 'cs-a');
  assert.equal(hit.removed?.id, 'cs-a');
  assert.deepEqual(
    hit.items.map((x) => x.id),
    ['cs-b'],
  );
});

test('STICKER-05 clamps and normalizes dragged sticker placement safely', async () => {
  const h = await createHarness();
  try {
    const m = await h.load('src/lenses/sticker-placement.ts');
    assert.equal(m.isValidStickerPlacement(null), false);
    assert.equal(m.isValidStickerPlacement({ x: Number.NaN, y: 0.5 }), false);
    assert.equal(m.isValidStickerPlacement({ x: 0.5, y: 0.4 }), true);

    const clamped_low = m.clampStickerCenterPx(-50, -30, 300, 400, 60);
    assert.equal(clamped_low.x, 27);
    assert.equal(clamped_low.y, 27);

    const clamped_high = m.clampStickerCenterPx(500, 900, 300, 400, 60);
    assert.equal(clamped_high.x, 273);
    assert.equal(clamped_high.y, 373);

    const norm = m.normalizeStickerPlacement(150, 200, 300, 400, 60);
    assert.equal(norm.x, 0.5);
    assert.equal(norm.y, 0.5);
  } finally {
    h.dispose();
  }
});

test('STICKER-06 clamps sticker zoom scale between 1x and 2x', async () => {
  const h = await createHarness();
  try {
    const m = await h.load('src/lenses/sticker-placement.ts');
    assert.equal(m.min_sticker_scale, 1);
    assert.equal(m.max_sticker_scale, 2);
    assert.equal(m.clampStickerScale(undefined), 1);
    assert.equal(m.clampStickerScale(null), 1);
    assert.equal(m.clampStickerScale(Number.NaN), 1);
    assert.equal(m.clampStickerScale(0.4), 1);
    assert.equal(m.clampStickerScale(1.5), 1.5);
    assert.equal(m.clampStickerScale(2), 2);
    assert.equal(m.clampStickerScale(3.5), 2);
  } finally {
    h.dispose();
  }
});
