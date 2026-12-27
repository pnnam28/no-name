import { MotionPressable as Pressable } from '@/features/MotionPressable';
import { useMemo, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';
import { instant_sticker_options } from './instant-stickers';
import {
  camera_lens_presets,
  getLensPreset,
  getPrimarySliderPercent,
} from './lens-presets';
import type {
  CameraLensId,
  InstantStickerId,
  InstantStickerOption,
  LensParams,
} from './lens-types';

interface LensDialProps {
  selected_id: CameraLensId;
  params: LensParams;
  instant_sticker?: InstantStickerId;
  custom_stickers?: readonly InstantStickerOption[];
  disabled?: boolean;
  onSelectLens: (lens_id: CameraLensId) => void;
  onChangePrimaryPercent: (percent: number) => void;
  onSelectSticker?: (sticker_id: InstantStickerId) => void;
  onPressAddSticker?: () => void;
  onDeleteCustomSticker?: (sticker_id: string) => void;
}

export function LensDial({
  selected_id,
  params,
  instant_sticker = 'none',
  custom_stickers = [],
  disabled = false,
  onSelectLens,
  onChangePrimaryPercent,
  onSelectSticker,
  onPressAddSticker,
  onDeleteCustomSticker,
}: LensDialProps) {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const preset = useMemo(() => getLensPreset(selected_id), [selected_id]);
  const percent = useMemo(() => getPrimarySliderPercent(preset, params), [preset, params]);

  const [track_width, setTrackWidth] = useState(1);

  const emitFromEvent = (event: GestureResponderEvent) => {
    const width = Math.max(1, track_width);
    const ratio = Math.max(0, Math.min(1, event.nativeEvent.locationX / width));
    const next_percent = Math.round(
      preset.primary.min + ratio * (preset.primary.max - preset.primary.min),
    );
    onChangePrimaryPercent(next_percent);
  };

  const span = Math.max(1, preset.primary.max - preset.primary.min);
  const fill_ratio = Math.max(0, Math.min(1, (percent - preset.primary.min) / span));
  const show_slider = selected_id !== 'clean';

  const handleTrackLayout = (event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) {
      setTrackWidth(w);
    }
  };

  return (
    <View style={styles.card}>
      {show_slider && (
        <View style={styles.slider_section}>
          <View style={styles.slider_header}>
            <Text style={styles.slider_label}>
              {preset.label} · {preset.primary.label}
            </Text>
            <Text style={styles.slider_value}>{percent}%</Text>
          </View>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`${preset.label} ${preset.primary.label}`}
            accessibilityValue={{
              min: preset.primary.min,
              max: preset.primary.max,
              now: percent,
              text: `${percent}%`,
            }}
            onLayout={handleTrackLayout}
            onStartShouldSetResponder={() => !disabled}
            onMoveShouldSetResponder={() => !disabled}
            onResponderTerminationRequest={() => false}
            onResponderGrant={emitFromEvent}
            onResponderMove={emitFromEvent}
            style={styles.slider_touch}
          >
            <View style={styles.slider_track}>
              <View style={[styles.slider_fill, { width: `${fill_ratio * 100}%` }]} />
            </View>
            <View
              pointerEvents="none"
              style={[
                styles.slider_thumb,
                {
                  left: Math.max(0, Math.min(track_width - 20, fill_ratio * track_width - 10)),
                },
              ]}
            />
          </View>
        </View>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dial_row}
      >
        {camera_lens_presets.map((item) => {
          const selected = item.id === selected_id;
          return (
            <Pressable
              key={item.id}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled }}
              accessibilityLabel={`${item.label} lens`}
              onPress={() => onSelectLens(item.id)}
              style={styles.dial_item}
            >
              <View
                style={[
                  styles.lens_ring,
                  {
                    borderColor: selected ? tokens.colors.accent : tokens.colors.border,
                    backgroundColor: '#1D1A18',
                  },
                  selected && styles.lens_ring_active,
                ]}
              >
                <View
                  style={[
                    styles.lens_rim,
                    { backgroundColor: item.ring_color },
                  ]}
                >
                  <View style={styles.lens_glass}>
                    <View style={styles.lens_glint} />
                  </View>
                </View>
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={tokens.font_scale_bounds.chrome}
                style={[styles.dial_label, selected && styles.dial_label_active]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {selected_id === 'instant' && onSelectSticker && (
        <View style={styles.sticker_section}>
          <View style={styles.sticker_header}>
            <Text style={styles.sticker_heading}>Sticker</Text>
            {custom_stickers.length > 0 && onDeleteCustomSticker && (
              <Text style={styles.sticker_hint}>Hold custom to delete</Text>
            )}
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sticker_row}
          >
            {instant_sticker_options.map((sticker) => {
              const selected = sticker.id === instant_sticker;
              return (
                <Pressable
                  key={sticker.id}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled }}
                  accessibilityLabel={`${sticker.label} sticker`}
                  onPress={() => onSelectSticker(sticker.id)}
                  style={[styles.sticker_pill, selected && styles.sticker_pill_active]}
                >
                  {sticker.source ? (
                    <Image
                      source={sticker.source}
                      contentFit="contain"
                      style={styles.sticker_thumb}
                    />
                  ) : (
                    <Text style={[styles.sticker_none_text, selected && styles.sticker_none_text_active]}>
                      ∅
                    </Text>
                  )}
                  <Text style={[styles.sticker_label, selected && styles.sticker_label_active]}>
                    {sticker.label}
                  </Text>
                </Pressable>
              );
            })}

            {custom_stickers.map((sticker) => {
              const selected = sticker.id === instant_sticker;
              return (
                <Pressable
                  key={sticker.id}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled }}
                  accessibilityLabel={`${sticker.label} custom sticker`}
                  onPress={() => onSelectSticker(sticker.id)}
                  onLongPress={
                    onDeleteCustomSticker
                      ? () => {
                          Alert.alert(
                            'Delete sticker?',
                            `Remove "${sticker.label}" from your sticker tray?`,
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Delete',
                                style: 'destructive',
                                onPress: () => onDeleteCustomSticker(sticker.id),
                              },
                            ],
                          );
                        }
                      : undefined
                  }
                  style={[styles.sticker_pill, selected && styles.sticker_pill_active]}
                >
                  {sticker.source && (
                    <Image
                      source={sticker.source}
                      contentFit="contain"
                      style={styles.sticker_thumb}
                    />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[styles.sticker_label, selected && styles.sticker_label_active]}
                  >
                    {sticker.label}
                  </Text>
                </Pressable>
              );
            })}

            {onPressAddSticker && (
              <Pressable
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel="Make custom sticker from photo"
                onPress={onPressAddSticker}
                style={styles.sticker_add_pill}
              >
                <Text style={styles.sticker_add_plus}>＋</Text>
                <Text style={styles.sticker_add_label}>Make</Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  return StyleSheet.create({
    card: {
      borderRadius: tokens.radius.card,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 8,
    },
    slider_section: {
      gap: 2,
    },
    slider_header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    slider_label: {
      fontFamily: 'Nunito',
      fontSize: 12,
      fontWeight: '800',
      color: c.text_primary,
    },
    slider_value: {
      fontSize: 12,
      fontWeight: '700',
      color: c.accent,
      fontVariant: ['tabular-nums'],
    },
    slider_touch: {
      height: 30,
      justifyContent: 'center',
    },
    slider_track: {
      height: 6,
      borderRadius: 999,
      backgroundColor: c.surface_subtle,
      overflow: 'hidden',
    },
    slider_fill: {
      height: '100%',
      backgroundColor: c.accent,
      borderRadius: 999,
    },
    slider_thumb: {
      position: 'absolute',
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: c.accent,
      borderWidth: 3,
      borderColor: c.surface,
      elevation: 2,
    },
    dial_row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 2,
      paddingVertical: 2,
    },
    dial_item: {
      alignItems: 'center',
      gap: 4,
      minWidth: 52,
    },
    lens_ring: {
      width: 48,
      height: 48,
      borderRadius: 24,
      borderWidth: 2.5,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 3,
    },
    lens_ring_active: {
      transform: [{ scale: 1.04 }],
    },
    lens_rim: {
      width: '100%',
      height: '100%',
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    lens_glass: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: '#191716',
      borderWidth: 1.5,
      borderColor: 'rgba(255,255,255,0.35)',
      alignItems: 'flex-start',
      justifyContent: 'flex-start',
      padding: 3,
    },
    lens_glint: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: 'rgba(255,255,255,0.65)',
    },
    dial_label: {
      fontFamily: 'Nunito',
      fontSize: 11,
      fontWeight: '600',
      color: c.text_muted,
    },
    dial_label_active: {
      fontWeight: '800',
      color: c.accent,
    },
    sticker_section: {
      borderTopWidth: 1,
      borderTopColor: c.border,
      paddingTop: 8,
      gap: 6,
    },
    sticker_header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    sticker_heading: {
      fontFamily: 'Nunito',
      fontSize: 12,
      fontWeight: '800',
      color: c.text_muted,
    },
    sticker_hint: {
      fontSize: 11,
      fontWeight: '500',
      color: c.text_muted,
    },
    sticker_row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    sticker_pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 38,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: tokens.radius.full,
      backgroundColor: c.surface_subtle,
      borderWidth: 1.5,
      borderColor: c.border,
    },
    sticker_pill_active: {
      backgroundColor: c.accent_soft,
      borderColor: c.accent,
    },
    sticker_thumb: {
      width: 24,
      height: 24,
    },
    sticker_none_text: {
      fontSize: 15,
      fontWeight: '700',
      color: c.text_muted,
    },
    sticker_none_text_active: {
      color: c.accent,
    },
    sticker_label: {
      fontFamily: 'Nunito',
      fontSize: 12,
      fontWeight: '700',
      color: c.text_primary,
    },
    sticker_label_active: {
      color: c.accent,
      fontWeight: '800',
    },
    sticker_add_pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 38,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: tokens.radius.full,
      backgroundColor: c.accent_soft,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: c.accent,
    },
    sticker_add_plus: {
      fontSize: 15,
      fontWeight: '800',
      color: c.accent,
    },
    sticker_add_label: {
      fontFamily: 'Nunito',
      fontSize: 12,
      fontWeight: '800',
      color: c.accent,
    },
  });
}
