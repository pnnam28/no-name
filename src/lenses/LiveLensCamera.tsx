'use no memo';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import {
  FilterMode,
  MipmapMode,
  Skia,
  TileMode,
  type SkPaint,
  type SkRuntimeEffect,
} from '@shopify/react-native-skia';
import {
  useCameraDevice,
  usePhotoOutput,
  useVideoOutput,
  type FlashMode,
  type Frame,
  type Recorder,
} from 'react-native-vision-camera';
import { SkiaCamera, type SkiaCameraRef, type SkiaOnFrameState } from 'react-native-vision-camera-skia';
import { createSynchronizable } from 'react-native-worklets';
import { Image } from 'expo-image';
import { resolveInstantSticker } from './instant-stickers';
import {
  clean_lens_params,
  formatCcdDateStamp,
  formatQuartzDateStamp,
  getLensPreset,
  isCleanLens,
} from './lens-presets';
import { lens_shader_sksl } from './lens-shader';
import type {
  CameraLensId,
  InstantStickerId,
  InstantStickerOption,
  LensParams,
} from './lens-types';

const is_android = Platform.OS === 'android';

// Keep module-level references so the worklet reuses a single compiled shader & paint without per-frame allocations.
let live_effect: SkRuntimeEffect | null | undefined;
let live_paint: SkPaint | null = null;

function ensureLiveShader() {
  'worklet';
  if (live_effect === undefined) {
    try {
      live_effect = Skia.RuntimeEffect.Make(lens_shader_sksl);
    } catch {
      live_effect = null;
    }
  }
  if (live_paint === null) {
    live_paint = Skia.Paint();
  }
  return { effect: live_effect, paint: live_paint };
}

function toFileUri(file_path: string): string {
  return file_path.startsWith('file://') ? file_path : `file://${file_path}`;
}

export interface LiveLensCameraHandle {
  capturePhoto: (flash: FlashMode) => Promise<string | null>;
  startRecording: (
    max_duration_seconds: number,
    onFinished: (uri: string) => void,
    onError: (error: Error) => void,
  ) => Promise<void>;
  stopRecording: () => Promise<void>;
  has_flash: boolean;
  min_zoom: number;
  max_zoom: number;
}

interface LiveLensCameraProps {
  facing: 'back' | 'front';
  active: boolean;
  zoom: number;
  mic_enabled: boolean;
  lens_id: CameraLensId;
  lens_params: LensParams;
  trip_name?: string;
  instant_sticker?: InstantStickerId;
  instant_sticker_2?: InstantStickerId;
  custom_stickers?: readonly InstantStickerOption[];
  top_inset?: number;
  comparing?: boolean;
  mode: 'picture' | 'video';
  onError?: (message: string) => void;
}

function packLiveParams(params: LensParams): number[] {
  const safe = (n: number, fallback = 0) => (Number.isFinite(n) ? n : fallback);
  return [
    safe(params.fisheye),
    safe(params.ca),
    safe(params.glow),
    safe(params.grain),
    safe(params.vignette),
    safe(params.leak),
    safe(params.pixel),
    safe(params.warmth),
    safe(params.fade),
    safe(params.sat, 1),
    safe(params.contrast, 1),
    safe(params.green_shadow),
  ];
}

export const LiveLensCamera = forwardRef<LiveLensCameraHandle, LiveLensCameraProps>(
  function LiveLensCamera(
    {
      facing,
      active,
      zoom,
      mic_enabled,
      lens_id,
      lens_params,
      trip_name,
      instant_sticker = 'none',
      instant_sticker_2 = 'none',
      custom_stickers = [],
      top_inset = 44,
      comparing = false,
      mode,
      onError,
    },
    ref,
  ) {
    const camera_ref = useRef<SkiaCameraRef>(null);
    const recorder_ref = useRef<Recorder | null>(null);
    const zoom_touched_ref = useRef(false);
    const device = useCameraDevice(facing);
    const photo_output = usePhotoOutput({ quality: 0.9, qualityPrioritization: 'balanced' });
    const video_output = useVideoOutput({ enableAudio: mic_enabled });
    const outputs = useMemo(
      () => [photo_output, video_output],
      [photo_output, video_output],
    );

    const preset = useMemo(() => getLensPreset(lens_id), [lens_id]);
    const bypass_shader = mode === 'video' || comparing || isCleanLens(lens_id, lens_params);

    // Use Synchronizable so updates propagate synchronously from RN to VisionCamera's FrameProcessor thread.
    const params_sync = useMemo(
      () => createSynchronizable<number[]>(packLiveParams(clean_lens_params)),
      [],
    );
    const bypass_sync = useMemo(() => createSynchronizable<boolean>(true), []);
    const is_front_sync = useMemo(() => createSynchronizable<boolean>(false), []);

    useEffect(() => {
      params_sync.setBlocking(packLiveParams(lens_params));
    }, [lens_params, params_sync]);

    useEffect(() => {
      bypass_sync.setBlocking(bypass_shader);
    }, [bypass_shader, bypass_sync]);

    useEffect(() => {
      is_front_sync.setBlocking(facing === 'front');
    }, [facing, is_front_sync]);

    const handleFrame = useCallback(
      (frame: Frame, render: (onDraw: (state: SkiaOnFrameState) => void) => void) => {
        'worklet';
        try {
          // iOS front preview needs 180° rotation (confirmed). Android front preview uses scale(1, -1)
          // to fix both upright orientation and left/right mirroring.
          const is_front = is_front_sync.getBlocking();

          render(({ canvas, frameTexture }) => {
            const width = frameTexture.width();
            const height = frameTexture.height();

            if (is_front) {
              canvas.save();
              canvas.translate(width / 2, height / 2);
              if (is_android) {
                canvas.scale(1, -1);
              } else {
                canvas.rotate(180, 0, 0);
              }
              canvas.translate(-width / 2, -height / 2);
            }

            try {
              if (bypass_sync.getBlocking()) {
                canvas.drawImage(frameTexture, 0, 0);
                return;
              }
              const { effect, paint } = ensureLiveShader();
              if (!effect || !paint) {
                canvas.drawImage(frameTexture, 0, 0);
                return;
              }
              const p = params_sync.getBlocking();
              const image_shader = frameTexture.makeShaderOptions(
                TileMode.Clamp,
                TileMode.Clamp,
                FilterMode.Linear,
                MipmapMode.None,
              );
              const lens_shader = effect.makeShaderWithChildren(
                [
                  width,
                  height,
                  p[0],
                  p[1],
                  p[2],
                  p[3],
                  p[4],
                  p[5],
                  p[6],
                  p[7],
                  p[8],
                  p[9],
                  p[10],
                  p[11],
                ],
                [image_shader],
              );
              try {
                paint.setShader(lens_shader);
                canvas.drawRect(Skia.XYWHRect(0, 0, width, height), paint);
              } finally {
                paint.setShader(null);
                lens_shader.dispose();
                image_shader.dispose();
              }
            } finally {
              if (is_front) {
                canvas.restore();
              }
            }
          });
        } finally {
          frame.dispose();
        }
      },
      [bypass_sync, is_front_sync, params_sync],
    );

    const clamped_zoom = useMemo(() => {
      const min_z = device?.minZoom ?? 1;
      const max_z = device?.maxZoom ?? 1;
      const desired = zoom <= 0 ? 1 : zoom;
      return Math.max(min_z, Math.min(max_z, desired));
    }, [device?.minZoom, device?.maxZoom, zoom]);

    useImperativeHandle(
      ref,
      () => ({
        has_flash: Boolean(device?.hasFlash),
        min_zoom: device?.minZoom ?? 1,
        max_zoom: device?.maxZoom ?? 1,
        async capturePhoto(flash: FlashMode) {
          const safe_flash: FlashMode = device?.hasFlash ? flash : 'off';
          const photo_file = await photo_output.capturePhotoToFile(
            { flashMode: safe_flash, enableShutterSound: true },
            {},
          );
          return photo_file?.filePath ? toFileUri(photo_file.filePath) : null;
        },
        async startRecording(max_duration_seconds, onFinished, onRecordingError) {
          const recorder = await video_output.createRecorder({
            maxDuration: max_duration_seconds,
          });
          recorder_ref.current = recorder;
          await recorder.startRecording(
            (file_path) => {
              recorder_ref.current = null;
              onFinished(toFileUri(file_path));
            },
            (err) => {
              recorder_ref.current = null;
              onRecordingError(err);
            },
          );
        },
        async stopRecording() {
          const recorder = recorder_ref.current;
          if (!recorder || !recorder.isRecording) return;
          await recorder.stopRecording();
        },
      }),
      [device?.hasFlash, device?.minZoom, device?.maxZoom, photo_output, video_output],
    );

    useEffect(() => {
      return () => {
        const recorder = recorder_ref.current;
        if (recorder?.isRecording) {
          void recorder.cancelRecording().catch(() => undefined);
          recorder_ref.current = null;
        }
      };
    }, []);

    const stamp_text = useMemo(() => formatQuartzDateStamp(), []);
    const ccd_stamp_text = useMemo(() => formatCcdDateStamp(), []);
    const selected_sticker = useMemo(
      () => resolveInstantSticker(instant_sticker, custom_stickers),
      [instant_sticker, custom_stickers],
    );
    const selected_sticker_2 = useMemo(
      () => resolveInstantSticker(instant_sticker_2, custom_stickers),
      [instant_sticker_2, custom_stickers],
    );
    const has_live_stickers = Boolean(selected_sticker.source || selected_sticker_2.source);
    const show_overlays = mode === 'picture' && !comparing;

    useEffect(() => {
      if (zoom !== 1) {
        zoom_touched_ref.current = true;
      }
      if (!zoom_touched_ref.current || !device) return;
      const controller = camera_ref.current?.controller;
      if (!controller) return;
      void controller.setZoom(clamped_zoom).catch((err: unknown) => {
        console.warn('[LiveLensCamera] setZoom skipped:', err);
      });
    }, [device, zoom, clamped_zoom]);

    if (!device) {
      return (
        <View style={styles.fallback}>
          <Text style={styles.fallback_text}>No {facing} camera available.</Text>
        </View>
      );
    }

    return (
      <View style={styles.container}>
        <SkiaCamera
          ref={camera_ref}
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={active}
          outputs={outputs}
          orientationSource="device"
          enablePreviewSizedOutputBuffers
          warnIfRenderSkipped={false}
          onError={(err) => {
            console.warn('[LiveLensCamera]', err.message);
            if (/setZoom|ZoomControl/i.test(err.message)) return;
            const first_line = err.message.split('\n')[0]?.trim() || 'Camera error';
            onError?.(first_line.slice(0, 140));
          }}
          onFrame={handleFrame}
        />

        {show_overlays && preset.has_polaroid_frame && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.polaroid_guide]} />
        )}

        {show_overlays && ((preset.has_polaroid_frame && !!trip_name) || has_live_stickers) && (
          <View
            pointerEvents="none"
            style={[styles.polaroid_live_badge, { top: top_inset + 58 }]}
          >
            {selected_sticker.source && (
              <Image
                source={selected_sticker.source}
                contentFit="contain"
                style={styles.polaroid_live_sticker}
              />
            )}
            {selected_sticker_2.source && (
              <Image
                source={selected_sticker_2.source}
                contentFit="contain"
                style={styles.polaroid_live_sticker}
              />
            )}
            {preset.has_polaroid_frame && !!trip_name && (
              <Text numberOfLines={1} style={styles.polaroid_live_caption}>
                {trip_name}
              </Text>
            )}
          </View>
        )}

        {show_overlays && preset.has_ccd_hud && (
          <View pointerEvents="none" style={styles.ccd_hud}>
            <Text style={styles.ccd_text}>● CCD 3.2MP</Text>
            <Text style={styles.ccd_text}>{ccd_stamp_text}</Text>
          </View>
        )}

        {show_overlays && preset.has_date_stamp && (
          <Text pointerEvents="none" style={styles.quartz_stamp}>
            {stamp_text}
          </Text>
        )}
      </View>
    );
  },
);

const mono_font = Platform.select({
  ios: 'Courier',
  android: 'monospace',
  default: 'monospace',
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#141715',
  },
  fallback: {
    flex: 1,
    backgroundColor: '#141715',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  fallback_text: {
    color: '#F2F1EC',
    fontSize: 15,
    fontWeight: '600',
  },
  polaroid_guide: {
    borderWidth: 14,
    borderBottomWidth: 68,
    borderColor: 'rgba(255, 253, 249, 0.92)',
    borderRadius: 12,
  },
  polaroid_live_badge: {
    position: 'absolute',
    top: 96,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '75%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 253, 249, 0.92)',
  },
  polaroid_live_caption: {
    flexShrink: 1,
    fontFamily: 'Nunito',
    fontSize: 12,
    fontWeight: '800',
    color: '#2B241F',
  },
  polaroid_live_sticker: {
    width: 24,
    height: 24,
  },
  ccd_hud: {
    position: 'absolute',
    top: 84,
    left: 18,
    right: 18,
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
    bottom: 180,
    right: 22,
    fontFamily: mono_font,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: '#FFB862',
    textShadowColor: 'rgba(235, 96, 28, 0.82)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6,
  },
});
