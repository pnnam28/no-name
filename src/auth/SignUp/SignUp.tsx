import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme, useThemeTokens } from '@/hooks/use-theme';
import { auth_api } from '../../backend/api/auth';
import { ApiError } from '../../backend/api/client';
import { SocialAuthButtons } from '../SocialAuthButtons';

export function SignUp({
  onBusyChange,
  onSignedUp,
  onSignedIn,
}: {
  onBusyChange?: (busy: boolean) => void;
  onSignedUp?: (email: string) => void;
  onSignedIn?: () => void;
} = {}) {
  const theme = useTheme();
  const tokens = useThemeTokens();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  async function submit() {
    if (lock.current || complete) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setMessage('Enter a valid email address.'); return; }
    if (!password) { setMessage('Enter a password.'); return; }
    if (password !== confirm) { setMessage('Passwords do not match.'); return; }
    lock.current = true; setBusy(true); onBusyChange?.(true); setMessage('');
    let registration_succeeded = false;
    try {
      await auth_api.signUp({ email: email.trim(), password });
      setPassword(''); setConfirm(''); setComplete(true);
      registration_succeeded = true;
      setMessage('Account created. Check your email if verification is required, then use Sign in.');
    } catch (error) {
      setMessage(error instanceof ApiError
        ? error.status === 409 ? 'This email is already registered.'
          : error.status === 429 ? 'Too many attempts. Try again later.'
          : error.status === 400 || error.status === 422 ? 'Registration was rejected. Check your email and the server’s password requirements.'
          : 'Unable to create your account. Please try again.'
        : 'Unable to connect. Check your connection and try again.');
    } finally { lock.current = false; setBusy(false); onBusyChange?.(false); }
    if (registration_succeeded) onSignedUp?.(email.trim());
  }
  const disabled = busy || complete;
  const input_style = [styles.input, { color: tokens.colors.text_primary, backgroundColor: tokens.colors.surface_subtle, borderColor: tokens.colors.border }];
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.form, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border, borderRadius: tokens.radius.card }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Create account</Text>
          <Text style={{ color: theme.text_secondary, fontSize: 14, textAlign: 'center' }}>Enter your email and choose a password to start your journal.</Text>
          <Text style={{ color: theme.text, fontSize: 14, fontWeight: '600' }}>Email</Text>
          <TextInput accessibilityLabel="Email" style={input_style} value={email} onChangeText={setEmail} editable={!disabled}
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
          <Text style={{ color: theme.text, fontSize: 14, fontWeight: '600' }}>Password</Text>
          <TextInput accessibilityLabel="Password" style={input_style} value={password} onChangeText={setPassword}
            editable={!disabled} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password" />
          <Text style={{ color: theme.text, fontSize: 14, fontWeight: '600' }}>Confirm password</Text>
          <TextInput accessibilityLabel="Confirm password" style={input_style} value={confirm} onChangeText={setConfirm}
            editable={!disabled} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password"
            returnKeyType="go" onSubmitEditing={() => { void submit(); }} />
          <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy }} disabled={disabled}
            onPress={() => { void submit(); }} style={[styles.button, { backgroundColor: tokens.colors.accent, borderRadius: tokens.radius.button, opacity: disabled ? 0.55 : 1 }]}>
            {busy && <ActivityIndicator color={tokens.colors.accent_ink} />}
            <Text style={{ color: tokens.colors.accent_ink, fontSize: 15, fontWeight: '700' }}>{busy ? 'Creating account…' : complete ? 'Account created' : 'Sign up'}</Text>
          </Pressable>
          <SocialAuthButtons
            disabled={disabled}
            onBusyChange={onBusyChange}
            onSignedIn={() => {
              setComplete(true);
              setMessage('Signed in successfully.');
              onSignedIn?.();
            }}
            onError={(error_text) => {
              setMessage(error_text);
            }}
          />
          <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>{message}</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  form: { width: '100%', maxWidth: 360, alignSelf: 'center', gap: 10, padding: 22, borderWidth: 1 },
  title: { fontFamily: 'Nunito', fontSize: 26, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 15 },
  button: { minHeight: 50, padding: 14, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 4 },
});
