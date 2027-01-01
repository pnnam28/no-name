'use no memo';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import {
  Canvas,
  Fill,
  ImageShader,
  Shader,
  useImage,
} from '@shopify/react-native-skia';
import {
  buildLensUniformObject,
  clean_lens_params,
  formatCcdDateStamp,
  formatQuartzDateStamp,
  formatShortPrintDate,
  getLensPreset,
} from './lens-presets';
import { resolveInstantSticker } from './instant-stickers';
import {
  clampStickerCenterPx,
  clampStickerScale,
  isValidStickerPlacement,
  max_sticker_scale,
  min_sticker_scale,
} from './sticker-placement';
import { getLensRuntimeEffect } from './lens-shader';
import type {
  CameraLensId,
  InstantStickerId,
  InstantStickerOption,
  LensParams,
  StickerPlacement,
} from './lens-types';

const preview_sticker_size = 56;
const preview_sticker_hit_size = 72;

interface DraggableStickerProps {
  slot: 1 | 2;
  sticker: InstantStickerOption;
  placement: StickerPlacement | null;
  outer_width: number;
  outer_height: number;
  rotation_deg: number;
  disabled: boolean;
  is_selected: boolean;
  shared_dragging: SharedValue<boolean>;
  onSelect: (slot: 1 | 2) => void;
  onComparingChange: (comparing: boolean) => void;
  onPlacementChange?: (placement: StickerPlacement) => void;
}

function DraggableStickerOverlay({
  slot,
  sticker,
  placement,
  outer_width,
  outer_height,
  rotation_deg,
  disabled,
  is_selected,
  shared_dragging,
  onSelect,
  onComparingChange,
  onPlacementChange,
}: DraggableStickerProps) {
  const saved_scale = clampStickerScale(placement?.scale);

  const center = useMemo(() => {
    if (outer_width <= 0 || outer_height <= 0) {
      return { x: 0, y: 0 };
    }
    const default_x =
      slot === 1
        ? outer_width - 10 - preview_sticker_size / 2
        : 10 + preview_sticker_size / 2;
    const default_y = outer_height - 10 - preview_sticker_size / 2;
    const raw_cx = isValidStickerPlacement(placement) ? placement.x * outer_width : default_x;
    const raw_cy = isValidStickerPlacement(placement) ? placement.y * outer_height : default_y;
    return clampStickerCenterPx(
      raw_cx,
      raw_cy,
      outer_width,
      outer_height,
      preview_sticker_size * saved_scale,
    );
  }, [outer_width, outer_height, placement, saved_scale, slot]);

  const sticker_x = useSharedValue(center.x);
  const sticker_y = useSharedValue(center.y);
  const drag_scale = useSharedValue(1);
  const user_scale = useSharedValue(saved_scale);
  const pinch_start_dist = useSharedValue(0);
  const pinch_start_scale = useSharedValue(saved_scale);
  const is_dragging_self = useSharedValue(false);
  const start_x = useSharedValue(center.x);
  const start_y = useSharedValue(center.y);

  useEffect(() => {
    if (!is_dragging_self.get() && outer_width > 0 && outer_height > 0) {
      sticker_x.set(center.x);
      sticker_y.set(center.y);
      user_scale.set(saved_scale);
    }
  }, [center.x, center.y, saved_scale, outer_width, outer_height, is_dragging_self, sticker_x, sticker_y, user_scale]);

  const commit = useCallback(
    (norm_x: number, norm_y: number, scale: number) => {
      onPlacementChange?.({
        x: norm_x,
        y: norm_y,
        scale: Number(clampStickerScale(scale).toFixed(3)),
      });
    },
    [onPlacementChange],
  );

  const can_drag = Boolean(sticker.source && !disabled && outer_width > 0 && outer_height > 0 && onPlacementChange);

  const pan_responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => can_drag,
        onStartShouldSetPanResponderCapture: () => can_drag,
        onMoveShouldSetPanResponder: () => can_drag,
        onMoveShouldSetPanResponderCapture: () => can_drag,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (event) => {
          onSelect(slot);
          is_dragging_self.set(true);
          shared_dragging.set(true);
          onComparingChange(false);
          start_x.set(sticker_x.get());
          start_y.set(sticker_y.get());
          pinch_start_scale.set(user_scale.get());
          const touches = event.nativeEvent.touches;
          if (touches && touches.length >= 2) {
            pinch_start_dist.set(
              Math.hypot(touches[1].pageX - touches[0].pageX, touches[1].pageY - touches[0].pageY),
            );
          } else {
            pinch_start_dist.set(0);
          }
          drag_scale.set(
            withSpring(1.12, { damping: 16, stiffness: 360, reduceMotion: ReduceMotion.System }),
          );
        },
        onPanResponderMove: (event, gesture) => {
          if (outer_width <= 0 || outer_height <= 0) return;
          const touches = event.nativeEvent.touches;
          if (touches && touches.length >= 2) {
            const dist = Math.hypot(
              touches[1].pageX - touches[0].pageX,
              touches[1].pageY - touches[0].pageY,
            );
            if (pinch_start_dist.get() <= 0) {
              pinch_start_dist.set(dist);
              pinch_start_scale.set(user_scale.get());
              return;
            }
            const next_scale = clampStickerScale(
              pinch_start_scale.get() * (dist / Math.max(1, pinch_start_dist.get())),
            );
            user_scale.set(next_scale);
            const clamped = clampStickerCenterPx(
              sticker_x.get(),
              sticker_y.get(),
              outer_width,
              outer_height,
              preview_sticker_size * next_scale,
            );
            sticker_x.set(clamped.x);
            sticker_y.set(clamped.y);
            return;
          }
          pinch_start_dist.set(0);
          const clamped = clampStickerCenterPx(
            start_x.get() + gesture.dx,
            start_y.get() + gesture.dy,
            outer_width,
            outer_height,
            preview_sticker_size * user_scale.get(),
          );
          sticker_x.set(clamped.x);
          sticker_y.set(clamped.y);
        },
        onPanResponderRelease: () => {
          is_dragging_self.set(false);
          shared_dragging.set(false);
          pinch_start_dist.set(0);
          drag_scale.set(
            withSpring(1, { damping: 16, stiffness: 340, reduceMotion: ReduceMotion.System }),
          );
          if (outer_width > 0 && outer_height > 0) {
            commit(
              Math.max(0, Math.min(1, sticker_x.get() / outer_width)),
              Math.max(0, Math.min(1, sticker_y.get() / outer_height)),
              user_scale.get(),
            );
          }
        },
        onPanResponderTerminate: () => {
          is_dragging_self.set(false);
          shared_dragging.set(false);
          pinch_start_dist.set(0);
          drag_scale.set(
            withSpring(1, { damping: 16, stiffness: 340, reduceMotion: ReduceMotion.System }),
          );
          if (outer_width > 0 && outer_height > 0) {
            commit(
              Math.max(0, Math.min(1, sticker_x.get() / outer_width)),
              Math.max(0, Math.min(1, sticker_y.get() / outer_height)),
              user_scale.get(),
            );
          }
        },
      }),
    [
      can_drag,
      commit,
      drag_scale,
      is_dragging_self,
      onComparingChange,
      onSelect,
      outer_height,
      outer_width,
      pinch_start_dist,
      pinch_start_scale,
      shared_dragging,
      slot,
      start_x,
      start_y,
      sticker_x,
      sticker_y,
      user_scale,
    ],
  );

  const position_style = useAnimatedStyle(() => ({
    transform: [
      { translateX: sticker_x.get() - preview_sticker_hit_size / 2 },
      { translateY: sticker_y.get() - preview_sticker_hit_size / 2 },
    ],
  }));

  const visual_style = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${rotation_deg}deg` },
      { scale: user_scale.get() * drag_scale.get() },
    ],
  }));

  if (!sticker.source) return null;

  return (
    <Animated.View
      {...pan_responder.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`${sticker.label} sticker #${slot}. Drag to move anywhere on the photo.`}
      pointerEvents={can_drag ? 'auto' : 'none'}
      style={[
        styles.sticker_hit,
        is_selected && styles.sticker_hit_selected,
        position_style,
      ]}
    >
      <Animated.View style={visual_style}>
        <Image
          source={sticker.source}
          contentFit="contain"
          style={styles.sticker_image}
        />
      </Animated.View>
    </Animated.View>
  );
}

interface LensPreviewProps {
  uri: string;
  lens_id: CameraLensId;
  params: LensParams;
  captured_at?: string;
  caption?: string;
  trip_name?: string;
  instant_sticker?: InstantStickerId;
  instant_sticker_2?: InstantStickerId;
  active_sticker_slot?: 1 | 2;
  custom_stickers?: readonly InstantStickerOption[];
  sticker_placement?: StickerPlacement | null;
  sticker_placement_2?: StickerPlacement | null;
  onSelectStickerSlot?: (slot: 1 | 2) => void;
  onStickerPlacementChange?: (placement: StickerPlacement) => void;
  onStickerPlacement2Change?: (placement: StickerPlacement) => void;
  comparing: boolean;
  disabled?: boolean;
  onComparingChange: (comparing: boolean) => void;
}

export function LensPreview({
  uri,
  lens_id,
  params,
  captured_at,
  caption,
  trip_name,
  instant_sticker = 'none',
  instant_sticker_2 = 'none',
  active_sticker_slot = 1,
  custom_stickers = [],
  sticker_placement = null,
  sticker_placement_2 = null,
  onSelectStickerSlot,
  onStickerPlacementChange,
  onStickerPlacement2Change,
  comparing,
  disabled = false,
  onComparingChange,
}: LensPreviewProps) {
  const [outer_size, setOuterSize] = useState({ width: 0, height: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const skia_image = useImage(uri);
  const effect = useMemo(() => getLensRuntimeEffect(), []);
  const preset = useMemo(() => getLensPreset(lens_id), [lens_id]);

  const effective_params = comparing ? clean_lens_params : params;
  const show_polaroid = Boolean(preset.has_polaroid_frame && !comparing);
  const show_date_stamp = Boolean(preset.has_date_stamp && !comparing);
  const show_ccd_hud = Boolean(preset.has_ccd_hud && !comparing);

  const uniforms = useMemo(
    () => buildLensUniformObject(size.width || 1, size.height || 1, effective_params),
    [size.width, size.height, effective_params],
  );

  const rect = useMemo(
    () => ({ x: 0, y: 0, width: size.width, height: size.height }),
    [size.width, size.height],
  );

  const handleOuterLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (
      width > 0 &&
      height > 0 &&
      (Math.abs(width - outer_size.width) > 1 || Math.abs(height - outer_size.height) > 1)
    ) {
      setOuterSize({ width, height });
    }
  };

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0 && (Math.abs(width - size.width) > 1 || Math.abs(height - size.height) > 1)) {
      setSize({ width, height });
    }
  };

  const can_render_shader = Boolean(effect && skia_image && size.width > 0 && size.height > 0 && !comparing);
  const is_photo_landscape = Boolean(skia_image && skia_image.width() > skia_image.height());
  const preview_fit = is_photo_landscape ? 'contain' : 'cover';
  const stamp_text = useMemo(() => formatQuartzDateStamp(captured_at), [captured_at]);
  const ccd_stamp_text = useMemo(() => formatCcdDateStamp(captured_at), [captured_at]);
  const trimmed_note = caption?.trim() || '';
  const trimmed_trip = trip_name?.trim() || '';
  const formatted_date = useMemo(() => formatShortPrintDate(captured_at), [captured_at]);
  const print_footer_title = trimmed_note || formatted_date;
  const print_footer_subtitle = trimmed_trip || (trimmed_note ? formatted_date : '');

  const sticker_1 = useMemo(
    () => resolveInstantSticker(instant_sticker, custom_stickers),
    [instant_sticker, custom_stickers],
  );
  const sticker_2 = useMemo(
    () => resolveInstantSticker(instant_sticker_2, custom_stickers),
    [instant_sticker_2, custom_stickers],
  );

  const shared_dragging = useSharedValue(false);

  const effective_slot: 1 | 2 =
    active_sticker_slot === 2 && sticker_2.source
      ? 2
      : sticker_1.source
        ? 1
        : sticker_2.source
          ? 2
          : 1;
  const active_placement = effective_slot === 2 ? sticker_placement_2 : sticker_placement;
  const active_sticker = effective_slot === 2 ? sticker_2 : sticker_1;
  const active_scale = clampStickerScale(active_placement?.scale);
  const active_callback =
    effective_slot === 2 ? onStickerPlacement2Change : onStickerPlacementChange;

  const can_zoom_active = Boolean(
    !comparing &&
      active_sticker.source &&
      !disabled &&
      outer_size.width > 0 &&
      outer_size.height > 0 &&
      active_callback,
  );

  const stepActiveScale = (delta: number) => {
    if (!active_callback || outer_size.width <= 0 || outer_size.height <= 0) return;
    const next_scale = clampStickerScale(Number((active_scale + delta).toFixed(2)));
    const default_x =
      effective_slot === 1
        ? outer_size.width - 10 - preview_sticker_size / 2
        : 10 + preview_sticker_size / 2;
    const default_y = outer_size.height - 10 - preview_sticker_size / 2;
    const raw_cx = isValidStickerPlacement(active_placement)
      ? active_placement.x * outer_size.width
      : default_x;
    const raw_cy = isValidStickerPlacement(active_placement)
      ? active_placement.y * outer_size.height
      : default_y;
    const clamped = clampStickerCenterPx(
      raw_cx,
      raw_cy,
      outer_size.width,
      outer_size.height,
      preview_sticker_size * next_scale,
    );
    active_callback({
      x: Math.max(0, Math.min(1, clamped.x / outer_size.width)),
      y: Math.max(0, Math.min(1, clamped.y / outer_size.height)),
      scale: Number(next_scale.toFixed(3)),
    });
  };

  return (
    <View
      onLayout={handleOuterLayout}
      style={[styles.outer, show_polaroid && styles.polaroid_outer]}
    >
      <Pressable
        accessible
        accessibilityRole="image"
        accessibilityLabel="Captured photo preview. Press and hold to compare with original."
        disabled={disabled}
        onPressIn={() => {
          if (!shared_dragging.get()) onComparingChange(true);
        }}
        onPressOut={() => onComparingChange(false)}
        style={styles.pressable_fill}
      >
        <View style={styles.canvas_wrap} onLayout={handleLayout}>
          {can_render_shader && effect && skia_image ? (
            <Canvas style={StyleSheet.absoluteFill}>
              <Fill>
                <Shader source={effect} uniforms={uniforms}>
                  <ImageShader
                    image={skia_image}
                    fit={preview_fit}
                    rect={rect}
                    tx="clamp"
                    ty="clamp"
                  />
                </Shader>
              </Fill>
            </Canvas>
          ) : (
            <Image
              source={{ uri }}
              contentFit={preview_fit}
              style={StyleSheet.absoluteFill}
            />
          )}

          {show_ccd_hud && (
            <View pointerEvents="none" style={styles.ccd_hud}>
              <Text style={styles.ccd_text}>● CCD 3.2MP</Text>
              <Text style={styles.ccd_text}>{ccd_stamp_text}</Text>
            </View>
          )}

          {show_date_stamp && (
            <Text pointerEvents="none" style={styles.quartz_stamp}>
              {stamp_text}
            </Text>
          )}

          {comparing ? (
            <View pointerEvents="none" style={styles.compare_badge}>
              <Text style={styles.badge_text}>Standard (Clean)</Text>
            </View>
          ) : (
            lens_id !== 'clean' && (
              <View pointerEvents="none" style={styles.active_badge}>
                <Text style={styles.badge_text}>{preset.label}</Text>
              </View>
            )
          )}

          {!comparing && lens_id !== 'clean' && (
            <View pointerEvents="none" style={styles.hint_badge}>
              <Text style={styles.hint_text}>Hold to compare</Text>
            </View>
          )}
        </View>

        {show_polaroid && (
          <View style={styles.polaroid_footer}>
            <Text numberOfLines={1} style={styles.polaroid_title}>
              {print_footer_title}
            </Text>
            {!!print_footer_subtitle && (
              <Text numberOfLines={1} style={styles.polaroid_subtitle}>
                {print_footer_subtitle}
              </Text>
            )}
          </View>
        )}
      </Pressable>

      {can_zoom_active && (
        <View style={styles.sticker_zoom_pill}>
          <Text style={styles.sticker_slot_tag}>#{effective_slot}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Shrink sticker ${effective_slot}`}
            disabled={active_scale <= min_sticker_scale}
            onPress={() => stepActiveScale(-0.25)}
            style={[
              styles.sticker_zoom_btn,
              active_scale <= min_sticker_scale && styles.sticker_zoom_btn_disabled,
            ]}
          >
            <Text style={styles.sticker_zoom_text}>−</Text>
          </Pressable>
          <Text style={styles.sticker_zoom_value}>{active_scale.toFixed(2).replace(/\.?0+$/, '')}×</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Enlarge sticker ${effective_slot}`}
            disabled={active_scale >= max_sticker_scale}
            onPress={() => stepActiveScale(0.25)}
            style={[
              styles.sticker_zoom_btn,
              active_scale >= max_sticker_scale && styles.sticker_zoom_btn_disabled,
            ]}
          >
            <Text style={styles.sticker_zoom_text}>+</Text>
          </Pressable>
        </View>
      )}

      {!comparing && outer_size.width > 0 && outer_size.height > 0 && (
        <>
          <DraggableStickerOverlay
            slot={1}
            sticker={sticker_1}
            placement={sticker_placement}
            outer_width={outer_size.width}
            outer_height={outer_size.height}
            rotation_deg={-8}
            disabled={disabled}
            is_selected={Boolean(sticker_1.source && sticker_2.source && effective_slot === 1)}
            shared_dragging={shared_dragging}
            onSelect={(slot) => onSelectStickerSlot?.(slot)}
            onComparingChange={onComparingChange}
            onPlacementChange={onStickerPlacementChange}
          />
          <DraggableStickerOverlay
            slot={2}
            sticker={sticker_2}
            placement={sticker_placement_2}
            outer_width={outer_size.width}
            outer_height={outer_size.height}
            rotation_deg={7}
            disabled={disabled}
            is_selected={Boolean(sticker_1.source && sticker_2.source && effective_slot === 2)}
            shared_dragging={shared_dragging}
            onSelect={(slot) => onSelectStickerSlot?.(slot)}
            onComparingChange={onComparingChange}
            onPlacementChange={onStickerPlacement2Change}
          />
        </>
      )}
    </View>
  );
}

const mono_font = Platform.select({
  ios: 'Courier',
  android: 'monospace',
  default: 'monospace',
});

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    minHeight: 240,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#141715',
  },
  pressable_fill: {
    flex: 1,
  },
  polaroid_outer: {
    backgroundColor: '#FFFDF9',
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 0,
  },
  canvas_wrap: {
    flex: 1,
    minHeight: 180,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#141715',
  },
  polaroid_footer: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    backgroundColor: '#FFFDF9',
    gap: 2,
  },
  polaroid_title: {
    fontFamily: 'Nunito',
    fontSize: 13,
    fontWeight: '800',
    color: '#2B241F',
  },
  polaroid_subtitle: {
    fontSize: 11,
    fontWeight: '600',
    color: '#75685D',
  },
  sticker_hit: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: preview_sticker_hit_size,
    height: preview_sticker_hit_size,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    elevation: 6,
  },
  sticker_hit_selected: {
    zIndex: 25,
    elevation: 8,
  },
  sticker_image: {
    width: preview_sticker_size,
    height: preview_sticker_size,
  },
  sticker_zoom_pill: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 23, 21, 0.78)',
    zIndex: 30,
    elevation: 10,
  },
  sticker_slot_tag: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '900',
    color: '#E68A62',
    paddingLeft: 3,
  },
  sticker_zoom_btn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 253, 249, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sticker_zoom_btn_disabled: {
    opacity: 0.35,
  },
  sticker_zoom_text: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFDF9',
    lineHeight: 16,
  },
  sticker_zoom_value: {
    minWidth: 34,
    textAlign: 'center',
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFDF9',
  },
  ccd_hud: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  ccd_text: {
    fontFamily: mono_font,
    fontSize: 12,
    fontWeight: '700',
    color: '#F2F8FF',
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  quartz_stamp: {
    position: 'absolute',
    right: 14,
    bottom: 14,
    fontFamily: mono_font,
    fontSize: 14,
    fontWeight: '700',
    color: '#FFB862',
    textShadowColor: 'rgba(235, 96, 28, 0.85)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6,
  },
  active_badge: {
    position: 'absolute',
    top: 12,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 23, 21, 0.72)',
  },
  compare_badge: {
    position: 'absolute',
    top: 12,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(212, 109, 68, 0.92)',
  },
  badge_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFDF9',
  },
  hint_badge: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 23, 21, 0.56)',
  },
  hint_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '700',
    color: 'rgba(255, 253, 249, 0.92)',
  },
});
