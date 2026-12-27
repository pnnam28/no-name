import { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Image } from 'expo-image';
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
import { getInstantSticker } from './instant-stickers';
import { getLensRuntimeEffect } from './lens-shader';
import type { CameraLensId, InstantStickerId, LensParams } from './lens-types';

interface LensPreviewProps {
  uri: string;
  lens_id: CameraLensId;
  params: LensParams;
  captured_at?: string;
  caption?: string;
  trip_name?: string;
  instant_sticker?: InstantStickerId;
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
  comparing,
  disabled = false,
  onComparingChange,
}: LensPreviewProps) {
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
  const selected_sticker = useMemo(() => getInstantSticker(instant_sticker), [instant_sticker]);

  return (
    <Pressable
      accessible
      accessibilityRole="image"
      accessibilityLabel="Captured photo preview. Press and hold to compare with original."
      disabled={disabled}
      onPressIn={() => onComparingChange(true)}
      onPressOut={() => onComparingChange(false)}
      style={[
        styles.outer,
        show_polaroid && styles.polaroid_outer,
      ]}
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
          {selected_sticker.source && (
            <Image
              source={selected_sticker.source}
              contentFit="contain"
              accessibilityLabel={`${selected_sticker.label} sticker`}
              style={styles.polaroid_sticker}
            />
          )}
        </View>
      )}
    </Pressable>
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
  polaroid_sticker: {
    position: 'absolute',
    right: 6,
    bottom: 2,
    width: 56,
    height: 56,
    transform: [{ rotate: '-8deg' }],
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
