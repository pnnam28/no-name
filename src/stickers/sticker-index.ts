import type { CustomSticker, StickerBorderStyle } from './sticker-types';

export const custom_stickers_setting_key = 'custom_stickers';
export const max_custom_stickers = 32;
export const max_sticker_label_length = 18;

const valid_borders = new Set<StickerBorderStyle>(['clean', 'die_cut', 'thick']);

export function isValidStickerFileName(file_name: string): boolean {
  return /^[a-zA-Z0-9_-]+\.png$/.test(file_name);
}

export function normalizeStickerBorder(raw: unknown): StickerBorderStyle {
  if (typeof raw === 'string' && valid_borders.has(raw as StickerBorderStyle)) {
    return raw as StickerBorderStyle;
  }
  return 'die_cut';
}

export function normalizeStickerLabel(
  raw: string | null | undefined,
  fallback_index = 1,
): string {
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!cleaned) {
    return `Sticker ${Math.max(1, fallback_index)}`;
  }
  return cleaned.slice(0, max_sticker_label_length);
}

export function parseCustomStickerIndex(raw: string | null | undefined): CustomSticker[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const seen_ids = new Set<string>();
  const result: CustomSticker[] = [];

  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Record<string, unknown>;
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
    const file_name = typeof candidate.file_name === 'string' ? candidate.file_name.trim() : '';
    if (!id || seen_ids.has(id) || !isValidStickerFileName(file_name)) continue;

    seen_ids.add(id);
    result.push({
      id,
      label: normalizeStickerLabel(
        typeof candidate.label === 'string' ? candidate.label : null,
        result.length + 1,
      ),
      file_name,
      border: normalizeStickerBorder(candidate.border),
      cutout_applied: Boolean(candidate.cutout_applied),
      created_at:
        typeof candidate.created_at === 'string' && candidate.created_at
          ? candidate.created_at
          : new Date(0).toISOString(),
    });
    if (result.length >= max_custom_stickers) break;
  }

  return result;
}

export function serializeCustomStickerIndex(items: readonly CustomSticker[]): string {
  return JSON.stringify(items.slice(0, max_custom_stickers));
}

export function prependCustomSticker(
  items: readonly CustomSticker[],
  next: CustomSticker,
): { items: CustomSticker[]; evicted: CustomSticker[] } {
  const deduped = items.filter((item) => item.id !== next.id);
  const combined = [next, ...deduped];
  return {
    items: combined.slice(0, max_custom_stickers),
    evicted: combined.slice(max_custom_stickers),
  };
}

export function removeCustomStickerById(
  items: readonly CustomSticker[],
  id: string,
): { items: CustomSticker[]; removed: CustomSticker | null } {
  const removed = items.find((item) => item.id === id) ?? null;
  if (!removed) {
    return { items: [...items], removed: null };
  }
  return {
    items: items.filter((item) => item.id !== id),
    removed,
  };
}
