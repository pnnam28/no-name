export type TrackingState = 'stationary' | 'moving';

export type MovementMode =
  | 'still'
  | 'walking'
  | 'running'
  | 'biking'
  | 'driving'
  | 'flying';

export type UserAccuracyLevel = 'low' | 'balanced' | 'high';

export type WakeSignalKind = 'geofence' | 'motion' | 'cell_wifi';

export type MotionActivityKind =
  | 'unknown'
  | 'stationary'
  | 'walking'
  | 'running'
  | 'cycling'
  | 'automotive';

export interface ModeConfig {
  mode: MovementMode;
  label: string;
  min_distance_m: number;
  max_distance_m: number;
  default_distance_m: number;
  time_interval_ms: number;
  deferred_interval_ms: number;
  deferred_distance_m: number;
  activity_type: 'other' | 'fitness' | 'automotive' | 'airborne';
  stop_countdown_ms: number;
}

export const default_geofence_radius_m = 125;
export const motion_sustain_ms = 10_000;
export const wake_signal_window_ms = 90_000;
export const mode_hysteresis_count = 2;
export const flight_pressure_drop_hpa = 4; // ~35+ m sudden climb or pressurized cabin drop
export const flight_speed_enter_kmh = 500;
export const flight_speed_exit_kmh = 100;
export const running_speed_enter_kmh = 8;

export const mode_configs: Record<MovementMode, ModeConfig> = {
  still: {
    mode: 'still',
    label: 'Still',
    min_distance_m: 0,
    max_distance_m: 0,
    default_distance_m: 0,
    time_interval_ms: 0,
    deferred_interval_ms: 0,
    deferred_distance_m: 0,
    activity_type: 'other',
    stop_countdown_ms: 0,
  },
  walking: {
    mode: 'walking',
    label: 'Walking',
    min_distance_m: 5,
    max_distance_m: 15,
    default_distance_m: 10,
    time_interval_ms: 8_000,
    deferred_interval_ms: 60_000,
    deferred_distance_m: 50,
    activity_type: 'fitness',
    stop_countdown_ms: 35_000, // 30–45 s
  },
  running: {
    mode: 'running',
    label: 'Running',
    min_distance_m: 10,
    max_distance_m: 25,
    default_distance_m: 15,
    time_interval_ms: 6_000,
    deferred_interval_ms: 60_000,
    deferred_distance_m: 75,
    activity_type: 'fitness',
    stop_countdown_ms: 40_000, // 30–45 s
  },
  biking: {
    mode: 'biking',
    label: 'Biking',
    min_distance_m: 25,
    max_distance_m: 50,
    default_distance_m: 35,
    time_interval_ms: 10_000,
    deferred_interval_ms: 90_000,
    deferred_distance_m: 150,
    activity_type: 'fitness',
    stop_countdown_ms: 90_000, // 1–2 min
  },
  driving: {
    mode: 'driving',
    label: 'Driving',
    min_distance_m: 50,
    max_distance_m: 150,
    default_distance_m: 100,
    time_interval_ms: 15_000,
    deferred_interval_ms: 120_000,
    deferred_distance_m: 300,
    activity_type: 'automotive',
    stop_countdown_ms: 90_000, // 1–2 min
  },
  flying: {
    mode: 'flying',
    label: 'Flying',
    min_distance_m: 10_000,
    max_distance_m: 50_000,
    default_distance_m: 20_000,
    time_interval_ms: 120_000,
    deferred_interval_ms: 300_000,
    deferred_distance_m: 20_000,
    activity_type: 'airborne',
    stop_countdown_ms: 180_000, // 3 min after exiting Flying
  },
};

export type CustomModeIntervals = Partial<Record<Exclude<MovementMode, 'still'>, number>>;

export function clampCustomModeInterval(
  mode: Exclude<MovementMode, 'still'>,
  distance_m: number,
): number {
  const cfg = mode_configs[mode];
  if (!Number.isFinite(distance_m)) return cfg.default_distance_m;
  return Math.round(Math.max(cfg.min_distance_m, Math.min(cfg.max_distance_m, distance_m)));
}

export function resolveModeDistanceInterval(
  mode: MovementMode,
  accuracy: UserAccuracyLevel,
  custom_intervals?: CustomModeIntervals,
): number {
  if (mode === 'still') return 0;
  const custom = custom_intervals?.[mode];
  if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) {
    return clampCustomModeInterval(mode, custom);
  }
  const cfg = mode_configs[mode];
  if (accuracy === 'high') return cfg.min_distance_m;
  if (accuracy === 'low') return cfg.max_distance_m;
  return cfg.default_distance_m;
}

export interface WakeSignalTimestamps {
  geofence_ms: number | null;
  motion_ms: number | null;
  cell_wifi_ms: number | null;
}

export interface AdaptiveMachineState {
  tracking_state: TrackingState;
  active_mode: MovementMode;
  wake_signals: WakeSignalTimestamps;
  motion_started_ms: number | null;
  countdown_started_at_ms: number | null;
  countdown_mode: MovementMode | null;
  candidate_mode: MovementMode | null;
  candidate_count: number;
  baseline_pressure_hpa: number | null;
}

export function createInitialAdaptiveState(): AdaptiveMachineState {
  return {
    tracking_state: 'stationary',
    active_mode: 'still',
    wake_signals: {
      geofence_ms: null,
      motion_ms: null,
      cell_wifi_ms: null,
    },
    motion_started_ms: null,
    countdown_started_at_ms: null,
    countdown_mode: null,
    candidate_mode: null,
    candidate_count: 0,
    baseline_pressure_hpa: null,
  };
}

export function countActiveWakeSignals(
  signals: WakeSignalTimestamps,
  now_ms: number,
  window_ms = wake_signal_window_ms,
): { count: number; active: WakeSignalKind[] } {
  const active: WakeSignalKind[] = [];
  if (signals.geofence_ms !== null && now_ms - signals.geofence_ms <= window_ms) {
    active.push('geofence');
  }
  if (signals.motion_ms !== null && now_ms - signals.motion_ms <= window_ms) {
    active.push('motion');
  }
  if (signals.cell_wifi_ms !== null && now_ms - signals.cell_wifi_ms <= window_ms) {
    active.push('cell_wifi');
  }
  return { count: active.length, active };
}

export interface WakeEvaluationResult {
  next_state: AdaptiveMachineState;
  should_wake: boolean;
  active_signals: WakeSignalKind[];
  reason: string | null;
}

export function recordWakeSignal(
  state: AdaptiveMachineState,
  signal: WakeSignalKind,
  now_ms: number,
  options?: { motion_permission_granted?: boolean },
): WakeEvaluationResult {
  const wake_signals: WakeSignalTimestamps = {
    ...state.wake_signals,
    ...(signal === 'geofence' ? { geofence_ms: now_ms } : {}),
    ...(signal === 'motion' ? { motion_ms: now_ms } : {}),
    ...(signal === 'cell_wifi' ? { cell_wifi_ms: now_ms } : {}),
  };

  if (state.tracking_state === 'moving') {
    return {
      next_state: {
        ...state,
        wake_signals,
        countdown_started_at_ms: null,
        countdown_mode: null,
      },
      should_wake: false,
      active_signals: countActiveWakeSignals(wake_signals, now_ms).active,
      reason: 'already_moving_cancelled_countdown',
    };
  }

  const { count, active } = countActiveWakeSignals(wake_signals, now_ms);
  const motion_allowed = options?.motion_permission_granted !== false;

  // 2-of-3 consensus when motion permission is available; fallback to geofence exit when denied.
  const should_wake =
    count >= 2 || (!motion_allowed && signal === 'geofence');

  if (!should_wake) {
    return {
      next_state: { ...state, wake_signals },
      should_wake: false,
      active_signals: active,
      reason: `waiting_for_consensus_${count}_of_3`,
    };
  }

  return {
    next_state: {
      ...state,
      tracking_state: 'moving',
      active_mode: state.active_mode === 'still' ? 'walking' : state.active_mode,
      wake_signals,
      countdown_started_at_ms: null,
      countdown_mode: null,
      candidate_mode: null,
      candidate_count: 0,
    },
    should_wake: true,
    active_signals: active,
    reason: count >= 2 ? `wake_consensus_${active.join('+')}` : 'wake_geofence_fallback',
  };
}

export function classifyCandidateMode(input: {
  speed_kmh: number | null;
  motion_activity: MotionActivityKind;
  pedometer_steps_per_min: number | null;
  pressure_hpa: number | null;
  baseline_pressure_hpa: number | null;
  current_mode: MovementMode;
}): MovementMode {
  const {
    speed_kmh,
    motion_activity,
    pedometer_steps_per_min,
    pressure_hpa,
    baseline_pressure_hpa,
    current_mode,
  } = input;

  const has_pressure_drop =
    pressure_hpa !== null &&
    baseline_pressure_hpa !== null &&
    baseline_pressure_hpa - pressure_hpa >= flight_pressure_drop_hpa;
  const is_foot_verified =
    (typeof pedometer_steps_per_min === 'number' && pedometer_steps_per_min >= 30) ||
    motion_activity === 'walking' ||
    motion_activity === 'running';

  // Flying exit rule: cabin pressure rises back near baseline AND speed drops < 100 km/h (or ground motion).
  if (current_mode === 'flying') {
    const pressure_stabilized =
      pressure_hpa === null ||
      baseline_pressure_hpa === null ||
      baseline_pressure_hpa - pressure_hpa < flight_pressure_drop_hpa * 0.5;
    const ground_motion =
      motion_activity === 'walking' ||
      motion_activity === 'running' ||
      motion_activity === 'automotive';
    const slow_enough = speed_kmh !== null && speed_kmh < flight_speed_exit_kmh;
    if (pressure_stabilized && (slow_enough || ground_motion)) {
      if (ground_motion && motion_activity === 'automotive') return 'driving';
      if (ground_motion && (motion_activity === 'walking' || motion_activity === 'running')) {
        return motion_activity;
      }
      if (speed_kmh !== null && speed_kmh >= 25) return 'driving';
      return 'walking';
    }
    return 'flying';
  }

  // Flying entry rule: barometer drop + high speed (or unambiguous flight speed >= 500 km/h).
  if (
    !is_foot_verified &&
    ((speed_kmh !== null && speed_kmh >= flight_speed_enter_kmh) ||
      (has_pressure_drop && speed_kmh !== null && speed_kmh >= 180))
  ) {
    return 'flying';
  }

  // Prefer Motion Activity + Pedometer when high confidence matches realistic speed.
  if (motion_activity === 'automotive') {
    return 'driving';
  }
  if (motion_activity === 'cycling') {
    return 'biking';
  }
  if (motion_activity === 'running') {
    return 'running';
  }
  if (motion_activity === 'walking') {
    if (typeof pedometer_steps_per_min === 'number' && pedometer_steps_per_min >= 145) {
      return 'running';
    }
    return 'walking';
  }

  // Speed fallback when Motion Activity is unknown/unavailable.
  if (speed_kmh !== null && Number.isFinite(speed_kmh)) {
    if (speed_kmh < 1) return 'still';
    if (speed_kmh < running_speed_enter_kmh) return 'walking';
    if (speed_kmh < 14) {
      return typeof pedometer_steps_per_min === 'number' && pedometer_steps_per_min >= 110
        ? 'running'
        : 'biking';
    }
    if (speed_kmh < 25) return 'biking';
    if (speed_kmh < flight_speed_enter_kmh) return 'driving';
    return 'flying';
  }

  if (motion_activity === 'stationary') {
    return 'still';
  }

  return current_mode;
}

export interface AdaptiveTransitionResult {
  next_state: AdaptiveMachineState;
  changed_state: boolean;
  changed_mode: boolean;
  entered_stationary: boolean;
  event_label: string | null;
}

export function stepAdaptiveStateMachine(
  state: AdaptiveMachineState,
  input: {
    now_ms: number;
    speed_kmh: number | null;
    motion_activity: MotionActivityKind;
    pedometer_steps_per_min: number | null;
    pressure_hpa: number | null;
    inside_geofence?: boolean;
  },
): AdaptiveTransitionResult {
  const { now_ms, motion_activity, pressure_hpa } = input;
  const baseline_pressure_hpa =
    state.baseline_pressure_hpa ??
    (pressure_hpa !== null && Number.isFinite(pressure_hpa) ? pressure_hpa : null);

  const is_still_reading =
    motion_activity === 'stationary' ||
    (input.speed_kmh !== null && input.speed_kmh < 1 && motion_activity !== 'walking' && motion_activity !== 'running');

  // Track sustained motion duration (> 10 s) for wake verification.
  let motion_started_ms = state.motion_started_ms;
  let wake_signals = state.wake_signals;
  if (!is_still_reading && motion_activity !== 'unknown') {
    if (motion_started_ms === null) {
      motion_started_ms = now_ms;
    }
    if (now_ms - motion_started_ms >= motion_sustain_ms) {
      wake_signals = { ...wake_signals, motion_ms: now_ms };
    }
  } else {
    motion_started_ms = null;
  }

  if (state.tracking_state === 'stationary') {
    return {
      next_state: {
        ...state,
        motion_started_ms,
        wake_signals,
        baseline_pressure_hpa,
      },
      changed_state: false,
      changed_mode: false,
      entered_stationary: false,
      event_label: null,
    };
  }

  const candidate = classifyCandidateMode({
    speed_kmh: input.speed_kmh,
    motion_activity,
    pedometer_steps_per_min: input.pedometer_steps_per_min,
    pressure_hpa,
    baseline_pressure_hpa,
    current_mode: state.active_mode,
  });

  // Handle Moving -> Still countdown (skip direct drop from Flying until exited).
  if (candidate === 'still' && state.active_mode !== 'flying') {
    const countdown_mode = state.countdown_mode ?? (state.active_mode === 'still' ? 'walking' : state.active_mode);
    const countdown_started_at_ms = state.countdown_started_at_ms ?? now_ms;
    const target_ms = mode_configs[countdown_mode].stop_countdown_ms || 35_000;

    if (now_ms - countdown_started_at_ms >= target_ms) {
      return {
        next_state: {
          ...state,
          tracking_state: 'stationary',
          active_mode: 'still',
          wake_signals: { geofence_ms: null, motion_ms: null, cell_wifi_ms: null },
          motion_started_ms: null,
          countdown_started_at_ms: null,
          countdown_mode: null,
          candidate_mode: null,
          candidate_count: 0,
          baseline_pressure_hpa,
        },
        changed_state: true,
        changed_mode: true,
        entered_stationary: true,
        event_label: `stop_countdown_expired (${Math.round(target_ms / 1000)}s after ${countdown_mode})`,
      };
    }

    return {
      next_state: {
        ...state,
        motion_started_ms,
        wake_signals,
        countdown_started_at_ms,
        countdown_mode,
        baseline_pressure_hpa,
      },
      changed_state: false,
      changed_mode: false,
      entered_stationary: false,
      event_label: state.countdown_started_at_ms === null ? `countdown_started (${countdown_mode})` : null,
    };
  }

  // Movement resumed or active mode detected — cancel any pending stop countdown.
  const cancelled_countdown = state.countdown_started_at_ms !== null;
  if (candidate === state.active_mode || candidate === 'still') {
    return {
      next_state: {
        ...state,
        motion_started_ms,
        wake_signals,
        countdown_started_at_ms: null,
        countdown_mode: null,
        candidate_mode: null,
        candidate_count: 0,
        baseline_pressure_hpa,
      },
      changed_state: false,
      changed_mode: false,
      entered_stationary: false,
      event_label: cancelled_countdown ? 'countdown_cancelled' : null,
    };
  }

  // Hysteresis: require consistent readings before restarting OS location updates for a new mode.
  const next_count = state.candidate_mode === candidate ? state.candidate_count + 1 : 1;
  if (next_count >= mode_hysteresis_count) {
    return {
      next_state: {
        ...state,
        active_mode: candidate,
        motion_started_ms,
        wake_signals,
        countdown_started_at_ms: null,
        countdown_mode: null,
        candidate_mode: null,
        candidate_count: 0,
        baseline_pressure_hpa: candidate === 'flying' ? baseline_pressure_hpa : pressure_hpa ?? baseline_pressure_hpa,
      },
      changed_state: false,
      changed_mode: true,
      entered_stationary: false,
      event_label: `mode_switched: ${state.active_mode} -> ${candidate}`,
    };
  }

  return {
    next_state: {
      ...state,
      motion_started_ms,
      wake_signals,
      countdown_started_at_ms: null,
      countdown_mode: null,
      candidate_mode: candidate,
      candidate_count: next_count,
      baseline_pressure_hpa,
    },
    changed_state: false,
    changed_mode: false,
    entered_stationary: false,
    event_label: cancelled_countdown ? 'countdown_cancelled' : null,
  };
}
