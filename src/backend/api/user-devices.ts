import { Platform } from 'react-native';
import { buildDeviceExtra, getOrCreateDeviceId } from '../utils/device-id';
import { ApiError, request } from './client';
import {
  parseUserDeviceRecord,
  sanitizeDeviceBody,
  type UserDevicePayload,
  type UserDeviceRecord,
} from './user-devices.codec';

export type { UserDevicePayload, UserDeviceRecord };

export type EnsureUserDeviceResult =
  | { status: 'created'; device_id: string; device: UserDeviceRecord }
  | { status: 'exists'; device_id: string };

export async function registerUserDevice(
  input: UserDevicePayload,
  signal?: AbortSignal,
): Promise<UserDeviceRecord> {
  const raw = await request<unknown>('/user-devices/device', {
    method: 'POST',
    body: sanitizeDeviceBody(input),
    authenticated: true,
    signal,
  });
  return parseUserDeviceRecord(raw);
}

export async function updateUserDevice(
  input: UserDevicePayload,
  signal?: AbortSignal,
): Promise<UserDeviceRecord> {
  const raw = await request<unknown>('/user-devices/device', {
    method: 'PATCH',
    body: sanitizeDeviceBody(input),
    authenticated: true,
    signal,
  });
  return parseUserDeviceRecord(raw);
}

export interface EnsureUserDeviceOptions {
  platform?: string | null;
  push_token?: string | null;
  extra?: Record<string, unknown>;
}

/**
 * Registers the current device on the backend for the authenticated user.
 * If the backend responds with 409 (duplicate device_id), returns peacefully without throwing.
 */
export async function ensureUserDeviceRegistered(
  options?: EnsureUserDeviceOptions,
  signal?: AbortSignal,
): Promise<EnsureUserDeviceResult> {
  const device_id = await getOrCreateDeviceId();
  const extra: Record<string, unknown> = {
    ...buildDeviceExtra(),
    ...(options?.extra && !Array.isArray(options.extra) ? options.extra : {}),
  };
  const payload: UserDevicePayload = {
    device_id,
    platform: options?.platform !== undefined ? options.platform : Platform.OS,
    ...(options?.push_token !== undefined ? { push_token: options.push_token } : {}),
    extra,
  };

  try {
    const device = await registerUserDevice(payload, signal);
    return { status: 'created', device_id, device };
  } catch (error: unknown) {
    if (error instanceof ApiError && error.status === 409) {
      return { status: 'exists', device_id };
    }
    throw error;
  }
}

export const user_devices_api = {
  registerUserDevice,
  updateUserDevice,
  ensureUserDeviceRegistered,
};
