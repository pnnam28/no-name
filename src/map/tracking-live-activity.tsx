import type {
  LiveActivityResult,
  LiveActivitySource,
  TrackingLiveActivityProps,
} from './tracking-live-activity.types';

export type { LiveActivityResult, LiveActivitySource, TrackingLiveActivityProps };

export function setLiveActivityTestOverride(_active: boolean): void {
  // iOS-only (see tracking-live-activity.ios.tsx).
}

export async function startOrUpdateTrackingLiveActivity(
  _props: TrackingLiveActivityProps,
  _source: LiveActivitySource = 'tracking',
): Promise<LiveActivityResult> {
  // iOS-only (see tracking-live-activity.ios.tsx).
  return { ok: false, status: 'unavailable', message: 'Live Activities are iOS-only.' };
}

export async function endTrackingLiveActivity(): Promise<void> {
  // iOS-only (see tracking-live-activity.ios.tsx).
}
