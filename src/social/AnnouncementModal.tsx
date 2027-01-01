import { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, ClaySpot } from '@/features/ui';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';
import type { AppAnnouncement } from './announcements';

interface AnnouncementModalProps {
  announcement: AppAnnouncement | null;
  onDismiss: () => void;
  onOpenUpdates: () => void;
}

export function AnnouncementModal({
  announcement,
  onDismiss,
  onOpenUpdates,
}: AnnouncementModalProps) {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);

  return (
    <Modal
      visible={Boolean(announcement)}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close update announcement"
        onPress={onDismiss}
        style={styles.backdrop}
      >
        <Pressable onPress={() => undefined} style={[styles.card, tokens.elevation.floating]}>
          <View style={styles.header}>
            <ClaySpot kind="journal" size={44} />
            <View style={styles.header_text}>
              <Text style={styles.eyebrow}>New update</Text>
              <Text style={styles.title}>{announcement?.title ?? ''}</Text>
            </View>
          </View>

          <Text style={styles.body}>{announcement?.body ?? ''}</Text>

          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              <Button title="View update" secondary onPress={onOpenUpdates} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Got it" onPress={onDismiss} />
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 16, 14, 0.56)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 20,
    },
    card: {
      width: '100%',
      maxWidth: 360,
      borderRadius: 26,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      padding: 20,
      gap: 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    header_text: {
      flex: 1,
      gap: 2,
    },
    eyebrow: {
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      color: c.accent,
    },
    title: {
      fontFamily: 'Nunito',
      fontSize: 18,
      fontWeight: '800',
      color: c.text_primary,
    },
    body: {
      fontSize: 14,
      lineHeight: 22,
      color: c.text_primary,
      backgroundColor: c.surface_subtle,
      borderRadius: 16,
      padding: 14,
      overflow: 'hidden',
    },
    actions: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 2,
    },
  });
}
