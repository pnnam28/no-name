import { useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme, useThemeTokens } from '@/hooks/use-theme';
import { auth_api } from '../../backend/api/auth';
import { ApiError } from '../../backend/api/client';
import { storeSignInSession } from '../../backend/auth.store';
import type { SignInResponse } from '../../backend/auth.types';
import { TokenStorageError } from '../../backend/utils/token-storage';
import { SocialAuthButtons } from '../SocialAuthButtons';

type SignInStatus = 'idle' | 'validationError' | 'loading' | 'invalidCredentials'
  | 'unverifiedEmail' | 'serverError' | 'success';
type FieldErrors = { email?: string; password?: string };

export interface SignInProps {
  /** The parent handles navigation and context updates after the session is stored. */
  initial_email?: string;
  onSignedIn?: () => void;
  onBusyChange?: (busy: boolean) => void;
}

function errorMessage(error: unknown): { status: SignInStatus; message: string } {

  if(error instanceof TokenStorageError){
    return{
      status: 'serverError',
      message:
        'Unable to save your session on this device.Please retry',
    };
  }

  if (error instanceof ApiError) {
    // Confirm this code with the backend; not every 403 means unverified email.
    if (error.code === 'EMAIL_NOT_VERIFIED') {
      return { status: 'unverifiedEmail', message: 'Your email is not verified. Please check your verification email.' };
    }
    if (error.status === 401) {
      return { status: 'invalidCredentials', message: 'Incorrect email or password.' };
    }
    if (error.status === 429) {
      return { status: 'serverError', message: 'Too many attempts. Please try again later.' };
    }
    if (error.status === 400 || error.status === 422) {
      return { status: 'serverError', message: 'Invalid sign-in details. Please check your information.' };
    }
    if (error.status === 403) {
      return { status: 'serverError', message: 'This account is currently not allowed to sign in.' };
    }
    return { status: 'serverError', message: 'Unable to sign in right now. Please try again later.' };
  }
  return { status: 'serverError', message: 'Unable to connect. Please check your connection and try again.' };
}

/** Validate the actual response at runtime rather than relying only on TypeScript. */
function isSignInResponse(value: unknown): value is SignInResponse {
  if (typeof value !== 'object' || value === null || !('access_token' in value)||
  typeof value.access_token !== 'string' || !value.access_token.trim())
  {
    return false;
  }

  if ('refresh_token' in value && value.refresh_token !== undefined
    && (typeof value.refresh_token !== 'string' || !value.refresh_token.trim()))
  {
    return false;
  }

  if ('user' in value && value.user !== undefined)
  {
    const user = value.user;
    if (typeof user !== 'object' || user === null|| !('id' in user) ||
        typeof user.id !== 'string'|| !('email' in user) ||
        typeof user.email !== 'string'||
        ('username' in user && user.username !== undefined && typeof user.username !== 'string'))
      {
        return false;
      }

  }
  return true;
}

export function SignIn({ initial_email = '', onSignedIn, onBusyChange }: SignInProps = {}) {
  const theme = useTheme();
  const tokens = useThemeTokens();
  const email_input = useRef<ComponentRef<typeof TextInput>>(null);
  const password_input = useRef<ComponentRef<typeof TextInput>>(null);
  const submission_in_progress = useRef(false);
  const [email, setEmail] = useState(initial_email);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<SignInStatus>('idle');
  const [message, setMessage] = useState('');

  async function handleSubmit() {
    // The ref also blocks submissions before React updates the loading state.
    if (submission_in_progress.current || status === 'success') return;

    const identifier = email.trim();
    const next_errors: FieldErrors = {};
    if (!identifier) next_errors.email = 'Please enter your email.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) next_errors.email = 'Please enter a valid email address.';
    // Do not trim passwords or apply new password rules to existing accounts.
    if (!password) next_errors.password = 'Please enter your password.';
    setErrors(next_errors);
    setMessage('');
    if (next_errors.email || next_errors.password) {
      setStatus('validationError');
      (next_errors.email ? email_input : password_input).current?.focus();
      return;
    }

    submission_in_progress.current = true;
    setStatus('loading');
    onBusyChange?.(true);
    try {
      // POST /auth/sign-in: send only identifier and password
      const response = await auth_api.signIn({ identifier, password });
      console.log(response)
      if (!isSignInResponse(response)) throw new ApiError(200, 'INVALID_RESPONSE');
      if (__DEV__) {
        const { logSignInResponse } = require('../../debug/live-auth-diagnostics');
        logSignInResponse(response);
      }
      await storeSignInSession(response);
      if (__DEV__) {
        const { logSavedSession } = require('../../debug/live-auth-diagnostics');
        await logSavedSession(response);
      }
      setPassword('');
      setStatus('success');
      setMessage('Signed in successfully.');
    } catch (error: unknown) {
      const result = errorMessage(error);
      setStatus(result.status);
      setMessage(result.message);
      console.error(error)

      return;
    } finally {
      submission_in_progress.current = false;
      onBusyChange?.(false);
    }
    // Parent navigation failures are not treated as backend sign-in failures.
    onSignedIn?.();
  }

  const disabled = status === 'loading' || status === 'success';
  const resetFeedback = () => { setErrors({}); setMessage(''); setStatus('idle'); };
  const input_style = [styles.input, { color: tokens.colors.text_primary, backgroundColor: tokens.colors.surface_subtle, borderColor: tokens.colors.border }];
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={[styles.form, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border, borderRadius: tokens.radius.card }]} accessibilityState={{ busy: status === 'loading' }}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Sign in</Text>
          <View style={styles.field}>
            <Text style={[styles.label, { color: tokens.colors.text_primary }]}>Email</Text>
            <TextInput ref={email_input} accessibilityLabel="Email" accessibilityHint={errors.email}
              style={input_style} value={email} editable={!disabled}
              keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
              autoComplete="username" returnKeyType="next" submitBehavior="submit"
              placeholderTextColor={tokens.colors.text_muted}
              onSubmitEditing={() => password_input.current?.focus()}
              onChangeText={(value) => { setEmail(value); resetFeedback(); }} />
            {errors.email && <Text accessibilityRole="alert" style={{ color: tokens.colors.destructive, fontSize: 13 }}>{errors.email}</Text>}
          </View>
          <View style={styles.field}>
            <Text style={[styles.label, { color: tokens.colors.text_primary }]}>Password</Text>
            <TextInput ref={password_input} accessibilityLabel="Password" accessibilityHint={errors.password}
              style={input_style} value={password} editable={!disabled} secureTextEntry
              autoCapitalize="none" autoCorrect={false} autoComplete="current-password"
              placeholderTextColor={tokens.colors.text_muted}
              returnKeyType="go" onSubmitEditing={() => { void handleSubmit(); }}
              onChangeText={(value) => { setPassword(value); resetFeedback(); }} />
            {errors.password && <Text accessibilityRole="alert" style={{ color: tokens.colors.destructive, fontSize: 13 }}>{errors.password}</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy: status === 'loading' }}
            disabled={disabled} onPress={() => { void handleSubmit(); }}
            style={({ pressed }) => [styles.button, { backgroundColor: tokens.colors.accent, borderRadius: tokens.radius.button, opacity: disabled || pressed ? 0.65 : 1 }]}>
            {status === 'loading' && <ActivityIndicator color={tokens.colors.accent_ink} />}
            <Text style={[styles.button_text, { color: tokens.colors.accent_ink }]}>
              {status === 'loading' ? 'Signing in…' : status === 'success' ? 'Signed in' : 'Sign in'}
            </Text>
          </Pressable>
          <SocialAuthButtons
            disabled={disabled}
            onBusyChange={onBusyChange}
            onSignedIn={() => {
              setStatus('success');
              setMessage('Signed in successfully.');
              onSignedIn?.();
            }}
            onError={(error_text) => {
              if (!error_text) {
                setMessage('');
                setStatus('idle');
                return;
              }
              setStatus('serverError');
              setMessage(error_text);
            }}
          />
          <Text accessibilityLiveRegion="polite"
            accessibilityRole={status === 'success' || status === 'loading' || status === 'idle' ? undefined : 'alert'}
            style={{ color: theme.text }}>
            {status === 'loading' ? 'Checking your sign-in details…' : message}
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  form: { width: '100%', maxWidth: 360, alignSelf: 'center', gap: 16, padding: 22, borderWidth: 1 },
  title: { fontFamily: 'Nunito', fontSize: 26, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center' },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 15 },
  button: { minHeight: 50, padding: 14, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  button_text: { fontSize: 15, fontWeight: '700' },
});
