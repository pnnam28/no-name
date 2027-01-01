export type TransportMode = 'stationary' | 'walking' | 'cycling' | 'driving' | 'flying';

export interface TripSummaryPoint {
  id: string;
  latitude: number;
  longitude: number;
  timestamp: string | null;
  speed_mps?: number | null;
  is_media?: boolean;
}

export interface TripModeMeta {
  mode: TransportMode;
  label: string;
  icon: string;
  color: string;
}

export const transport_mode_meta: Record<TransportMode, TripModeMeta> = {
  stationary: { mode: 'stationary', label: 'Stationary', icon: '⏸', color: '#a8a29e' },
  walking: { mode: 'walking', label: 'Walking', icon: '🚶', color: '#16a34a' },
  cycling: { mode: 'cycling', label: 'Run / Bike', icon: '🚴', color: '#f59e0b' },
  driving: { mode: 'driving', label: 'Driving', icon: '🚗', color: '#8b80ff' },
  flying: { mode: 'flying', label: 'Flying', icon: '✈️', color: '#2d9cdb' },
};

export interface TripModeTotal {
  mode: TransportMode;
  label: string;
  icon: string;
  color: string;
  distance_km: number;
  duration_ms: number;
}

export interface TripLeg {
  mode: TransportMode;
  label: string;
  icon: string;
  color: string;
  distance_km: number;
  duration_ms: number;
  start_time: string;
  end_time: string;
  mid_latitude: number;
  mid_longitude: number;
}

export interface TripSummary {
  total_distance_km: number;
  total_duration_ms: number;
  media_count: number;
  track_count: number;
  geotagged_count: number;
  mode_totals: TripModeTotal[];
  legs: TripLeg[];
}

export function haversineKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const earth_radius_km = 6371;
  const to_rad = (deg: number) => (deg * Math.PI) / 180;
  const d_lat = to_rad(b.latitude - a.latitude);
  const d_lng = to_rad(b.longitude - a.longitude);
  const lat1 = to_rad(a.latitude);
  const lat2 = to_rad(b.latitude);
  const h =
    Math.sin(d_lat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(d_lng / 2) ** 2;
  return 2 * earth_radius_km * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function classifyTransportMode(speed_kmh: number): TransportMode {
  if (!Number.isFinite(speed_kmh) || speed_kmh < 1) return 'stationary';
  if (speed_kmh < 8) return 'walking';
  if (speed_kmh < 25) return 'cycling';
  if (speed_kmh < 160) return 'driving';
  return 'flying';
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function buildTripSummary(
  points: readonly TripSummaryPoint[],
  media_count: number,
  track_count: number,
): TripSummary {
  const ordered = points
    .filter(
      (p) =>
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude) &&
        Boolean(p.timestamp),
    )
    .map((p) => ({ ...p, ms: Date.parse(p.timestamp!) }))
    .filter((p) => Number.isFinite(p.ms))
    .sort((a, b) => a.ms - b.ms);

  if (ordered.length < 2) {
    return {
      total_distance_km: 0,
      total_duration_ms: 0,
      media_count,
      track_count,
      geotagged_count: ordered.length,
      mode_totals: [],
      legs: [],
    };
  }

  const raw_segments: {
    distance_km: number;
    duration_ms: number;
    speed_kmh: number;
    start_time: string;
    end_time: string;
    mid_latitude: number;
    mid_longitude: number;
  }[] = [];

  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1];
    const curr = ordered[i];
    const duration_ms = Math.max(0, curr.ms - prev.ms);
    const distance_km = haversineKm(prev, curr);
    const derived_kmh = duration_ms > 0 ? distance_km / (duration_ms / 3_600_000) : 0;
    const speed_kmh =
      typeof curr.speed_mps === 'number' && Number.isFinite(curr.speed_mps) && curr.speed_mps >= 0
        ? curr.speed_mps * 3.6
        : derived_kmh;
    raw_segments.push({
      distance_km,
      duration_ms,
      speed_kmh,
      start_time: prev.timestamp!,
      end_time: curr.timestamp!,
      mid_latitude: (prev.latitude + curr.latitude) / 2,
      mid_longitude: (prev.longitude + curr.longitude) / 2,
    });
  }

  // Smooth GPS speed spikes using a 3-segment rolling median.
  const smoothed_modes: TransportMode[] = raw_segments.map((_, index) => {
    const window_speeds: number[] = [];
    for (let j = Math.max(0, index - 1); j <= Math.min(raw_segments.length - 1, index + 1); j += 1) {
      window_speeds.push(raw_segments[j].speed_kmh);
    }
    return classifyTransportMode(median(window_speeds));
  });

  const totals = new Map<TransportMode, { distance_km: number; duration_ms: number }>();
  const legs: TripLeg[] = [];
  let total_distance_km = 0;

  for (let i = 0; i < raw_segments.length; i += 1) {
    const seg = raw_segments[i];
    const mode = smoothed_modes[i];
    total_distance_km += seg.distance_km;

    const current_total = totals.get(mode) ?? { distance_km: 0, duration_ms: 0 };
    current_total.distance_km += seg.distance_km;
    current_total.duration_ms += seg.duration_ms;
    totals.set(mode, current_total);

    const last_leg = legs[legs.length - 1];
    if (last_leg && last_leg.mode === mode) {
      last_leg.distance_km += seg.distance_km;
      last_leg.duration_ms += seg.duration_ms;
      last_leg.end_time = seg.end_time;
      last_leg.mid_latitude = (last_leg.mid_latitude + seg.mid_latitude) / 2;
      last_leg.mid_longitude = (last_leg.mid_longitude + seg.mid_longitude) / 2;
    } else {
      const meta = transport_mode_meta[mode];
      legs.push({
        mode,
        label: meta.label,
        icon: meta.icon,
        color: meta.color,
        distance_km: seg.distance_km,
        duration_ms: seg.duration_ms,
        start_time: seg.start_time,
        end_time: seg.end_time,
        mid_latitude: seg.mid_latitude,
        mid_longitude: seg.mid_longitude,
      });
    }
  }

  const total_duration_ms = Math.max(0, ordered[ordered.length - 1].ms - ordered[0].ms);
  const mode_totals: TripModeTotal[] = Array.from(totals.entries())
    .map(([mode, stats]) => ({
      ...transport_mode_meta[mode],
      distance_km: stats.distance_km,
      duration_ms: stats.duration_ms,
    }))
    .sort((a, b) => b.distance_km - a.distance_km);

  return {
    total_distance_km,
    total_duration_ms,
    media_count,
    track_count,
    geotagged_count: ordered.length,
    mode_totals,
    legs,
  };
}

export function formatDistance(distance_km: number): string {
  if (distance_km < 1) {
    return `${Math.round(distance_km * 1000)} m`;
  }
  return distance_km >= 100 ? `${Math.round(distance_km)} km` : `${distance_km.toFixed(1)} km`;
}

export function formatDuration(duration_ms: number): string {
  const total_minutes = Math.max(0, Math.round(duration_ms / 60_000));
  if (total_minutes < 60) {
    return `${total_minutes}m`;
  }
  const hours = Math.floor(total_minutes / 60);
  const minutes = total_minutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function formatSteps(steps: number | null | undefined): string {
  if (typeof steps !== 'number' || !Number.isFinite(steps) || steps < 0) {
    return '—';
  }
  const rounded = Math.round(steps);
  if (rounded < 1000) {
    return String(rounded);
  }
  if (rounded >= 100_000) {
    return `${Math.round(rounded / 1000)}k`;
  }
  return `${(rounded / 1000).toFixed(1).replace(/\.0$/, '')}k`;
}
