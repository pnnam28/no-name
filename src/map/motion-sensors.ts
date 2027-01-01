import { PermissionsAndroid, Platform } from 'react-native';
import { Barometer, Pedometer } from 'expo-sensors';
import {
  addMotionActivityListener,
  addSignificantLocationListener,
  getLatestMotionSnapshot,
  getMotionAvailability,
  getMotionPermissionStatus,
  isMotionModuleCompiled,
  requestMotionPermissionsAsync,
  startMotionMonitoring,
  startSignificantLocationChanges,
  stopMotionMonitoring,
  stopSignificantLocationChanges,
  type MotionActivityEvent,
  type SignificantLocationEvent,
} from '../../modules/motion-activity';

export interface SensorTelemetrySnapshot {
  motion_module_compiled: boolean;
  motion_available: boolean;
  motion_permission: 'granted' | 'denied' | 'undetermined' | 'unavailable';
  slc_available: boolean;
  pedometer_available: boolean;
  barometer_available: boolean;
  motion_activity: MotionActivityEvent | null;
  last_slc: SignificantLocationEvent | null;
  pedometer_steps: number;
  pedometer_steps_per_min: number | null;
  barometer_pressure_hpa: number | null;
  barometer_relative_altitude_m: number | null;
}

export async function requestPlatformMotionPermission(): Promise<
  'granted' | 'denied' | 'undetermined' | 'unavailable'
> {
  if (Platform.OS === 'web') return 'unavailable';
  if (Platform.OS === 'android') {
    if (Platform.Version < 29) return 'granted';
    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION,
      );
      return result === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  const status = await requestMotionPermissionsAsync();
  return status.status;
}

export interface MotionSensorController {
  start: () => Promise<void>;
  stop: () => void;
  getSnapshot: () => SensorTelemetrySnapshot;
}

export function createMotionSensorController(callbacks: {
  onMotionActivity?: (event: MotionActivityEvent) => void;
  onSignificantLocation?: (event: SignificantLocationEvent) => void;
  onUpdate?: (snapshot: SensorTelemetrySnapshot) => void;
}): MotionSensorController {
  const availability = getMotionAvailability();
  const snapshot: SensorTelemetrySnapshot = {
    motion_module_compiled: isMotionModuleCompiled(),
    motion_available: availability.motion,
    motion_permission: getMotionPermissionStatus().status,
    slc_available: availability.slc,
    pedometer_available: false,
    barometer_available: false,
    motion_activity: getLatestMotionSnapshot(),
    last_slc: null,
    pedometer_steps: 0,
    pedometer_steps_per_min: null,
    barometer_pressure_hpa: null,
    barometer_relative_altitude_m: null,
  };

  let started = false;
  let step_started_ms = 0;
  let motion_sub: { remove: () => void } | null = null;
  let slc_sub: { remove: () => void } | null = null;
  let pedometer_sub: { remove: () => void } | null = null;
  let barometer_sub: { remove: () => void } | null = null;

  const emit = () => {
    callbacks.onUpdate?.({ ...snapshot });
  };

  return {
    async start() {
      if (started || Platform.OS === 'web') return;
      started = true;

      // Refresh availability & permissions safely.
      const perm = getMotionPermissionStatus();
      snapshot.motion_permission = perm.status;

      if (snapshot.motion_module_compiled) {
        motion_sub = addMotionActivityListener((event) => {
          snapshot.motion_activity = event;
          callbacks.onMotionActivity?.(event);
          emit();
        });
        slc_sub = addSignificantLocationListener((event) => {
          snapshot.last_slc = event;
          callbacks.onSignificantLocation?.(event);
          emit();
        });
        if (perm.granted) {
          startMotionMonitoring();
        }
        if (snapshot.slc_available) {
          startSignificantLocationChanges();
        }
      }

      try {
        const ped_available = await Pedometer.isAvailableAsync();
        snapshot.pedometer_available = ped_available;
        if (ped_available) {
          step_started_ms = Date.now();
          pedometer_sub = Pedometer.watchStepCount((result) => {
            snapshot.pedometer_steps = result.steps;
            const elapsed_min = Math.max(0.1, (Date.now() - step_started_ms) / 60_000);
            snapshot.pedometer_steps_per_min = Math.round(result.steps / elapsed_min);
            emit();
          });
        }
      } catch {
        snapshot.pedometer_available = false;
      }

      try {
        const baro_available = await Barometer.isAvailableAsync();
        snapshot.barometer_available = baro_available;
        if (baro_available) {
          Barometer.setUpdateInterval(10_000);
          barometer_sub = Barometer.addListener((reading) => {
            snapshot.barometer_pressure_hpa = reading.pressure;
            snapshot.barometer_relative_altitude_m =
              typeof reading.relativeAltitude === 'number' ? reading.relativeAltitude : null;
            emit();
          });
        }
      } catch {
        snapshot.barometer_available = false;
      }

      emit();
    },

    stop() {
      if (!started) return;
      started = false;
      motion_sub?.remove();
      slc_sub?.remove();
      pedometer_sub?.remove();
      barometer_sub?.remove();
      motion_sub = null;
      slc_sub = null;
      pedometer_sub = null;
      barometer_sub = null;
      stopMotionMonitoring();
      stopSignificantLocationChanges();
    },

    getSnapshot() {
      return { ...snapshot };
    },
  };
}
