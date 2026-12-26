import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SignIn, SignUp } from '@/auth';
import { configureApi } from '@/backend/api/client';
import { backend_url } from '@/backend/config';
import { WelcomeScreen } from '@/auth/WelcomeScreen';
import { useThemeTokens } from '@/hooks/use-theme';
configureApi(backend_url);
export default function FrontendScreen() {
  const tokens = useThemeTokens();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [welcome, setWelcome] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [signup_email, setSignupEmail] = useState('');
  if (welcome) return <WelcomeScreen onSignIn={() => { setMode('signin'); setWelcome(false); }} onSignUp={() => { setMode('signup'); setWelcome(false); }} />;
  return <SafeAreaView style={{ flex: 1, backgroundColor: tokens.colors.background }}>
    <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={{ fontFamily: 'Nunito', fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: tokens.colors.text_primary }}>no-name</Text>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setWelcome(true)} style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' }}><Text style={{ fontSize: 15, fontWeight: '600', color: tokens.colors.text_muted }}>Back</Text></Pressable>
    </View>
    {!!message && <Text accessibilityLiveRegion="polite" style={{ paddingHorizontal: 20, paddingVertical: 10, fontSize: 14, color: tokens.colors.text_primary }}>{message}</Text>}
    {mode === 'signin' ? <SignIn initial_email={signup_email} onSignedIn={() => setMessage('')} onBusyChange={setBusy} />
      : <SignUp onBusyChange={setBusy} onSignedUp={email => { setSignupEmail(email); setMode('signin'); setMessage('Account created. Verify your email if required, then sign in.'); }} />}
  </SafeAreaView>;
}
