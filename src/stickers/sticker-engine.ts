import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  ClipOp,
  FilterMode,
  ImageFormat,
  MipmapMode,
  Skia,
  TileMode,
  type SkRuntimeEffect,
} from '@shopify/react-native-skia';
import { extractSubjectCutout } from '../../modules/subject-cutout';
import type { StickerBorderStyle } from './sticker-types';

const max_cutout_input_dimension = 1024;
export const custom_sticker_canvas_size = 512;

export interface StickerBorderMetrics {
  border_px: number;
  shadow_dy: number;
  shadow_sigma: number;
  pad_px: number;
}

export function getStickerBorderMetrics(
  border: StickerBorderStyle,
  canvas_size: number,
): StickerBorderMetrics {
  const scale = canvas_size / custom_sticker_canvas_size;
  if (border === 'clean') {
    return {
      border_px: 0,
      shadow_dy: 6 * scale,
      shadow_sigma: 10 * scale,
      pad_px: 26 * scale,
    };
  }
  if (border === 'thick') {
    return {
      border_px: 26 * scale,
      shadow_dy: 8 * scale,
      shadow_sigma: 12 * scale,
      pad_px: 52 * scale,
    };
  }
  return {
    border_px: 15 * scale,
    shadow_dy: 7 * scale,
    shadow_sigma: 11 * scale,
    pad_px: 40 * scale,
  };
}

export function fitImageInPaddedBox(
  img_w: number,
  img_h: number,
  box_size: number,
  pad_px: number,
): { x: number; y: number; width: number; height: number } {
  const inner = Math.max(1, box_size - pad_px * 2);
  const safe_w = Math.max(1, img_w);
  const safe_h = Math.max(1, img_h);
  const scale = Math.min(inner / safe_w, inner / safe_h);
  const width = safe_w * scale;
  const height = safe_h * scale;
  return {
    x: (box_size - width) / 2,
    y: (box_size - height) / 2,
    width,
    height,
  };
}

// Single-pass radial alpha dilation producing a smooth warm-white vinyl die-cut border
// around transparent subject cutouts. Out-of-bounds pixels always return alpha 0.
export const die_cut_shader_sksl = `
uniform shader u_image;
uniform float4 u_dst_rect;
uniform float2 u_img_size;
uniform float u_border_px;

half4 sampleLocal(float2 p) {
  float2 local = (p - u_dst_rect.xy) / max(u_dst_rect.zw, float2(1.0));
  if (local.x < 0.0 || local.x > 1.0 || local.y < 0.0 || local.y > 1.0) {
    return half4(0.0);
  }
  return u_image.eval(local * u_img_size);
}

half4 main(float2 fragCoord) {
  half4 fg = sampleLocal(fragCoord);
  if (u_border_px <= 0.5) {
    return fg;
  }

  float max_a = float(fg.a);
  if (max_a < 0.99) {
    // 16 evenly spaced directions x 2 rings give a smooth rounded sticker outline.
    const float two_pi = 6.2831853;
    for (int i = 0; i < 16; i++) {
      float angle = float(i) * (two_pi / 16.0);
      float2 dir = float2(cos(angle), sin(angle));
      float a_outer = float(sampleLocal(fragCoord + dir * u_border_px).a);
      float a_mid = float(sampleLocal(fragCoord + dir * (u_border_px * 0.55)).a);
      max_a = max(max_a, max(a_outer, a_mid));
    }
  }

  float edge = smoothstep(0.28, 0.62, max_a);
  half3 vinyl = half3(1.0, 0.992, 0.976); // #FFFDF9 warm matte white
  half3 rgb = mix(vinyl * half(edge), fg.rgb, fg.a);
  float out_a = max(float(fg.a), edge);
  return half4(rgb, half(out_a));
}
`;

let cached_die_cut_effect: SkRuntimeEffect | null = null;
let die_cut_attempted = false;

export function getDieCutRuntimeEffect(): SkRuntimeEffect | null {
  if (die_cut_attempted) return cached_die_cut_effect;
  die_cut_attempted = true;
  try {
    cached_die_cut_effect = Skia.RuntimeEffect.Make(die_cut_shader_sksl);
  } catch (error) {
    console.warn('[stickers] Failed to compile die-cut shader:', error);
    cached_die_cut_effect = null;
  }
  return cached_die_cut_effect;
}

export function deleteTempStickerFile(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort temp cleanup.
  }
}

export interface PreparedStickerCutout {
  uri: string;
  cutout_applied: boolean;
  reason?: string;
  temp_uris: string[];
}

export async function prepareStickerCutout(source_uri: string): Promise<PreparedStickerCutout> {
  const context = ImageManipulator.manipulate(source_uri, {
    maxWidth: max_cutout_input_dimension,
    maxHeight: max_cutout_input_dimension,
  });
  const ref = await context.renderAsync();
  const normalized = await ref.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.92,
  });

  const cutout = await extractSubjectCutout(normalized.uri);
  if (cutout.cutout_applied && cutout.uri !== normalized.uri) {
    deleteTempStickerFile(normalized.uri);
    return {
      uri: cutout.uri,
      cutout_applied: true,
      temp_uris: [cutout.uri],
    };
  }

  return {
    uri: normalized.uri,
    cutout_applied: false,
    reason: cutout.reason,
    temp_uris: [normalized.uri],
  };
}

export async function exportCustomStickerPng(input: {
  uri: string;
  cutout_applied: boolean;
  border: StickerBorderStyle;
}): Promise<Uint8Array> {
  const size = custom_sticker_canvas_size;
  const metrics = getStickerBorderMetrics(input.border, size);

  const source_file = new File(input.uri);
  const bytes = await source_file.bytes();
  const data = Skia.Data.fromBytes(bytes);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) {
    throw new Error('Could not decode photo for sticker export.');
  }

  const surface = Skia.Surface.MakeOffscreen(size, size);
  if (!surface) {
    image.dispose();
    throw new Error('Could not allocate graphics surface for sticker export.');
  }

  try {
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color('rgba(0,0,0,0)'));

    const shadow_filter = Skia.ImageFilter.MakeDropShadow(
      0,
      metrics.shadow_dy,
      metrics.shadow_sigma,
      metrics.shadow_sigma,
      Skia.Color('rgba(43, 36, 31, 0.28)'),
    );

    if (input.cutout_applied) {
      const dst = fitImageInPaddedBox(image.width(), image.height(), size, metrics.pad_px);
      const effect = getDieCutRuntimeEffect();
      if (effect) {
        const image_shader = image.makeShaderOptions(
          TileMode.Clamp,
          TileMode.Clamp,
          FilterMode.Linear,
          MipmapMode.None,
        );
        const sticker_shader = effect.makeShaderWithChildren(
          [
            dst.x,
            dst.y,
            dst.width,
            dst.height,
            image.width(),
            image.height(),
            metrics.border_px,
          ],
          [image_shader],
        );
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setShader(sticker_shader);
        paint.setImageFilter(shadow_filter);
        canvas.drawRect(Skia.XYWHRect(0, 0, size, size), paint);
        sticker_shader.dispose();
        image_shader.dispose();
      } else {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setImageFilter(shadow_filter);
        canvas.drawImageRect(
          image,
          Skia.XYWHRect(0, 0, image.width(), image.height()),
          Skia.XYWHRect(dst.x, dst.y, dst.width, dst.height),
          paint,
        );
      }
    } else {
      // Cozy squircle photo-badge fallback when subject cutout is unavailable or finds no subject.
      const badge_pad = Math.round(metrics.border_px + metrics.shadow_sigma * 2 + 8);
      const badge_size = Math.max(64, size - badge_pad * 2);
      const badge_x = (size - badge_size) / 2;
      const badge_y = (size - badge_size) / 2 - metrics.shadow_dy * 0.35;
      const outer_radius = badge_size * 0.28;

      if (metrics.border_px > 0) {
        const border_paint = Skia.Paint();
        border_paint.setAntiAlias(true);
        border_paint.setColor(Skia.Color('#FFFDF9'));
        border_paint.setImageFilter(shadow_filter);
        const outer_rect = Skia.RRectXY(
          Skia.XYWHRect(
            badge_x - metrics.border_px,
            badge_y - metrics.border_px,
            badge_size + metrics.border_px * 2,
            badge_size + metrics.border_px * 2,
          ),
          outer_radius + metrics.border_px * 0.65,
          outer_radius + metrics.border_px * 0.65,
        );
        canvas.drawRRect(outer_rect, border_paint);
      }

      const inner_rrect = Skia.RRectXY(
        Skia.XYWHRect(badge_x, badge_y, badge_size, badge_size),
        outer_radius,
        outer_radius,
      );

      if (metrics.border_px === 0) {
        const shadow_paint = Skia.Paint();
        shadow_paint.setAntiAlias(true);
        shadow_paint.setColor(Skia.Color('#FFFDF9'));
        shadow_paint.setImageFilter(shadow_filter);
        canvas.drawRRect(inner_rrect, shadow_paint);
      }

      const side = Math.min(image.width(), image.height());
      const src_x = (image.width() - side) / 2;
      const src_y = (image.height() - side) / 2;

      const photo_paint = Skia.Paint();
      photo_paint.setAntiAlias(true);

      canvas.save();
      canvas.clipRRect(inner_rrect, ClipOp.Intersect, true);
      canvas.drawImageRect(
        image,
        Skia.XYWHRect(src_x, src_y, side, side),
        Skia.XYWHRect(badge_x, badge_y, badge_size, badge_size),
        photo_paint,
      );
      canvas.restore();
    }

    surface.flush();
    const snapshot = surface.makeImageSnapshot();
    const png_bytes = snapshot.encodeToBytes(ImageFormat.PNG, 100);
    snapshot.dispose();
    return png_bytes;
  } finally {
    image.dispose();
  }
}
