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
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { randomUUID } from 'expo-crypto';
import { useLocalData } from '@/local/LocalDataProvider';
import type { TrackPoint } from '@/local/repository';
import { useProfile } from '@/profile/ProfileProvider';
import { createTripContentCard } from '@/powersync/trip-content';
import { useCurrentTrip } from '@/trips/CurrentTripProvider';

export const background_location_task = 'no-name-background-location-task';

const tracking_setting_key = 'location_tracking_enabled';
const tracking_accuracy_key = 'location_tracking_accuracy';

export type TrackingAccuracyMode = 'balanced' | 'high' | 'best';

const accuracy_map: Record<TrackingAccuracyMode, Location.Accuracy> = {
  balanced: Location.Accuracy.Balanced,
  high: Location.Accuracy.High,
  best: Location.Accuracy.BestForNavigation,
};

let active_target: { trip_id: string | null; owner_id: string | null } = {
  trip_id: null,
  owner_id: null,
};

let on_background_point: ((point: TrackPoint) => void) | null = null;

async function recordTrackedLocation(
  trip_id: string,
  owner_id: string,
  location: Location.LocationObject,
): Promise<TrackPoint> {
  const id = randomUUID();
  const recorded_at = new Date(location.timestamp || Date.now()).toISOString();
  const point: TrackPoint = {
    id,
    trip_id,
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracy: location.coords.accuracy ?? null,
    altitude: location.coords.altitude ?? null,
    speed: location.coords.speed ?? null,
    recorded_at,
  };

  // Every tracked GPS dot is saved as an empty trip_content_card (no file row).
  await createTripContentCard({
    id,
    owner_id,
    trip_id,
    privacy: 'private',
    meta_data: {
      latitude: point.latitude,
      longitude: point.longitude,
      note: null,
      source: 'track',
      captured_at: recorded_at,
    },
  });

  return point;
}

// Background task must be defined at module top level for Expo TaskManager.
if (!TaskManager.isTaskDefined(background_location_task)) {
  TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(
    background_location_task,
    async ({ data, error }) => {
      if (error || !data?.locations?.length) return;
      const { trip_id, owner_id } = active_target;
      if (!trip_id || !owner_id) return;
      for (const location of data.locations) {
        try {
          const point = await recordTrackedLocation(trip_id, owner_id, location);
          on_background_point?.(point);
        } catch {
          // Ignore individual point write errors so background tracking keeps running.
        }
      }
    },
  );
}

export interface LocationTrackingContextValue {
  tracking_enabled: boolean;
  tracking_accuracy: TrackingAccuracyMode;
  tracking_error: string;
  track_points: TrackPoint[];
  toggleTracking: () => Promise<void>;
  setTrackingAccuracy: (mode: TrackingAccuracyMode) => Promise<void>;
  clearTrackedRoute: (trip_id: string) => Promise<void>;
}

const tracking_context = createContext<LocationTrackingContextValue | null>(null);

export function LocationTrackingProvider({ children }: PropsWithChildren) {
  const repo = useLocalData();
  const { profile } = useProfile();
  const owner_id = profile?.id || repo.user_id;
  const { effective_trip } = useCurrentTrip();
  const active_trip_id = effective_trip?.id ?? null;

  const [tracking_enabled, setTrackingEnabled] = useState(false);
  const [tracking_accuracy, setTrackingAccuracyState] = useState<TrackingAccuracyMode>('high');
  const [tracking_error, setTrackingError] = useState('');
  const [track_points, setTrackPoints] = useState<TrackPoint[]>([]);
  const subscription_ref = useRef<Location.LocationSubscription | null>(null);

  useEffect(() => {
    active_target = { trip_id: active_trip_id, owner_id };
  }, [active_trip_id, owner_id]);

  // Restore saved toggle and accuracy preferences on startup.
  useEffect(() => {
    let active = true;
    void Promise.all([
      repo.getSetting(tracking_setting_key),
      repo.getSetting(tracking_accuracy_key),
    ])
      .then(([enabled, accuracy]) => {
        if (!active) return;
        if (enabled === 'true') {
          setTrackingEnabled(true);
        }
        if (accuracy === 'balanced' || accuracy === 'high' || accuracy === 'best') {
          setTrackingAccuracyState(accuracy);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [repo]);

  // Load persisted track points whenever the active trip changes.
  useEffect(() => {
    if (!active_trip_id) {
      return;
    }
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

  // Manage background TaskManager tracking (with foreground fallback) while tracking is enabled.
  useEffect(() => {
    let active = true;

    async function stopTracking() {
      on_background_point = null;
      if (subscription_ref.current) {
        subscription_ref.current.remove();
        subscription_ref.current = null;
      }
      try {
        const started = await Location.hasStartedLocationUpdatesAsync(background_location_task);
        if (started) {
          await Location.stopLocationUpdatesAsync(background_location_task);
        }
      } catch {
        // Ignore stop errors when task was never registered natively.
      }
    }

    if (!tracking_enabled || !active_trip_id || !owner_id) {
      void stopTracking();
      return () => {
        active = false;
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

        const time_interval =
          tracking_accuracy === 'best' ? 1500 : tracking_accuracy === 'high' ? 3000 : 8000;
        const distance_interval =
          tracking_accuracy === 'best' ? 2 : tracking_accuracy === 'high' ? 5 : 15;

        setTrackingError('');
        on_background_point = (point) => {
          void repo.addTrackPoint(point).catch(() => undefined);
          if (active) {
            setTrackPoints((prev) => [...prev, point]);
          }
        };

        let bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
        if (bg && !bg.granted && bg.canAskAgain) {
          bg = await Location.requestBackgroundPermissionsAsync().catch(() => null);
        }
        if (!active) return;

        if (bg?.granted) {
          try {
            await Location.startLocationUpdatesAsync(background_location_task, {
              accuracy: accuracy_map[tracking_accuracy],
              timeInterval: time_interval,
              distanceInterval: distance_interval,
              showsBackgroundLocationIndicator: true,
              pausesUpdatesAutomatically: false,
              foregroundService: {
                notificationTitle: 'Tracking your trip',
                notificationBody: 'Recording route points to your active trip.',
              },
            });
            return;
          } catch {
            // Fall back to foreground watchPositionAsync if native background service isn't rebuilt yet.
            setTrackingError('Background service unavailable. Tracking in foreground only.');
          }
        } else {
          setTrackingError('Allow "All the time" location for background tracking. Running in foreground.');
        }

        const sub = await Location.watchPositionAsync(
          {
            accuracy: accuracy_map[tracking_accuracy],
            timeInterval: time_interval,
            distanceInterval: distance_interval,
          },
          (location) => {
            if (!active) return;
            void recordTrackedLocation(active_trip_id, owner_id, location)
              .then((point) => {
                void repo.addTrackPoint(point).catch(() => undefined);
                if (active) {
                  setTrackPoints((prev) => [...prev, point]);
                }
              })
              .catch(() => undefined);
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
      void stopTracking();
    };
  }, [active_trip_id, owner_id, repo, tracking_accuracy, tracking_enabled]);

  const toggleTracking = useCallback(async () => {
    const next = !tracking_enabled;
    setTrackingError('');
    setTrackingEnabled(next);
    await repo.setSetting(tracking_setting_key, next ? 'true' : 'false').catch(() => undefined);
  }, [repo, tracking_enabled]);

  const setTrackingAccuracy = useCallback(
    async (mode: TrackingAccuracyMode) => {
      setTrackingAccuracyState(mode);
      await repo.setSetting(tracking_accuracy_key, mode).catch(() => undefined);
    },
    [repo],
  );

  const clearTrackedRoute = useCallback(
    async (trip_id: string) => {
      await repo.clearTrackPoints(trip_id);
      if (trip_id === active_trip_id) {
        setTrackPoints([]);
      }
    },
    [active_trip_id, repo],
  );

  const visible_points = useMemo(
    () => (active_trip_id ? track_points : []),
    [active_trip_id, track_points],
  );

  const value = useMemo<LocationTrackingContextValue>(
    () => ({
      tracking_enabled,
      tracking_accuracy,
      tracking_error,
      track_points: visible_points,
      toggleTracking,
      setTrackingAccuracy,
      clearTrackedRoute,
    }),
    [clearTrackedRoute, setTrackingAccuracy, toggleTracking, tracking_accuracy, tracking_enabled, tracking_error, visible_points],
  );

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
