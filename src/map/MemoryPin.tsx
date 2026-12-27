import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MemoryThumbnail } from './MemoryThumbnail';
import { formatBatchCount } from './memory-clustering';
import type { MapMemoryPoint } from './map.types';

interface MemoryPinProps {
  items: MapMemoryPoint[];
  primary: MapMemoryPoint;
  size?: number;
  is_active?: boolean;
  onPress: () => void;
}

export function MemoryPin({
  items,
  primary,
  size = 48,
  is_active = false,
  onPress,
}: MemoryPinProps) {
  const count = items.length;
  const is_batch = count > 1;
  const second_item = is_batch
    ? items.find((item) => item.id !== primary.id && Boolean(item.uri?.trim())) ??
      items.find((item) => item.id !== primary.id) ??
      null
    : null;
  const has_third = count >= 3;

  const matte_pad = size >= 64 ? 4 : 3;
  const chin_pad = size >= 64 ? 7 : 5;
  const inner_radius = Math.round(size * 0.22);
  const outer_radius = inner_radius + matte_pad;
  const frame_w = size + matte_pad * 2;
  const frame_h = size + matte_pad + chin_pad;

  const accessibility_label = is_batch
    ? `${count} memories in this area. Tap to view all.`
    : primary.note?.trim() || 'Open trip memory';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibility_label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.root,
        pressed && styles.root_pressed,
      ]}
    >
      <View
        style={[
          styles.stack_area,
          {
            width: frame_w + (is_batch ? 16 : 6),
            height: frame_h + (is_batch ? 8 : 2),
          },
        ]}
      >
        {has_third && (
          <View
            pointerEvents="none"
            style={[
              styles.back_card_third,
              {
                width: frame_w - 2,
                height: frame_h - 2,
                borderRadius: outer_radius,
              },
            ]}
          />
        )}

        {is_batch && second_item && (
          <View
            pointerEvents="none"
            style={[
              styles.back_card_second,
              {
                width: frame_w - 2,
                height: frame_h - 2,
                borderRadius: outer_radius,
                padding: matte_pad - 1,
              },
            ]}
          >
            <MemoryThumbnail
              uri={second_item.uri}
              is_video={second_item.is_video}
              cache_key={second_item.cache_key}
              size={size - 2}
              border_radius={Math.max(6, inner_radius - 2)}
            />
          </View>
        )}

        <View
          style={[
            styles.front_card,
            is_active && styles.front_card_active,
            {
              width: frame_w,
              height: frame_h,
              borderRadius: outer_radius,
              paddingTop: matte_pad,
              paddingHorizontal: matte_pad,
              paddingBottom: chin_pad,
            },
          ]}
        >
          <MemoryThumbnail
            uri={primary.uri}
            is_video={primary.is_video}
            cache_key={primary.cache_key}
            size={size}
            border_radius={inner_radius}
          />
        </View>

        {is_batch && (
          <View style={styles.count_badge}>
            <Text style={styles.count_badge_text}>
              {formatBatchCount(count)}
            </Text>
          </View>
        )}
      </View>

      <View pointerEvents="none" style={styles.pointer_wrap}>
        <View style={[styles.pointer_diamond, is_active && styles.pointer_diamond_active]} />
        <View style={styles.anchor_dot} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
  },
  root_pressed: {
    transform: [{ scale: 0.94 }],
  },
  stack_area: {
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  back_card_third: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: '#F3EAE0',
    borderWidth: 1,
    borderColor: 'rgba(43, 36, 31, 0.08)',
    transform: [{ rotate: '8deg' }],
    shadowColor: '#2B241F',
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  back_card_second: {
    position: 'absolute',
    bottom: 2,
    left: 2,
    backgroundColor: '#FFFDF9',
    borderWidth: 1,
    borderColor: 'rgba(43, 36, 31, 0.08)',
    alignItems: 'center',
    justifyContent: 'flex-start',
    overflow: 'hidden',
    transform: [{ rotate: '-9deg' }],
    shadowColor: '#2B241F',
    shadowOpacity: 0.18,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  front_card: {
    backgroundColor: '#FFFDF9',
    borderWidth: 1,
    borderColor: 'rgba(43, 36, 31, 0.09)',
    alignItems: 'center',
    justifyContent: 'flex-start',
    shadowColor: '#2B241F',
    shadowOpacity: 0.26,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 7,
  },
  front_card_active: {
    borderWidth: 2,
    borderColor: '#D46D44',
  },
  count_badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: '#D46D44',
    borderWidth: 2,
    borderColor: '#FFFDF9',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2B241F',
    shadowOpacity: 0.26,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 9,
  },
  count_badge_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '900',
    color: '#FFFDF9',
    includeFontPadding: false,
  },
  pointer_wrap: {
    alignItems: 'center',
    marginTop: -6,
  },
  pointer_diamond: {
    width: 11,
    height: 11,
    borderRadius: 2.5,
    backgroundColor: '#FFFDF9',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(43, 36, 31, 0.1)',
    transform: [{ rotate: '45deg' }],
    elevation: 6,
  },
  pointer_diamond_active: {
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#D46D44',
  },
  anchor_dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#D46D44',
    borderWidth: 1.5,
    borderColor: '#FFFDF9',
    marginTop: 1,
    elevation: 6,
  },
});
