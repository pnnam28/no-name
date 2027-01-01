import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { useAuthSession } from '@/backend/AuthProvider';
import {
  connectEventsSocket,
  disconnectEventsSocket,
  subscribeSocketNotifications,
} from '@/backend/socket/events-socket';
import { extractNotificationTripId } from '@/backend/socket/events-socket.logic';
import {
  resetPushTokenSyncCache,
  setupPushNotificationsForUser,
} from '@/notifications/push-notifications';
import { ProfileHome } from '@/profile/ProfileHome';
import { useProfile } from '@/profile/ProfileProvider';
import { LocalDataProvider, useLocalData } from '@/local/LocalDataProvider';
import { CurrentTripProvider } from '@/trips/CurrentTripProvider';
import { LocationTrackingProvider } from '@/map/LocationTrackingProvider';
import {
  markAnnouncementPopupSeen,
  syncAppAnnouncements,
  type AppAnnouncement,
} from '@/social/announcements';
import { AnnouncementModal } from '@/social/AnnouncementModal';
import { useThemeTokens } from '@/hooks/use-theme';

function AnnouncementSync() {
  const repo = useLocalData();
  const { profile } = useProfile();
  const user_id = profile?.id || repo.user_id;
  const [pending_popup, setPendingPopup] = useState<AppAnnouncement | null>(null);

  useEffect(() => {
    if (!user_id) return;
    let active = true;
    void syncAppAnnouncements(repo, user_id)
      .then((next) => {
        if (active && next) {
          setPendingPopup(next);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [repo, user_id]);

  const handleDismiss = useCallback(() => {
    const current = pending_popup;
    setPendingPopup(null);
    if (current && user_id) {
      void markAnnouncementPopupSeen(user_id, current).catch(() => undefined);
    }
  }, [pending_popup, user_id]);

  const handleOpenUpdates = useCallback(() => {
    const current = pending_popup;
    setPendingPopup(null);
    if (current && user_id) {
      void markAnnouncementPopupSeen(user_id, current).catch(() => undefined);
    }
    router.push('/(main)/updates');
  }, [pending_popup, user_id]);

  return (
    <AnnouncementModal
      announcement={pending_popup}
      onDismiss={handleDismiss}
      onOpenUpdates={handleOpenUpdates}
    />
  );
}

function DeviceRegistrationSync() {
  const session = useAuthSession();
  const repo = useLocalData();
  const { profile } = useProfile();
  const user_id = profile?.id ?? null;
  const registered_user_ref = useRef<string | null>(null);

  useEffect(() => {
    if (session.status !== 'authenticated' || !user_id) {
      registered_user_ref.current = null;
      resetPushTokenSyncCache();
      return;
    }
    // Attempt once per signed-in app session after profile exists (prevents FK P2003).
    if (registered_user_ref.current === user_id) {
      return;
    }
    registered_user_ref.current = user_id;

    const controller = new AbortController();
    const cleanup = setupPushNotificationsForUser(user_id, {
      signal: controller.signal,
      onNotificationReceived: (notice) => {
        void repo
          .addRealtimeNotice({
            id: notice.id,
            title: notice.title,
            body: notice.body,
            trip_id: notice.trip_id,
          })
          .catch(() => undefined);
      },
    });
    return () => {
      controller.abort();
      cleanup();
    };
  }, [repo, session.status, user_id]);

  return null;
}

function EventsSocketSync() {
  const session = useAuthSession();
  const repo = useLocalData();
  const access_token = session.status === 'authenticated' ? session.access_token : null;

  useEffect(() => {
    const unsubscribe = subscribeSocketNotifications((payload) => {
      const trip_id = extractNotificationTripId(payload.data);
      const raw_id =
        typeof payload.data?.id === 'string' && payload.data.id.trim()
          ? payload.data.id.trim()
          : typeof payload.data?.notification_id === 'string' && payload.data.notification_id.trim()
            ? payload.data.notification_id.trim()
            : null;
      const notice_id = raw_id ? `push:${raw_id}` : `ws:${randomUUID()}`;

      void repo
        .addRealtimeNotice({
          id: notice_id,
          title: payload.title || 'Update',
          body: payload.body,
          trip_id,
        })
        .catch(() => undefined);

      if (Platform.OS !== 'web') {
        void Notifications.scheduleNotificationAsync({
          content: {
            title: payload.title || 'Update',
            body: payload.body,
            data: { ...(payload.data ?? {}), source: 'socket', notice_id },
          },
          trigger: null,
        }).catch(() => undefined);
      }
    });
    return unsubscribe;
  }, [repo]);

  useEffect(() => {
    if (!access_token) {
      disconnectEventsSocket();
      return;
    }

    if (AppState.currentState === 'active') {
      connectEventsSocket(access_token);
    } else {
      disconnectEventsSocket();
    }

    const app_state_sub = AppState.addEventListener('change', (next_state) => {
      if (next_state === 'active') {
        connectEventsSocket(access_token);
      } else {
        disconnectEventsSocket();
      }
    });

    return () => {
      app_state_sub.remove();
      disconnectEventsSocket();
    };
  }, [access_token]);

  return null;
}

export default function MainLayout() {
  const tokens = useThemeTokens();
  return (
    <ProfileHome>
      <LocalDataProvider>
        <DeviceRegistrationSync />
        <EventsSocketSync />
        <AnnouncementSync />
        <CurrentTripProvider>
          <LocationTrackingProvider>
            <Stack
              screenOptions={{
                headerShown: false,
                animation: 'slide_from_right',
                contentStyle: { backgroundColor: tokens.colors.background },
              }}
            />
          </LocationTrackingProvider>
        </CurrentTripProvider>
      </LocalDataProvider>
    </ProfileHome>
  );
}
