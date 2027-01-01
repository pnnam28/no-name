import type { StickerPlacement } from './lens-types';

export const min_sticker_scale = 1;
export const max_sticker_scale = 2;

export function clampStickerScale(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return min_sticker_scale;
  }
  return Math.max(min_sticker_scale, Math.min(max_sticker_scale, value));
}

export function clampStickerCenterPx(
  cx: number,
  cy: number,
  box_w: number,
  box_h: number,
  sticker_size: number,
): { x: number; y: number } {
  const safe_w = Math.max(1, box_w);
  const safe_h = Math.max(1, box_h);
  const half = Math.max(0, sticker_size * 0.45);
  const min_x = Math.min(half, safe_w / 2);
  const max_x = Math.max(min_x, safe_w - half);
  const min_y = Math.min(half, safe_h / 2);
  const max_y = Math.max(min_y, safe_h - half);
  return {
    x: Math.max(min_x, Math.min(max_x, cx)),
    y: Math.max(min_y, Math.min(max_y, cy)),
  };
}

export function normalizeStickerPlacement(
  cx: number,
  cy: number,
  box_w: number,
  box_h: number,
  sticker_size: number,
): StickerPlacement {
  const clamped = clampStickerCenterPx(cx, cy, box_w, box_h, sticker_size);
  return {
    x: Math.max(0, Math.min(1, clamped.x / Math.max(1, box_w))),
    y: Math.max(0, Math.min(1, clamped.y / Math.max(1, box_h))),
  };
}

export function isValidStickerPlacement(
  value: StickerPlacement | null | undefined,
): value is StickerPlacement {
  return Boolean(
    value &&
      typeof value.x === 'number' &&
      typeof value.y === 'number' &&
      Number.isFinite(value.x) &&
      Number.isFinite(value.y),
  );
}
