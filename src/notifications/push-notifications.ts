import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications/build/NotificationChannelManager.types';
import { router } from 'expo-router';
import { ApiError } from '@/backend/api/client';
import {
  ensureUserDeviceRegistered,
  updateUserDevice,
} from '@/backend/api/user-devices';
import { buildDeviceExtra, getOrCreateDeviceId } from '@/backend/utils/device-id';

let handler_configured = false;
let last_synced_device_key = '';
let last_synced_token_key = '';
let last_native_token: string | null = null;
let sync_inflight: Promise<void> | null = null;
let last_token_refresh_ms = 0;

const token_refresh_cooldown_ms = 30_000;

export function configureNotificationHandler(): void {
  if (handler_configured || Platform.OS === 'web') {
    return;
  }
  handler_configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'General',
      importance: AndroidImportance.DEFAULT,
      lightColor: '#D46D44',
    });
  } catch {
    // Channel setup fails safely on older dev builds until rebuilt.
  }
}

function getEasProjectId(): string | null {
  const from_expo = Constants.expoConfig?.extra?.eas?.projectId;
  if (typeof from_expo === 'string' && from_expo.trim()) {
    return from_expo.trim();
  }
  const from_eas = Constants.easConfig?.projectId;
  if (typeof from_eas === 'string' && from_eas.trim()) {
    return from_eas.trim();
  }
  return null;
}

export async function registerForExpoPushToken(): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice) {
    return null;
  }

  try {
    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;

    if (status !== 'granted' && existing.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }

    if (status !== 'granted') {
      return null;
    }

    const project_id = getEasProjectId();
    if (!project_id) {
      if (__DEV__) {
        console.warn('[push] Missing EAS projectId; cannot fetch Expo push token.');
      }
      return null;
    }

    const token_response = await Notifications.getExpoPushTokenAsync({
      projectId: project_id,
    });
    const push_token = token_response.data?.trim();
    return push_token || null;
  } catch (error: unknown) {
    if (__DEV__) {
      console.warn('[push] Could not get Expo push token:', error);
    }
    return null;
  }
}

async function syncDeviceAndPushToken(
  user_id: string,
  push_token: string | null,
  signal?: AbortSignal,
): Promise<void> {
  if (sync_inflight) {
    return sync_inflight;
  }

  const run = (async () => {
    const device_id = await getOrCreateDeviceId();
    const device_key = `${user_id}:${device_id}`;
    const token_key = push_token ? `${device_key}:${push_token}` : '';

    // Fast exit BEFORE hitting the network so duplicate events can never hammer POST/PATCH.
    if (push_token && token_key === last_synced_token_key) {
      return;
    }
    if (!push_token && device_key === last_synced_device_key) {
      return;
    }

    const base_extra = buildDeviceExtra();
    const extra: Record<string, unknown> = push_token
      ? { ...base_extra, push_provider: 'expo' }
      : base_extra;
    const platform = Platform.OS;

    // If this user+device was already registered this session, PATCH directly instead of POST -> 409.
    if (device_key === last_synced_device_key && push_token) {
      try {
        await updateUserDevice({ device_id, platform, push_token, extra }, signal);
        last_synced_token_key = token_key;
        if (__DEV__) {
          console.log('[push] Updated device push_token');
        }
        return;
      } catch (error: unknown) {
        if (!(error instanceof ApiError && error.status === 404)) {
          throw error;
        }
      }
    }

    const result = await ensureUserDeviceRegistered(
      {
        platform,
        push_token: push_token ?? null,
        extra,
      },
      signal,
    );
    last_synced_device_key = device_key;

    if (result.status === 'exists' && push_token) {
      await updateUserDevice(
        {
          device_id: result.device_id,
          platform,
          push_token,
          extra,
        },
        signal,
      );
      last_synced_token_key = token_key;
      if (__DEV__) {
        console.log('[push] Updated existing device push_token');
      }
    } else if (result.status === 'created' && push_token) {
      last_synced_token_key = token_key;
      if (__DEV__) {
        console.log('[push] Registered device with push_token');
      }
    }
  })().finally(() => {
    sync_inflight = null;
  });

  sync_inflight = run;
  return run;
}

export interface IncomingPushNotice {
  id: string;
  title: string;
  body: string;
  trip_id: string | null;
  data: Record<string, unknown>;
}

const handled_response_ids = new Set<string>();

function parseIncomingNotification(
  notification: Notifications.Notification,
): IncomingPushNotice | null {
  const content = notification.request?.content;
  const raw_data =
    content?.data && typeof content.data === 'object' && !Array.isArray(content.data)
      ? (content.data as Record<string, unknown>)
      : {};

  // Local banners scheduled by Socket.IO already wrote directly into the inbox.
  if (raw_data.source === 'socket') {
    return null;
  }

  const title = typeof content?.title === 'string' ? content.title.trim() : '';
  const body = typeof content?.body === 'string' ? content.body.trim() : '';
  if (!title && !body) {
    return null;
  }

  const raw_id =
    typeof raw_data.id === 'string' && raw_data.id.trim()
      ? raw_data.id.trim()
      : typeof raw_data.notification_id === 'string' && raw_data.notification_id.trim()
        ? raw_data.notification_id.trim()
        : notification.request?.identifier || `${Date.now()}`;
  const trip_id =
    typeof raw_data.trip_id === 'string' && raw_data.trip_id.trim()
      ? raw_data.trip_id.trim()
      : null;

  return {
    id: `push:${raw_id}`,
    title: title || 'Update',
    body,
    trip_id,
    data: raw_data,
  };
}

function handleNotificationTap(
  response: Notifications.NotificationResponse,
  onNotificationReceived?: (notice: IncomingPushNotice) => void,
): void {
  const response_id = response.notification.request?.identifier;
  if (response_id) {
    if (handled_response_ids.has(response_id)) {
      return;
    }
    handled_response_ids.add(response_id);
  }

  const parsed = parseIncomingNotification(response.notification);
  if (parsed) {
    onNotificationReceived?.(parsed);
  }

  const data = response.notification.request.content.data;
  if (data && typeof data === 'object') {
    const trip_id = (data as Record<string, unknown>).trip_id;
    if (typeof trip_id === 'string' && trip_id.trim()) {
      router.push({ pathname: '/(main)/trip/[id]', params: { id: trip_id.trim() } });
      return;
    }
    const route = (data as Record<string, unknown>).route;
    if (route === 'updates') {
      router.push('/(main)/updates');
      return;
    }
  }
  router.push('/(main)/updates');
}

export function resetPushTokenSyncCache(): void {
  last_synced_device_key = '';
  last_synced_token_key = '';
  last_native_token = null;
  last_token_refresh_ms = 0;
}

export interface PushSetupOptions {
  signal?: AbortSignal;
  onNotificationReceived?: (notice: IncomingPushNotice) => void;
}

/**
 * Registers the user's device, requests push permission on physical devices,
 * syncs the Expo push token to `/user-devices/device`, listens for genuine
 * token rotations, records received/tapped push notifications into the inbox,
 * and handles notification tap navigation. Returns a cleanup function.
 */
export function setupPushNotificationsForUser(
  user_id: string,
  options?: AbortSignal | PushSetupOptions,
): () => void {
  if (Platform.OS === 'web') {
    return () => undefined;
  }

  const signal =
    options && 'aborted' in options ? options : options?.signal;
  const onNotificationReceived =
    options && !('aborted' in options) ? options.onNotificationReceived : undefined;

  configureNotificationHandler();
  let disposed = false;

  void (async () => {
    try {
      await ensureAndroidNotificationChannel();
      if (disposed || signal?.aborted) return;

      const push_token = await registerForExpoPushToken();
      if (disposed || signal?.aborted) return;

      await syncDeviceAndPushToken(user_id, push_token, signal);
    } catch (error: unknown) {
      if (__DEV__ && !signal?.aborted) {
        console.warn('[push] Setup failed:', error);
      }
    }
  })();

  let token_sub: Notifications.EventSubscription | null = null;
  let received_sub: Notifications.EventSubscription | null = null;
  let response_sub: Notifications.EventSubscription | null = null;

  try {
    token_sub = Notifications.addPushTokenListener((event) => {
      if (disposed || signal?.aborted) return;

      // Ignore echoed native token events (getExpoPushTokenAsync triggers this listener internally).
      const native_token =
        typeof event?.data === 'string' ? event.data : JSON.stringify(event?.data ?? '');
      if (!native_token || native_token === last_native_token) {
        return;
      }

      const now = Date.now();
      if (now - last_token_refresh_ms < token_refresh_cooldown_ms) {
        return;
      }
      last_native_token = native_token;
      last_token_refresh_ms = now;

      void (async () => {
        try {
          const project_id = getEasProjectId();
          if (!project_id) return;
          const next = (await Notifications.getExpoPushTokenAsync({ projectId: project_id })).data?.trim();
          if (!next || disposed || signal?.aborted) return;
          await syncDeviceAndPushToken(user_id, next, signal);
        } catch {
          // Ignore transient token refresh failures.
        }
      })();
    });

    received_sub = Notifications.addNotificationReceivedListener((notification) => {
      if (disposed || signal?.aborted) return;
      const parsed = parseIncomingNotification(notification);
      if (parsed) {
        onNotificationReceived?.(parsed);
      }
    });

    response_sub = Notifications.addNotificationResponseReceivedListener((response) => {
      if (disposed || signal?.aborted) return;
      handleNotificationTap(response, onNotificationReceived);
    });

    // Save/handle a push notification that cold-started the app from a killed state.
    void Notifications.getLastNotificationResponseAsync()
      .then((initial) => {
        if (!initial || disposed || signal?.aborted) return;
        handleNotificationTap(initial, onNotificationReceived);
      })
      .catch(() => undefined);
  } catch (error: unknown) {
    if (__DEV__) {
      console.warn('[push] Listeners unavailable (rebuild dev client):', error);
    }
  }

  return () => {
    disposed = true;
    token_sub?.remove();
    received_sub?.remove();
    response_sub?.remove();
  };
}
