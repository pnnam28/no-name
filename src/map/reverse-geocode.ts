import * as Location from 'expo-location';

export interface GeoCoords {
  latitude: number;
  longitude: number;
}

const place_cache = new Map<string, string | null>();
const inflight_requests = new Map<string, Promise<string | null>>();

function cleanPart(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function coordsCacheKey(coords: GeoCoords): string {
  // ~110m grid so nearby photos reuse the same city lookup without spamming geocoder.
  return `${coords.latitude.toFixed(3)},${coords.longitude.toFixed(3)}`;
}

export function formatGeocodedPlace(
  address: Partial<Location.LocationGeocodedAddress> | null | undefined,
): string | null {
  if (!address) return null;

  const city = cleanPart(address.city) ?? cleanPart(address.subregion);
  const district = cleanPart(address.district);
  const region = cleanPart(address.region);
  const country = cleanPart(address.country);
  const name = cleanPart(address.name);

  const parts: string[] = [];
  const pushUnique = (value: string | null) => {
    if (!value) return;
    if (parts.some((existing) => existing.toLowerCase() === value.toLowerCase())) {
      return;
    }
    parts.push(value);
  };

  if (city) {
    pushUnique(city);
    if (region && region.toLowerCase() !== city.toLowerCase()) {
      pushUnique(region);
    } else if (country) {
      pushUnique(country);
    }
  } else if (district) {
    pushUnique(district);
    pushUnique(region ?? country);
  } else if (region) {
    pushUnique(region);
    pushUnique(country);
  } else {
    pushUnique(name ?? country);
  }

  return parts.length > 0 ? parts.join(', ') : null;
}

export async function decodeLatLngToPlace(coords: GeoCoords): Promise<string | null> {
  if (
    !Number.isFinite(coords.latitude) ||
    !Number.isFinite(coords.longitude) ||
    Math.abs(coords.latitude) > 90 ||
    Math.abs(coords.longitude) > 180
  ) {
    return null;
  }

  const key = coordsCacheKey(coords);
  if (place_cache.has(key)) {
    return place_cache.get(key) ?? null;
  }

  const existing = inflight_requests.get(key);
  if (existing) {
    return existing;
  }

  const lookup = (async () => {
    try {
      const results = await Location.reverseGeocodeAsync({
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
      const formatted = formatGeocodedPlace(results[0]);
      place_cache.set(key, formatted);
      return formatted;
    } catch {
      return null;
    } finally {
      inflight_requests.delete(key);
    }
  })();

  inflight_requests.set(key, lookup);
  return lookup;
}
