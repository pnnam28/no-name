import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { powersync_db } from './db';

export interface UserReferenceData {
  tutorial_completed?: boolean;
  tutorial_completed_at?: string;
  [key: string]: unknown;
}

interface PowerSyncUserReferenceRow {
  id: string;
  reference: string | null;
}

function localCacheKey(user_id: string): string {
  return `user_ref.tutorial_completed.${user_id}`;
}

async function readLocalTutorialFlag(user_id: string): Promise<boolean> {
  try {
    const key = localCacheKey(user_id);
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

async function writeLocalTutorialFlag(user_id: string, completed: boolean): Promise<void> {
  try {
    const key = localCacheKey(user_id);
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

export function parseUserReference(raw: string | null | undefined): UserReferenceData {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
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
