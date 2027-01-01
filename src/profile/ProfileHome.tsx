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
import { useThemeTokens } from '@/hooks/use-theme';
import { useThemePreference, type ThemePreference } from '@/theme/ThemePreferenceProvider';
import { TutorialProvider, useTutorial } from '@/onboarding/TutorialContext';
import { InteractiveTourOverlay } from '@/onboarding/InteractiveTourOverlay';
import { ProfileScreen } from './ProfileScreen';
import { ProfileProvider, useProfile } from './ProfileProvider';

export function ProfileHome({ children }: PropsWithChildren) {
  return (
    <ProfileProvider>
      <Home>{children}</Home>
    </ProfileProvider>
  );
}

function Home({ children }: PropsWithChildren) {
  const { loading, error, auth_error, clearCache } = useProfile();
  const session = useAuthSession();
  const tokens = useThemeTokens();
  const { preference, setPreference } = useThemePreference();
  const appearance_options: { value: ThemePreference; label: string }[] = [
    { value: 'system', label: 'Auto' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];
  const [onboarding_done, setOnboardingDone] = useState(false);
  const [account, setAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const insets = useSafeAreaInsets();
  const blocked = busy || session.session_activity === 'refreshing';
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !blocked,
        onMoveShouldSetPanResponder: (_, gesture) => !blocked && gesture.dy > 8 && Math.abs(gesture.dx) < 30,
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > 45 && !blocked) setAccount(false);
        },
      }),
    [blocked, setAccount],
  );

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
    lock.current = true;
    setBusy(true);
    setMessage('');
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
      setMessage(
        local_only
          ? 'Could not clear the saved session. Please retry.'
          : 'Could not confirm logout. Retry or sign out on this phone.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (!onboarding_done) {
    return (
      <View style={{ flex: 1, backgroundColor: tokens.colors.background }}>
        <ProfileScreen
          onboarding
          onBusyChange={setBusy}
          onComplete={() => setOnboardingDone(true)}
          onSignOut={() => {
            void logout(true);
          }}
        />
        {!loading && !!error && !auth_error && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void logout(true);
            }}
            style={{ position: 'absolute', bottom: insets.bottom + 24, alignSelf: 'center', padding: 16 }}>
            <Text style={{ color: tokens.colors.accent, fontWeight: '600' }}>Sign in again</Text>
          </Pressable>
        )}
      </View>
    );
  }

  return (
    <TutorialProvider enabled={onboarding_done}>
      <View style={{ flex: 1 }}>
        <account_context.Provider value={() => setAccount(true)}>{children}</account_context.Provider>
        <InteractiveTourOverlay />
        <Modal
          visible={account}
          transparent
          animationType="slide"
          onRequestClose={() => {
            if (!blocked) setAccount(false);
          }}>
          <View style={styles.modal}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close profile"
              disabled={blocked}
              onPress={() => setAccount(false)}
              style={[styles.scrim, { backgroundColor: tokens.colors.scrim }]}
            />
            <View
              accessibilityViewIsModal
              style={[
                styles.sheet,
                {
                  maxHeight: '86%',
                  paddingBottom: insets.bottom,
                  backgroundColor: tokens.colors.surface,
                },
              ]}>
              <View {...pan.panHandlers} style={styles.handle_area}>
                <View style={[styles.handle, { backgroundColor: tokens.colors.border }]} />
              </View>
              <View style={styles.heading}>
                <Text style={[styles.title, { color: tokens.colors.text_primary }]}>Profile</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close profile"
                  disabled={blocked}
                  onPress={() => setAccount(false)}
                  style={[styles.close, { backgroundColor: tokens.colors.surface_subtle }]}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: tokens.colors.text_primary }}>✕</Text>
                </Pressable>
              </View>
              <ProfileScreen disabled={blocked} onBusyChange={setBusy}>
                <View
                  style={[
                    styles.appearance_card,
                    {
                      backgroundColor: tokens.colors.background,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.card,
                    },
                  ]}>
                  <Text style={[styles.appearance_label, { color: tokens.colors.text_primary }]}>
                    Appearance
                  </Text>
                  <View style={styles.appearance_row}>
                    {appearance_options.map((option) => {
                      const active = preference === option.value;
                      return (
                        <Pressable
                          key={option.value}
                          accessibilityRole="button"
                          accessibilityLabel={`Use ${option.label.toLowerCase()} appearance`}
                          accessibilityState={{ selected: active }}
                          onPress={() => setPreference(option.value)}
                          style={[
                            styles.appearance_pill,
                            {
                              backgroundColor: active ? tokens.colors.accent : tokens.colors.surface,
                              borderColor: active ? tokens.colors.accent : tokens.colors.border,
                            },
                          ]}>
                          <Text
                            style={[
                              styles.appearance_pill_text,
                              { color: active ? tokens.colors.accent_ink : tokens.colors.text_primary },
                            ]}>
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open GPS settings"
                  disabled={blocked}
                  onPress={() => {
                    setAccount(false);
                    router.push('/(main)/gps-settings');
                  }}
                  style={[
                    styles.button,
                    {
                      backgroundColor: tokens.colors.surface_subtle,
                      borderWidth: 1.5,
                      borderColor: tokens.colors.border,
                    },
                    blocked && { opacity: 0.5 },
                  ]}>
                  <Text style={[styles.button_text, { color: tokens.colors.text_primary }]}>
                    GPS settings
                  </Text>
                </Pressable>
                <ReplayTutorialButton blocked={blocked} onOpen={() => setAccount(false)} />
                {!!message && (
                  <Text accessibilityRole="alert" style={[styles.copy, { color: tokens.colors.destructive }]}>
                    {message}
                  </Text>
                )}
                {!!session.session_message && (
                  <Text style={[styles.copy, { color: tokens.colors.text_muted }]}>{session.session_message}</Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  disabled={blocked}
                  onPress={() => {
                    void logout();
                  }}
                  style={[
                    styles.button,
                    { backgroundColor: tokens.colors.destructive_soft },
                    blocked && { opacity: 0.5 },
                  ]}>
                  <Text style={[styles.button_text, { color: tokens.colors.destructive }]}>
                    {busy ? 'Signing out…' : 'Log out'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={blocked}
                  onPress={() => {
                    void logout(true);
                  }}
                  style={[
                    styles.button,
                    { backgroundColor: tokens.colors.surface_subtle },
                    blocked && { opacity: 0.5 },
                  ]}>
                  <Text style={[styles.button_text, { color: tokens.colors.text_primary }]}>
                    Sign out on this phone
                  </Text>
                </Pressable>
              </ProfileScreen>
            </View>
          </View>
        </Modal>
      </View>
    </TutorialProvider>
  );
}

function ReplayTutorialButton({ blocked, onOpen }: { blocked: boolean; onOpen: () => void }) {
  const tokens = useThemeTokens();
  const { startTutorial, startFirstTripTutorial, startMapToolsTutorial } = useTutorial();
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        disabled={blocked}
        onPress={() => {
          onOpen();
          startTutorial();
        }}
        style={[
          styles.button,
          {
            backgroundColor: tokens.colors.surface_subtle,
            borderWidth: 1.5,
            borderColor: tokens.colors.border,
          },
          blocked && { opacity: 0.5 },
        ]}>
        <Text style={[styles.button_text, { color: tokens.colors.text_primary }]}>
          Replay intro tutorial
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={blocked}
        onPress={() => {
          onOpen();
          void startFirstTripTutorial();
        }}
        style={[
          styles.button,
          {
            backgroundColor: tokens.colors.surface_subtle,
            borderWidth: 1.5,
            borderColor: tokens.colors.border,
          },
          blocked && { opacity: 0.5 },
        ]}>
        <Text style={[styles.button_text, { color: tokens.colors.text_primary }]}>
          Replay trip guide
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={blocked}
        onPress={() => {
          onOpen();
          void startMapToolsTutorial();
        }}
        style={[
          styles.button,
          {
            backgroundColor: tokens.colors.surface_subtle,
            borderWidth: 1.5,
            borderColor: tokens.colors.border,
          },
          blocked && { opacity: 0.5 },
        ]}>
        <Text style={[styles.button_text, { color: tokens.colors.text_primary }]}>
          Replay map tools guide
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  modal: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '64%' },
  handle_area: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 42, height: 5, borderRadius: 3 },
  heading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  title: { fontFamily: 'Nunito', fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  close: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', padding: 12 },
  button_text: { fontWeight: '700', fontSize: 15 },
  copy: { fontSize: 14, lineHeight: 20 },
  appearance_card: { borderWidth: 1.5, padding: 14, gap: 10 },
  appearance_label: { fontFamily: 'Nunito', fontSize: 15, fontWeight: '800' },
  appearance_row: { flexDirection: 'row', gap: 8 },
  appearance_pill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appearance_pill_text: { fontFamily: 'Nunito', fontSize: 13, fontWeight: '800' },
});
