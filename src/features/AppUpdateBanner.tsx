import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';

const check_cooldown_ms = 5 * 60_000;

export function AppUpdateBanner() {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const insets = useSafeAreaInsets();
  const updates_enabled = !__DEV__ && Platform.OS !== 'web' && Updates.isEnabled;

  const { isUpdateAvailable, isUpdatePending, isDownloading } = Updates.useUpdates();
  const [dismissed, setDismissed] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const last_check_ref = useRef(0);
  const fetching_ref = useRef(false);

  const checkForUpdate = useCallback(async () => {
    if (!updates_enabled) return;
    const now = Date.now();
    if (now - last_check_ref.current < check_cooldown_ms) return;
    last_check_ref.current = now;
    try {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable && !fetching_ref.current) {
        fetching_ref.current = true;
        try {
          await Updates.fetchUpdateAsync();
        } finally {
          fetching_ref.current = false;
        }
      }
    } catch {
      // Offline or transient update check errors are safe to ignore.
    }
  }, [updates_enabled]);

  useEffect(() => {
    if (!updates_enabled) return;
    void checkForUpdate();
    const sub = AppState.addEventListener('change', (next_state) => {
      if (next_state === 'active') {
        void checkForUpdate();
      }
    });
    return () => sub.remove();
  }, [checkForUpdate, updates_enabled]);

  useEffect(() => {
    if (!updates_enabled || !isUpdateAvailable || isUpdatePending || isDownloading || fetching_ref.current) {
      return;
    }
    fetching_ref.current = true;
    void Updates.fetchUpdateAsync()
      .catch(() => undefined)
      .finally(() => {
        fetching_ref.current = false;
      });
  }, [isDownloading, isUpdateAvailable, isUpdatePending, updates_enabled]);

  const handleRestart = useCallback(async () => {
    if (restarting) return;
    setRestarting(true);
    try {
      await Updates.reloadAsync();
    } catch {
      setRestarting(false);
    }
  }, [restarting]);

  if (!updates_enabled || !isUpdatePending || dismissed) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { top: Math.max(insets.top, 12) + 8 }]}
    >
      <View style={[styles.banner, tokens.elevation.floating]}>
        <View style={styles.dot} />
        <Text numberOfLines={1} style={styles.label}>
          {restarting ? 'Updating…' : 'New update ready'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Restart app to apply update"
          disabled={restarting}
          onPress={() => {
            void handleRestart();
          }}
          style={({ pressed }) => [styles.restart_btn, { opacity: pressed || restarting ? 0.72 : 1 }]}
        >
          <Text style={styles.restart_text}>Restart</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss update notice"
          disabled={restarting}
          onPress={() => setDismissed(true)}
          style={styles.close_btn}
        >
          <Text style={styles.close_text}>×</Text>
        </Pressable>
      </View>
    </View>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  return StyleSheet.create({
    overlay: {
      position: 'absolute',
      left: 16,
      right: 16,
      alignItems: 'center',
      zIndex: 999,
      elevation: 20,
    },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingLeft: 14,
      paddingRight: 8,
      paddingVertical: 8,
      borderRadius: tokens.radius.full,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.accent,
      maxWidth: 360,
      width: '100%',
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: c.accent,
    },
    label: {
      flex: 1,
      fontFamily: 'Nunito',
      fontSize: 13.5,
      fontWeight: '800',
      color: c.text_primary,
    },
    restart_btn: {
      paddingHorizontal: 14,
      paddingVertical: 6,
      borderRadius: tokens.radius.full,
      backgroundColor: c.accent,
    },
    restart_text: {
      fontFamily: 'Nunito',
      fontSize: 12.5,
      fontWeight: '800',
      color: c.accent_ink,
    },
    close_btn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    close_text: {
      fontSize: 18,
      fontWeight: '700',
      color: c.text_muted,
      lineHeight: 20,
    },
  });
}
