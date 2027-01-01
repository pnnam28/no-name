export interface BackendMutationRequest {
  method: 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
  /** Treat this status as idempotent success when PowerSync replays a mutation. */
  ignore_statuses?: readonly number[];
}

export interface MappedMutationResult {
  handled: boolean;
  requests: BackendMutationRequest[];
  skipped_reason?: string;
}

export const max_card_batch_size = 100;

export interface CardBatchItem {
  id: string;
  privacy?: 'private' | 'friends' | 'public';
  meta_data?: Record<string, unknown>;
}

export interface CardPutGroup {
  trip_id: string;
  cards: CardBatchItem[];
  /** Individual POST requests used as a safe fallback if the atomic batch returns 409/4xx. */
  entries: {
    id: string;
    request: BackendMutationRequest;
  }[];
}

export function buildCardBatchRequest(
  trip_id: string,
  cards: CardBatchItem[],
): BackendMutationRequest {
  const encoded_trip_id = encodeURIComponent(trip_id);
  return {
    method: 'POST',
    path: `/trip-content-cards/${encoded_trip_id}/cards-batches`,
    body: { cards },
  };
}

export function buildCardPutGroups(
  items: {
    trip_id: string;
    id: string;
    request: BackendMutationRequest;
  }[],
  chunk_size = max_card_batch_size,
): CardPutGroup[] {
  const safe_chunk_size = Math.max(1, Math.min(max_card_batch_size, Math.floor(chunk_size)));
  // Deduplicate by (trip_id, card_id) keeping the latest PUT so createMany never fails on duplicate IDs.
  const per_trip = new Map<string, Map<string, { id: string; request: BackendMutationRequest }>>();
  for (const item of items) {
    let trip_map = per_trip.get(item.trip_id);
    if (!trip_map) {
      trip_map = new Map();
      per_trip.set(item.trip_id, trip_map);
    }
    trip_map.delete(item.id);
    trip_map.set(item.id, { id: item.id, request: item.request });
  }

  const groups: CardPutGroup[] = [];
  for (const [trip_id, trip_map] of per_trip.entries()) {
    const deduped = [...trip_map.values()];
    for (let offset = 0; offset < deduped.length; offset += safe_chunk_size) {
      const slice = deduped.slice(offset, offset + safe_chunk_size);
      const cards: CardBatchItem[] = slice.map(({ id, request }) => {
        const raw_body = request.body ?? {};
        const card: CardBatchItem = { id };
        if (
          typeof raw_body.privacy === 'string' &&
          allowed_card_privacies.has(raw_body.privacy)
        ) {
          card.privacy = raw_body.privacy as CardBatchItem['privacy'];
        }
        const meta_data = parseJsonObjectField(raw_body.meta_data);
        if (meta_data) {
          card.meta_data = meta_data;
        }
        return card;
      });
      groups.push({ trip_id, cards, entries: slice });
    }
  }
  return groups;
}

const blocked_user_ref_keys = new Set(['__proto__', 'constructor', 'prototype']);
const boolean_user_ref_keys = new Set([
  'tutorial_completed',
  'map_tools_tutorial_completed',
  'first_trip_tutorial_completed',
]);

const allowed_trip_privacies = new Set(['private', 'shared', 'public']);

export function parseJsonObjectField(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function pickAllowedUserReferencePatch(
  raw: unknown,
): Record<string, unknown> {
  const obj = parseJsonObjectField(raw);
  if (!obj) return {};
  const picked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (!key || blocked_user_ref_keys.has(key) || value === undefined) continue;
    if (boolean_user_ref_keys.has(key)) {
      if (typeof value === 'boolean') {
        picked[key] = value;
      }
      continue;
    }
    if (key.endsWith('_at')) {
      if (typeof value === 'string' && value.trim()) {
        picked[key] = value;
      }
      continue;
    }
    picked[key] = value;
  }
  return picked;
}

export interface BackendMutationContext {
  trip_id?: string | null;
  content_id?: string | null;
}

const allowed_card_privacies = new Set(['private', 'friends', 'public']);
const mutable_file_fields = [
  'storage_key',
  'last_modify_time',
  'upload_status',
  'file_type',
  'mime_type',
] as const;

export function mapCrudEntryToBackend(
  entry: {
    table: string;
    op: string;
    id: string;
    opData?: Record<string, unknown>;
    previousValues?: Record<string, unknown>;
  },
  context: BackendMutationContext = {},
): MappedMutationResult {
  const data = entry.opData ?? {};
  const prev = entry.previousValues ?? {};
  const encoded_id = encodeURIComponent(entry.id);

  if (entry.table === 'trip') {
    if (entry.op === 'PUT') {
      const body: Record<string, unknown> = {
        trip_id: entry.id,
        trip_name: typeof data.trip_name === 'string' ? data.trip_name : 'Untitled trip',
      };
      if (typeof data.created_time === 'string' && data.created_time.trim()) {
        body.created_time = data.created_time;
      }
      if (typeof data.ended_time === 'string' && data.ended_time.trim()) {
        body.ended_time = data.ended_time;
      }
      if (typeof data.image_cover_key === 'string' && data.image_cover_key.trim()) {
        body.image_cover_key = data.image_cover_key;
      }
      if (typeof data.privacy === 'string' && allowed_trip_privacies.has(data.privacy)) {
        body.privacy = data.privacy;
      }
      return {
        handled: true,
        requests: [
          {
            method: 'POST',
            path: '/trip',
            body,
            ignore_statuses: [409],
          },
        ],
      };
    }

    if (entry.op === 'PATCH') {
      const requests: BackendMutationRequest[] = [];
      if (typeof data.trip_name === 'string' && data.trip_name.trim()) {
        requests.push({
          method: 'PATCH',
          path: '/trip/name',
          body: {
            trip_id: entry.id,
            trip_name: data.trip_name,
          },
        });
      }
      if (typeof data.ended_time === 'string' && data.ended_time.trim()) {
        requests.push({
          method: 'PATCH',
          path: '/trip/end',
          body: {
            trip_id: entry.id,
            ended_time: data.ended_time,
          },
        });
      }
      return {
        handled: true,
        requests,
        skipped_reason: requests.length === 0 ? 'no_supported_trip_patch_fields' : undefined,
      };
    }

    if (entry.op === 'DELETE') {
      return {
        handled: true,
        requests: [
          {
            method: 'DELETE',
            path: `/trip/${encoded_id}`,
            ignore_statuses: [404],
          },
        ],
      };
    }
  }

  if (entry.table === 'trip_members') {
    // POST /trip creates the owner row server-side, and DELETE /trip/:trip_id removes memberships.
    if (entry.op === 'PUT' && (data.role === 'owner' || data.role === undefined)) {
      return { handled: true, requests: [], skipped_reason: 'handled_by_trip_create' };
    }
    if (entry.op === 'DELETE') {
      return { handled: true, requests: [], skipped_reason: 'handled_by_trip_delete' };
    }
    return { handled: false, requests: [] };
  }

  if (entry.table === 'user_references') {
    if (entry.op === 'PUT' || entry.op === 'PATCH') {
      const patch = pickAllowedUserReferencePatch(data.reference);
      if (Object.keys(patch).length === 0) {
        return { handled: true, requests: [], skipped_reason: 'no_allowed_reference_fields' };
      }
      return {
        handled: true,
        requests: [
          {
            method: 'PATCH',
            path: '/users/reference',
            body: patch,
          },
        ],
      };
    }
    return { handled: true, requests: [], skipped_reason: 'unsupported_user_reference_op' };
  }

  if (entry.table === 'trip_content_card') {
    const trip_id =
      (typeof context.trip_id === 'string' && context.trip_id.trim()) ||
      (typeof data.trip_id === 'string' && data.trip_id.trim()) ||
      (typeof prev.trip_id === 'string' && prev.trip_id.trim()) ||
      '';
    if (!trip_id) {
      return { handled: true, requests: [], skipped_reason: 'missing_trip_id' };
    }
    const encoded_trip_id = encodeURIComponent(trip_id);

    if (entry.op === 'PUT') {
      const body: Record<string, unknown> = { id: entry.id };
      if (typeof data.privacy === 'string' && allowed_card_privacies.has(data.privacy)) {
        body.privacy = data.privacy;
      }
      const meta_data = parseJsonObjectField(data.meta_data);
      if (meta_data) {
        body.meta_data = meta_data;
      }
      return {
        handled: true,
        requests: [
          {
            method: 'POST',
            path: `/trip-content-cards/${encoded_trip_id}/cards`,
            body,
            ignore_statuses: [409],
          },
        ],
      };
    }

    if (entry.op === 'PATCH') {
      const body: Record<string, unknown> = {};
      if (typeof data.privacy === 'string' && allowed_card_privacies.has(data.privacy)) {
        body.privacy = data.privacy;
      }
      if ('meta_data' in data) {
        const meta_data = parseJsonObjectField(data.meta_data);
        if (meta_data) {
          body.meta_data = meta_data;
        }
      }
      if (Object.keys(body).length === 0) {
        return { handled: true, requests: [], skipped_reason: 'no_mutable_card_fields' };
      }
      return {
        handled: true,
        requests: [
          {
            method: 'PATCH',
            path: `/trip-content-cards/${encoded_trip_id}/cards/${encoded_id}`,
            body,
          },
        ],
      };
    }

    if (entry.op === 'DELETE') {
      return {
        handled: true,
        requests: [
          {
            method: 'DELETE',
            path: `/trip-content-cards/${encoded_trip_id}/cards/${encoded_id}`,
            ignore_statuses: [404],
          },
        ],
      };
    }
  }

  if (entry.table === 'trip_content_files') {
    const content_id =
      (typeof context.content_id === 'string' && context.content_id.trim()) ||
      (typeof data.content_id === 'string' && data.content_id.trim()) ||
      (typeof prev.content_id === 'string' && prev.content_id.trim()) ||
      '';
    const trip_id =
      typeof context.trip_id === 'string' && context.trip_id.trim()
        ? context.trip_id.trim()
        : '';

    if (!trip_id || !content_id) {
      return {
        handled: true,
        requests: [],
        skipped_reason: !content_id ? 'missing_content_id' : 'missing_trip_id',
      };
    }
    const encoded_trip_id = encodeURIComponent(trip_id);
    const encoded_content_id = encodeURIComponent(content_id);

    if (entry.op === 'PUT') {
      const now = new Date().toISOString();
      const body: Record<string, unknown> = {
        id: entry.id,
        storage_key:
          typeof data.storage_key === 'string' && data.storage_key.trim()
            ? data.storage_key
            : `pending:${entry.id}`,
        upload_time:
          typeof data.upload_time === 'string' && data.upload_time.trim()
            ? data.upload_time
            : now,
        last_modify_time:
          typeof data.last_modify_time === 'string' && data.last_modify_time.trim()
            ? data.last_modify_time
            : now,
      };
      const meta_data = parseJsonObjectField(data.meta_data);
      if (meta_data) {
        body.meta_data = meta_data;
      }
      if (typeof data.upload_status === 'string' && data.upload_status.trim()) {
        body.upload_status = data.upload_status;
      }
      if (typeof data.file_type === 'string' && data.file_type.trim()) {
        body.file_type = data.file_type;
      }
      if (typeof data.mime_type === 'string' && data.mime_type.trim()) {
        body.mime_type = data.mime_type;
      }
      return {
        handled: true,
        requests: [
          {
            method: 'POST',
            path: `/trip-content-cards/${encoded_trip_id}/cards/${encoded_content_id}/files`,
            body,
            ignore_statuses: [409],
          },
        ],
      };
    }

    if (entry.op === 'PATCH') {
      const body: Record<string, unknown> = {};
      for (const field of mutable_file_fields) {
        const value = data[field];
        if (typeof value === 'string' && value.trim()) {
          body[field] = value;
        }
      }
      if ('meta_data' in data) {
        const meta_data = parseJsonObjectField(data.meta_data);
        if (meta_data) {
          body.meta_data = meta_data;
        }
      }
      if (Object.keys(body).length === 0) {
        return { handled: true, requests: [], skipped_reason: 'no_mutable_file_fields' };
      }
      return {
        handled: true,
        requests: [
          {
            method: 'PATCH',
            path: `/trip-content-cards/${encoded_trip_id}/cards/${encoded_content_id}/files/${encoded_id}`,
            body,
          },
        ],
      };
    }

    if (entry.op === 'DELETE') {
      return {
        handled: true,
        requests: [
          {
            method: 'DELETE',
            path: `/trip-content-cards/${encoded_trip_id}/cards/${encoded_content_id}/files/${encoded_id}`,
            ignore_statuses: [404],
          },
        ],
      };
    }
  }

  return { handled: false, requests: [] };
}
