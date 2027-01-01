import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Pedometer } from 'expo-sensors';
import { useLocalData } from '@/local/LocalDataProvider';

const ios_pedometer_max_age_ms = 7 * 24 * 60 * 60 * 1000;

export function tripStepsSettingKey(trip_id: string): string {
  return `trip_steps:${trip_id}`;
}

export function useTripSteps(
  trip_id: string | null | undefined,
  start_date: string | null | undefined,
  end_date: string | null | undefined,
): number | null {
  const repo = useLocalData();
  const [result, setResult] = useState<{ trip_id: string | null; steps: number | null }>({
    trip_id: null,
    steps: null,
  });

  useEffect(() => {
    if (!trip_id) {
      return;
    }
    let active = true;

    void (async () => {
      let stored: number | null = null;
      try {
        const raw = await repo.getSetting(tripStepsSettingKey(trip_id));
        const parsed = raw !== null ? Number(raw) : NaN;
        if (Number.isFinite(parsed) && parsed >= 0) {
          stored = Math.round(parsed);
        }
      } catch {
        stored = null;
      }

      let ios_history: number | null = null;
      if (Platform.OS === 'ios') {
        try {
          const available = await Pedometer.isAvailableAsync();
          if (available) {
            const now_ms = Date.now();
            const min_ms = now_ms - ios_pedometer_max_age_ms;
            const start_ms = start_date ? Date.parse(start_date) : NaN;
            const end_ms = end_date ? Date.parse(end_date) : now_ms;
            if (Number.isFinite(start_ms) && Number.isFinite(end_ms)) {
              const clamped_start = Math.max(start_ms, min_ms);
              const clamped_end = Math.min(end_ms, now_ms);
              if (clamped_end > clamped_start) {
                const res = await Pedometer.getStepCountAsync(
                  new Date(clamped_start),
                  new Date(clamped_end),
                );
                if (typeof res?.steps === 'number' && Number.isFinite(res.steps) && res.steps >= 0) {
                  ios_history = Math.round(res.steps);
                }
              }
            }
          }
        } catch {
          ios_history = null;
        }
      }

      if (!active) return;
      if (stored === null && ios_history === null) {
        setResult({ trip_id, steps: null });
      } else {
        setResult({ trip_id, steps: Math.max(stored ?? 0, ios_history ?? 0) });
      }
    })();

    return () => {
      active = false;
    };
  }, [end_date, repo, start_date, trip_id]);

  return trip_id && result.trip_id === trip_id ? result.steps : null;
}
