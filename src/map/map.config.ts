export const mapbox_public_token = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN?.trim() ?? '';
export const map_style_url = 'mapbox://styles/annguyen11234/cmgai50xf003901re8l4nc84w';
export const terrain_source_url = 'mapbox://mapbox.mapbox-terrain-dem-v1';

export type MapStyleId = 'auto' | 'light' | 'dark' | 'satellite';

export const map_style_urls: Record<Exclude<MapStyleId, 'auto'>, string> = {
  light: map_style_url,
  dark: 'mapbox://styles/mapbox/dark-v11',
  satellite: 'mapbox://styles/mapbox/satellite-streets-v12',
};

export const map_style_options: { id: MapStyleId; label: string; swatch: string }[] = [
  { id: 'auto', label: 'Auto', swatch: '#C5B9AB' },
  { id: 'light', label: 'Light', swatch: '#F5EFE6' },
  { id: 'dark', label: 'Dark', swatch: '#22262A' },
  { id: 'satellite', label: 'Satellite', swatch: '#3B6E52' },
];

export function resolveMapStyleUrl(style_id: MapStyleId, is_dark: boolean): string {
  if (style_id === 'auto') {
    return is_dark ? map_style_urls.dark : map_style_urls.light;
  }
  return map_style_urls[style_id];
}
