import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import type { SignInResponse } from '../backend/auth.types';

export type SocialAuthProvider = 'apple' | 'google';
export type SocialAuthErrorCode =
  | 'NOT_CONFIGURED'
  | 'UNAVAILABLE'
  | 'MISSING_ID_TOKEN'
  | 'AUTH_FAILED';

export class SocialAuthError extends Error {
  readonly code: SocialAuthErrorCode;

  constructor(code: SocialAuthErrorCode, message: string) {
    super(message);
    this.name = 'SocialAuthError';
    this.code = code;
  }
}

interface SupabaseTokenUser {
  id?: unknown;
  email?: unknown;
  user_metadata?: {
    username?: unknown;
  };
}

interface SupabaseTokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  user?: SupabaseTokenUser;
  error_description?: unknown;
  msg?: unknown;
}

let google_configured = false;

function getSupabaseConfig(): { supabase_url: string; supabase_anon_key: string } {
  const supabase_url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const supabase_anon_key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabase_url || !supabase_anon_key) {
    throw new SocialAuthError(
      'NOT_CONFIGURED',
      'Supabase auth is not configured. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.',
    );
  }

  return { supabase_url, supabase_anon_key };
}

function parseSupabaseSession(payload: SupabaseTokenResponse): SignInResponse {
  if (typeof payload.access_token !== 'string' || !payload.access_token.trim()) {
    throw new SocialAuthError('AUTH_FAILED', 'Supabase did not return an access token.');
  }

  const refresh_token =
    typeof payload.refresh_token === 'string' && payload.refresh_token.trim()
      ? payload.refresh_token
      : undefined;

  const raw_user = payload.user;
  const user =
    raw_user && typeof raw_user.id === 'string' && typeof raw_user.email === 'string'
      ? {
          id: raw_user.id,
          email: raw_user.email,
          username:
            typeof raw_user.user_metadata?.username === 'string'
              ? raw_user.user_metadata.username
              : undefined,
        }
      : undefined;

  return {
    access_token: payload.access_token,
    refresh_token,
    user,
  };
}

async function exchangeSupabaseIdToken(params: {
  provider: SocialAuthProvider;
  id_token: string;
  nonce?: string;
}): Promise<SignInResponse> {
  const { supabase_url, supabase_anon_key } = getSupabaseConfig();
  const body: Record<string, string> = {
    provider: params.provider,
    id_token: params.id_token,
  };

  if (params.nonce) {
    body.nonce = params.nonce;
  }

  const response = await fetch(`${supabase_url}/auth/v1/token?grant_type=id_token`, {
    method: 'POST',
    headers: {
      apikey: supabase_anon_key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const payload = (await response.json().catch(() => ({}))) as SupabaseTokenResponse;

  if (!response.ok) {
    const server_message =
      typeof payload.error_description === 'string'
        ? payload.error_description
        : typeof payload.msg === 'string'
          ? payload.msg
          : null;

    throw new SocialAuthError(
      'AUTH_FAILED',
      server_message ?? 'Unable to complete sign-in with Supabase.',
    );
  }

  return parseSupabaseSession(payload);
}

function ensureGoogleConfigured(): void {
  if (google_configured) return;

  const web_client_id = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  const ios_client_id = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();

  if (!web_client_id) {
    throw new SocialAuthError(
      'NOT_CONFIGURED',
      'Google Sign In is not configured yet. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env.',
    );
  }

  GoogleSignin.configure({
    webClientId: web_client_id,
    iosClientId: ios_client_id || undefined,
  });
  google_configured = true;
}

/**
 * Runs native Apple Sign In and exchanges the identity token directly with Supabase Auth.
 * Returns null if the user cancels the prompt.
 */
export async function signInWithApple(): Promise<SignInResponse | null> {
  if (Platform.OS !== 'ios') {
    throw new SocialAuthError('UNAVAILABLE', 'Sign in with Apple is only available on iOS.');
  }

  const available = await AppleAuthentication.isAvailableAsync();
  if (!available) {
    throw new SocialAuthError('UNAVAILABLE', 'Sign in with Apple is not available on this device.');
  }

  const raw_nonce = Crypto.randomUUID();
  const hashed_nonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    raw_nonce,
  );

  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashed_nonce,
    });

    if (!credential.identityToken) {
      throw new SocialAuthError('MISSING_ID_TOKEN', 'Apple did not return an identity token.');
    }

    return await exchangeSupabaseIdToken({
      provider: 'apple',
      id_token: credential.identityToken,
      nonce: raw_nonce,
    });
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ERR_REQUEST_CANCELED'
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Runs native Google Sign In and exchanges the ID token directly with Supabase Auth.
 * Returns null if the user cancels the prompt.
 */
export async function signInWithGoogle(): Promise<SignInResponse | null> {
  if (Platform.OS === 'web') {
    throw new SocialAuthError('UNAVAILABLE', 'Native Google Sign In is not available on web.');
  }

  ensureGoogleConfigured();

  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }

    const result = await GoogleSignin.signIn();
    if (!isSuccessResponse(result)) {
      return null;
    }

    const id_token = result.data.idToken;
    if (!id_token) {
      throw new SocialAuthError(
        'MISSING_ID_TOKEN',
        'Google did not return an ID token. Check EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.',
      );
    }

    return await exchangeSupabaseIdToken({
      provider: 'google',
      id_token,
    });
  } catch (error: unknown) {
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) {
        return null;
      }
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new SocialAuthError(
          'UNAVAILABLE',
          'Google Play Services is not available on this device.',
        );
      }
    }
    throw error;
  }
}

/** Best-effort Google SDK sign-out so the account chooser shows on the next sign-in. */
export async function signOutGoogle(): Promise<void> {
  if (Platform.OS === 'web' || !google_configured) return;
  try {
    await GoogleSignin.signOut();
  } catch {
    // Ignore when the user did not sign in with Google or native state is already clear.
  }
}
