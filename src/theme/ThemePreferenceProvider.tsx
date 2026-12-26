import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { ThemeMode } from './tokens';

export type ThemePreference = 'system' | 'light' | 'dark';

const theme_pref_key = 'app.theme_preference';

interface ThemePreferenceContextValue {
  preference: ThemePreference;
  resolved_mode: ThemeMode;
  setPreference: (next: ThemePreference) => void;
  toggleLightDark: () => void;
}

const theme_preference_context = createContext<ThemePreferenceContextValue | null>(null);

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

async function readStoredPreference(): Promise<ThemePreference | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof globalThis.localStorage !== 'undefined'
          ? globalThis.localStorage.getItem(theme_pref_key)
          : null
        : await SecureStore.getItemAsync(theme_pref_key);
    return isThemePreference(raw) ? raw : null;
  } catch {
    return null;
  }
}

async function writeStoredPreference(value: ThemePreference): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(theme_pref_key, value);
      }
      return;
    }
    await SecureStore.setItemAsync(theme_pref_key, value);
  } catch {
    // Keep in-memory selection if storage is unavailable.
  }
}

export function ThemePreferenceProvider({ children }: PropsWithChildren) {
  const system_scheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');

  useEffect(() => {
    let active = true;
    void readStoredPreference().then((stored) => {
      if (active && stored) {
        setPreferenceState(stored);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const resolved_mode: ThemeMode =
    preference === 'system' ? (system_scheme === 'dark' ? 'dark' : 'light') : preference;

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void writeStoredPreference(next);
  }, []);

  const toggleLightDark = useCallback(() => {
    const next: ThemeMode = resolved_mode === 'dark' ? 'light' : 'dark';
    setPreference(next);
  }, [resolved_mode, setPreference]);

  const value = useMemo<ThemePreferenceContextValue>(
    () => ({ preference, resolved_mode, setPreference, toggleLightDark }),
    [preference, resolved_mode, setPreference, toggleLightDark],
  );

  return (
    <theme_preference_context.Provider value={value}>
      {children}
    </theme_preference_context.Provider>
  );
}

export function useOptionalThemePreference(): ThemePreferenceContextValue | null {
  return useContext(theme_preference_context);
}

export function useThemePreference(): ThemePreferenceContextValue {
  const value = useContext(theme_preference_context);
  if (!value) {
    throw new Error('useThemePreference must be used inside ThemePreferenceProvider.');
  }
  return value;
}
