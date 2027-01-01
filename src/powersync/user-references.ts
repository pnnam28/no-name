import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { powersync_db } from './db';

export interface UserReferenceData {
  tutorial_completed?: boolean;
  tutorial_completed_at?: string;
  first_trip_tutorial_completed?: boolean;
  first_trip_tutorial_completed_at?: string;
  map_tools_tutorial_completed?: boolean;
  map_tools_tutorial_completed_at?: string;
  announced_update_2026_12_29?: boolean;
  announced_update_2026_12_29_at?: string;
  popup_update_2026_12_29?: boolean;
  popup_update_2026_12_29_at?: string;
  [key: string]: unknown;
}

interface PowerSyncUserReferenceRow {
  id: string;
  reference: string | null;
}

function localCacheKey(user_id: string, scope = 'tutorial_completed'): string {
  return `user_ref.${scope}.${user_id}`;
}

async function readLocalTutorialFlag(user_id: string, scope = 'tutorial_completed'): Promise<boolean> {
  try {
    const key = localCacheKey(user_id, scope);
    const raw =
      Platform.OS === 'web'
        ? typeof globalThis.localStorage !== 'undefined'
          ? globalThis.localStorage.getItem(key)
          : null
        : await SecureStore.getItemAsync(key);
    return raw === 'true';
  } catch {
    return false;
  }
}

async function writeLocalTutorialFlag(
  user_id: string,
  completed: boolean,
  scope = 'tutorial_completed',
): Promise<void> {
  try {
    const key = localCacheKey(user_id, scope);
    const value = completed ? 'true' : 'false';
    if (Platform.OS === 'web') {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(key, value);
      }
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    // Ignore local cache write errors; PowerSync row remains primary.
  }
}

export function parseUserReference(raw: string | object | null | undefined): UserReferenceData {
  if (!raw) return {};
  if (typeof raw === 'object') {
    return Array.isArray(raw) ? {} : (raw as UserReferenceData);
  }
  try {
    let parsed: unknown = JSON.parse(raw);
    // Unwrap double-encoded JSON strings (e.g. a JSON string stored inside a jsonb column).
    if (typeof parsed === 'string') {
      parsed = JSON.parse(parsed);
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as UserReferenceData;
    }
    return {};
  } catch {
    return {};
  }
}

export async function getUserReference(user_id: string): Promise<UserReferenceData> {
  if (!user_id) return {};
  try {
    const row = await powersync_db.getOptional<PowerSyncUserReferenceRow>(
      'SELECT id, reference FROM user_references WHERE id = ?',
      [user_id],
    );
    return parseUserReference(row?.reference);
  } catch {
    return {};
  }
}

export async function mergeUserReference(
  user_id: string,
  patch: Partial<UserReferenceData>,
): Promise<UserReferenceData> {
  if (!user_id) return { ...patch };

  const existing_row = await powersync_db.getOptional<PowerSyncUserReferenceRow>(
    'SELECT id, reference FROM user_references WHERE id = ?',
    [user_id],
  );
  const current = parseUserReference(existing_row?.reference);
  const next: UserReferenceData = { ...current, ...patch };
  const serialized = JSON.stringify(next);

  if (existing_row) {
    await powersync_db.execute(
      'UPDATE user_references SET reference = ? WHERE id = ?',
      [serialized, user_id],
    );
  } else {
    await powersync_db.execute(
      'INSERT INTO user_references (id, reference) VALUES (?, ?)',
      [user_id, serialized],
    );
  }

  return next;
}

export async function hasCompletedTutorial(user_id: string): Promise<boolean> {
  if (!user_id) return false;
  const reference = await getUserReference(user_id);
  if (reference.tutorial_completed === true) {
    return true;
  }
  return readLocalTutorialFlag(user_id);
}

export async function markTutorialCompleted(user_id: string): Promise<UserReferenceData> {
  await writeLocalTutorialFlag(user_id, true);
  try {
    return await mergeUserReference(user_id, {
      tutorial_completed: true,
      tutorial_completed_at: new Date().toISOString(),
    });
  } catch (error: unknown) {
    console.warn('Unable to sync tutorial completion to user_references:', error);
    return { tutorial_completed: true };
  }
}

export async function hasCompletedFirstTripTutorial(user_id: string): Promise<boolean> {
  if (!user_id) return false;
  const reference = await getUserReference(user_id);
  if (reference.first_trip_tutorial_completed === true) {
    return true;
  }
  return readLocalTutorialFlag(user_id, 'first_trip_tutorial_completed');
}

export async function markFirstTripTutorialCompleted(user_id: string): Promise<UserReferenceData> {
  await writeLocalTutorialFlag(user_id, true, 'first_trip_tutorial_completed');
  try {
    return await mergeUserReference(user_id, {
      first_trip_tutorial_completed: true,
      first_trip_tutorial_completed_at: new Date().toISOString(),
    });
  } catch (error: unknown) {
    console.warn('Unable to sync first-trip tutorial completion to user_references:', error);
    return { first_trip_tutorial_completed: true };
  }
}

export async function hasCompletedMapToolsTutorial(user_id: string): Promise<boolean> {
  if (!user_id) return false;
  const reference = await getUserReference(user_id);
  if (reference.map_tools_tutorial_completed === true) {
    return true;
  }
  return readLocalTutorialFlag(user_id, 'map_tools_tutorial_completed');
}

export async function markMapToolsTutorialCompleted(user_id: string): Promise<UserReferenceData> {
  await writeLocalTutorialFlag(user_id, true, 'map_tools_tutorial_completed');
  try {
    return await mergeUserReference(user_id, {
      map_tools_tutorial_completed: true,
      map_tools_tutorial_completed_at: new Date().toISOString(),
    });
  } catch (error: unknown) {
    console.warn('Unable to sync map tools tutorial completion to user_references:', error);
    return { map_tools_tutorial_completed: true };
  }
}

export async function hasUserReferenceFlag(user_id: string, key: string): Promise<boolean> {
  if (!user_id || !key) return false;
  const reference = await getUserReference(user_id);
  if (reference[key] === true) {
    return true;
  }
  return readLocalTutorialFlag(user_id, key);
}

export async function markUserReferenceFlag(
  user_id: string,
  key: string,
): Promise<UserReferenceData> {
  if (!user_id || !key) return {};
  await writeLocalTutorialFlag(user_id, true, key);
  const timestamp = new Date().toISOString();
  try {
    return await mergeUserReference(user_id, {
      [key]: true,
      [`${key}_at`]: timestamp,
    });
  } catch (error: unknown) {
    console.warn(`Unable to sync reference flag "${key}" to user_references:`, error);
    return { [key]: true, [`${key}_at`]: timestamp };
  }
}
