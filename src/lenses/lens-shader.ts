import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

// Single-pass SkSL uber-shader powering all optical & film lenses (14 floats total).
// Shared between live preview, review canvas, and offscreen JPEG export.
export const lens_shader_sksl = `
uniform shader u_image;
uniform float2 u_res;
uniform float u_fisheye;
uniform float u_ca;
uniform float u_glow;
uniform float u_grain;
uniform float u_vignette;
uniform float u_leak;
uniform float u_pixel;
uniform float u_warmth;
uniform float u_fade;
uniform float u_sat;
uniform float u_contrast;
uniform float u_green_shadow;

float hash21(float2 p) {
  return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
}

float2 fisheyeUv(float2 uv, float strength) {
  float2 c = uv - 0.5;
  float r2 = dot(c, c);
  float k = strength * 1.45;
  float scale = 1.0 - strength * 0.24;
  return c * (1.0 + k * r2) * scale + 0.5;
}

float3 sampleColor(float2 uv) {
  float2 clamped = clamp(uv, 0.0, 1.0);
  return float3(u_image.eval(clamped * u_res).rgb);
}

float3 sampleBlur(float2 uv, float radius) {
  float3 acc = float3(0.0);
  acc += sampleColor(uv + float2(-radius, -radius));
  acc += sampleColor(uv + float2( radius, -radius));
  acc += sampleColor(uv + float2(-radius,  radius));
  acc += sampleColor(uv + float2( radius,  radius));
  acc += sampleColor(uv + float2(0.0, -radius * 1.3));
  acc += sampleColor(uv + float2(0.0,  radius * 1.3));
  acc += sampleColor(uv + float2(-radius * 1.3, 0.0));
  acc += sampleColor(uv + float2( radius * 1.3, 0.0));
  return acc * 0.125;
}

half4 main(float2 fragCoord) {
  float2 v_uv = clamp(fragCoord / max(u_res, float2(1.0)), 0.0, 1.0);
  float aspect = u_res.y / max(u_res.x, 1.0);
  float is_circle_fish = u_fisheye < -0.01 ? 1.0 : 0.0;
  float circle_mask = 1.0;
  float circle_rim_shade = 1.0;
  float circle_rn = 0.0;
  float2 uv;

  if (is_circle_fish > 0.5) {
    // 1:1 normal center (slope = 1.0 at r=0) with a gentle wide-angle curve toward the outer rim.
    float2 p = (v_uv - 0.5) * float2(1.0, aspect);
    float edge_r = min(0.485, 0.485 * aspect);
    float dist_p = length(p);
    circle_rn = dist_p / max(edge_r, 0.001);

    float k = clamp(abs(u_fisheye), 0.0, 1.0) * 0.34;
    float warped_r = circle_rn * (1.0 + k * circle_rn * circle_rn);
    float2 dir_n = dist_p > 0.0001 ? p / dist_p : float2(0.0);
    float2 circle_uv = dir_n * (warped_r * edge_r);
    uv = float2(circle_uv.x, circle_uv.y / max(aspect, 0.001)) + 0.5;

    // Soft glass rim falloff + crisp dark barrel cutoff outside the circle.
    circle_mask = 1.0 - smoothstep(0.955, 1.01, circle_rn);
    circle_rim_shade = mix(1.0, 0.58, smoothstep(0.76, 1.0, circle_rn));
  } else {
    uv = fisheyeUv(v_uv, u_fisheye);
  }

  if (u_pixel > 0.01) {
    float cells = mix(420.0, 115.0, u_pixel);
    float2 grid = float2(cells, max(cells * aspect, 1.0));
    uv = floor(uv * grid) / grid;
  }

  float oob = is_circle_fish > 0.5
    ? circle_mask
    : ((uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) ? 1.0 : 0.0);
  float2 cuv = clamp(uv, 0.0, 1.0);

  float2 dir = cuv - 0.5;
  float dist = length(dir);
  float3 col;
  if (u_ca > 0.005) {
    float2 ca_off = dir * u_ca * (0.012 + dist * 0.032);
    col.r = sampleColor(cuv + ca_off).r;
    col.g = sampleColor(cuv).g;
    col.b = sampleColor(cuv - ca_off).b;
  } else {
    col = sampleColor(cuv);
  }

  if (u_glow > 0.01) {
    float3 bloom = sampleBlur(cuv, 0.016) * 0.6 + sampleBlur(cuv, 0.036) * 0.4;
    float luma = dot(bloom, float3(0.299, 0.587, 0.114));
    float mask = smoothstep(0.26, 0.85, luma);
    float3 warm_bloom = bloom * float3(1.12, 0.96, 0.84);
    col = col + warm_bloom * mask * u_glow * 0.92;
  }

  col = (col - 0.5) * u_contrast + 0.5;
  col = mix(col, col * 0.82 + float3(0.11, 0.10, 0.09), u_fade);

  col.r += u_warmth * 0.12;
  col.b -= u_warmth * 0.14;

  if (u_green_shadow > 0.01) {
    float lum = dot(col, float3(0.299, 0.587, 0.114));
    float sh = 1.0 - smoothstep(0.0, 0.55, lum);
    col += float3(-0.02, 0.055, 0.015) * sh * u_green_shadow;
  }

  float gray = dot(col, float3(0.299, 0.587, 0.114));
  col = mix(float3(gray), col, u_sat);

  if (u_leak > 0.01) {
    float d1 = clamp(1.0 - length((v_uv - float2(0.05, 0.35)) * float2(1.4, 0.95)), 0.0, 1.0);
    float lk1 = pow(d1, 2.2);
    col += float3(0.95, 0.38, 0.14) * lk1 * u_leak * 0.62;

    float d2 = clamp(1.0 - length((v_uv - float2(0.96, 0.14)) * float2(2.0, 1.8)), 0.0, 1.0);
    float lk2 = pow(d2, 2.6);
    col += float3(0.98, 0.62, 0.22) * lk2 * u_leak * 0.35;
  }

  if (u_grain > 0.01) {
    float g = (hash21(v_uv * 540.0) - 0.5) * u_grain * 0.24;
    col += g;
  }

  if (u_vignette > 0.005) {
    float vig = smoothstep(0.92, 0.28, dist * (0.95 + u_vignette * 0.65));
    col *= mix(1.0, vig, u_vignette * 0.85);
  }
  col *= circle_rim_shade;

  if (is_circle_fish > 0.5) {
    // Very faint dark-charcoal barrel sheen outside the glass ring, matching clip-on lens housing.
    float ring_band = smoothstep(0.98, 1.08, circle_rn) * (1.0 - smoothstep(1.12, 1.48, circle_rn));
    float3 barrel_bg = float3(0.055, 0.058, 0.048) * ring_band;
    col = mix(barrel_bg, clamp(col, 0.0, 1.0), oob);
    return half4(half3(col), 1.0);
  }

  col = clamp(col, 0.0, 1.0) * oob;
  return half4(half3(col), 1.0);
}
`;

let cached_effect: SkRuntimeEffect | null = null;
let compilation_attempted = false;

export function getLensRuntimeEffect(): SkRuntimeEffect | null {
  if (compilation_attempted) return cached_effect;
  compilation_attempted = true;
  try {
    cached_effect = Skia.RuntimeEffect.Make(lens_shader_sksl);
  } catch (error) {
    console.warn('[lenses] Failed to compile SkSL lens shader:', error);
    cached_effect = null;
  }
  return cached_effect;
}
