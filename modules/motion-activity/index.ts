import { EventEmitter, requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

export type NativeMotionState =
  | 'unknown'
  | 'stationary'
  | 'walking'
  | 'running'
  | 'cycling'
  | 'automotive';

export type MotionConfidence = 'low' | 'medium' | 'high';

export interface MotionActivityEvent {
  state: NativeMotionState;
  confidence: MotionConfidence;
  timestamp_ms: number;
}

export interface SignificantLocationEvent {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp_ms: number;
}

export interface MotionAvailability {
  motion: boolean;
  slc: boolean;
}

export interface MotionPermissionStatus {
  granted: boolean;
  status: 'granted' | 'denied' | 'undetermined' | 'unavailable';
}

type MotionActivityEvents = {
  onMotionActivityChange: (event: MotionActivityEvent) => void;
  onSignificantLocationChange: (event: SignificantLocationEvent) => void;
};

interface MotionActivityNativeModule {
  isAvailable(): MotionAvailability;
  getPermissionStatus(): MotionPermissionStatus;
  requestPermissionsAsync(): Promise<MotionPermissionStatus>;
  startMotionMonitoring(): boolean;
  stopMotionMonitoring(): void;
  startSignificantLocationChanges(): boolean;
  stopSignificantLocationChanges(): void;
  getLatestMotionSnapshot(): MotionActivityEvent | null;
}

const native_module = requireOptionalNativeModule<MotionActivityNativeModule>('MotionActivity');
const emitter = native_module
  ? new EventEmitter<MotionActivityEvents>(native_module as never)
  : null;

export function isMotionModuleCompiled(): boolean {
  return Boolean(native_module);
}

export function getMotionAvailability(): MotionAvailability {
  if (!native_module) return { motion: false, slc: false };
  try {
    return native_module.isAvailable();
  } catch {
    return { motion: false, slc: false };
  }
}

export function getMotionPermissionStatus(): MotionPermissionStatus {
  if (!native_module) return { granted: false, status: 'unavailable' };
  try {
    return native_module.getPermissionStatus();
  } catch {
    return { granted: false, status: 'unavailable' };
  }
}

export async function requestMotionPermissionsAsync(): Promise<MotionPermissionStatus> {
  if (!native_module) return { granted: false, status: 'unavailable' };
  try {
    return await native_module.requestPermissionsAsync();
  } catch {
    return { granted: false, status: 'denied' };
  }
}

export function startMotionMonitoring(): boolean {
  if (!native_module) return false;
  try {
    return native_module.startMotionMonitoring();
  } catch {
    return false;
  }
}

export function stopMotionMonitoring(): void {
  if (!native_module) return;
  try {
    native_module.stopMotionMonitoring();
  } catch {
    // Ignore stop errors when inactive.
  }
}

export function startSignificantLocationChanges(): boolean {
  if (!native_module) return false;
  try {
    return native_module.startSignificantLocationChanges();
  } catch {
    return false;
  }
}

export function stopSignificantLocationChanges(): void {
  if (!native_module) return;
  try {
    native_module.stopSignificantLocationChanges();
  } catch {
    // Ignore stop errors when inactive.
  }
}

export function getLatestMotionSnapshot(): MotionActivityEvent | null {
  if (!native_module) return null;
  try {
    return native_module.getLatestMotionSnapshot();
  } catch {
    return null;
  }
}

export function addMotionActivityListener(
  listener: (event: MotionActivityEvent) => void,
): EventSubscription | null {
  if (!emitter) return null;
  return emitter.addListener('onMotionActivityChange', listener);
}

export function addSignificantLocationListener(
  listener: (event: SignificantLocationEvent) => void,
): EventSubscription | null {
  if (!emitter) return null;
  return emitter.addListener('onSignificantLocationChange', listener);
}
