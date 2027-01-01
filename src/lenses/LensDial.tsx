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

function LensPresetIcon({ id, ring_color }: { id: CameraLensId; ring_color: string }) {
  if (id === 'fisheye') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#2A1D18' }]}>
        <View style={[icon_styles.fisheye_ring, { borderColor: ring_color }]} />
        <View style={[icon_styles.fisheye_core, { backgroundColor: ring_color }]} />
      </View>
    );
  }
  if (id === 'fisheye_circle') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#0E0D0C' }]}>
        <View style={[icon_styles.peephole, { borderColor: '#6C726D' }]} />
      </View>
    );
  }
  if (id === 'tokyo90s') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#132624' }]}>
        <View style={[icon_styles.neon_outer, { borderColor: ring_color }]} />
        <View style={[icon_styles.neon_dot, { backgroundColor: '#FF9E64' }]} />
      </View>
    );
  }
  if (id === 'retro') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#2C1F16' }]}>
        <View style={[icon_styles.strip, { backgroundColor: ring_color }]} />
        <View style={[icon_styles.strip_thin, { backgroundColor: '#F3C98B' }]} />
      </View>
    );
  }
  if (id === 'disposable') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#1E2A1C' }]}>
        <View style={[icon_styles.disp_band, { backgroundColor: ring_color }]} />
        <View style={[icon_styles.disp_flash, { backgroundColor: '#F4CE72' }]} />
      </View>
    );
  }
  if (id === 'promist') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#2A2218' }]}>
        <View style={[icon_styles.glow_outer, { backgroundColor: 'rgba(229,178,107,0.38)' }]} />
        <View style={[icon_styles.glow_core, { backgroundColor: '#FFF3D4' }]} />
      </View>
    );
  }
  if (id === 'ccd') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#16242C' }]}>
        <View style={icon_styles.pixel_grid}>
          <View style={[icon_styles.pixel_cell, { backgroundColor: '#5C8EA8' }]} />
          <View style={[icon_styles.pixel_cell, { backgroundColor: '#A9D6E5' }]} />
          <View style={[icon_styles.pixel_cell, { backgroundColor: '#A9D6E5' }]} />
          <View style={[icon_styles.pixel_cell, { backgroundColor: '#4A7388' }]} />
        </View>
      </View>
    );
  }
  if (id === 'prism') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#241920' }]}>
        <View style={[icon_styles.prism_dot, { backgroundColor: '#5CB8EB', left: 10 }]} />
        <View style={[icon_styles.prism_dot, { backgroundColor: '#E66F9A', right: 10 }]} />
      </View>
    );
  }
  if (id === 'instant') {
    return (
      <View style={[icon_styles.circle_wrap, { backgroundColor: '#26211D' }]}>
        <View style={icon_styles.polaroid_mini}>
          <View style={icon_styles.polaroid_window} />
        </View>
      </View>
    );
  }
  // Standard / clean
  return (
    <View style={[icon_styles.circle_wrap, { backgroundColor: '#23201D' }]}>
      <View style={[icon_styles.clean_ring, { borderColor: ring_color }]}>
        <View style={icon_styles.clean_glint} />
      </View>
    </View>
  );
}

interface LensDialProps {
  selected_id: CameraLensId;
  params: LensParams;
  instant_sticker?: InstantStickerId;
  instant_sticker_2?: InstantStickerId;
  active_sticker_slot?: 1 | 2;
  custom_stickers?: readonly InstantStickerOption[];
  disabled?: boolean;
  onSelectLens: (lens_id: CameraLensId) => void;
  onChangePrimaryPercent: (percent: number) => void;
  onSelectSticker?: (sticker_id: InstantStickerId) => void;
  onSelectStickerSlot?: (slot: 1 | 2) => void;
  onPressAddSticker?: () => void;
  onDeleteCustomSticker?: (sticker_id: string) => void;
}

export function LensDial({
  selected_id,
  params,
  instant_sticker = 'none',
  instant_sticker_2 = 'none',
  active_sticker_slot = 1,
  custom_stickers = [],
  disabled = false,
  onSelectLens,
  onChangePrimaryPercent,
  onSelectSticker,
  onSelectStickerSlot,
  onPressAddSticker,
  onDeleteCustomSticker,
}: LensDialProps) {
  const active_slot_sticker = active_sticker_slot === 2 ? instant_sticker_2 : instant_sticker;
  const selected_sticker_count =
    (instant_sticker !== 'none' ? 1 : 0) + (instant_sticker_2 !== 'none' ? 1 : 0);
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
                <LensPresetIcon id={item.id} ring_color={item.ring_color} />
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

      {onSelectSticker && (
        <View style={styles.sticker_section}>
          <View style={styles.sticker_header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.sticker_heading}>Stickers ({selected_sticker_count}/2)</Text>
              {onSelectStickerSlot && (
                <View style={{ flexDirection: 'row', gap: 4 }}>
                  {([1, 2] as const).map((slot) => {
                    const active = active_sticker_slot === slot;
                    const filled = slot === 1 ? instant_sticker !== 'none' : instant_sticker_2 !== 'none';
                    return (
                      <Pressable
                        key={slot}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => onSelectStickerSlot(slot)}
                        style={[
                          icon_styles.slot_pill,
                          {
                            borderColor: active ? tokens.colors.accent : tokens.colors.border,
                            backgroundColor: active ? tokens.colors.accent : tokens.colors.surface_subtle,
                          },
                        ]}>
                        <Text
                          style={[
                            icon_styles.slot_text,
                            { color: active ? tokens.colors.accent_ink : tokens.colors.text_primary },
                          ]}>
                          #{slot}{filled ? ' •' : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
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
              const selected = sticker.id === active_slot_sticker;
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
              const selected = sticker.id === active_slot_sticker;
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

const icon_styles = StyleSheet.create({
  circle_wrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  clean_ring: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2.5,
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    padding: 3,
  },
  clean_glint: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.6)',
  },
  fisheye_ring: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fisheye_core: {
    position: 'absolute',
    width: 11,
    height: 11,
    borderRadius: 5.5,
  },
  peephole: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2.5,
    backgroundColor: '#2B312E',
  },
  neon_outer: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 3,
  },
  neon_dot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    right: 8,
    bottom: 9,
  },
  strip: {
    width: 26,
    height: 8,
    borderRadius: 4,
  },
  strip_thin: {
    width: 18,
    height: 4,
    borderRadius: 2,
    marginTop: 4,
  },
  disp_band: {
    width: 30,
    height: 10,
    borderRadius: 3,
  },
  disp_flash: {
    position: 'absolute',
    top: 7,
    right: 9,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  glow_outer: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  glow_core: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
  },
  pixel_grid: {
    width: 18,
    height: 18,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 2,
  },
  pixel_cell: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  prism_dot: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    opacity: 0.85,
  },
  polaroid_mini: {
    width: 20,
    height: 24,
    borderRadius: 3,
    backgroundColor: '#F5EFE6',
    padding: 2.5,
    paddingBottom: 6,
    transform: [{ rotate: '-6deg' }],
  },
  polaroid_window: {
    flex: 1,
    borderRadius: 1.5,
    backgroundColor: '#8B7968',
  },
  slot_pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  slot_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '800',
  },
});
