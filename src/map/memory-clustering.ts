import { distanceMeters } from './camera-engine/geo-math';
import type { MapMemoryPoint } from './map.types';

export interface MemoryBatch {
  key: string;
  latitude: number;
  longitude: number;
  primary: MapMemoryPoint;
  items: MapMemoryPoint[];
}

const earth_meters_per_pixel_at_zoom_0 = 156543.03392;
export const min_cluster_radius_meters = 35;
export const max_cluster_radius_meters = 50000;
export const default_cluster_pixel_radius = 56;

export function clusterRadiusMetersForZoom(
  zoom: number,
  latitude = 37,
  pixel_radius = default_cluster_pixel_radius,
): number {
  const safe_zoom = Number.isFinite(zoom) ? Math.max(0, Math.min(22, zoom)) : 14;
  const safe_lat = Number.isFinite(latitude) ? Math.max(-80, Math.min(80, latitude)) : 0;
  const cos_lat = Math.max(0.15, Math.cos((safe_lat * Math.PI) / 180));
  const meters_per_pixel =
    (earth_meters_per_pixel_at_zoom_0 * cos_lat) / Math.pow(2, safe_zoom);
  const raw_meters = meters_per_pixel * pixel_radius;
  return Math.min(max_cluster_radius_meters, Math.max(min_cluster_radius_meters, raw_meters));
}

function capturedTimestamp(point: MapMemoryPoint): number {
  if (!point.captured_at) return 0;
  const parsed = Date.parse(point.captured_at);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pickPrimaryMemory(items: MapMemoryPoint[]): MapMemoryPoint {
  // Prefer the newest memory with actual media so a batch shows a photo/video thumbnail when possible.
  const with_media = items.find((item) => Boolean(item.uri?.trim()));
  return with_media ?? items[0];
}

export function clusterMemoriesByRange(
  memories: readonly MapMemoryPoint[],
  radius_meters: number,
): MemoryBatch[] {
  const safe_radius =
    Number.isFinite(radius_meters) && radius_meters > 0
      ? radius_meters
      : min_cluster_radius_meters;

  const working: {
    anchor_lat: number;
    anchor_lon: number;
    sum_lat: number;
    sum_lon: number;
    items: MapMemoryPoint[];
  }[] = [];

  for (const point of memories) {
    if (point.is_track_point) continue;
    if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) continue;

    let target: (typeof working)[number] | null = null;
    let best_distance = safe_radius;

    for (const batch of working) {
      const dist = distanceMeters(
        [batch.anchor_lon, batch.anchor_lat],
        [point.longitude, point.latitude],
      );
      if (dist <= best_distance) {
        best_distance = dist;
        target = batch;
      }
    }

    if (target) {
      target.items.push(point);
      target.sum_lat += point.latitude;
      target.sum_lon += point.longitude;
    } else {
      working.push({
        anchor_lat: point.latitude,
        anchor_lon: point.longitude,
        sum_lat: point.latitude,
        sum_lon: point.longitude,
        items: [point],
      });
    }
  }

  return working.map((batch) => {
    const sorted = batch.items
      .map((item) => ({ item, ts: capturedTimestamp(item) }))
      .sort((a, b) => b.ts - a.ts)
      .map((entry) => entry.item);
    const primary = pickPrimaryMemory(sorted);
    const count = sorted.length;
    const key = count === 1 ? primary.id : `batch_${primary.id}_${count}`;
    return {
      key,
      latitude: batch.sum_lat / count,
      longitude: batch.sum_lon / count,
      primary,
      items: sorted,
    };
  });
}

export function formatBatchCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  return count > 99 ? '99+' : String(Math.floor(count));
}
