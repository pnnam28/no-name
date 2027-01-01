import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { randomUUID } from 'expo-crypto';
import { useLocalData } from '@/local/LocalDataProvider';
import type { TrackPoint } from '@/local/repository';
import { useProfile } from '@/profile/ProfileProvider';
import { createTripContentCardsBatch } from '@/powersync/trip-content';
import { useCurrentTrip } from '@/trips/CurrentTripProvider';
import { tripStepsSettingKey } from '@/trips/use-trip-steps';
import {
  createMotionSensorController,
  requestPlatformMotionPermission,
  type MotionSensorController,
  type SensorTelemetrySnapshot,
} from './motion-sensors';
import {
  loadPendingTrackBatch,
  removePendingTrackCardsByIds,
  savePendingTrackBatch,
  shouldFlushTrackBatch,
  takeTrackBatchChunk,
  type PendingTrackCard,
} from './track-batch-queue';
import {
  createEmptyTrackFilterState,
  default_tracking_mode,
  evaluateTrackFix,
  formatAccuracyText,
  formatMotionAccuracyRange,
  getMotionStateDisplay,
  haversineMeters,
  normalizeTrackingMode,
  tracking_profiles,
  type PredictedMotionState,
  type TrackFilterState,
  type TrackingAccuracyMode,
} from './track-filter';
import {
  clampCustomModeInterval,
  createInitialAdaptiveState,
  default_geofence_radius_m,
  mode_configs,
  recordWakeSignal,
  resolveModeDistanceInterval,
  stepAdaptiveStateMachine,
  type AdaptiveMachineState,
  type CustomModeIntervals,
  type MovementMode,
  type TrackingState,
  type WakeSignalKind,
} from './track-state-machine';
import {
  endTrackingLiveActivity,
  startOrUpdateTrackingLiveActivity,
} from './tracking-live-activity';
import { updateTripTrackingWidget } from './tracking-widget';
import {
  loadPersistedTrackingState,
  savePersistedTrackingState,
  type ToggleableMovementMode,
} from './track-persistence';

export type {
  CustomModeIntervals,
  MovementMode,
  PredictedMotionState,
  SensorTelemetrySnapshot,
  ToggleableMovementMode,
  TrackingAccuracyMode,
  TrackingState,
  WakeSignalKind,
};

export interface TelemetryEvent {
  id: string;
  at_ms: number;
  kind: 'state' | 'mode' | 'wake' | 'fix' | 'batch' | 'sensor';
  message: string;
}

export interface LastGpsFixSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  altitude: number | null;
  speed_kmh: number | null;
  timestamp_ms: number;
}

export interface ActiveOsLocationConfig {
  accuracy_label: string;
  distance_interval_m: number;
  time_interval_ms: number;
  deferred_interval_ms: number;
  deferred_distance_m: number;
  activity_type: string;
  gps_active: boolean;
}

export const background_location_task = 'no-name-background-location-task';
export const stationary_geofence_task = 'no-name-stationary-geofence-task';

const tracking_setting_key = 'location_tracking_enabled';
const tracking_accuracy_key = 'location_tracking_accuracy';
const tracking_custom_intervals_key = 'location_tracking_custom_intervals';
const tracking_disabled_modes_key = 'location_tracking_disabled_modes';
const tracking_geofence_radius_key = 'location_tracking_geofence_radius_m';

const live_activity_throttle_ms = 30_000;
const max_telemetry_log_entries = 40;

const accuracy_map: Record<TrackingAccuracyMode, Location.Accuracy> = {
  low: Location.Accuracy.Low,
  balanced: Location.Accuracy.Balanced,
  high: Location.Accuracy.High,
};

const os_activity_type_map = {
  other: Location.ActivityType.Other,
  fitness: Location.ActivityType.Fitness,
  automotive: Location.ActivityType.AutomotiveNavigation,
  airborne: Location.ActivityType.Airborne,
} as const;

function movementModeToPredictedState(
  enabled: boolean,
  has_fix: boolean,
  mode: MovementMode,
): PredictedMotionState {
  if (!enabled) return 'off';
  if (mode === 'still') return 'stationary';
  if (!has_fix) return 'searching';
  switch (mode) {
    case 'walking':
    case 'running':
      return 'walking';
    case 'biking':
      return 'cycling';
    case 'driving':
      return 'driving';
    case 'flying':
      return 'flying';
    default:
      return 'stationary';
  }
}

function buildActiveOsConfig(
  tracking_enabled: boolean,
  tracking_state: TrackingState,
  active_mode: MovementMode,
  accuracy: TrackingAccuracyMode,
  custom_intervals: CustomModeIntervals,
): ActiveOsLocationConfig {
  const gps_active = tracking_enabled && tracking_state === 'moving';
  const effective_mode: MovementMode =
    active_mode === 'still' ? 'walking' : active_mode;
  const mode_cfg = mode_configs[effective_mode];
  const distance_interval_m = gps_active
    ? resolveModeDistanceInterval(effective_mode, accuracy, custom_intervals)
    : 0;
  return {
    accuracy_label: tracking_profiles[accuracy].label,
    distance_interval_m,
    time_interval_ms: gps_active ? mode_cfg.time_interval_ms : 0,
    deferred_interval_ms: gps_active ? mode_cfg.deferred_interval_ms : 0,
    deferred_distance_m: gps_active ? mode_cfg.deferred_distance_m : 0,
    activity_type: gps_active ? mode_cfg.activity_type : 'off',
    gps_active,
  };
}

let active_target: {
  enabled: boolean;
  trip_id: string | null;
  trip_name: string | null;
  owner_id: string | null;
  accuracy_mode: TrackingAccuracyMode;
  custom_intervals: CustomModeIntervals;
  disabled_modes: ToggleableMovementMode[];
  geofence_radius_m: number;
} = {
  enabled: false,
  trip_id: null,
  trip_name: null,
  owner_id: null,
  accuracy_mode: default_tracking_mode,
  custom_intervals: {},
  disabled_modes: [],
  geofence_radius_m: default_geofence_radius_m,
};

let active_filter_state: TrackFilterState = createEmptyTrackFilterState();
let active_adaptive_state: AdaptiveMachineState = createInitialAdaptiveState();
let active_stationary_anchor: { latitude: number; longitude: number } | null = null;
let active_last_accuracy: number | null = null;
let active_last_speed_kmh: number | null = null;
let active_last_fix: LastGpsFixSnapshot | null = null;
let active_predicted_state: PredictedMotionState = 'off';
let active_points_count = 0;
let last_live_activity_sync_ms = 0;
let last_live_activity_state: PredictedMotionState = 'off';

let latest_sensor_snapshot: SensorTelemetrySnapshot = {
  motion_module_compiled: false,
  motion_available: false,
  motion_permission: 'undetermined',
  slc_available: false,
  pedometer_available: false,
  barometer_available: false,
  motion_activity: null,
  last_slc: null,
  pedometer_steps: 0,
  pedometer_steps_per_min: null,
  barometer_pressure_hpa: null,
  barometer_relative_altitude_m: null,
};

let pending_track_batch: PendingTrackCard[] = [];
let pending_batch_loaded = false;
let flush_inflight: Promise<void> | null = null;
let telemetry_log_buffer: TelemetryEvent[] = [];

let on_background_point: ((point: TrackPoint) => void) | null = null;
let on_state_snapshot: (() => void) | null = null;
let on_request_reconfigure_os: (() => void) | null = null;

function appendTelemetryEvent(kind: TelemetryEvent['kind'], message: string): void {
  const entry: TelemetryEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at_ms: Date.now(),
    kind,
    message,
  };
  telemetry_log_buffer = [entry, ...telemetry_log_buffer].slice(0, max_telemetry_log_entries);
}

function ensurePendingBatchLoaded(): PendingTrackCard[] {
  if (!pending_batch_loaded) {
    pending_track_batch = loadPendingTrackBatch();
    pending_batch_loaded = true;
  }
  return pending_track_batch;
}

function enqueuePendingTrackCard(item: PendingTrackCard): void {
  const queue = ensurePendingBatchLoaded();
  if (queue.some((existing) => existing.id === item.id)) return;
  pending_track_batch = [...queue, item];
  savePendingTrackBatch(pending_track_batch);
}

function dropPendingTrackCardsForTrip(trip_id: string): void {
  const queue = ensurePendingBatchLoaded();
  const next = queue.filter((item) => item.trip_id !== trip_id);
  if (next.length !== queue.length) {
    pending_track_batch = next;
    savePendingTrackBatch(pending_track_batch);
  }
}

async function flushPendingTrackBatch(options?: { force?: boolean }): Promise<void> {
  if (flush_inflight) {
    await flush_inflight;
    if (!options?.force) return;
  }

  const run = (async () => {
    while (true) {
      const queue = ensurePendingBatchLoaded();
      if (!shouldFlushTrackBatch(queue, Date.now(), { force: options?.force })) {
        return;
      }
      const chunk = takeTrackBatchChunk(queue);
      if (chunk.length === 0) return;
      try {
        await createTripContentCardsBatch(
          chunk.map((item) => ({
            id: item.id,
            owner_id: item.owner_id,
            trip_id: item.trip_id,
            privacy: 'private',
            meta_data: {
              latitude: item.latitude,
              longitude: item.longitude,
              note: null,
              source: 'track',
              captured_at: item.recorded_at,
            },
          })),
        );
        pending_track_batch = removePendingTrackCardsByIds(
          ensurePendingBatchLoaded(),
          chunk.map((item) => item.id),
        );
        savePendingTrackBatch(pending_track_batch);
        appendTelemetryEvent('batch', `Flushed ${chunk.length} cards to sync queue`);
        on_state_snapshot?.();
      } catch {
        return;
      }
    }
  })();

  flush_inflight = run;
  try {
    await run;
  } finally {
    if (flush_inflight === run) {
      flush_inflight = null;
    }
  }
}

function syncLiveActivityFromState(force = false): void {
  const effective_state: PredictedMotionState = active_target.enabled
    ? active_predicted_state !== 'off'
      ? active_predicted_state
      : 'searching'
    : 'off';
  const now_ms = Date.now();
  const state_changed = effective_state !== last_live_activity_state;
  if (!force && !state_changed && now_ms - last_live_activity_sync_ms < live_activity_throttle_ms) {
    return;
  }
  last_live_activity_sync_ms = now_ms;
  last_live_activity_state = effective_state;

  const display = getMotionStateDisplay(effective_state);
  const range_text = formatMotionAccuracyRange(effective_state);
  const accuracy_text =
    range_text !== '—' ? range_text : formatAccuracyText(active_last_accuracy);
  const trip_name =
    active_target.trip_name || (active_target.enabled ? 'Active trip' : 'No active trip');

  updateTripTrackingWidget({
    trip_name,
    state_label: display.label,
    accuracy_text,
    points_count: active_points_count,
    accent_hex: display.accent_hex,
    tracking_enabled: active_target.enabled && Boolean(active_target.trip_id),
  });

  if (!active_target.enabled || !active_target.trip_id) return;
  void startOrUpdateTrackingLiveActivity({
    trip_name,
    state: effective_state,
    state_label: display.label,
    accuracy_text,
    points_count: active_points_count,
    symbol_name: display.symbol_name,
    accent_hex: display.accent_hex,
  });
}

async function persistActiveState(): Promise<void> {
  await savePersistedTrackingState({
    enabled: active_target.enabled,
    trip_id: active_target.trip_id,
    trip_name: active_target.trip_name,
    owner_id: active_target.owner_id,
    accuracy_mode: active_target.accuracy_mode,
    last_accuracy: active_last_accuracy,
    predicted_state: active_predicted_state,
    points_count: active_points_count,
    filter_state: active_filter_state,
    adaptive_state: active_adaptive_state,
    custom_intervals: active_target.custom_intervals,
    disabled_modes: active_target.disabled_modes,
    geofence_radius_m: active_target.geofence_radius_m,
    stationary_anchor: active_stationary_anchor,
  });
}

function toRawFix(location: Location.LocationObject) {
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracy: location.coords.accuracy ?? null,
    altitude: location.coords.altitude ?? null,
    speed: location.coords.speed ?? null,
    timestamp_ms: location.timestamp || Date.now(),
  };
}

async function hydrateTargetIfMissing(): Promise<boolean> {
  if (active_target.enabled && active_target.trip_id && active_target.owner_id) {
    return true;
  }
  const persisted = await loadPersistedTrackingState();
  if (!persisted.enabled || !persisted.trip_id || !persisted.owner_id) {
    return false;
  }
  active_target = {
    enabled: persisted.enabled,
    trip_id: persisted.trip_id,
    trip_name: persisted.trip_name,
    owner_id: persisted.owner_id,
    accuracy_mode: persisted.accuracy_mode,
    custom_intervals: persisted.custom_intervals ?? {},
    disabled_modes: persisted.disabled_modes ?? [],
    geofence_radius_m: persisted.geofence_radius_m ?? default_geofence_radius_m,
  };
  active_filter_state = persisted.filter_state;
  active_adaptive_state = persisted.adaptive_state ?? createInitialAdaptiveState();
  active_stationary_anchor = persisted.stationary_anchor ?? null;
  active_last_accuracy = persisted.last_accuracy;
  active_predicted_state = persisted.predicted_state;
  active_points_count = persisted.points_count;
  return true;
}

async function handleWakeSignal(signal: WakeSignalKind, source_label: string): Promise<void> {
  const ready = await hydrateTargetIfMissing();
  if (!ready) return;
  const result = recordWakeSignal(active_adaptive_state, signal, Date.now(), {
    motion_permission_granted: latest_sensor_snapshot.motion_permission === 'granted',
  });
  active_adaptive_state = result.next_state;
  appendTelemetryEvent(
    'wake',
    `${source_label} → ${result.reason ?? 'recorded'}`,
  );
  if (result.should_wake) {
    active_predicted_state = movementModeToPredictedState(
      active_target.enabled,
      Boolean(active_filter_state.last_accepted),
      active_adaptive_state.active_mode,
    );
    syncLiveActivityFromState(true);
    on_request_reconfigure_os?.();
  }
  await persistActiveState();
  on_state_snapshot?.();
}

async function processLocationBatch(
  locations: Location.LocationObject[],
  hydrate_if_missing: boolean,
): Promise<void> {
  if (!locations.length) return;
  if (hydrate_if_missing && !(await hydrateTargetIfMissing())) return;

  const { trip_id, owner_id, accuracy_mode } = active_target;
  if (!trip_id || !owner_id) return;

  const ordered = [...locations].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  let needs_reconfigure = false;
  let entered_stationary = false;

  for (const location of ordered) {
    const raw = toRawFix(location);
    if (raw.accuracy !== null && Number.isFinite(raw.accuracy)) {
      active_last_accuracy = raw.accuracy;
    }

    const prev_anchor = active_filter_state.last_accepted;
    const distance_from_prev = prev_anchor
      ? haversineMeters(prev_anchor.latitude, prev_anchor.longitude, raw.latitude, raw.longitude)
      : undefined;
    const dt_from_prev = prev_anchor ? raw.timestamp_ms - prev_anchor.timestamp_ms : undefined;
    let speed_kmh: number | null = null;
    if (typeof raw.speed === 'number' && Number.isFinite(raw.speed) && raw.speed >= 0) {
      speed_kmh = raw.speed * 3.6;
    } else if (
      typeof distance_from_prev === 'number' &&
      typeof dt_from_prev === 'number' &&
      dt_from_prev > 0
    ) {
      speed_kmh = (distance_from_prev / (dt_from_prev / 1000)) * 3.6;
    }
    active_last_speed_kmh = speed_kmh;
    active_last_fix = {
      latitude: raw.latitude,
      longitude: raw.longitude,
      accuracy: raw.accuracy,
      altitude: raw.altitude,
      speed_kmh,
      timestamp_ms: raw.timestamp_ms,
    };

    const hint_state = movementModeToPredictedState(
      true,
      Boolean(prev_anchor),
      active_adaptive_state.active_mode,
    );
    const decision = evaluateTrackFix(active_filter_state, raw, accuracy_mode, hint_state);
    active_filter_state = decision.next_state;

    // Step the adaptive state machine with GPS + live sensors.
    const step = stepAdaptiveStateMachine(active_adaptive_state, {
      now_ms: Date.now(),
      speed_kmh,
      motion_activity: latest_sensor_snapshot.motion_activity?.state ?? 'unknown',
      pedometer_steps_per_min: latest_sensor_snapshot.pedometer_steps_per_min,
      pressure_hpa: latest_sensor_snapshot.barometer_pressure_hpa,
    });
    active_adaptive_state = step.next_state;
    if (step.event_label) {
      appendTelemetryEvent(step.changed_state ? 'state' : 'mode', step.event_label);
    }
    if (step.changed_state || step.changed_mode) {
      needs_reconfigure = true;
    }
    if (step.entered_stationary) {
      entered_stationary = true;
      active_stationary_anchor = { latitude: raw.latitude, longitude: raw.longitude };
    }

    active_predicted_state = movementModeToPredictedState(
      active_target.enabled,
      Boolean(active_filter_state.last_accepted || decision.point),
      active_adaptive_state.active_mode,
    );

    if (!decision.accept || !decision.point) {
      continue;
    }

    const cur_mode = active_adaptive_state.active_mode;
    if (
      cur_mode !== 'still' &&
      active_target.disabled_modes.includes(cur_mode)
    ) {
      appendTelemetryEvent('fix', `Skipped (${cur_mode} disabled)`);
      continue;
    }

    const id = randomUUID();
    const recorded_at = new Date(decision.point.timestamp_ms).toISOString();
    const point: TrackPoint = {
      id,
      trip_id,
      latitude: decision.point.latitude,
      longitude: decision.point.longitude,
      accuracy: decision.point.accuracy,
      altitude: decision.point.altitude,
      speed: decision.point.speed,
      recorded_at,
    };
    enqueuePendingTrackCard({
      id,
      owner_id,
      trip_id,
      latitude: point.latitude,
      longitude: point.longitude,
      recorded_at,
      queued_at_ms: Date.now(),
    });
    active_points_count += 1;
    appendTelemetryEvent(
      'fix',
      `Saved (${active_adaptive_state.active_mode}) ±${Math.round(point.accuracy ?? 0)}m · ${speed_kmh !== null ? speed_kmh.toFixed(1) : '—'} km/h`,
    );
    on_background_point?.(point);
  }

  await flushPendingTrackBatch({ force: entered_stationary });
  syncLiveActivityFromState(needs_reconfigure);
  await persistActiveState();
  on_state_snapshot?.();
  if (needs_reconfigure) {
    on_request_reconfigure_os?.();
  }
}

// Top-level background tasks required by Expo TaskManager.
if (!TaskManager.isTaskDefined(background_location_task)) {
  TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(
    background_location_task,
    async ({ data, error }) => {
      if (error || !data?.locations?.length) return;
      await processLocationBatch(data.locations, true);
    },
  );
}

if (!TaskManager.isTaskDefined(stationary_geofence_task)) {
  TaskManager.defineTask<{ eventType?: Location.GeofencingEventType }>(
    stationary_geofence_task,
    async ({ data, error }) => {
      if (error) return;
      if (data?.eventType === Location.GeofencingEventType.Exit) {
        await handleWakeSignal('geofence', 'Geofence exit');
      }
    },
  );
}

export interface LocationTrackingContextValue {
  tracking_enabled: boolean;
  tracking_state: TrackingState;
  active_mode: MovementMode;
  tracking_accuracy: TrackingAccuracyMode;
  custom_intervals: CustomModeIntervals;
  disabled_modes: ToggleableMovementMode[];
  geofence_radius_m: number;
  tracking_error: string;
  track_points: TrackPoint[];
  last_accuracy: number | null;
  last_speed_kmh: number | null;
  last_fix: LastGpsFixSnapshot | null;
  skipped_count: number;
  predicted_state: PredictedMotionState;
  adaptive_state: AdaptiveMachineState;
  sensor_telemetry: SensorTelemetrySnapshot;
  pending_batch_count: number;
  pending_batch_oldest_ms: number | null;
  telemetry_log: TelemetryEvent[];
  active_os_config: ActiveOsLocationConfig;
  toggleTracking: () => Promise<void>;
  setTrackingAccuracy: (mode: TrackingAccuracyMode) => Promise<void>;
  setCustomModeInterval: (mode: Exclude<MovementMode, 'still'>, distance_m: number | null) => Promise<void>;
  toggleModeEnabled: (mode: ToggleableMovementMode) => Promise<void>;
  setGeofenceRadius: (radius_m: number) => Promise<void>;
  flushPendingBatchNow: () => Promise<void>;
  requestMotionPermission: () => Promise<void>;
  simulateWakeSignal: (signal: WakeSignalKind) => Promise<void>;
  clearTrackedRoute: (trip_id: string) => Promise<void>;
}

const tracking_context = createContext<LocationTrackingContextValue | null>(null);

export function LocationTrackingProvider({ children }: PropsWithChildren) {
  const repo = useLocalData();
  const { profile } = useProfile();
  const owner_id = profile?.id || repo.user_id;
  const { effective_trip } = useCurrentTrip();
  const active_trip_id = effective_trip?.id ?? null;
  const active_trip_name = effective_trip?.name ?? null;

  const [hydrated, setHydrated] = useState(false);
  const [tracking_enabled, setTrackingEnabled] = useState(false);
  const [tracking_accuracy, setTrackingAccuracyState] =
    useState<TrackingAccuracyMode>(default_tracking_mode);
  const [custom_intervals, setCustomIntervalsState] = useState<CustomModeIntervals>({});
  const [disabled_modes, setDisabledModesState] = useState<ToggleableMovementMode[]>([]);
  const [geofence_radius_m, setGeofenceRadiusState] = useState(default_geofence_radius_m);
  const [tracking_error, setTrackingError] = useState('');
  const [track_points, setTrackPoints] = useState<TrackPoint[]>([]);
  const [snapshot_tick, setSnapshotTick] = useState(0);
  const [reconfigure_key, setReconfigureKey] = useState(0);

  const subscription_ref = useRef<Location.LocationSubscription | null>(null);
  const sensor_controller_ref = useRef<MotionSensorController | null>(null);
  const prev_trip_id_ref = useRef<string | null>(null);

  const bumpSnapshot = useCallback(() => {
    setSnapshotTick((v) => v + 1);
  }, []);

  // Hydrate settings and persisted state BEFORE starting OS services.
  useEffect(() => {
    let active = true;
    void Promise.all([
      repo.getSetting(tracking_setting_key),
      repo.getSetting(tracking_accuracy_key),
      repo.getSetting(tracking_custom_intervals_key),
      repo.getSetting(tracking_disabled_modes_key),
      repo.getSetting(tracking_geofence_radius_key),
      loadPersistedTrackingState(),
    ])
      .then(([enabled_raw, accuracy_raw, custom_raw, disabled_raw, radius_raw, persisted]) => {
        if (!active) return;
        const resolved_enabled = enabled_raw === 'true' || persisted.enabled;
        const resolved_mode = accuracy_raw
          ? normalizeTrackingMode(accuracy_raw)
          : persisted.accuracy_mode;
        let resolved_custom: CustomModeIntervals = persisted.custom_intervals ?? {};
        if (custom_raw) {
          try {
            const parsed = JSON.parse(custom_raw) as CustomModeIntervals;
            if (parsed && typeof parsed === 'object') resolved_custom = parsed;
          } catch {
            // Keep default overrides.
          }
        }
        let resolved_disabled: ToggleableMovementMode[] = persisted.disabled_modes ?? [];
        if (disabled_raw) {
          try {
            const parsed = JSON.parse(disabled_raw) as unknown;
            if (Array.isArray(parsed)) {
              resolved_disabled = parsed.filter(
                (item): item is ToggleableMovementMode =>
                  item === 'walking' ||
                  item === 'running' ||
                  item === 'biking' ||
                  item === 'driving' ||
                  item === 'flying',
              );
            }
          } catch {
            // Keep default enabled modes.
          }
        }
        const parsed_radius = radius_raw ? Number(radius_raw) : persisted.geofence_radius_m;
        const resolved_radius =
          typeof parsed_radius === 'number' && Number.isFinite(parsed_radius)
            ? Math.max(100, Math.min(150, Math.round(parsed_radius)))
            : default_geofence_radius_m;

        active_adaptive_state = persisted.adaptive_state ?? createInitialAdaptiveState();
        active_stationary_anchor = persisted.stationary_anchor ?? null;
        active_last_accuracy = persisted.last_accuracy;
        active_predicted_state = movementModeToPredictedState(
          resolved_enabled,
          Boolean(persisted.filter_state.last_accepted),
          active_adaptive_state.active_mode,
        );
        active_points_count = persisted.points_count;
        if (persisted.filter_state.last_accepted) {
          active_filter_state = persisted.filter_state;
          prev_trip_id_ref.current = persisted.trip_id;
        }
        ensurePendingBatchLoaded();

        setTrackingEnabled(resolved_enabled);
        setTrackingAccuracyState(resolved_mode);
        setCustomIntervalsState(resolved_custom);
        setDisabledModesState(resolved_disabled);
        setGeofenceRadiusState(resolved_radius);
        setHydrated(true);
        bumpSnapshot();
      })
      .catch(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [bumpSnapshot, repo]);

  // Sync RAM target & disk state when user-controlled settings or active trip change.
  useEffect(() => {
    if (!hydrated) return;
    if (prev_trip_id_ref.current && active_trip_id && prev_trip_id_ref.current !== active_trip_id) {
      active_filter_state = createEmptyTrackFilterState();
      void flushPendingTrackBatch({ force: true });
    }
    if (active_trip_id) prev_trip_id_ref.current = active_trip_id;

    active_target = {
      enabled: tracking_enabled,
      trip_id: active_trip_id,
      trip_name: active_trip_name,
      owner_id,
      accuracy_mode: tracking_accuracy,
      custom_intervals,
      disabled_modes,
      geofence_radius_m,
    };
    active_points_count = track_points.length;

    if (!tracking_enabled || !active_trip_id) {
      active_predicted_state = 'off';
      syncLiveActivityFromState(true);
      void endTrackingLiveActivity();
    } else {
      active_predicted_state = movementModeToPredictedState(
        true,
        Boolean(active_filter_state.last_accepted),
        active_adaptive_state.active_mode,
      );
      syncLiveActivityFromState(true);
    }

    void persistActiveState();
  }, [
    active_trip_id,
    active_trip_name,
    custom_intervals,
    disabled_modes,
    geofence_radius_m,
    hydrated,
    owner_id,
    track_points.length,
    tracking_accuracy,
    tracking_enabled,
  ]);

  // Load persisted track points when active trip changes.
  useEffect(() => {
    if (!active_trip_id) return;
    let active = true;
    void repo
      .listTrackPoints(active_trip_id)
      .then((rows) => {
        if (active) setTrackPoints(rows);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [active_trip_id, repo]);

  // Start/stop low-power sensors (Motion Activity, SLC, Pedometer, Barometer) while tracking is on.
  useEffect(() => {
    if (!hydrated || !tracking_enabled || !active_trip_id) {
      sensor_controller_ref.current?.stop();
      sensor_controller_ref.current = null;
      return;
    }

    let active = true;
    const step_key = tripStepsSettingKey(active_trip_id);
    let stored_base_steps = 0;
    let last_saved_steps = 0;
    let latest_session_steps = 0;
    void repo
      .getSetting(step_key)
      .then((raw) => {
        if (!active) return;
        const parsed = raw !== null ? Number(raw) : NaN;
        if (Number.isFinite(parsed) && parsed > 0) {
          stored_base_steps = Math.round(parsed);
          last_saved_steps = stored_base_steps;
        }
      })
      .catch(() => undefined);

    const persistSteps = (force = false) => {
      const total = stored_base_steps + latest_session_steps;
      if (total <= last_saved_steps) return;
      if (!force && total - last_saved_steps < 10) return;
      last_saved_steps = total;
      void repo.setSetting(step_key, String(total)).catch(() => undefined);
    };

    const controller = createMotionSensorController({
      onMotionActivity: (event) => {
        if (event.confidence === 'low') return;
        if (event.state !== 'stationary' && event.state !== 'unknown') {
          void handleWakeSignal('motion', `Motion (${event.state})`);
        } else {
          const step = stepAdaptiveStateMachine(active_adaptive_state, {
            now_ms: Date.now(),
            speed_kmh: active_last_speed_kmh,
            motion_activity: event.state,
            pedometer_steps_per_min: latest_sensor_snapshot.pedometer_steps_per_min,
            pressure_hpa: latest_sensor_snapshot.barometer_pressure_hpa,
          });
          active_adaptive_state = step.next_state;
          if (step.event_label) {
            appendTelemetryEvent(step.changed_state ? 'state' : 'sensor', step.event_label);
          }
          if (step.changed_state || step.changed_mode) {
            setReconfigureKey((v) => v + 1);
          }
          bumpSnapshot();
        }
      },
      onSignificantLocation: () => {
        void handleWakeSignal('cell_wifi', 'Cell / Wi-Fi shift');
      },
      onUpdate: (next_snapshot) => {
        latest_sensor_snapshot = next_snapshot;
        if (next_snapshot.pedometer_steps > latest_session_steps) {
          latest_session_steps = next_snapshot.pedometer_steps;
          persistSteps(false);
        }
        bumpSnapshot();
      },
    });
    sensor_controller_ref.current = controller;
    void controller.start();

    return () => {
      active = false;
      persistSteps(true);
      controller.stop();
      if (sensor_controller_ref.current === controller) {
        sensor_controller_ref.current = null;
      }
    };
  }, [active_trip_id, bumpSnapshot, hydrated, repo, tracking_enabled]);

  // Sync headless background state on foreground resume and check batch age periodically.
  useEffect(() => {
    if (!hydrated) return;
    const handleAppState = (next_app_state: AppStateStatus) => {
      if (next_app_state !== 'active') return;
      void (async () => {
        const persisted = await loadPersistedTrackingState();
        if (persisted.trip_id === active_trip_id) {
          active_filter_state = persisted.filter_state;
          active_adaptive_state = persisted.adaptive_state ?? active_adaptive_state;
          active_stationary_anchor = persisted.stationary_anchor ?? active_stationary_anchor;
          active_last_accuracy = persisted.last_accuracy;
          active_predicted_state = tracking_enabled ? persisted.predicted_state : 'off';
        }
        if (active_trip_id) {
          const rows = await repo.listTrackPoints(active_trip_id).catch(() => null);
          if (rows) setTrackPoints(rows);
        }
        await flushPendingTrackBatch({ force: false });
        bumpSnapshot();
      })();
    };
    const sub = AppState.addEventListener('change', handleAppState);
    const flush_timer = setInterval(() => {
      void flushPendingTrackBatch({ force: false });
      bumpSnapshot();
    }, 30_000);
    return () => {
      sub.remove();
      clearInterval(flush_timer);
    };
  }, [active_trip_id, bumpSnapshot, hydrated, repo, tracking_enabled]);

  // Manage OS location service (GPS updates when Moving, Geofence when Stationary).
  useEffect(() => {
    if (!hydrated) return;
    let active = true;

    on_request_reconfigure_os = () => {
      if (active) setReconfigureKey((v) => v + 1);
    };
    on_state_snapshot = () => {
      if (active) bumpSnapshot();
    };
    on_background_point = (point) => {
      void repo.addTrackPoint(point).catch(() => undefined);
      if (active) {
        setTrackPoints((prev) => [...prev, point]);
      }
    };

    async function stopLocationUpdatesOnly() {
      if (subscription_ref.current) {
        subscription_ref.current.remove();
        subscription_ref.current = null;
      }
      try {
        if (await Location.hasStartedLocationUpdatesAsync(background_location_task)) {
          await Location.stopLocationUpdatesAsync(background_location_task);
        }
      } catch {
        // Ignore when task wasn't started natively.
      }
    }

    async function stopGeofenceOnly() {
      try {
        if (await Location.hasStartedGeofencingAsync(stationary_geofence_task)) {
          await Location.stopGeofencingAsync(stationary_geofence_task);
        }
      } catch {
        // Ignore when geofence wasn't started natively.
      }
    }

    if (!tracking_enabled || !active_trip_id || !owner_id) {
      void stopLocationUpdatesOnly();
      void stopGeofenceOnly();
      return () => {
        active = false;
        on_background_point = null;
        on_state_snapshot = null;
        on_request_reconfigure_os = null;
      };
    }

    void (async () => {
      try {
        let fg = await Location.getForegroundPermissionsAsync();
        if (!fg.granted && fg.canAskAgain) {
          fg = await Location.requestForegroundPermissionsAsync();
        }
        if (!active) return;
        if (!fg.granted) {
          setTrackingError('Location permission is required for tracking.');
          setTrackingEnabled(false);
          void repo.setSetting(tracking_setting_key, 'false').catch(() => undefined);
          return;
        }
        setTrackingError('');

        // Stationary state: keep GPS hardware off and anchor a 100–150 m geofence.
        if (active_adaptive_state.tracking_state === 'stationary') {
          await stopLocationUpdatesOnly();
          let bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
          if (bg && !bg.granted && bg.canAskAgain) {
            bg = await Location.requestBackgroundPermissionsAsync().catch(() => null);
          }
          if (!active || active_adaptive_state.tracking_state !== 'stationary') return;

          if (!active_stationary_anchor) {
            let anchor_pos = await Location.getLastKnownPositionAsync({ maxAge: 300_000 }).catch(
              () => null,
            );
            if (!anchor_pos) {
              anchor_pos = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Low,
              }).catch(() => null);
            }
            if (!active || active_adaptive_state.tracking_state !== 'stationary') return;
            if (anchor_pos) {
              active_stationary_anchor = {
                latitude: anchor_pos.coords.latitude,
                longitude: anchor_pos.coords.longitude,
              };
              await persistActiveState();
            }
          }

          if (bg?.granted && active_stationary_anchor) {
            try {
              await Location.startGeofencingAsync(stationary_geofence_task, [
                {
                  identifier: 'stationary-anchor',
                  latitude: active_stationary_anchor.latitude,
                  longitude: active_stationary_anchor.longitude,
                  radius: geofence_radius_m,
                  notifyOnEnter: false,
                  notifyOnExit: true,
                },
              ]);
              appendTelemetryEvent('state', `Geofence armed (${geofence_radius_m}m), GPS off`);
            } catch {
              setTrackingError('Geofence unavailable on this build.');
            }
          } else if (!bg?.granted) {
            setTrackingError('Allow "All the time" location for background tracking.');
            appendTelemetryEvent(
              'state',
              'Stationary · GPS off (background location needed for geofence)',
            );
          } else {
            appendTelemetryEvent(
              'state',
              'Stationary · GPS off (waiting for geofence anchor or wake signals)',
            );
          }
          bumpSnapshot();
          return;
        }

        // Moving state: disarm geofence and start adaptive GPS updates.
        await stopGeofenceOnly();
        const os_cfg = buildActiveOsConfig(
          true,
          'moving',
          active_adaptive_state.active_mode,
          tracking_accuracy,
          custom_intervals,
        );
        const mode_key =
          active_adaptive_state.active_mode === 'still'
            ? 'walking'
            : active_adaptive_state.active_mode;
        const mode_cfg = mode_configs[mode_key];

        let bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
        if (bg && !bg.granted && bg.canAskAgain) {
          bg = await Location.requestBackgroundPermissionsAsync().catch(() => null);
        }
        if (!active) return;

        if (bg?.granted) {
          try {
            await Location.startLocationUpdatesAsync(background_location_task, {
              accuracy: accuracy_map[tracking_accuracy],
              timeInterval: os_cfg.time_interval_ms,
              distanceInterval: os_cfg.distance_interval_m,
              deferredUpdatesInterval: os_cfg.deferred_interval_ms,
              deferredUpdatesDistance: os_cfg.deferred_distance_m,
              pausesUpdatesAutomatically: false,
              activityType: os_activity_type_map[mode_cfg.activity_type],
              showsBackgroundLocationIndicator: true,
              foregroundService: {
                notificationTitle: `Tracking · ${mode_cfg.label}`,
                notificationBody: `${os_cfg.accuracy_label} accuracy · every ${os_cfg.distance_interval_m}m`,
              },
            });
            appendTelemetryEvent(
              'mode',
              `GPS started: ${mode_cfg.label} · ${os_cfg.accuracy_label} · ${os_cfg.distance_interval_m}m`,
            );
            const immediate = await Location.getLastKnownPositionAsync({ maxAge: 15_000 }).catch(
              () => null,
            );
            if (immediate && active) {
              void processLocationBatch([immediate], false);
            }
            bumpSnapshot();
            return;
          } catch {
            setTrackingError('Background service unavailable. Tracking in foreground only.');
          }
        } else {
          setTrackingError('Allow "All the time" location for background tracking.');
        }

        const sub = await Location.watchPositionAsync(
          {
            accuracy: accuracy_map[tracking_accuracy],
            timeInterval: os_cfg.time_interval_ms,
            distanceInterval: os_cfg.distance_interval_m,
          },
          (location) => {
            if (!active) return;
            void processLocationBatch([location], false);
          },
        );
        if (!active) {
          sub.remove();
          return;
        }
        subscription_ref.current = sub;
      } catch (failure) {
        if (active) {
          setTrackingError(
            failure instanceof Error ? failure.message : 'Unable to start location tracking.',
          );
          setTrackingEnabled(false);
        }
      }
    })();

    return () => {
      active = false;
      on_background_point = null;
      on_state_snapshot = null;
      on_request_reconfigure_os = null;
      if (subscription_ref.current) {
        subscription_ref.current.remove();
        subscription_ref.current = null;
      }
    };
  }, [
    active_trip_id,
    bumpSnapshot,
    custom_intervals,
    geofence_radius_m,
    hydrated,
    owner_id,
    reconfigure_key,
    repo,
    tracking_accuracy,
    tracking_enabled,
  ]);

  const toggleTracking = useCallback(async () => {
    const next = !tracking_enabled;
    setTrackingError('');
    if (next) {
      active_adaptive_state = createInitialAdaptiveState();
      active_stationary_anchor = null;
      active_predicted_state = 'stationary';
      appendTelemetryEvent('state', 'Tracking started (Stationary · GPS off)');
    } else {
      active_target.enabled = false;
      active_predicted_state = 'off';
      active_adaptive_state = createInitialAdaptiveState();
      active_stationary_anchor = null;
      appendTelemetryEvent('state', 'Tracking stopped');
      await flushPendingTrackBatch({ force: true });
    }
    setTrackingEnabled(next);
    bumpSnapshot();
    await repo.setSetting(tracking_setting_key, next ? 'true' : 'false').catch(() => undefined);
  }, [bumpSnapshot, repo, tracking_enabled]);

  const setTrackingAccuracy = useCallback(
    async (mode: TrackingAccuracyMode) => {
      const normalized = normalizeTrackingMode(mode);
      setTrackingAccuracyState(normalized);
      appendTelemetryEvent('mode', `Accuracy set to ${normalized}`);
      await repo.setSetting(tracking_accuracy_key, normalized).catch(() => undefined);
    },
    [repo],
  );

  const setCustomModeInterval = useCallback(
    async (mode: Exclude<MovementMode, 'still'>, distance_m: number | null) => {
      setCustomIntervalsState((prev) => {
        const next: CustomModeIntervals = { ...prev };
        if (distance_m === null) {
          delete next[mode];
        } else {
          next[mode] = clampCustomModeInterval(mode, distance_m);
        }
        void repo
          .setSetting(tracking_custom_intervals_key, JSON.stringify(next))
          .catch(() => undefined);
        return next;
      });
      setReconfigureKey((v) => v + 1);
    },
    [repo],
  );

  const toggleModeEnabled = useCallback(
    async (mode: ToggleableMovementMode) => {
      setDisabledModesState((prev) => {
        const exists = prev.includes(mode);
        const next = exists ? prev.filter((item) => item !== mode) : [...prev, mode];
        active_target.disabled_modes = next;
        void repo
          .setSetting(tracking_disabled_modes_key, JSON.stringify(next))
          .catch(() => undefined);
        appendTelemetryEvent('mode', `${mode_configs[mode].label} ${exists ? 'enabled' : 'disabled'}`);
        return next;
      });
      bumpSnapshot();
    },
    [bumpSnapshot, repo],
  );

  const setGeofenceRadius = useCallback(
    async (radius_m: number) => {
      const clamped = Math.max(100, Math.min(150, Math.round(radius_m)));
      setGeofenceRadiusState(clamped);
      await repo.setSetting(tracking_geofence_radius_key, String(clamped)).catch(() => undefined);
      setReconfigureKey((v) => v + 1);
    },
    [repo],
  );

  const flushPendingBatchNow = useCallback(async () => {
    await flushPendingTrackBatch({ force: true });
    bumpSnapshot();
  }, [bumpSnapshot]);

  const requestMotionPermission = useCallback(async () => {
    const status = await requestPlatformMotionPermission();
    latest_sensor_snapshot = {
      ...latest_sensor_snapshot,
      motion_permission: status,
    };
    appendTelemetryEvent('sensor', `Motion permission: ${status}`);
    bumpSnapshot();
    if (status === 'granted' && tracking_enabled) {
      setReconfigureKey((v) => v + 1);
    }
  }, [bumpSnapshot, tracking_enabled]);

  const simulateWakeSignal = useCallback(
    async (signal: WakeSignalKind) => {
      await handleWakeSignal(signal, `Dev simulate (${signal})`);
    },
    [],
  );

  const clearTrackedRoute = useCallback(
    async (trip_id: string) => {
      dropPendingTrackCardsForTrip(trip_id);
      await repo.clearTrackPoints(trip_id);
      if (trip_id === active_trip_id) {
        active_filter_state = createEmptyTrackFilterState();
        active_last_accuracy = null;
        active_last_speed_kmh = null;
        active_last_fix = null;
        active_points_count = 0;
        active_predicted_state = tracking_enabled
          ? movementModeToPredictedState(true, false, active_adaptive_state.active_mode)
          : 'off';
        setTrackPoints([]);
        appendTelemetryEvent('batch', 'Cleared tracked route and pending buffer');
        syncLiveActivityFromState(true);
        await persistActiveState();
        bumpSnapshot();
      }
    },
    [active_trip_id, bumpSnapshot, repo, tracking_enabled],
  );

  const value = useMemo<LocationTrackingContextValue>(() => {
    const batch = ensurePendingBatchLoaded();
    const oldest_ms =
      batch.length > 0
        ? batch.reduce((min, item) => (item.queued_at_ms < min ? item.queued_at_ms : min), batch[0].queued_at_ms)
        : null;
    return {
      tracking_enabled,
      tracking_state: active_adaptive_state.tracking_state,
      active_mode: active_adaptive_state.active_mode,
      tracking_accuracy,
      custom_intervals,
      disabled_modes,
      geofence_radius_m,
      tracking_error,
      track_points: active_trip_id ? track_points : [],
      last_accuracy: active_last_accuracy,
      last_speed_kmh: active_last_speed_kmh,
      last_fix: active_last_fix,
      skipped_count: 0,
      predicted_state: tracking_enabled ? active_predicted_state : 'off',
      adaptive_state: { ...active_adaptive_state, wake_signals: { ...active_adaptive_state.wake_signals } },
      sensor_telemetry: { ...latest_sensor_snapshot },
      pending_batch_count: batch.length,
      pending_batch_oldest_ms: oldest_ms,
      telemetry_log: telemetry_log_buffer,
      active_os_config: buildActiveOsConfig(
        tracking_enabled,
        active_adaptive_state.tracking_state,
        active_adaptive_state.active_mode,
        tracking_accuracy,
        custom_intervals,
      ),
      toggleTracking,
      setTrackingAccuracy,
      setCustomModeInterval,
      toggleModeEnabled,
      setGeofenceRadius,
      flushPendingBatchNow,
      requestMotionPermission,
      simulateWakeSignal,
      clearTrackedRoute,
    };
    // snapshot_tick intentionally invalidates memo when module-level sensor/state snapshots update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    active_trip_id,
    clearTrackedRoute,
    custom_intervals,
    disabled_modes,
    flushPendingBatchNow,
    geofence_radius_m,
    requestMotionPermission,
    setCustomModeInterval,
    setGeofenceRadius,
    setTrackingAccuracy,
    simulateWakeSignal,
    snapshot_tick,
    toggleModeEnabled,
    toggleTracking,
    track_points,
    tracking_accuracy,
    tracking_enabled,
    tracking_error,
  ]);

  return (
    <tracking_context.Provider value={value}>
      {children}
    </tracking_context.Provider>
  );
}

export function useLocationTracking(): LocationTrackingContextValue {
  const value = useContext(tracking_context);
  if (!value) {
    throw new Error('useLocationTracking must be used inside LocationTrackingProvider.');
  }
  return value;
}
