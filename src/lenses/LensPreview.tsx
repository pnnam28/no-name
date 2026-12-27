'use no memo';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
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
  isValidStickerPlacement,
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
const preview_sticker_half = preview_sticker_size * 0.45;

interface LensPreviewProps {
  uri: string;
  lens_id: CameraLensId;
  params: LensParams;
  captured_at?: string;
  caption?: string;
  trip_name?: string;
  instant_sticker?: InstantStickerId;
  custom_stickers?: readonly InstantStickerOption[];
  sticker_placement?: StickerPlacement | null;
  onStickerPlacementChange?: (placement: StickerPlacement) => void;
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
  custom_stickers = [],
  sticker_placement = null,
  onStickerPlacementChange,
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
  const selected_sticker = useMemo(
    () => resolveInstantSticker(instant_sticker, custom_stickers),
    [instant_sticker, custom_stickers],
  );

  const sticker_center = useMemo(() => {
    if (outer_size.width <= 0 || outer_size.height <= 0) {
      return { x: 0, y: 0 };
    }
    const raw_cx = isValidStickerPlacement(sticker_placement)
      ? sticker_placement.x * outer_size.width
      : outer_size.width - 6 - preview_sticker_size / 2;
    const raw_cy = isValidStickerPlacement(sticker_placement)
      ? sticker_placement.y * outer_size.height
      : outer_size.height - 2 - preview_sticker_size / 2;
    return clampStickerCenterPx(
      raw_cx,
      raw_cy,
      outer_size.width,
      outer_size.height,
      preview_sticker_size,
    );
  }, [outer_size.width, outer_size.height, sticker_placement]);

  const sticker_x = useSharedValue(sticker_center.x);
  const sticker_y = useSharedValue(sticker_center.y);
  const sticker_scale = useSharedValue(1);
  const start_x = useSharedValue(sticker_center.x);
  const start_y = useSharedValue(sticker_center.y);
  const box_w_shared = useSharedValue(outer_size.width);
  const box_h_shared = useSharedValue(outer_size.height);
  const is_dragging = useSharedValue(false);

  useEffect(() => {
    box_w_shared.set(outer_size.width);
    box_h_shared.set(outer_size.height);
  }, [outer_size.width, outer_size.height, box_w_shared, box_h_shared]);

  useEffect(() => {
    if (!is_dragging.get() && outer_size.width > 0 && outer_size.height > 0) {
      sticker_x.set(sticker_center.x);
      sticker_y.set(sticker_center.y);
    }
  }, [
    sticker_center.x,
    sticker_center.y,
    outer_size.width,
    outer_size.height,
    is_dragging,
    sticker_x,
    sticker_y,
  ]);

  const commitPlacement = useCallback(
    (norm_x: number, norm_y: number) => {
      onStickerPlacementChange?.({ x: norm_x, y: norm_y });
    },
    [onStickerPlacementChange],
  );

  const can_drag_sticker = Boolean(
    show_polaroid &&
      selected_sticker.source &&
      !disabled &&
      outer_size.width > 0 &&
      outer_size.height > 0 &&
      onStickerPlacementChange,
  );

  // Run the entire drag on the native UI thread via RNGH v3 + Reanimated worklets
  // so movement stays at 60/120fps and locks out parent ScrollView scrolling.
  const pan_gesture = usePanGesture({
    enabled: can_drag_sticker,
    minDistance: 0,
    maxPointers: 1,
    hitSlop: 8,
    cancelsTouchesInView: true,
    cancelsJSResponder: true,
    onBegin: () => {
      'worklet';
      is_dragging.set(true);
      start_x.set(sticker_x.get());
      start_y.set(sticker_y.get());
      sticker_scale.set(
        withSpring(1.12, { damping: 16, stiffness: 360, reduceMotion: ReduceMotion.System }),
      );
    },
    onUpdate: (event) => {
      'worklet';
      const w = Math.max(1, box_w_shared.get());
      const h = Math.max(1, box_h_shared.get());
      const min_x = Math.min(preview_sticker_half, w / 2);
      const max_x = Math.max(min_x, w - preview_sticker_half);
      const min_y = Math.min(preview_sticker_half, h / 2);
      const max_y = Math.max(min_y, h - preview_sticker_half);
      const next_x = Math.max(min_x, Math.min(max_x, start_x.get() + event.translationX));
      const next_y = Math.max(min_y, Math.min(max_y, start_y.get() + event.translationY));
      sticker_x.set(next_x);
      sticker_y.set(next_y);
    },
    onFinalize: () => {
      'worklet';
      is_dragging.set(false);
      sticker_scale.set(
        withSpring(1, { damping: 16, stiffness: 340, reduceMotion: ReduceMotion.System }),
      );
      const w = box_w_shared.get();
      const h = box_h_shared.get();
      if (w > 0 && h > 0) {
        const norm_x = Math.max(0, Math.min(1, sticker_x.get() / w));
        const norm_y = Math.max(0, Math.min(1, sticker_y.get() / h));
        scheduleOnRN(commitPlacement, norm_x, norm_y);
      }
    },
  });

  const sticker_animated_style = useAnimatedStyle(() => ({
    transform: [
      { translateX: sticker_x.get() - preview_sticker_hit_size / 2 },
      { translateY: sticker_y.get() - preview_sticker_hit_size / 2 },
      { rotate: '-8deg' },
      { scale: sticker_scale.get() },
    ],
  }));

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
        onPressIn={() => onComparingChange(true)}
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

      {show_polaroid && selected_sticker.source && outer_size.width > 0 && outer_size.height > 0 && (
        <GestureDetector gesture={pan_gesture}>
          <Animated.View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`${selected_sticker.label} sticker. Drag to move anywhere on the photo.`}
            pointerEvents={can_drag_sticker ? 'auto' : 'none'}
            style={[styles.polaroid_sticker_hit, sticker_animated_style]}
          >
            <Image
              source={selected_sticker.source}
              contentFit="contain"
              style={styles.polaroid_sticker_image}
            />
          </Animated.View>
        </GestureDetector>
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
  polaroid_sticker_hit: {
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
  polaroid_sticker_image: {
    width: preview_sticker_size,
    height: preview_sticker_size,
  },
  ccd_hud: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ccd_text: {
    fontFamily: mono_font,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: 'rgba(242, 248, 255, 0.9)',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  quartz_stamp: {
    position: 'absolute',
    bottom: 12,
    right: 14,
    fontFamily: mono_font,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: '#FFB862',
    textShadowColor: 'rgba(235, 96, 28, 0.8)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6,
  },
  compare_badge: {
    position: 'absolute',
    top: 10,
    left: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(20,23,21,0.78)',
  },
  active_badge: {
    position: 'absolute',
    top: 10,
    right: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(20,23,21,0.62)',
  },
  badge_text: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F7F1E8',
  },
  hint_badge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(20,23,21,0.52)',
  },
  hint_text: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(247,241,232,0.9)',
  },
});
