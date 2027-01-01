import { randomUUID } from 'expo-crypto';
import type { Trip } from '@/local/repository';
import { validateDates } from '@/local/repository';
import { powersync_db } from './db';
import { resolveExtendedTripEndTime } from './trip-end-time';

export interface PowerSyncTripRow {
  id: string;
  image_cover_key: string | null;
  created_time: string | null;
  ended_time: string | null;
  trip_name: string | null;
  privacy: string | null;
}

export const list_trips_sql =
  'SELECT id, image_cover_key, created_time, ended_time, trip_name, privacy FROM trip ORDER BY created_time DESC';

export function mapPowerSyncTrip(row: PowerSyncTripRow): Trip {
  const created_at = row.created_time ?? '';
  return {
    id: row.id,
    owner_id: '',
    name: row.trip_name ?? 'Untitled trip',
    start_date: row.created_time,
    end_date: row.ended_time,
    created_at,
    updated_at: created_at,
    local_version: 1,
    deleted_at: null,
    memory_count: 0,
    image_cover_key: row.image_cover_key,
  };
}

export async function listPowerSyncTrips(): Promise<Trip[]> {
  const rows = await powersync_db.getAll<PowerSyncTripRow>(list_trips_sql);
  return rows.map(mapPowerSyncTrip);
}

export async function getPowerSyncTrip(id: string): Promise<Trip | null> {
  const row = await powersync_db.getOptional<PowerSyncTripRow>(
    'SELECT id, image_cover_key, created_time, ended_time, trip_name, privacy FROM trip WHERE id = ?',
    [id],
  );
  return row ? mapPowerSyncTrip(row) : null;
}

export async function createPowerSyncTrip(input: {
  id: string;
  owner_id: string;
  name: string;
  start_date: string;
  end_date: string;
  privacy?: string;
}): Promise<Trip> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Give your trip a name.');
  }
  validateDates(input.start_date, input.end_date);

  const created_time = input.start_date || new Date().toISOString();
  const ended_time = input.end_date || null;
  const privacy = input.privacy ?? 'private';

  await powersync_db.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO trip (id, image_cover_key, created_time, ended_time, trip_name, privacy)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.id, null, created_time, ended_time, name, privacy],
    );
    if (input.owner_id) {
      await tx.execute(
        `INSERT INTO trip_members (id, trip_id, user_id, role)
         VALUES (?, ?, ?, ?)`,
        [randomUUID(), input.id, input.owner_id, 'owner'],
      );
    }
  });

  return {
    id: input.id,
    owner_id: input.owner_id,
    name,
    start_date: created_time,
    end_date: ended_time,
    created_at: created_time,
    updated_at: created_time,
    local_version: 1,
    deleted_at: null,
    memory_count: 0,
    image_cover_key: null,
  };
}

export async function updatePowerSyncTrip(input: {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}): Promise<void> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Give your trip a name.');
  }
  validateDates(input.start_date, input.end_date);

  await powersync_db.execute(
    `UPDATE trip
     SET trip_name = ?, created_time = COALESCE(NULLIF(?, ''), created_time), ended_time = ?
     WHERE id = ?`,
    [name, input.start_date, input.end_date || null, input.id],
  );
}

export async function deletePowerSyncTrip(id: string): Promise<void> {
  await powersync_db.writeTransaction(async (tx) => {
    // Delete the trip before trip_members so RLS trip.is_owner(id) still passes.
    await tx.execute('DELETE FROM trip WHERE id = ?', [id]);
    await tx.execute('DELETE FROM trip_members WHERE trip_id = ?', [id]);
  });
}

/**
 * Extends a trip's `ended_time` when a media item's timestamp is later than
 * the existing end time (syncs to backend via PATCH /trip/end).
 */
export async function extendTripEndTimeIfNeeded(
  trip_id: string,
  candidate_time: string | null | undefined,
): Promise<string | null> {
  if (!trip_id || !candidate_time) return null;
  const row = await powersync_db.getOptional<{ ended_time: string | null }>(
    'SELECT ended_time FROM trip WHERE id = ?',
    [trip_id],
  );
  if (!row) return null;

  const next_ended_time = resolveExtendedTripEndTime(row.ended_time, candidate_time);
  if (!next_ended_time) return null;

  await powersync_db.execute('UPDATE trip SET ended_time = ? WHERE id = ?', [
    next_ended_time,
    trip_id,
  ]);
  return next_ended_time;
}
