import {
  clearAuthSession,
  getAuthState,
  getRefreshTokenInMemory,
  setSessionActivity,
  storeRefreshedTokens,
} from '../auth.store';

import type {
  RefreshTokenResponse,
} from '../auth.types';

import {
  TokenStorageError,
} from '../utils/token-storage';

export interface RequestOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  authenticated?: boolean;
  signal?: AbortSignal;
  response_type?: 'json' | 'text';
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code?: string,
  ) {
    super('API request failed');
    this.name = 'ApiError';
  }
}

interface PendingTokens {
  source_refresh_token: string;
  tokens: RefreshTokenResponse;
}

let base_url = '';

const max_refresh_attempts = 3;

let refresh_promise: Promise<void> | null = null;

// Keep received tokens if saving fails.
// The next attempt retries saving instead of reusing the old refresh token.
let pending_tokens: PendingTokens | null = null;

// Remember a terminally rejected token pair so concurrent/subsequent callers
// never hammer /auth/refresh-token again for the same dead session.
let rejected_session: {
  refresh_token: string | null;
  access_token: string | null;
} | null = null;

// Avoid tight retry loops on transient refresh failures (network/5xx) while on screen.
const transient_refresh_cooldown_ms = 5_000;
let last_transient_failure: {
  refresh_token: string | null;
  at_ms: number;
} | null = null;

function isSameRejectedSession(
  current_refresh_token: string | null,
  current_access_token: string | null,
): boolean {
  return Boolean(
    rejected_session &&
      rejected_session.refresh_token === current_refresh_token &&
      rejected_session.access_token === current_access_token,
  );
}

export function isOfflineAuthError(error: unknown): error is ApiError {
  if (!(error instanceof ApiError)) {
    return false;
  }
  if (
    error.code === 'INVALID_VALIDATION_RESPONSE' ||
    error.code === 'SESSION_IDENTITY_MISMATCH'
  ) {
    return false;
  }
  if (
    error.code === 'NETWORK_ERROR' ||
    error.code === 'REFRESH_COOLDOWN' ||
    error.code === 'REQUEST_CANCELLED'
  ) {
    return true;
  }
  return error.status >= 500;
}

function isTerminalRefreshError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.code === 'REFRESH_REJECTED' || error.code === 'NO_REFRESH_TOKEN')
  );
}

export function configureApi(url: string): void {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(
      'Configure an absolute HTTP(S) backend URL.',
    );
  }

  base_url = url.replace(/\/+$/, '');
}

function checkConfiguration(): void {
  if (!base_url) {
    throw new ApiError(0, 'API_NOT_CONFIGURED');
  }
}

function checkCancellation(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ApiError(0, 'REQUEST_CANCELLED');
  }
}

function isRefreshResponse(
  value: unknown,
): value is RefreshTokenResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'access_token' in value &&
    typeof value.access_token === 'string' &&
    !!value.access_token.trim() &&
    'refresh_token' in value &&
    typeof value.refresh_token === 'string' &&
    !!value.refresh_token.trim()
  );
}

async function sendRequest(
  path: string,
  options: RequestOptions,
  bearer_token?: string,
): Promise<Response> {
  checkConfiguration();
  checkCancellation(options.signal);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (bearer_token) {
    headers.Authorization = `Bearer ${bearer_token}`;
  }

  try {
    return await fetch(`${base_url}${path}`, {
      method: options.method,
      headers,
      body:
        options.body === undefined
          ? undefined
          : JSON.stringify(options.body),
      credentials: 'include',
      signal: options.signal,
      cache: 'no-store',
    });
  } catch (err) {
    checkCancellation(options.signal);
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.warn('[api] Network error:', path, err);
    }

    throw new ApiError(0, 'NETWORK_ERROR');
  }
}

async function readResponse<T>(
  response: Response,
  response_type: 'json' | 'text' = 'json',
): Promise<T> {
  let text: string;

  try {
    text = await response.text();
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }

  if (response_type === 'text' && response.ok) {
    return text as T;
  }

  let data: unknown;

  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    if (response.ok) {
      throw new ApiError(
        response.status,
        'INVALID_RESPONSE',
      );
    }
  }

  if (!response.ok) {
    const code =
      typeof data === 'object' &&
      data !== null &&
      'code' in data &&
      typeof data.code === 'string'
        ? data.code
        : undefined;

    throw new ApiError(response.status, code);
  }

  return data as T;
}

export function refreshSession(
  failed_access_token?: string,
): Promise<void> {
  if (refresh_promise) {
    return refresh_promise;
  }

  const auth_before = getAuthState();
  if (auth_before.status !== 'authenticated') {
    pending_tokens = null;
    return Promise.reject(new ApiError(401, 'AUTH_REQUIRED'));
  }

  // Another request may already have renewed the access token.
  if (
    !pending_tokens &&
    failed_access_token &&
    auth_before.access_token !== failed_access_token
  ) {
    return Promise.resolve();
  }

  refresh_promise = (async () => {
    setSessionActivity(true);
    let current_refresh_token: string | null = null;
    let current_access_token: string | null = null;

    try {
      const auth_state = getAuthState();
      if (auth_state.status !== 'authenticated') {
        pending_tokens = null;
        throw new ApiError(401, 'AUTH_REQUIRED');
      }

      current_refresh_token = getRefreshTokenInMemory();
      current_access_token = auth_state.access_token ?? null;

      if (isSameRejectedSession(current_refresh_token, current_access_token)) {
        pending_tokens = null;
        throw new ApiError(
          401,
          current_refresh_token ? 'REFRESH_REJECTED' : 'NO_REFRESH_TOKEN',
        );
      }

      // Reset stale rejection marker when a brand-new session is active.
      if (rejected_session) {
        rejected_session = null;
      }

      if (!current_refresh_token) {
        throw new ApiError(0, 'NO_REFRESH_TOKEN');
      }

      // Discard pending tokens belonging to an older session.
      if (
        pending_tokens &&
        pending_tokens.source_refresh_token !==
          current_refresh_token
      ) {
        pending_tokens = null;
      }

      if (
        !pending_tokens &&
        last_transient_failure &&
        last_transient_failure.refresh_token === current_refresh_token &&
        Date.now() - last_transient_failure.at_ms < transient_refresh_cooldown_ms
      ) {
        throw new ApiError(0, 'REFRESH_COOLDOWN');
      }

      if (!pending_tokens) {
        const response = await sendRequest(
          '/auth/refresh-token',
          { method: 'GET' },
          current_refresh_token,
        );
        if (response.status === 401 || response.status === 403) {
          if (typeof __DEV__ !== 'undefined' && __DEV__) {
            console.warn('[auth] Refresh token rejected:', {
              path: '/auth/refresh-token',
              status: response.status,
            });
          }
          throw new ApiError(
            response.status,
            'REFRESH_REJECTED',
          );
        }

        const tokens = await readResponse<unknown>(
          response,
        );

        if (!isRefreshResponse(tokens)) {
          if (typeof __DEV__ !== 'undefined' && __DEV__) {
            console.warn('[auth] Invalid refresh response payload:', {
              path: '/auth/refresh-token',
              status: response.status,
            });
          }
          throw new ApiError(
            502,
            'INVALID_REFRESH_RESPONSE',
          );
        }

        pending_tokens = {
          source_refresh_token: current_refresh_token,
          tokens,
        };
      }

      const received_tokens = pending_tokens;

      await storeRefreshedTokens(
        received_tokens.tokens,
        received_tokens.source_refresh_token,
      );

      pending_tokens = null;
      rejected_session = null;
      last_transient_failure = null;

      setSessionActivity(
        false,
        'Session renewed.',
      );
    } catch (error) {
      if (isTerminalRefreshError(error)) {
        pending_tokens = null;
        last_transient_failure = null;
        rejected_session = {
          refresh_token: current_refresh_token,
          access_token: current_access_token,
        };
        setSessionActivity(
          false,
          error.code === 'NO_REFRESH_TOKEN'
            ? 'No refresh token is available. Please sign in again.'
            : 'Your refresh token was rejected. Please sign in again.',
        );
        // Sign out immediately so PowerSync disconnects, retries stop, and the router returns to sign-in.
        await clearAuthSession().catch(() => undefined);
        throw error;
      }

      if (
        !(error instanceof TokenStorageError) &&
        !(error instanceof Error && error.message === 'SESSION_CHANGED') &&
        !(error instanceof ApiError && (error.code === 'AUTH_REQUIRED' || error.code === 'REFRESH_COOLDOWN'))
      ) {
        last_transient_failure = {
          refresh_token: current_refresh_token,
          at_ms: Date.now(),
        };
      }

      if (error instanceof Error && error.message === 'SESSION_CHANGED') {
        pending_tokens = null;
      }

      const message =
        error instanceof TokenStorageError
          ? 'New tokens could not be saved. Retry to save them.'
          : 'Unable to renew the session. Check your connection and retry.';

      setSessionActivity(false, message);

      throw error;
    }
  })().finally(() => {
    refresh_promise = null;
  });

  return refresh_promise;
}

export async function request<T>(
  path: string,
  options: RequestOptions,
): Promise<T> {
  checkConfiguration();

  if (
    !path.startsWith('/') ||
    path.startsWith('//')
  ) {
    throw new ApiError(0, 'INVALID_API_PATH');
  }

  // Snapshot JSON data so retries reuse the same payload.
  const request_options: RequestOptions = {
    ...options,
    body:
      options.body === undefined
        ? undefined
        : JSON.parse(JSON.stringify(options.body)),
  };

  for (
    let attempt = 0;
    attempt <= max_refresh_attempts;
    attempt += 1
  ) {
    checkCancellation(options.signal);

    let access_token: string | undefined;

    if (options.authenticated) {
      // Finish saving an already-received token pair first.
      if (pending_tokens) {
        await refreshSession();
      }

      checkCancellation(options.signal);

      access_token =
        getAuthState().access_token ?? undefined;

      if (!access_token) {
        throw new ApiError(401, 'AUTH_REQUIRED');
      }
    }

    const response = await sendRequest(
      path,
      request_options,
      access_token,
    );

    if (
      response.status !== 401 ||
      !options.authenticated
    ) {
      return readResponse<T>(response, options.response_type);
    }

    if (attempt === max_refresh_attempts) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn('[auth] Request still returned 401 after max refreshes:', {
          method: request_options.method,
          path,
          status: response.status,
        });
      }
      throw new ApiError(
        401,
        'AUTH_RETRY_LIMIT',
      );
    }

    await refreshSession(access_token);
  }

  throw new ApiError(401, 'AUTH_RETRY_LIMIT');
}
