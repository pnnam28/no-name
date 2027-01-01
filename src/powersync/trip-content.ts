import type { TripContentMimeType } from '@/backend/api/trip-content';
import { powersync_db } from './db';
import { extendTripEndTimeIfNeeded } from './trips';

export type TripContentCardPrivacy = 'private' | 'friends' | 'public';

export type TripContentFileUploadStatus =
  | 'completed'
  | 'pending'
  | 'failed'
  | 'canceled';

export interface TripContentCardMetaData {
  latitude?: number | null;
  longitude?: number | null;
  location_name?: string | null;
  note?: string | null;
  source?: 'camera' | 'library' | 'track';
  captured_at?: string | null;
  created_at?: string;
  updated_at?: string;
  lens_id?: string | null;
  lens_params?: Record<string, number> | null;
  instant_sticker?: string | null;
  instant_sticker_placement?: { x: number; y: number; scale?: number } | null;
  instant_sticker_2?: string | null;
  instant_sticker_placement_2?: { x: number; y: number; scale?: number } | null;
  original_local_file_name?: string | null;
  orientation?: 'portrait' | 'landscape' | null;
}

export interface TripContentFileMetaData {
  local_associate_id?: string | null;
  local_file_name?: string | null;
  size_bytes?: number | null;
}

export interface PowerSyncTripContentCardRow {
  id: string;
  owner_id: string | null;
  trip_id: string | null;
  privacy: string | null;
  meta_data: string | null;
}

export interface PowerSyncTripContentFileRow {
  id: string;
  content_id: string ;
  storage_key: string | null;
  upload_time: string | null;
  last_modify_time: string | null;
  meta_data: string | null;
  upload_status: string | null;
  file_type: string | null;
  mime_type: string | null;
}

export interface TripContentCard {
  id: string;
  owner_id: string;
  trip_id: string;
  privacy: TripContentCardPrivacy;
  meta_data: TripContentCardMetaData;
}

export interface TripContentFile {
  id: string;
  content_id: string;
  storage_key: string | null;
  upload_time: string | null;
  last_modify_time: string | null;
  meta_data: TripContentFileMetaData;
  upload_status: TripContentFileUploadStatus;
  file_type: string;
  mime_type: TripContentMimeType;
}

export const list_trip_content_cards_sql =
  'SELECT id, owner_id, trip_id, privacy, meta_data FROM trip_content_card WHERE trip_id = ?';

export const list_trip_content_files_sql =
  'SELECT id, content_id, storage_key, upload_time, last_modify_time, meta_data, upload_status, file_type, mime_type FROM trip_content_files WHERE content_id = ?';

function parseJsonObject<T extends object>(raw: string | object | null | undefined): T {
  if (!raw) return {} as T;
  if (typeof raw === 'object') {
    return Array.isArray(raw) ? ({} as T) : (raw as T);
  }
  try {
    let parsed: unknown = JSON.parse(raw);
    // Unwrap double-encoded JSON strings (e.g. a JSON string stored inside a jsonb column).
    if (typeof parsed === 'string') {
      parsed = JSON.parse(parsed);
    }
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as T;
    }
  } catch {
    // Keep empty fallback for malformed JSON strings.
  }
  return {} as T;
}

function normalizePrivacy(value: string | null | undefined): TripContentCardPrivacy {
  if (value === 'friends' || value === 'public') return value;
  return 'private';
}

function normalizeUploadStatus(value: string | null | undefined): TripContentFileUploadStatus {
  if (
    value === 'completed' ||
    value === 'failed' ||
    value === 'canceled'
  ) {
    return value;
  }
  return 'pending';
}

export function mapTripContentCard(row: PowerSyncTripContentCardRow): TripContentCard {
  return {
    id: row.id,
    owner_id: row.owner_id ?? '',
    trip_id: row.trip_id ?? '',
    privacy: normalizePrivacy(row.privacy),
    meta_data: parseJsonObject<TripContentCardMetaData>(row.meta_data),
  };
}

export function mapTripContentFile(row: PowerSyncTripContentFileRow): TripContentFile {
  return {
    id: row.id,
    content_id: row.content_id ?? '',
    storage_key: row.storage_key,
    upload_time: row.upload_time,
    last_modify_time: row.last_modify_time,
    meta_data: parseJsonObject<TripContentFileMetaData>(row.meta_data),
    upload_status: normalizeUploadStatus(row.upload_status),
    file_type: row.file_type ?? 'image',
    mime_type: row.mime_type === 'video/mp4' ? 'video/mp4' : 'image/jpeg',
  };
}

export async function listTripContentCards(trip_id: string): Promise<TripContentCard[]> {
  const rows = await powersync_db.getAll<PowerSyncTripContentCardRow>(
    list_trip_content_cards_sql,
    [trip_id],
  );
  return rows.map(mapTripContentCard);
}

export async function getTripContentCard(id: string): Promise<TripContentCard | null> {
  const row = await powersync_db.getOptional<PowerSyncTripContentCardRow>(
    'SELECT id, owner_id, trip_id, privacy, meta_data FROM trip_content_card WHERE id = ?',
    [id],
  );
  return row ? mapTripContentCard(row) : null;
}

export async function listTripContentFiles(content_id: string): Promise<TripContentFile[]> {
  const rows = await powersync_db.getAll<PowerSyncTripContentFileRow>(
    list_trip_content_files_sql,
    [content_id],
  );
  return rows.map(mapTripContentFile);
}

export async function getTripContentFile(id: string): Promise<TripContentFile | null> {
  const row = await powersync_db.getOptional<PowerSyncTripContentFileRow>(
    'SELECT id, content_id, storage_key, upload_time, last_modify_time, meta_data, upload_status, file_type, mime_type FROM trip_content_files WHERE id = ?',
    [id],
  );
  return row ? mapTripContentFile(row) : null;
}

export interface CreateTripContentCardInput {
  id: string;
  owner_id: string;
  trip_id: string;
  privacy?: TripContentCardPrivacy;
  meta_data?: TripContentCardMetaData;
}

export async function createTripContentCard(
  input: CreateTripContentCardInput,
): Promise<TripContentCard> {
  const now = new Date().toISOString();
  // Cards always default to 'private' unless the caller explicitly chooses another privacy level.
  const privacy: TripContentCardPrivacy = input.privacy ?? 'private';
  const meta_data: TripContentCardMetaData = {
    ...input.meta_data,
    created_at: input.meta_data?.created_at ?? now,
    updated_at: input.meta_data?.updated_at ?? now,
  };

  await powersync_db.execute(
    `INSERT INTO trip_content_card (id, owner_id, trip_id, privacy, meta_data)
     VALUES (?, ?, ?, ?, ?)`,
    [input.id, input.owner_id, input.trip_id, privacy, JSON.stringify(meta_data)],
  );

  if (meta_data.source !== 'track') {
    const candidate_time = meta_data.captured_at ?? meta_data.created_at;
    await extendTripEndTimeIfNeeded(input.trip_id, candidate_time).catch(() => null);
  }

  return {
    id: input.id,
    owner_id: input.owner_id,
    trip_id: input.trip_id,
    privacy,
    meta_data,
  };
}

/** Insert multiple content cards in one SQLite transaction so PowerSync uploads them in a single cards-batches call. */
export async function createTripContentCardsBatch(
  inputs: readonly CreateTripContentCardInput[],
): Promise<TripContentCard[]> {
  if (inputs.length === 0) return [];
  const now = new Date().toISOString();
  const cards: TripContentCard[] = inputs.map((input) => {
    const privacy: TripContentCardPrivacy = input.privacy ?? 'private';
    const meta_data: TripContentCardMetaData = {
      ...input.meta_data,
      created_at: input.meta_data?.created_at ?? now,
      updated_at: input.meta_data?.updated_at ?? now,
    };
    return {
      id: input.id,
      owner_id: input.owner_id,
      trip_id: input.trip_id,
      privacy,
      meta_data,
    };
  });

  await powersync_db.writeTransaction(async (tx) => {
    for (const card of cards) {
      await tx.execute(
        `INSERT OR IGNORE INTO trip_content_card (id, owner_id, trip_id, privacy, meta_data)
         VALUES (?, ?, ?, ?, ?)`,
        [card.id, card.owner_id, card.trip_id, card.privacy, JSON.stringify(card.meta_data)],
      );
    }
  });

  for (const card of cards) {
    if (card.meta_data.source !== 'track') {
      const candidate_time = card.meta_data.captured_at ?? card.meta_data.created_at;
      await extendTripEndTimeIfNeeded(card.trip_id, candidate_time).catch(() => null);
    }
  }

  return cards;
}

export async function updateTripContentCard(input: {
  id: string;
  privacy?: TripContentCardPrivacy;
  meta_data: TripContentCardMetaData;
}): Promise<void> {
  const now = new Date().toISOString();
  const meta_data: TripContentCardMetaData = {
    ...input.meta_data,
    updated_at: now,
  };

  if (input.privacy !== undefined) {
    await powersync_db.execute(
      `UPDATE trip_content_card SET privacy = ?, meta_data = ? WHERE id = ?`,
      [input.privacy, JSON.stringify(meta_data), input.id],
    );
  } else {
    await powersync_db.execute(
      `UPDATE trip_content_card SET meta_data = ? WHERE id = ?`,
      [JSON.stringify(meta_data), input.id],
    );
  }

  if (meta_data.source !== 'track') {
    const candidate_time = meta_data.captured_at ?? meta_data.created_at;
    if (candidate_time) {
      const card_row = await powersync_db.getOptional<{ trip_id: string | null }>(
        'SELECT trip_id FROM trip_content_card WHERE id = ?',
        [input.id],
      );
      if (card_row?.trip_id) {
        await extendTripEndTimeIfNeeded(card_row.trip_id, candidate_time).catch(() => null);
      }
    }
  }
}

export async function deleteTripContentCard(id: string): Promise<void> {
  await powersync_db.writeTransaction(async (tx) => {
    // Delete child files before parent card so parent ownership checks remain valid.
    await tx.execute('DELETE FROM trip_content_files WHERE content_id = ?', [id]);
    await tx.execute('DELETE FROM trip_content_card WHERE id = ?', [id]);
  });
}

export async function createTripContentFile(input: {
  id: string;
  content_id: string;
  storage_key?: string | null;
  meta_data?: TripContentFileMetaData;
  upload_status?: TripContentFileUploadStatus;
  file_type: string;
  mime_type: TripContentMimeType;
}): Promise<TripContentFile> {
  const now = new Date().toISOString();
  // Supabase enforces NOT NULL on storage_key, so pending rows use a unique placeholder until /validate returns the real key.
  const storage_key = input.storage_key ?? `pending:${input.id}`;
  const upload_status: TripContentFileUploadStatus = input.upload_status ?? 'pending';
  const meta_data: TripContentFileMetaData = input.meta_data ?? {};

  await powersync_db.execute(
    `INSERT INTO trip_content_files
      (id, content_id, storage_key, upload_time, last_modify_time, meta_data, upload_status, file_type, mime_type)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.content_id,
      storage_key,
      now,
      now,
      JSON.stringify(meta_data),
      upload_status,
      input.file_type,
      input.mime_type,
    ],
  );

  return {
    id: input.id,
    content_id: input.content_id,
    storage_key,
    upload_time: now,
    last_modify_time: now,
    meta_data,
    upload_status,
    file_type: input.file_type,
    mime_type: input.mime_type,
  };
}

export async function updateTripContentFileUploadState(input: {
  id: string;
  upload_status: TripContentFileUploadStatus;
  storage_key?: string | null;
  meta_data?: TripContentFileMetaData;
}): Promise<void> {
  const now = new Date().toISOString();
  const set_clauses = ['upload_status = ?', 'last_modify_time = ?'];
  const params: (string | null)[] = [input.upload_status, now];

  if (input.storage_key !== undefined) {
    set_clauses.push('storage_key = ?');
    params.push(input.storage_key);
  }

  if (input.meta_data !== undefined) {
    set_clauses.push('meta_data = ?');
    params.push(JSON.stringify(input.meta_data));
  }

  params.push(input.id);

  await powersync_db.execute(
    `UPDATE trip_content_files SET ${set_clauses.join(', ')} WHERE id = ?`,
    params,
  );
}

export async function updateTripContentFileMetaData(input: {
  id: string;
  meta_data: TripContentFileMetaData;
}): Promise<void> {
  const now = new Date().toISOString();
  await powersync_db.execute(
    'UPDATE trip_content_files SET meta_data = ?, last_modify_time = ? WHERE id = ?',
    [JSON.stringify(input.meta_data), now, input.id],
  );
}

export async function deleteTripContentFile(id: string): Promise<void> {
  await powersync_db.execute('DELETE FROM trip_content_files WHERE id = ?', [id]);
}

// Used by LocalDataProvider orphan cleanup so PowerSync-referenced local photos are never deleted on restart.
export async function listReferencedLocalFileNames(): Promise<string[]> {
  const rows = await powersync_db.getAll<{
    id: string;
    mime_type: string | null;
    meta_data: string | null;
  }>('SELECT id, mime_type, meta_data FROM trip_content_files');
  const file_names: string[] = [];
  for (const row of rows) {
    const meta = parseJsonObject<TripContentFileMetaData>(row.meta_data);
    if (typeof meta.local_file_name === 'string' && meta.local_file_name.trim()) {
      file_names.push(meta.local_file_name.trim());
    }
    const extension = row.mime_type === 'video/mp4' ? 'mp4' : 'jpg';
    if (row.id) {
      file_names.push(`${row.id}.${extension}`);
    }
  }
  return file_names;
}
