import { Image as RNImage } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  FilterMode,
  FontWeight,
  ImageFormat,
  MipmapMode,
  Skia,
  TileMode,
  type SkCanvas,
  type SkTypeface,
} from '@shopify/react-native-skia';
import { getInstantSticker } from './instant-stickers';
import {
  clampStickerCenterPx,
  clampStickerScale,
  isValidStickerPlacement,
} from './sticker-placement';
import {
  buildLensUniformArray,
  formatCcdDateStamp,
  formatQuartzDateStamp,
  formatShortPrintDate,
  getLensPreset,
  isCleanLens,
} from './lens-presets';
import { getLensRuntimeEffect } from './lens-shader';
import type { LensExportInput, LensExportResult } from './lens-types';

const max_export_dimension = 2048;
const export_jpeg_quality = 88;

export async function normalizePhotoForLens(
  source_uri: string,
  max_dimension = max_export_dimension,
): Promise<{ uri: string; width: number; height: number }> {
  const context = ImageManipulator.manipulate(source_uri, {
    maxWidth: max_dimension,
    maxHeight: max_dimension,
  });
  const image_ref = await context.renderAsync();
  const saved = await image_ref.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.92,
  });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

export function deleteTempLensFile(uri: string | null | undefined) {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cache cleanup only.
  }
}

function resolveSystemTypeface(monospace = false): SkTypeface | null {
  try {
    const mgr = Skia.FontMgr.System();
    const style = { weight: monospace ? FontWeight.Bold : FontWeight.SemiBold };
    if (monospace) {
      return mgr.matchFamilyStyle('Courier', style) ?? mgr.matchFamilyStyle('monospace', style) ?? null;
    }
    return mgr.matchFamilyStyle('Helvetica', style) ?? mgr.matchFamilyStyle('sans-serif', style) ?? null;
  } catch {
    return null;
  }
}

function drawCenteredText(
  canvas: SkCanvas,
  text: string,
  center_x: number,
  baseline_y: number,
  font_size: number,
  color_hex: string,
  monospace = false,
) {
  const typeface = resolveSystemTypeface(monospace);
  if (!typeface) return;
  try {
    const font = Skia.Font(typeface, font_size);
    const paint = Skia.Paint();
    paint.setColor(Skia.Color(color_hex));
    paint.setAntiAlias(true);
    const measured = font.measureText(text);
    canvas.drawText(text, center_x - measured.width / 2, baseline_y, paint, font);
  } catch {
    // Skip text overlay gracefully if system typeface rendering is unavailable.
  }
}

function drawRightAlignedText(
  canvas: SkCanvas,
  text: string,
  right_x: number,
  baseline_y: number,
  font_size: number,
  color_hex: string,
  shadow_color_hex: string,
) {
  const typeface = resolveSystemTypeface(true);
  if (!typeface) return;
  try {
    const font = Skia.Font(typeface, font_size);
    const measured = font.measureText(text);
    const x = right_x - measured.width;

    const shadow_paint = Skia.Paint();
    shadow_paint.setColor(Skia.Color(shadow_color_hex));
    shadow_paint.setAntiAlias(true);
    canvas.drawText(text, x + Math.max(1, font_size * 0.06), baseline_y + Math.max(1, font_size * 0.06), shadow_paint, font);

    const paint = Skia.Paint();
    paint.setColor(Skia.Color(color_hex));
    paint.setAntiAlias(true);
    canvas.drawText(text, x, baseline_y, paint, font);
  } catch {
    // Skip stamp gracefully if font rendering fails.
  }
}

export async function exportLensedPhoto(input: LensExportInput): Promise<LensExportResult> {
  if (isCleanLens(input.lens_id, input.params)) {
    return {
      uri: input.source_uri,
      width: 0,
      height: 0,
      lens_id: 'clean',
      is_temp: false,
    };
  }

  const effect = getLensRuntimeEffect();
  if (!effect) {
    throw new Error('Could not initialize camera lens shader on this device.');
  }

  const source_file = new File(input.source_uri);
  const bytes = await source_file.bytes();
  const data = Skia.Data.fromBytes(bytes);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) {
    throw new Error('Could not decode photo for lens processing.');
  }

  const preset = getLensPreset(input.lens_id);
  const photo_w = image.width();
  const photo_h = image.height();

  const side_pad = preset.has_polaroid_frame ? Math.round(photo_w * 0.045) : 0;
  const top_pad = preset.has_polaroid_frame ? Math.round(photo_w * 0.045) : 0;
  const bottom_pad = preset.has_polaroid_frame ? Math.round(photo_w * 0.165) : 0;

  const out_w = photo_w + side_pad * 2;
  const out_h = photo_h + top_pad + bottom_pad;

  const surface = Skia.Surface.MakeOffscreen(out_w, out_h);
  if (!surface) {
    throw new Error('Could not allocate graphics surface for lens export.');
  }

  const canvas = surface.getCanvas();

  if (preset.has_polaroid_frame) {
    const bg_paint = Skia.Paint();
    bg_paint.setColor(Skia.Color('#FFFDF9'));
    canvas.drawRect(Skia.XYWHRect(0, 0, out_w, out_h), bg_paint);
  }

  const image_shader = image.makeShaderOptions(
    TileMode.Clamp,
    TileMode.Clamp,
    FilterMode.Linear,
    MipmapMode.None,
  );
  const uniforms = buildLensUniformArray(photo_w, photo_h, input.params);
  const lens_shader = effect.makeShaderWithChildren(uniforms, [image_shader]);

  const paint = Skia.Paint();
  paint.setShader(lens_shader);

  canvas.save();
  if (preset.has_polaroid_frame) {
    canvas.translate(side_pad, top_pad);
  }
  canvas.drawRect(Skia.XYWHRect(0, 0, photo_w, photo_h), paint);

  if (preset.has_date_stamp) {
    const stamp_text = formatQuartzDateStamp(input.captured_at);
    const stamp_size = Math.max(18, Math.round(photo_w * 0.036));
    drawRightAlignedText(
      canvas,
      stamp_text,
      photo_w - Math.round(photo_w * 0.05),
      photo_h - Math.round(photo_h * 0.045),
      stamp_size,
      '#FFB862',
      'rgba(235, 96, 28, 0.8)',
    );
  }

  if (preset.has_ccd_hud) {
    const stamp_text = formatCcdDateStamp(input.captured_at);
    const stamp_size = Math.max(16, Math.round(photo_w * 0.03));
    drawRightAlignedText(
      canvas,
      stamp_text,
      photo_w - Math.round(photo_w * 0.045),
      Math.round(photo_h * 0.06),
      stamp_size,
      '#F2F8FF',
      'rgba(0, 0, 0, 0.72)',
    );
  }

  canvas.restore();

  if (preset.has_polaroid_frame) {
    const trimmed_note = input.caption?.trim() || '';
    const trimmed_trip = input.trip_name?.trim() || '';
    const formatted_date = formatShortPrintDate(input.captured_at);
    const label = trimmed_note || formatted_date;
    const subtitle = trimmed_trip || (trimmed_note ? formatted_date : '');
    const title_size = Math.max(18, Math.round(photo_w * 0.034));
    const sub_size = Math.max(13, Math.round(photo_w * 0.024));
    const footer_top = top_pad + photo_h;
    drawCenteredText(
      canvas,
      label,
      out_w / 2,
      subtitle ? footer_top + Math.round(bottom_pad * 0.46) : footer_top + Math.round(bottom_pad * 0.56),
      title_size,
      '#2B241F',
      false,
    );
    if (subtitle) {
      drawCenteredText(
        canvas,
        subtitle,
        out_w / 2,
        footer_top + Math.round(bottom_pad * 0.74),
        sub_size,
        '#75685D',
        false,
      );
    }
  }

  // Draw up to 2 stickers on ANY lens/filter (not limited to Instant Polaroid).
  const is_polaroid = Boolean(preset.has_polaroid_frame);
  const sticker_slots = [
    {
      id: input.instant_sticker,
      source: input.instant_sticker_source ?? getInstantSticker(input.instant_sticker).source,
      placement: input.instant_sticker_placement,
      default_x: (sticker_size: number) => out_w - side_pad - Math.round(sticker_size * 0.52),
      default_y: (sticker_size: number) =>
        is_polaroid
          ? out_h - bottom_pad + Math.round(bottom_pad * 0.42)
          : out_h - side_pad - Math.round(sticker_size * 0.6),
      rotation: -8,
    },
    {
      id: input.instant_sticker_2,
      source:
        input.instant_sticker_2_source ??
        (input.instant_sticker_2 ? getInstantSticker(input.instant_sticker_2).source : undefined),
      placement: input.instant_sticker_placement_2,
      default_x: (sticker_size: number) => side_pad + Math.round(sticker_size * 0.52),
      default_y: (sticker_size: number) =>
        is_polaroid
          ? out_h - bottom_pad + Math.round(bottom_pad * 0.42)
          : out_h - side_pad - Math.round(sticker_size * 0.6),
      rotation: 7,
    },
  ];

  for (const slot of sticker_slots) {
    if (!slot.source) continue;
    try {
      const sticker_uri =
        typeof slot.source === 'number'
          ? RNImage.resolveAssetSource(slot.source)?.uri
          : slot.source.uri;
      if (!sticker_uri) continue;
      const sticker_data = await Skia.Data.fromURI(sticker_uri);
      const sticker_image = Skia.Image.MakeImageFromEncoded(sticker_data);
      if (!sticker_image) continue;
      const base_sticker_size = is_polaroid
        ? Math.min(out_w * 0.2, bottom_pad * 1.15)
        : Math.round(out_w * 0.19);
      const sticker_scale = clampStickerScale(slot.placement?.scale);
      const sticker_size = Math.round(base_sticker_size * sticker_scale);
      const raw_center_x = isValidStickerPlacement(slot.placement)
        ? slot.placement.x * out_w
        : slot.default_x(sticker_size);
      const raw_center_y = isValidStickerPlacement(slot.placement)
        ? slot.placement.y * out_h
        : slot.default_y(sticker_size);
      const clamped_center = clampStickerCenterPx(
        raw_center_x,
        raw_center_y,
        out_w,
        out_h,
        sticker_size,
      );
      const sticker_paint = Skia.Paint();
      sticker_paint.setAntiAlias(true);
      canvas.save();
      canvas.translate(clamped_center.x, clamped_center.y);
      canvas.rotate(slot.rotation, 0, 0);
      canvas.drawImageRect(
        sticker_image,
        Skia.XYWHRect(0, 0, sticker_image.width(), sticker_image.height()),
        Skia.XYWHRect(-sticker_size / 2, -sticker_size / 2, sticker_size, sticker_size),
        sticker_paint,
      );
      canvas.restore();
      sticker_image.dispose();
    } catch (sticker_error) {
      console.warn('[lenses] Could not draw sticker:', sticker_error);
    }
  }

  surface.flush();
  const snapshot = surface.makeImageSnapshot();
  const jpeg_bytes = snapshot.encodeToBytes(ImageFormat.JPEG, export_jpeg_quality);

  const temp_file = new File(Paths.cache, `lens-${randomUUID()}.jpg`);
  temp_file.create({ overwrite: true });
  await temp_file.write(jpeg_bytes);

  return {
    uri: temp_file.uri,
    width: out_w,
    height: out_h,
    lens_id: input.lens_id,
    is_temp: true,
  };
}
