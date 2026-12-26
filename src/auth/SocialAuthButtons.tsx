import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Image } from 'expo-image';
import { useTheme, useThemeTokens } from '@/hooks/use-theme';
import { storeSignInSession } from '../backend/auth.store';
import { TokenStorageError } from '../backend/utils/token-storage';
import {
  signInWithApple,
  signInWithGoogle,
  SocialAuthError,
  type SocialAuthProvider,
} from './social-auth';

const google_logo_svg = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.26-.96 2.33-2.04 3.04l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.18-2.02H12z"/><path fill="#4285F4" d="M12 22c2.76 0 5.08-.91 6.77-2.47l-3.3-2.56c-.92.62-2.1.99-3.47.99-2.67 0-4.93-1.8-5.74-4.22H2.85v2.64C4.53 19.72 7.99 22 12 22z"/><path fill="#FBBC05" d="M6.26 13.74A5.99 5.99 0 0 1 5.95 12c0-.6.11-1.19.31-1.74V7.62H2.85A9.99 9.99 0 0 0 2 12c0 1.61.39 3.13 1.07 4.38l3.19-2.64z"/><path fill="#34A853" d="M12 6.04c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.08 2.99 14.76 2 12 2 7.99 2 4.53 4.28 2.85 7.62l3.41 2.64c.81-2.42 3.07-4.22 5.74-4.22z"/></svg>',
)}`;

export interface SocialAuthButtonsProps {
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onSignedIn?: () => void;
  onError?: (message: string) => void;
}

function getSocialErrorMessage(error: unknown, provider: SocialAuthProvider): string {
  if (error instanceof TokenStorageError) {
    return 'Unable to save your session on this device. Please retry.';
  }
  if (error instanceof SocialAuthError) {
    return error.message;
  }
  const label = provider === 'apple' ? 'Apple' : 'Google';
  return `Unable to continue with ${label}. Please try again.`;
}

export function SocialAuthButtons({
  disabled = false,
  onBusyChange,
  onSignedIn,
  onError,
}: SocialAuthButtonsProps) {
  const theme = useTheme();
  const tokens = useThemeTokens();
  const in_progress = useRef(false);
  const [active_provider, setActiveProvider] = useState<SocialAuthProvider | null>(null);
  const is_disabled = disabled || active_provider !== null;

  async function handleProviderPress(provider: SocialAuthProvider) {
    if (in_progress.current || disabled) return;

    in_progress.current = true;
    setActiveProvider(provider);
    onBusyChange?.(true);
    onError?.('');

    let signed_in = false;
    try {
      const session = provider === 'apple' ? await signInWithApple() : await signInWithGoogle();
      if (!session) return;

      await storeSignInSession(session);
      signed_in = true;
    } catch (error: unknown) {
      if (__DEV__) {
        console.error(`[SocialAuth:${provider}]`, error);
      }
      onError?.(getSocialErrorMessage(error, provider));
    } finally {
      in_progress.current = false;
      setActiveProvider(null);
      onBusyChange?.(false);
    }

    if (signed_in) {
      onSignedIn?.();
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.divider_row}>
        <View style={[styles.divider_line, { backgroundColor: theme.text_secondary }]} />
        <Text style={[styles.divider_text, { color: theme.text_secondary }]}>or</Text>
        <View style={[styles.divider_line, { backgroundColor: theme.text_secondary }]} />
      </View>

      {Platform.OS === 'ios' && (
        <View style={[styles.apple_wrapper, is_disabled && styles.disabled_opacity]}>
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={tokens.is_dark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={12}
            style={styles.apple_button}
            onPress={() => {
              void handleProviderPress('apple');
            }}
          />
          {active_provider === 'apple' && (
            <View style={styles.apple_loading_overlay} pointerEvents="none">
              <ActivityIndicator color="#fff" />
            </View>
          )}
        </View>
      )}

      {Platform.OS !== 'web' && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: is_disabled, busy: active_provider === 'google' }}
          disabled={is_disabled}
          onPress={() => {
            void handleProviderPress('google');
          }}
          style={({ pressed }) => [
            styles.google_button,
            {
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
              opacity: is_disabled || pressed ? 0.6 : 1,
            },
          ]}>
          {active_provider === 'google' ? (
            <ActivityIndicator color={tokens.colors.text_primary} />
          ) : (
            <>
              <Image
                source={{ uri: google_logo_svg }}
                style={styles.google_icon}
                contentFit="contain"
                accessible={false}
              />
              <Text style={[styles.google_button_text, { color: tokens.colors.text_primary }]}>Continue with Google</Text>
            </>
          )}
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  divider_row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 2 },
  divider_line: { flex: 1, height: StyleSheet.hairlineWidth, opacity: 0.4 },
  divider_text: { fontSize: 13, fontWeight: '600' },
  apple_wrapper: { position: 'relative' },
  apple_button: { width: '100%', height: 48 },
  apple_loading_overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 12,
  },
  google_button: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  google_icon: {
    width: 20,
    height: 20,
  },
  google_button_text: {
    fontSize: 15,
    fontWeight: '600',
  },
  disabled_opacity: { opacity: 0.6 },
});
