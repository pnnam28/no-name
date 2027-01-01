export const track_batch_max_points = 20;
export const track_batch_max_age_ms = 2 * 60 * 1000;
export const track_batch_flush_chunk_size = 100;

export interface PendingTrackCard {
  id: string;
  owner_id: string;
  trip_id: string;
  latitude: number;
  longitude: number;
  recorded_at: string;
  queued_at_ms: number;
}

function isValidPendingTrackCard(value: unknown): value is PendingTrackCard {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    v.id.trim().length > 0 &&
    typeof v.owner_id === 'string' &&
    v.owner_id.trim().length > 0 &&
    typeof v.trip_id === 'string' &&
    v.trip_id.trim().length > 0 &&
    typeof v.latitude === 'number' &&
    Number.isFinite(v.latitude) &&
    typeof v.longitude === 'number' &&
    Number.isFinite(v.longitude) &&
    typeof v.recorded_at === 'string' &&
    v.recorded_at.trim().length > 0 &&
    typeof v.queued_at_ms === 'number' &&
    Number.isFinite(v.queued_at_ms)
  );
}

export function parsePendingTrackBatch(raw: string | null | undefined): PendingTrackCard[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const valid: PendingTrackCard[] = [];
    for (const item of parsed) {
      if (!isValidPendingTrackCard(item) || seen.has(item.id)) continue;
      seen.add(item.id);
      valid.push(item);
    }
    return valid;
  } catch {
    return [];
  }
}

export function shouldFlushTrackBatch(
  queue: readonly PendingTrackCard[],
  now_ms: number,
  options?: {
    force?: boolean;
    max_points?: number;
    max_age_ms?: number;
  },
): boolean {
  if (queue.length === 0) return false;
  if (options?.force) return true;
  const max_points = options?.max_points ?? track_batch_max_points;
  const max_age_ms = options?.max_age_ms ?? track_batch_max_age_ms;
  if (queue.length >= max_points) return true;

  let oldest_ms = queue[0].queued_at_ms;
  for (let i = 1; i < queue.length; i += 1) {
    if (queue[i].queued_at_ms < oldest_ms) {
      oldest_ms = queue[i].queued_at_ms;
    }
  }
  return now_ms - oldest_ms >= max_age_ms;
}

export function takeTrackBatchChunk(
  queue: readonly PendingTrackCard[],
  chunk_size = track_batch_flush_chunk_size,
): PendingTrackCard[] {
  const safe_size = Math.max(1, Math.min(track_batch_flush_chunk_size, Math.floor(chunk_size)));
  return queue.slice(0, safe_size);
}

export function removePendingTrackCardsByIds(
  queue: readonly PendingTrackCard[],
  ids: readonly string[],
): PendingTrackCard[] {
  if (ids.length === 0) return [...queue];
  const id_set = new Set(ids);
  return queue.filter((item) => !id_set.has(item.id));
}
