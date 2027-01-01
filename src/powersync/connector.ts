import type {
  AbstractPowerSyncDatabase,
  Authenticator,
  CrudEntry,
  MutationUploader,
} from '@powersync/react-native';
import { ApiError, refreshSession, request } from '@/backend/api/client';
import { getAuthState, subscribeAuth } from '@/backend/auth.store';
import {
  buildCardBatchRequest,
  buildCardPutGroups,
  mapCrudEntryToBackend,
  max_card_batch_size,
  type BackendMutationContext,
  type BackendMutationRequest,
  type CardPutGroup,
} from './backend-mutation-mapper';

let needs_refresh = false;
let last_access_token: string | null = null;

// Reset cached refresh flags whenever the user signs out so a future session starts clean.
subscribeAuth(() => {
  if (getAuthState().status !== 'authenticated') {
    needs_refresh = false;
    last_access_token = null;
  }
});

export const powersync_authenticator: Authenticator = {
  async resolveCredentials() {
    const auth_state = getAuthState();
    if (auth_state.status !== 'authenticated') {
      needs_refresh = false;
      last_access_token = null;
      throw new Error('PowerSync authentication requires an active session.');
    }

    if (needs_refresh) {
      needs_refresh = false;
      await refreshSession(last_access_token ?? auth_state.access_token ?? undefined);
    }

    const access_token = getAuthState().access_token;
    if (!access_token) {
      throw new Error('PowerSync authentication requires an active access token.');
    }

    last_access_token = access_token;
    return access_token;
  },

  invalidateCredentials() {
    if (getAuthState().status === 'authenticated') {
      needs_refresh = true;
    }
  },
};

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isNonRetryableBackendStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429;
}

async function resolveMutationContext(
  database: AbstractPowerSyncDatabase,
  entry: CrudEntry,
  card_trip_map: Map<string, string>,
): Promise<BackendMutationContext> {
  if (entry.table === 'trip_content_card') {
    const known =
      nonEmptyString(entry.opData?.trip_id) ??
      nonEmptyString(entry.previousValues?.trip_id) ??
      card_trip_map.get(entry.id) ??
      null;
    if (known) {
      card_trip_map.set(entry.id, known);
      return { trip_id: known };
    }
    const row = await database.getOptional<{ trip_id: string | null }>(
      'SELECT trip_id FROM trip_content_card WHERE id = ?',
      [entry.id],
    );
    const trip_id = nonEmptyString(row?.trip_id);
    if (trip_id) {
      card_trip_map.set(entry.id, trip_id);
    }
    return { trip_id };
  }

  if (entry.table === 'trip_content_files') {
    let content_id =
      nonEmptyString(entry.opData?.content_id) ??
      nonEmptyString(entry.previousValues?.content_id) ??
      null;
    if (!content_id) {
      const file_row = await database.getOptional<{ content_id: string | null }>(
        'SELECT content_id FROM trip_content_files WHERE id = ?',
        [entry.id],
      );
      content_id = nonEmptyString(file_row?.content_id);
    }
    if (!content_id) {
      return { content_id: null, trip_id: null };
    }

    let trip_id = card_trip_map.get(content_id) ?? null;
    if (!trip_id) {
      const card_row = await database.getOptional<{ trip_id: string | null }>(
        'SELECT trip_id FROM trip_content_card WHERE id = ?',
        [content_id],
      );
      trip_id = nonEmptyString(card_row?.trip_id);
      if (trip_id) {
        card_trip_map.set(content_id, trip_id);
      }
    }
    return { content_id, trip_id };
  }

  return {};
}

const upload_batch_limit = max_card_batch_size;

interface PreparedEntry {
  entry: CrudEntry;
  context: BackendMutationContext;
  requests: BackendMutationRequest[];
}

async function sendBackendRequest(
  entry: CrudEntry,
  req: BackendMutationRequest,
  abort: AbortSignal | undefined,
): Promise<'ok' | 'break'> {
  try {
    await request<unknown>(req.path, {
      method: req.method,
      body: req.body,
      authenticated: true,
      signal: abort,
    });
    return 'ok';
  } catch (error: unknown) {
    if (error instanceof ApiError && req.ignore_statuses?.includes(error.status)) {
      return 'ok';
    }
    if (
      entry.table === 'user_references' &&
      error instanceof ApiError &&
      isNonRetryableBackendStatus(error.status)
    ) {
      console.error(
        'Skipping failed user_references backend sync so trip sync is not blocked:',
        entry,
        error,
      );
      return 'ok';
    }
    if (error instanceof ApiError && isNonRetryableBackendStatus(error.status)) {
      console.error('Data upload error - discarding:', entry, {
        method: req.method,
        path: req.path,
        status: error.status,
        code: error.code,
      });
      return 'break';
    }
    throw error;
  }
}

async function uploadCardPutGroup(
  group: CardPutGroup,
  entry_by_card_id: Map<string, CrudEntry>,
  abort: AbortSignal | undefined,
  onAttempt: (entry: CrudEntry) => void,
): Promise<void> {
  if (group.cards.length === 0) return;

  // Single card doesn't need the batch wrapper.
  if (group.cards.length === 1) {
    const solo = group.entries[0];
    const entry = entry_by_card_id.get(solo.id);
    if (entry) {
      onAttempt(entry);
      await sendBackendRequest(entry, solo.request, abort);
    }
    return;
  }

  const batch_req = buildCardBatchRequest(group.trip_id, group.cards);
  try {
    await request<unknown>(batch_req.path, {
      method: batch_req.method,
      body: batch_req.body,
      authenticated: true,
      signal: abort,
    });
    return;
  } catch (error: unknown) {
    // cards-batches is an atomic transaction: if 1 card fails with 409/4xx, the whole batch rolls back.
    // Fall back to individual POSTs so duplicates skip cleanly and valid new cards still commit before files.
    if (error instanceof ApiError && isNonRetryableBackendStatus(error.status)) {
      console.warn('Atomic card batch failed with non-retryable status; falling back to individual POSTs:', {
        trip_id: group.trip_id,
        count: group.cards.length,
        status: error.status,
        code: error.code,
      });
      for (const item of group.entries) {
        if (abort?.aborted) return;
        const entry = entry_by_card_id.get(item.id);
        if (!entry) continue;
        onAttempt(entry);
        await sendBackendRequest(entry, item.request, abort);
      }
      return;
    }
    throw error;
  }
}

export const uploadMutations: MutationUploader = async ({
  database,
  abort,
}) => {
  let last_op: CrudEntry | null = null;

  try {
    if (!getAuthState().access_token) {
      throw new Error('Cannot upload PowerSync mutations without an access token.');
    }

    // Drain queued CRUD ops in bounded 100-op batches (matching cards-batches limit)
    // so 1,000+ queued writes never stall memory or send 1 HTTP call per GPS card.
    while (!abort?.aborted) {
      const batch = await database.getCrudBatch(upload_batch_limit);
      if (!batch || batch.crud.length === 0) {
        return;
      }

      // Pre-index card -> trip_id from this batch so child file ops
      // (creates and deletes) still resolve :trip_id reliably.
      const card_trip_map = new Map<string, string>();
      for (const entry of batch.crud) {
        if (entry.table === 'trip_content_card') {
          const trip_id =
            nonEmptyString(entry.opData?.trip_id) ??
            nonEmptyString(entry.previousValues?.trip_id);
          if (trip_id) {
            card_trip_map.set(entry.id, trip_id);
          }
        }
      }

      const trip_creates_or_patches: PreparedEntry[] = [];
      const card_put_items: { trip_id: string; id: string; request: BackendMutationRequest }[] = [];
      const card_put_entries = new Map<string, CrudEntry>();
      const remaining_entries: PreparedEntry[] = [];
      const trip_deletes: PreparedEntry[] = [];

      for (const entry of batch.crud) {
        if (abort?.aborted) return;
        last_op = entry;
        const context = await resolveMutationContext(database, entry, card_trip_map);
        const mapped = mapCrudEntryToBackend(
          {
            table: entry.table,
            op: entry.op,
            id: entry.id,
            opData: entry.opData,
            previousValues: entry.previousValues,
          },
          context,
        );

        if (!mapped.handled) {
          console.warn('Skipping unmapped PowerSync mutation table:', entry.table, entry.op, entry.id);
          continue;
        }

        if (mapped.requests.length === 0 && mapped.skipped_reason?.startsWith('missing_')) {
          console.warn('Skipping mutation missing parent identifier:', mapped.skipped_reason, entry.table, entry.op, entry.id);
          continue;
        }

        if (mapped.requests.length === 0) {
          continue;
        }

        if (entry.table === 'trip' && (entry.op === 'PUT' || entry.op === 'PATCH')) {
          trip_creates_or_patches.push({ entry, context, requests: mapped.requests });
        } else if (entry.table === 'trip' && entry.op === 'DELETE') {
          trip_deletes.push({ entry, context, requests: mapped.requests });
        } else if (entry.table === 'trip_content_card' && entry.op === 'PUT' && context.trip_id) {
          card_put_items.push({
            trip_id: context.trip_id,
            id: entry.id,
            request: mapped.requests[0],
          });
          card_put_entries.set(entry.id, entry);
        } else {
          remaining_entries.push({ entry, context, requests: mapped.requests });
        }
      }

      // Phase 1: Ensure trips exist/update before committing cards inside them.
      for (const prepared of trip_creates_or_patches) {
        if (abort?.aborted) return;
        last_op = prepared.entry;
        for (const req of prepared.requests) {
          const outcome = await sendBackendRequest(prepared.entry, req, abort);
          if (outcome === 'break') break;
        }
      }

      // Phase 2: Commit all card PUTs atomically via cards-batches BEFORE any files or card patches.
      const card_put_groups = buildCardPutGroups(card_put_items, max_card_batch_size);
      for (const group of card_put_groups) {
        if (abort?.aborted) return;
        await uploadCardPutGroup(group, card_put_entries, abort, (entry) => {
          last_op = entry;
        });
      }

      // Phase 3: Commit remaining ops (card PATCH/DELETE, trip_content_files, user_references, etc.).
      for (const prepared of remaining_entries) {
        if (abort?.aborted) return;
        last_op = prepared.entry;
        for (const req of prepared.requests) {
          const outcome = await sendBackendRequest(prepared.entry, req, abort);
          if (outcome === 'break') break;
        }
      }

      // Phase 4: Process trip DELETEs last so earlier ops in this batch don't hit 404.
      for (const prepared of trip_deletes) {
        if (abort?.aborted) return;
        last_op = prepared.entry;
        for (const req of prepared.requests) {
          const outcome = await sendBackendRequest(prepared.entry, req, abort);
          if (outcome === 'break') break;
        }
      }

      await batch.complete();
      if (!batch.haveMore) {
        return;
      }
    }
  } catch (error: unknown) {
    console.error('PowerSync backend upload failed (will retry):', last_op, error);
    throw error;
  }
};
