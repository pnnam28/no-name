import type { InstantStickerId, InstantStickerOption } from './lens-types';

export const instant_sticker_options: readonly InstantStickerOption[] = [
  { id: 'none', label: 'None' },
  {
    id: 'globe_cam',
    label: 'Globe',
    source: require('../../assets/images/clay/hero-globe.png'),
  },
  {
    id: 'camera',
    label: 'Camera',
    source: require('../../assets/images/clay/camera-spot.png'),
  },
  {
    id: 'map',
    label: 'Map',
    source: require('../../assets/images/clay/map-spot.png'),
  },
  {
    id: 'journal',
    label: 'Journal',
    source: require('../../assets/images/clay/journal-spot.png'),
  },
];

export const default_instant_sticker_id: InstantStickerId = 'none';

export function getInstantSticker(
  sticker_id: InstantStickerId | string | null | undefined,
): InstantStickerOption {
  if (!sticker_id) return instant_sticker_options[0];
  return (
    instant_sticker_options.find((item) => item.id === sticker_id) ??
    instant_sticker_options[0]
  );
}

export function resolveInstantSticker(
  sticker_id: InstantStickerId | string | null | undefined,
  custom_stickers: readonly InstantStickerOption[] = [],
): InstantStickerOption {
  if (!sticker_id) return instant_sticker_options[0];
  const custom_match = custom_stickers.find((item) => item.id === sticker_id);
  if (custom_match) return custom_match;
  return getInstantSticker(sticker_id);
}
