import { UpdateType } from '@powersync/react-native';
import type {
  Authenticator,
  CrudEntry,
  MutationUploader,
} from '@powersync/react-native';
import { refreshSession } from '@/backend/api/client';
import { getAuthState } from '@/backend/auth.store';
import { supabase_anon_key, supabase_schema, supabase_url } from './config';

let needs_refresh = false;
let last_access_token: string | null = null;

export const powersync_authenticator: Authenticator = {
  async resolveCredentials() {
    if (needs_refresh) {
      needs_refresh = false;
      await refreshSession(last_access_token ?? undefined);
    }

    const access_token = getAuthState().access_token;
    if (!access_token) {
      throw new Error('PowerSync authentication requires an active access token.');
    }

    last_access_token = access_token;
    return access_token;
  },

  invalidateCredentials() {
    needs_refresh = true;
  },
};

function normalizeMutationPayload(entry: CrudEntry): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...(entry.opData ?? {}) };
  if (entry.table === 'user_references' && typeof payload.reference === 'string') {
    try {
      const parsed: unknown = JSON.parse(payload.reference);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload.reference = parsed;
      }
    } catch {
      // Keep the original string when it is not a JSON object.
    }
  }
  return payload;
}

async function sendSupabaseMutation(
  entry: CrudEntry,
  access_token: string,
  signal?: AbortSignal,
): Promise<Response> {
  const base_url = supabase_url.replace(/\/+$/, '');
  const table = encodeURIComponent(entry.table);
  const id = encodeURIComponent(entry.id);

  // Route user_references to the users schema; trip tables use supabase_schema.
  const target_schema = entry.table === 'user_references' ? 'users' : supabase_schema;
  const headers: Record<string, string> = {
    apikey: supabase_anon_key,
    Authorization: `Bearer ${access_token}`,
    'Content-Type': 'application/json',
    'Accept-Profile': target_schema,
    'Content-Profile': target_schema,
  };
  const payload = normalizeMutationPayload(entry);

  if (entry.op === UpdateType.PUT) {
    if (entry.table === 'user_references') {
      // Upsert user_references by id so existing remote rows do not fail with 23505.
      headers.Prefer = 'resolution=merge-duplicates,return=minimal';
      return fetch(`${base_url}/rest/v1/${table}?on_conflict=id`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...payload, id: entry.id }),
        signal,
      });
    }

    // Plain INSERT with return=minimal avoids triggering SELECT/UPDATE RLS policies
    // before the matching trip_members owner row is uploaded.
    headers.Prefer = 'return=minimal';
    return fetch(`${base_url}/rest/v1/${table}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, id: entry.id }),
      signal,
    });
  }

  if (entry.op === UpdateType.PATCH) {
    if (entry.table === 'user_references' && Object.keys(payload).length > 0) {
      // Upsert on PATCH too so updates still save if the remote row was not created yet.
      headers.Prefer = 'resolution=merge-duplicates,return=minimal';
      return fetch(`${base_url}/rest/v1/${table}?on_conflict=id`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...payload, id: entry.id }),
        signal,
      });
    }

    return fetch(`${base_url}/rest/v1/${table}?id=eq.${id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
  }

  return fetch(`${base_url}/rest/v1/${table}?id=eq.${id}`, {
    method: 'DELETE',
    headers,
    signal,
  });
}

// Postgres response codes that cannot be recovered from by retrying.
const fatal_response_codes = [
  /^22...$/, // Class 22 — Data Exception
  /^23...$/, // Class 23 — Integrity Constraint Violation
  /^42501$/, // INSUFFICIENT PRIVILEGE (typically an RLS violation)
];

// Additional schema/contract codes that should never deadlock optional user_references sync.
const non_retryable_user_ref_codes = [
  /^42P01$/, // undefined_table
  /^42703$/, // undefined_column
  /^PGRST106$/, // schema not exposed in PostgREST
  /^PGRST204$/, // column not found in schema cache
  /^PGRST205$/, // table not found in schema cache
];

function isFatalUploadError(code: unknown): boolean {
  return (
    typeof code === 'string' &&
    fatal_response_codes.some((regex) => regex.test(code))
  );
}

function isNonRetryableUserRefFailure(status: number, code: unknown): boolean {
  if (isFatalUploadError(code)) {
    return true;
  }
  if (
    typeof code === 'string' &&
    non_retryable_user_ref_codes.some((regex) => regex.test(code))
  ) {
    return true;
  }
  return status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429;
}

export const uploadMutations: MutationUploader = async ({
  database,
  abort,
}) => {
  const transaction = await database.getNextCrudTransaction();
  if (!transaction) {
    return;
  }

  let last_op: CrudEntry | null = null;

  try {
    let access_token = getAuthState().access_token;
    if (!access_token) {
      throw new Error('Cannot upload PowerSync mutations without an access token.');
    }

    for (const entry of transaction.crud) {
      last_op = entry;
      let response = await sendSupabaseMutation(entry, access_token, abort);

      if (response.status === 401) {
        await refreshSession(access_token);
        access_token = getAuthState().access_token;
        if (!access_token) {
          throw new Error('Unable to refresh access token for PowerSync upload.');
        }
        response = await sendSupabaseMutation(entry, access_token, abort);
      }

      if (!response.ok) {
        const error_text = await response.text().catch(() => '');
        let error_code: string | undefined;
        try {
          const parsed = JSON.parse(error_text) as { code?: unknown };
          if (typeof parsed.code === 'string') {
            error_code = parsed.code;
          }
        } catch {
          // Non-JSON error body; keep error_code undefined so retryable errors retry.
        }

        const error = new Error(
          `PowerSync upload failed (${entry.op} ${entry.table}/${entry.id}): ${response.status} ${error_text}`,
        ) as Error & { code?: string };
        error.code = error_code;

        // Do not let a non-retryable user_references failure block trip/trip_content uploads in the FIFO queue.
        if (
          entry.table === 'user_references' &&
          isNonRetryableUserRefFailure(response.status, error_code)
        ) {
          console.error(
            'Skipping failed user_references upload so trip sync is not blocked:',
            entry,
            error,
          );
          continue;
        }

        throw error;
      }
    }

    await transaction.complete();
  } catch (error: unknown) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;

    if (isFatalUploadError(code)) {
      console.error('Data upload error - discarding:', last_op, error);
      await transaction.complete();
      return;
    }

    throw error;
  }
};
