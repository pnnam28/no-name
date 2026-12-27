import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { useQuery } from '@powersync/react-native';
import { useLocalData } from '@/local/LocalDataProvider';
import type { Trip } from '@/local/repository';
import {
  list_trips_sql,
  mapPowerSyncTrip,
  type PowerSyncTripRow,
} from '@/powersync/trips';
import { findActiveTrips } from './current-trip';

const reference_trip_setting_key = 'reference_trip_id';

export interface CurrentTripContextValue {
  active_trips: Trip[];
  reference_trip_id: string | null;
  reference_trip: Trip | null;
  effective_trip: Trip | null;
  loading: boolean;
  selectReferenceTrip: (trip_id: string | null) => Promise<void>;
}

const current_trip_context = createContext<CurrentTripContextValue | null>(null);

export function CurrentTripProvider({ children }: PropsWithChildren) {
  const repo = useLocalData();
  const { data: trip_rows, isLoading: trips_loading } = useQuery<PowerSyncTripRow>(list_trips_sql);
  const [reference_trip_id, setReferenceTripId] = useState<string | null>(null);
  const [loaded_scope, setLoadedScope] = useState<string | null>(null);
  const [manually_cleared_scope, setManuallyClearedScope] = useState<string | null>(null);
  const setting_loaded = loaded_scope === repo.scope;

  const saved_trips = useMemo(() => trip_rows.map(mapPowerSyncTrip), [trip_rows]);
  const active_trips = useMemo(() => findActiveTrips(saved_trips), [saved_trips]);

  // Load persisted reference trip from local-only user_settings on startup / account switch.
  useEffect(() => {
    let active = true;
    void repo
      .getSetting(reference_trip_setting_key)
      .then((value) => {
        if (!active) return;
        setReferenceTripId(value || null);
      })
      .catch(() => {
        if (!active) return;
        setReferenceTripId(null);
      })
      .finally(() => {
        if (active) setLoadedScope(repo.scope);
      });
    return () => {
      active = false;
    };
  }, [repo]);

  // Auto-select the first active trip when none is saved yet (unless manually cleared),
  // and fall back to the next active trip if the saved reference trip ends or is deleted.
  useEffect(() => {
    if (!setting_loaded || trips_loading) return;
    if (!reference_trip_id) {
      if (active_trips.length === 0 || manually_cleared_scope === repo.scope) return;
      const first_id = active_trips[0].id;
      let active = true;
      void repo
        .setSetting(reference_trip_setting_key, first_id)
        .then(() => {
          if (active) setReferenceTripId(first_id);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }
    const still_active = active_trips.some((trip) => trip.id === reference_trip_id);
    if (!still_active) {
      const next_id = manually_cleared_scope === repo.scope ? null : (active_trips[0]?.id ?? null);
      let active = true;
      const write = next_id
        ? repo.setSetting(reference_trip_setting_key, next_id)
        : repo.deleteSetting(reference_trip_setting_key);
      void write
        .then(() => {
          if (active) setReferenceTripId(next_id);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }
  }, [active_trips, manually_cleared_scope, reference_trip_id, repo, setting_loaded, trips_loading]);

  const selectReferenceTrip = useCallback(
    async (trip_id: string | null) => {
      setManuallyClearedScope(trip_id === null ? repo.scope : null);
      setReferenceTripId(trip_id);
      if (trip_id === null) {
        await repo.deleteSetting(reference_trip_setting_key);
      } else {
        await repo.setSetting(reference_trip_setting_key, trip_id);
      }
    },
    [repo],
  );

  const reference_trip = useMemo(
    () =>
      reference_trip_id
        ? active_trips.find((trip) => trip.id === reference_trip_id) ?? null
        : null,
    [active_trips, reference_trip_id],
  );

  const effective_trip = reference_trip ?? active_trips[0] ?? null;

  const value = useMemo<CurrentTripContextValue>(
    () => ({
      active_trips,
      reference_trip_id: reference_trip ? reference_trip.id : null,
      reference_trip,
      effective_trip,
      loading: trips_loading || !setting_loaded,
      selectReferenceTrip,
    }),
    [active_trips, effective_trip, reference_trip, selectReferenceTrip, setting_loaded, trips_loading],
  );

  return (
    <current_trip_context.Provider value={value}>
      {children}
    </current_trip_context.Provider>
  );
}

export function useCurrentTrip(): CurrentTripContextValue {
  const value = useContext(current_trip_context);
  if (!value) {
    throw new Error('useCurrentTrip must be used inside CurrentTripProvider.');
  }
  return value;
}
