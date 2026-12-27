import { MotionPressable } from '@/features/MotionPressable';
import { useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';
import { MemoryThumbnail } from './MemoryThumbnail';
import type { MapMemoryPoint } from './map.types';

interface MemoryBatchModalProps {
  items: MapMemoryPoint[] | null;
  onClose: () => void;
  onSelectMemory: (memory_id: string) => void;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function MemoryBatchModal({
  items,
  onClose,
  onSelectMemory,
}: MemoryBatchModalProps) {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { width: window_width } = useWindowDimensions();

  const card_width = Math.min(360, window_width - 36);
  const gap = 10;
  const padding_h = 16;
  const tile_size = Math.floor((card_width - padding_h * 2 - gap) / 2);

  const rows = useMemo(() => {
    if (!items || items.length === 0) return [];
    const grouped: MapMemoryPoint[][] = [];
    for (let i = 0; i < items.length; i += 2) {
      grouped.push(items.slice(i, i + 2));
    }
    return grouped;
  }, [items]);

  return (
    <Modal
      visible={Boolean(items && items.length > 0)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close memory batch"
        style={styles.backdrop}
        onPress={onClose}
      >
        <Pressable
          onPress={() => undefined}
          style={[styles.sheet, { width: card_width }]}
        >
          <View style={styles.header}>
            <View style={styles.header_titles}>
              <Text style={styles.title}>
                {items ? `${items.length} ${items.length === 1 ? 'memory' : 'memories'}` : ''}
              </Text>
              <Text style={styles.subtitle}>Grouped in this area</Text>
            </View>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel="Close batch"
              onPress={onClose}
              style={styles.close_btn}
            >
              <Text style={styles.close_text}>×</Text>
            </MotionPressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.grid}
            showsVerticalScrollIndicator={false}
          >
            {rows.map((row, row_index) => (
              <View key={`row-${row_index}`} style={styles.grid_row}>
                {row.map((item) => {
                  const date_label = formatShortDate(item.captured_at);
                  return (
                    <View key={item.id} style={{ width: tile_size }}>
                      <MotionPressable
                        accessibilityRole="button"
                        accessibilityLabel={item.note?.trim() || 'Open trip memory'}
                        onPress={() => {
                          onClose();
                          onSelectMemory(item.id);
                        }}
                        style={styles.tile}
                      >
                        <MemoryThumbnail
                          uri={item.uri}
                          is_video={item.is_video}
                          cache_key={item.cache_key}
                          size={tile_size}
                          border_radius={14}
                        />
                        {(Boolean(item.note?.trim()) || Boolean(date_label)) && (
                          <View style={styles.tile_meta}>
                            {!!item.note?.trim() && (
                              <Text numberOfLines={1} style={styles.tile_note}>
                                {item.note.trim()}
                              </Text>
                            )}
                            {!!date_label && (
                              <Text style={styles.tile_date}>{date_label}</Text>
                            )}
                          </View>
                        )}
                      </MotionPressable>
                    </View>
                  );
                })}
              </View>
            ))}
          </ScrollView>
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
      backgroundColor: c.scrim,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 18,
    },
    sheet: {
      maxHeight: '76%',
      borderRadius: tokens.radius.sheet,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      paddingTop: 14,
      paddingBottom: 16,
      gap: 12,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
    },
    header_titles: {
      gap: 1,
    },
    title: {
      fontFamily: 'Nunito',
      fontSize: 18,
      fontWeight: '800',
      color: c.text_primary,
    },
    subtitle: {
      fontSize: 12,
      fontWeight: '600',
      color: c.text_muted,
    },
    close_btn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    close_text: {
      fontFamily: 'Nunito',
      fontSize: 20,
      fontWeight: '800',
      color: c.text_primary,
      lineHeight: 22,
    },
    scroll: {
      flexGrow: 0,
    },
    grid: {
      gap: 10,
      paddingHorizontal: 16,
    },
    grid_row: {
      flexDirection: 'row',
      gap: 10,
    },
    tile: {
      width: '100%',
      gap: 5,
    },
    tile_meta: {
      paddingHorizontal: 2,
      gap: 1,
    },
    tile_note: {
      fontFamily: 'Nunito',
      fontSize: 12,
      fontWeight: '700',
      color: c.text_primary,
    },
    tile_date: {
      fontSize: 11,
      fontWeight: '600',
      color: c.text_muted,
    },
  });
}
