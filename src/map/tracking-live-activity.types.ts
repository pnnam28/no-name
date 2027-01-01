import type { PredictedMotionState } from './track-filter';

export interface TrackingLiveActivityProps {
  trip_name: string;
  state: PredictedMotionState;
  state_label: string;
  accuracy_text: string;
  points_count: number;
  symbol_name: string;
  accent_hex: string;
  icon_uri?: string;
}

export interface LiveActivityResult {
  ok: boolean;
  status: 'started' | 'updated' | 'skipped' | 'unavailable' | 'error';
  id?: string;
  message?: string;
}

export type LiveActivitySource = 'tracking' | 'test';
