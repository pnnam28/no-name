export function parseIsoTimestampMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Returns the candidate ISO timestamp when a media item's timestamp is later
 * than an existing trip end time. Leaves open-ended trips (null/empty end)
 * untouched so adding a photo never closes an ongoing trip.
 */
export function resolveExtendedTripEndTime(
  current_ended_time: string | null | undefined,
  candidate_time: string | null | undefined,
): string | null {
  const current_end_ms = parseIsoTimestampMs(current_ended_time);
  if (current_end_ms === null) {
    return null;
  }
  const candidate_ms = parseIsoTimestampMs(candidate_time);
  if (candidate_ms === null || candidate_ms <= current_end_ms) {
    return null;
  }
  return new Date(candidate_ms).toISOString();
}
