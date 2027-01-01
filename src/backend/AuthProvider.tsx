/* AuthProvider.tsx khôi phục phiên đăng nhập đã lưu khi mở app và hiển thị loading
trong lúc chờ. Nó giúp giao diện theo dõi trạng thái trong auth.store để cập nhật
khi đăng nhập hoặc đăng xuất. Nó không kiểm tra mật khẩu hay xác nhận token còn hiệu lực;
backend server chịu trách nhiệm đó. */

import {
    useEffect,
    useState,
    useSyncExternalStore,
} from 'react';

import type {PropsWithChildren} from 'react';

import {
    ActivityIndicator,
    Button,
    StyleSheet,
    Text,
    View,
}   from 'react-native';

import { useTheme } from '@/hooks/use-theme';

import {configureApi} from './api/client';

import {backend_url} from './config';

import {
    getAuthState,
    restoreAuthSession,
    subscribeAuth,
} from './auth.store';

import { auth_api } from './api/auth';

import {
  ApiError,
  isOfflineAuthError,
} from './api/client';

import {
  clearAuthSession,
  setSessionActivity,
} from './auth.store';

import {
  TokenStorageError,
} from './utils/token-storage';

const session_verify_timeout_ms = 8_000;


configureApi(backend_url);
console.log(backend_url)
export function useAuthSession(){
    return useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
}

export function AuthProvider({
  children,
}: PropsWithChildren) {
  const theme = useTheme();
  const session = useAuthSession();

  const [ready, setReady] = useState(false);
  const [error_message, setErrorMessage] =
    useState<string | null>(null);
  const [terminal_auth_error, setTerminalAuthError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        await restoreAuthSession();

        if (
          getAuthState().status === 'authenticated'
        ) {
          const controller = new AbortController();
          const timeout_id = setTimeout(() => {
            controller.abort();
          }, session_verify_timeout_ms);

          try {
            const result =
              await auth_api.signInViaToken(controller.signal);

            if (
              typeof result?.user_id !== 'string' ||
              !result.user_id.trim()
            ) {
              throw new ApiError(
                502,
                'INVALID_VALIDATION_RESPONSE',
              );
            }

            const saved_user = getAuthState().user;

            if (
              saved_user &&
              saved_user.id !== result.user_id
            ) {
              throw new ApiError(
                502,
                'SESSION_IDENTITY_MISMATCH',
              );
            }
          } catch (verify_error) {
            if (isOfflineAuthError(verify_error)) {
              // Reuse the saved local session when offline or the backend is unreachable.
              setSessionActivity(
                false,
                'Offline — using your saved session until the server is reachable.',
              );
            } else {
              throw verify_error;
            }
          } finally {
            clearTimeout(timeout_id);
          }
        }

        if (active) {
          setReady(true);
        }
      } catch (error) {
        const is_terminal =
          error instanceof ApiError &&
          (
            error.code === 'REFRESH_REJECTED' ||
            error.code === 'NO_REFRESH_TOKEN'
          );
        const message =
          error instanceof TokenStorageError
            ? 'Unable to read or save credentials. Unlock your device and retry.'
            : is_terminal
              ? 'Your saved session cannot be renewed. Please sign in again.'
              : 'Unable to verify the session. Check your connection and retry.';

        if (active) {
          setTerminalAuthError(is_terminal);
          setErrorMessage(message);
        }
      }
    }

    void initialize();

    return () => {
      active = false;
    };
  }, [attempt]);

  async function signInAgain() {
    try {
      await clearAuthSession();
      setTerminalAuthError(false);
      setErrorMessage(null);
      setReady(true);
    } catch {
      setErrorMessage(
        'Unable to clear saved credentials. Unlock your device and retry.',
      );
    }
  }

  if (
    !ready ||
    session.status === 'initializing'
  ) {
    return (
      <View
        style={[
          styles.loading,
          { backgroundColor: theme.background },
        ]}
      >
        {error_message ? (
          <>
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: theme.text }}
            >
              {error_message}
            </Text>

            {!terminal_auth_error && (
              <Button
                title="Retry"
                onPress={() => {
                  setErrorMessage(null);
                  setAttempt((value) => value + 1);
                }}
              />
            )}

            <Button
              title={terminal_auth_error ? 'Sign in again' : 'Clear saved session and sign in'}
              onPress={() => {
                void signInAgain();
              }}
            />
          </>
        ) : (
          <>
            <Text style={{ fontFamily: 'Nunito', fontSize: 36, fontWeight: '900', color: '#202b53' }}>no name ✳</Text>
            <ActivityIndicator color={theme.text} />

            <Text style={{ color: theme.text }}>
              {session.session_activity === 'refreshing'
                ? 'Renewing session…'
                : 'Checking session…'}
            </Text>
          </>
        )}
      </View>
    );
  }

  return children;
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 16,
  },
});
