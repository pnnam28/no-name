import { useCallback, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { MapStyleId } from './map.config';

const storage_key = 'app.map_style_id';

let current_style: MapStyleId = 'auto';
let hydrated = false;
let hydrate_promise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function isMapStyleId(value: string | null): value is MapStyleId {
  return value === 'auto' || value === 'light' || value === 'dark' || value === 'satellite';
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

async function readStoredStyle(): Promise<MapStyleId | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof globalThis.localStorage !== 'undefined'
          ? globalThis.localStorage.getItem(storage_key)
          : null
        : await SecureStore.getItemAsync(storage_key);
    return isMapStyleId(raw) ? raw : null;
  } catch {
    return null;
  }
}

async function writeStoredStyle(value: MapStyleId): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(storage_key, value);
      }
      return;
    }
    await SecureStore.setItemAsync(storage_key, value);
  } catch {
    // Keep in-memory selection if storage is unavailable.
  }
}

function ensureHydrated(): void {
  if (hydrated || hydrate_promise) return;
  hydrate_promise = readStoredStyle().then((stored) => {
    hydrated = true;
    hydrate_promise = null;
    if (stored && stored !== current_style) {
      current_style = stored;
      notify();
    }
  });
}

function subscribe(listener: () => void): () => void {
  ensureHydrated();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): MapStyleId {
  return current_style;
}

export function setMapStylePreference(next: MapStyleId): void {
  current_style = next;
  notify();
  void writeStoredStyle(next);
}

export function useMapStyle(): {
  map_style_id: MapStyleId;
  setMapStyle: (next: MapStyleId) => void;
} {
  const map_style_id = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const setMapStyle = useCallback((next: MapStyleId) => {
    setMapStylePreference(next);
  }, []);

  return { map_style_id, setMapStyle };
}
