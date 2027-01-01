import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';

const device_id_storage_key = 'app.device_id';
const uuid_regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let cached_device_id: string | null = null;
let pending_promise: Promise<string> | null = null;

async function readStoredDeviceId(): Promise<string | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof globalThis.localStorage !== 'undefined'
          ? globalThis.localStorage.getItem(device_id_storage_key)
          : null
        : await SecureStore.getItemAsync(device_id_storage_key);
    if (typeof raw === 'string' && uuid_regex.test(raw.trim())) {
      return raw.trim();
    }
    return null;
  } catch {
    return null;
  }
}

async function writeStoredDeviceId(device_id: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(device_id_storage_key, device_id);
      }
      return;
    }
    await SecureStore.setItemAsync(device_id_storage_key, device_id);
  } catch {
    // Keep the generated ID in memory for the current session.
  }
}

export async function getOrCreateDeviceId(): Promise<string> {
  if (cached_device_id) {
    return cached_device_id;
  }
  if (pending_promise) {
    return pending_promise;
  }

  pending_promise = (async () => {
    const stored = await readStoredDeviceId();
    if (stored) {
      cached_device_id = stored;
      return stored;
    }
    const generated = Crypto.randomUUID();
    cached_device_id = generated;
    await writeStoredDeviceId(generated);
    return generated;
  })().finally(() => {
    pending_promise = null;
  });

  return pending_promise;
}

export function buildDeviceExtra(): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  if (Device.osName) extra.os_name = Device.osName;
  if (Device.osVersion) extra.os_version = Device.osVersion;
  if (Device.modelName) extra.model_name = Device.modelName;
  const app_version = Constants.expoConfig?.version;
  if (app_version) extra.app_version = app_version;
  return extra;
}
