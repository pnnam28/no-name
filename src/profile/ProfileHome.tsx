import { useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useAuthSession } from '@/backend/AuthProvider';
import { auth_api } from '@/backend/api/auth';
import { clearAuthSession } from '@/backend/auth.store';
import { signOutGoogle } from '@/auth/social-auth';
import type { PropsWithChildren } from 'react';
import { account_context } from '@/features/AccountContext';
import { ProfileScreen } from './ProfileScreen';
import { ProfileProvider, useProfile } from './ProfileProvider';

export function ProfileHome({children}: PropsWithChildren) {
  return <ProfileProvider><Home>{children}</Home></ProfileProvider>;
}
function Home({children}: PropsWithChildren) {
  const { loading, error, clearCache } = useProfile();
  const session = useAuthSession();
  const [onboarding_done, setOnboardingDone] = useState(false);
  const [account, setAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const insets = useSafeAreaInsets();
  const blocked = busy || session.session_activity === 'refreshing';
  const pan = useMemo(() => PanResponder.create({ onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 8 && Math.abs(gesture.dx) < 30,
    onPanResponderRelease: (_, gesture) => { if (gesture.dy > 45 && !blocked) setAccount(false); } }), [blocked]);
  async function logout(local_only = false) {
    if (lock.current || blocked) {
      if (__DEV__) {
        console.warn('[Logout] Ignored because logout is locked or blocked:', {
          locked: lock.current,
          busy,
          session_activity: session.session_activity,
        });
      }
      return;
    }
    lock.current = true; setBusy(true); setMessage('');
    try {
      if (!local_only) {
        try {
          await auth_api.signOut();
        } catch (error) {
          if (__DEV__) {
            console.warn('[Logout] Backend signOut failed, clearing local session:', error);
          }
        }
      }
      await signOutGoogle();
      // Revoke pending cache writes before removing credentials and unmounting this screen.
      clearCache();
      await clearAuthSession();
      setAccount(false);
      if (router.canDismiss()) {
        router.dismissAll();
      }
      router.replace('/');
    } catch (error) {
      if (__DEV__) {
        console.error('[Logout] Failed to clear session:', error);
      }
      setMessage(local_only ? 'Could not clear the saved session. Please retry.' : 'Could not confirm logout. Retry or sign out on this phone.');
    }
    finally { lock.current = false; setBusy(false); }
  }
  if (!onboarding_done) return <View style={{ flex: 1 }}>
    <ProfileScreen onboarding onBusyChange={setBusy} onComplete={() => setOnboardingDone(true)} />
    {!loading && !!error && <Pressable accessibilityRole="button" onPress={() => { void logout(true); }} style={{ position: 'absolute', bottom: insets.bottom + 24, alignSelf: 'center', padding: 16 }}><Text>Sign in again</Text></Pressable>}
  </View>;
  return <View style={{ flex: 1 }}>
    <account_context.Provider value={() => setAccount(true)}>{children}</account_context.Provider>
    <Modal visible={account} transparent animationType="slide" onRequestClose={() => { if (!blocked) setAccount(false); }}>
      <View style={styles.modal}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close profile" disabled={blocked} onPress={() => setAccount(false)} style={styles.scrim} />
        <View accessibilityViewIsModal style={[styles.sheet, { maxHeight: '84%', paddingBottom: insets.bottom }]}>
          <View {...pan.panHandlers} style={styles.handle_area}><View style={styles.handle} /></View>
          <View style={styles.heading}><Text style={styles.title}>Your little corner</Text><Pressable accessibilityRole="button" accessibilityLabel="Close profile" disabled={blocked} onPress={() => setAccount(false)} style={styles.close}><Text style={styles.button_text}>✕</Text></Pressable></View>
          <ProfileScreen disabled={blocked} onBusyChange={setBusy}>
            {!!message && <Text accessibilityRole="alert" style={styles.copy}>{message}</Text>}
            {!!session.session_message && <Text style={styles.copy}>{session.session_message}</Text>}
            <Pressable accessibilityRole="button" disabled={blocked} onPress={() => { void logout(); }} style={[styles.button, blocked && { opacity: 0.5 }]}><Text style={styles.button_text}>{busy ? 'Signing out…' : 'Log out'}</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={blocked} onPress={() => { void logout(true); }} style={[styles.button, { backgroundColor: '#eee7fb' }]}><Text style={styles.button_text}>Sign out on this phone</Text></Pressable>
          </ProfileScreen>
        </View>
      </View>
    </Modal>
  </View>;
}
const styles = StyleSheet.create({ modal: { flex: 1, justifyContent: 'flex-end' }, scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#25143c30' },
  sheet: { backgroundColor: '#fffdf9', borderTopLeftRadius: 32, borderTopRightRadius: 32, height: '60%', boxShadow: '0px -8px 32px rgba(40,20,60,0.12)' },
  handle_area: { height: 30, alignItems: 'center', justifyContent: 'center' }, handle: { width: 46, height: 6, borderRadius: 3, backgroundColor: '#c7bfd2' },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24 }, title: { fontFamily: 'Nunito', fontSize: 22, fontWeight: '900', color: '#211644' },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }, button: { minHeight: 50, borderRadius: 25, backgroundColor: '#ffe36b', alignItems: 'center', justifyContent: 'center', padding: 12 },
  button_text: { fontFamily: 'Nunito', fontWeight: '900', color: '#211644', fontSize: 15 }, copy: { color: '#75658d', lineHeight: 20 },
});
