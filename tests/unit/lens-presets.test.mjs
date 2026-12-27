import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from '../mocks/test-harness.mjs';

async function loadLensPresets() {
  const h = await createHarness();
  try {
    return await h.load('src/lenses/lens-presets.ts');
  } finally {
    h.dispose();
  }
}

test('LENS-01 preset registry has 10 unique valid lenses', async () => {
  const m = await loadLensPresets();
  assert.equal(m.camera_lens_presets.length, 10);
  const ids = new Set(m.camera_lens_presets.map((p) => p.id));
  assert.equal(ids.size, 10);
  assert.equal(m.default_lens_id, 'clean');
  for (const preset of m.camera_lens_presets) {
    assert.ok(preset.label.length > 0);
    assert.ok(preset.primary.min <= preset.primary.max);
    const arr = m.buildLensUniformArray(1080, 1440, preset.params);
    assert.equal(arr.length, 14);
    assert.ok(arr.every((v) => Number.isFinite(v)), `Non-finite uniform in ${preset.id}`);
  }
});

test('LENS-02 getLensPreset falls back to clean for unknown IDs', async () => {
  const m = await loadLensPresets();
  assert.equal(m.getLensPreset('fisheye').id, 'fisheye');
  assert.equal(m.getLensPreset('unknown').id, 'clean');
  assert.equal(m.getLensPreset(null).id, 'clean');
});

test('LENS-03 isCleanLens detects clean and overlay-based presets', async () => {
  const m = await loadLensPresets();
  assert.equal(m.isCleanLens('clean', m.clean_lens_params), true);
  assert.equal(m.isCleanLens('fisheye', m.getLensPreset('fisheye').params), false);
  // Instant, disposable, and CCD carry visual stamps/borders even if params are zeroed.
  assert.equal(m.isCleanLens('instant', m.clean_lens_params), false);
  assert.equal(m.isCleanLens('disposable', m.clean_lens_params), false);
  assert.equal(m.isCleanLens('ccd', m.clean_lens_params), false);
  // Clean with vignette enabled is no longer clean.
  assert.equal(m.isCleanLens('clean', { ...m.clean_lens_params, vignette: 0.4 }), false);
});

test('LENS-04 primary slider mapping updates coupled params safely', async () => {
  const m = await loadLensPresets();
  const fisheye = m.getLensPreset('fisheye');
  const adjusted = m.applyPrimarySliderPercent(fisheye, fisheye.params, 100);
  assert.equal(adjusted.fisheye, 1);
  assert.equal(adjusted.ca, 0.6);
  assert.equal(m.getPrimarySliderPercent(fisheye, adjusted), 100);

  const instant = m.getLensPreset('instant');
  const faded = m.applyPrimarySliderPercent(instant, instant.params, 50);
  assert.ok(Math.abs(faded.fade - m.max_fade_param * 0.5) < 0.0001);

  const circle_fish = m.getLensPreset('fisheye_circle');
  const rim_adjusted = m.applyPrimarySliderPercent(circle_fish, circle_fish.params, 80);
  assert.equal(rim_adjusted.vignette, 0.8);
  assert.equal(rim_adjusted.fisheye, -0.5);
  assert.equal(m.getPrimarySliderPercent(circle_fish, rim_adjusted), 80);
  assert.equal(m.isCleanLens('fisheye_circle', rim_adjusted), false);
});

test('LENS-05 uniform object matches flat uniform array', async () => {
  const m = await loadLensPresets();
  const fisheye = m.getLensPreset('fisheye');
  const arr = m.buildLensUniformArray(0, -10, fisheye.params);
  assert.equal(arr[0], 1);
  assert.equal(arr[1], 1);
  const obj = m.buildLensUniformObject(1000, 1200, fisheye.params);
  assert.deepEqual(obj.u_res, [1000, 1200]);
  assert.equal(obj.u_fisheye, fisheye.params.fisheye);
  assert.equal(obj.u_ca, fisheye.params.ca);
});

test('LENS-06 quartz and CCD date formatters handle valid and invalid dates', async () => {
  const m = await loadLensPresets();
  assert.equal(m.formatQuartzDateStamp('2026-12-26T12:00:00Z'), "'26 12 26");
  assert.equal(m.formatCcdDateStamp('2026-12-26T12:00:00Z'), '2026/12/26');
  assert.match(m.formatQuartzDateStamp('not-a-date'), /^'\d{2} \d{2} \d{2}$/);
  assert.match(m.formatCcdDateStamp('not-a-date'), /^\d{4}\/\d{2}\/\d{2}$/);
});

test('LENS-07 hydrateLensParams restores saved values and ignores invalid fields', async () => {
  const m = await loadLensPresets();
  const hydrated = m.hydrateLensParams('fisheye', {
    fisheye: 0.92,
    ca: Number.NaN,
    grain: 'bad',
    vignette: 0.35,
  });
  const defaults = m.getLensPreset('fisheye').params;
  assert.equal(hydrated.fisheye, 0.92);
  assert.equal(hydrated.ca, defaults.ca);
  assert.equal(hydrated.grain, defaults.grain);
  assert.equal(hydrated.vignette, 0.35);
});
