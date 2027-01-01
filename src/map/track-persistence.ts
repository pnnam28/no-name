import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  createEmptyTrackFilterState,
  default_tracking_mode,
  normalizeTrackingMode,
  type PredictedMotionState,
  type TrackFilterAnchor,
  type TrackFilterState,
  type TrackingAccuracyMode,
} from './track-filter';

import {
  createInitialAdaptiveState,
  default_geofence_radius_m,
  type AdaptiveMachineState,
  type CustomModeIntervals,
  type MovementMode,
} from './track-state-machine';

export type ToggleableMovementMode = Exclude<MovementMode, 'still'>;

const valid_toggleable_modes = new Set<ToggleableMovementMode>([
  'walking',
  'running',
  'biking',
  'driving',
  'flying',
]);

const tracking_state_key = 'no-name.tracking_state';

const valid_motion_states = new Set<PredictedMotionState>([
  'off',
  'searching',
  'stationary',
  'walking',
  'cycling',
  'driving',
  'flying',
]);

export interface PersistedTrackingState {
  enabled: boolean;
  trip_id: string | null;
  trip_name: string | null;
  owner_id: string | null;
  accuracy_mode: TrackingAccuracyMode;
  last_accuracy: number | null;
  predicted_state: PredictedMotionState;
  points_count: number;
  filter_state: TrackFilterState;
  adaptive_state?: AdaptiveMachineState;
  custom_intervals?: CustomModeIntervals;
  disabled_modes?: ToggleableMovementMode[];
  geofence_radius_m?: number;
  stationary_anchor?: { latitude: number; longitude: number } | null;
}

function isValidAnchor(value: unknown): value is TrackFilterAnchor {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.latitude === 'number' &&
    Number.isFinite(v.latitude) &&
    typeof v.longitude === 'number' &&
    Number.isFinite(v.longitude) &&
    typeof v.timestamp_ms === 'number' &&
    Number.isFinite(v.timestamp_ms)
  );
}

export function createDefaultPersistedTrackingState(): PersistedTrackingState {
  return {
    enabled: false,
    trip_id: null,
    trip_name: null,
    owner_id: null,
    accuracy_mode: default_tracking_mode,
    last_accuracy: null,
    predicted_state: 'off',
    points_count: 0,
    filter_state: createEmptyTrackFilterState(),
    adaptive_state: createInitialAdaptiveState(),
    custom_intervals: {},
    disabled_modes: [],
    geofence_radius_m: default_geofence_radius_m,
    stationary_anchor: null,
  };
}

export function parsePersistedTrackingState(raw: string | null | undefined): PersistedTrackingState {
  if (!raw) return createDefaultPersistedTrackingState();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return createDefaultPersistedTrackingState();
    const raw_filter =
      parsed.filter_state && typeof parsed.filter_state === 'object'
        ? (parsed.filter_state as Record<string, unknown>)
        : {};
    const raw_motion =
      typeof parsed.predicted_state === 'string' &&
      valid_motion_states.has(parsed.predicted_state as PredictedMotionState)
        ? (parsed.predicted_state as PredictedMotionState)
        : parsed.enabled === true
          ? 'searching'
          : 'off';
    return {
      enabled: parsed.enabled === true,
      trip_id: typeof parsed.trip_id === 'string' && parsed.trip_id.trim() ? parsed.trip_id : null,
      trip_name:
        typeof parsed.trip_name === 'string' && parsed.trip_name.trim()
          ? parsed.trip_name.trim()
          : null,
      owner_id: typeof parsed.owner_id === 'string' && parsed.owner_id.trim() ? parsed.owner_id : null,
      accuracy_mode: normalizeTrackingMode(
        typeof parsed.accuracy_mode === 'string' ? parsed.accuracy_mode : null,
      ),
      last_accuracy:
        typeof parsed.last_accuracy === 'number' &&
        Number.isFinite(parsed.last_accuracy) &&
        parsed.last_accuracy >= 0
          ? parsed.last_accuracy
          : null,
      predicted_state: raw_motion,
      points_count:
        typeof parsed.points_count === 'number' &&
        Number.isFinite(parsed.points_count) &&
        parsed.points_count >= 0
          ? Math.floor(parsed.points_count)
          : 0,
      filter_state: {
        last_accepted: isValidAnchor(raw_filter.last_accepted) ? raw_filter.last_accepted : null,
        pending_jump: isValidAnchor(raw_filter.pending_jump) ? raw_filter.pending_jump : null,
      },
      adaptive_state:
        parsed.adaptive_state && typeof parsed.adaptive_state === 'object'
          ? (parsed.adaptive_state as AdaptiveMachineState)
          : createInitialAdaptiveState(),
      custom_intervals:
        parsed.custom_intervals && typeof parsed.custom_intervals === 'object'
          ? (parsed.custom_intervals as CustomModeIntervals)
          : {},
      disabled_modes: Array.isArray(parsed.disabled_modes)
        ? parsed.disabled_modes.filter(
            (item): item is ToggleableMovementMode =>
              typeof item === 'string' && valid_toggleable_modes.has(item as ToggleableMovementMode),
          )
        : [],
      geofence_radius_m:
        typeof parsed.geofence_radius_m === 'number' && Number.isFinite(parsed.geofence_radius_m)
          ? Math.max(100, Math.min(150, Math.round(parsed.geofence_radius_m)))
          : default_geofence_radius_m,
      stationary_anchor:
        parsed.stationary_anchor &&
        typeof parsed.stationary_anchor === 'object' &&
        typeof (parsed.stationary_anchor as Record<string, unknown>).latitude === 'number' &&
        typeof (parsed.stationary_anchor as Record<string, unknown>).longitude === 'number'
          ? {
              latitude: (parsed.stationary_anchor as Record<string, unknown>).latitude as number,
              longitude: (parsed.stationary_anchor as Record<string, unknown>).longitude as number,
            }
          : null,
    };
  } catch {
    return createDefaultPersistedTrackingState();
  }
}

export async function loadPersistedTrackingState(): Promise<PersistedTrackingState> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof globalThis.localStorage !== 'undefined'
          ? globalThis.localStorage.getItem(tracking_state_key)
          : null
        : await SecureStore.getItemAsync(tracking_state_key);
    return parsePersistedTrackingState(raw);
  } catch {
    return createDefaultPersistedTrackingState();
  }
}

export async function savePersistedTrackingState(
  state: PersistedTrackingState,
): Promise<void> {
  try {
    const serialized = JSON.stringify(state);
    if (Platform.OS === 'web') {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(tracking_state_key, serialized);
      }
      return;
    }
    await SecureStore.setItemAsync(tracking_state_key, serialized);
  } catch {
    // Best-effort persistence so tracking never crashes on transient storage hiccups.
  }
}
