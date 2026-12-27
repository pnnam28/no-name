import type { CameraLensId, LensParams, LensPreset } from './lens-types';

export const max_fade_param = 0.34;

export const clean_lens_params: LensParams = {
  fisheye: 0,
  ca: 0,
  glow: 0,
  grain: 0,
  vignette: 0,
  leak: 0,
  pixel: 0,
  warmth: 0,
  fade: 0,
  sat: 1,
  contrast: 1,
  green_shadow: 0,
};

export const camera_lens_presets: readonly LensPreset[] = [
  {
    id: 'clean',
    label: 'Standard',
    tag: 'Native',
    description: 'Untouched camera output — crisp glass with zero distortion.',
    ring_color: '#B0A396',
    primary: { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
    params: { ...clean_lens_params },
  },
  {
    id: 'fisheye',
    label: 'Fisheye',
    tag: 'Optical',
    description: 'Wide-barrel distortion, subtle RGB edge fringing, and dark lens vignette.',
    ring_color: '#D46D44',
    primary: { key: 'fisheye', label: 'Barrel', min: 0, max: 100 },
    params: {
      fisheye: 0.78,
      ca: 0.48,
      glow: 0.12,
      grain: 0.08,
      vignette: 0.68,
      leak: 0,
      pixel: 0,
      warmth: 0.06,
      fade: 0.03,
      sat: 1.08,
      contrast: 1.06,
      green_shadow: 0,
    },
  },
  {
    id: 'fisheye_circle',
    label: 'Circle',
    tag: 'Optical',
    description: '1:1 normal center with gentle wide-angle rim inside a dark matte barrel.',
    ring_color: '#3F4742',
    primary: { key: 'vignette', label: 'Rim', min: 0, max: 100 },
    params: {
      fisheye: -0.5,
      ca: 0.48,
      glow: 0.16,
      grain: 0.18,
      vignette: 0.42,
      leak: 0,
      pixel: 0,
      warmth: 0.07,
      fade: 0.08,
      sat: 0.96,
      contrast: 0.98,
      green_shadow: 0.14,
    },
  },
  {
    id: 'tokyo90s',
    label: "Tokyo '90s",
    tag: 'Neon Film',
    description: 'Cool emerald-teal shadows, neon halation glow, crisp contrast, and quartz date stamp.',
    ring_color: '#46A89D',
    primary: { key: 'glow', label: 'Halation', min: 0, max: 100 },
    params: {
      fisheye: 0.08,
      ca: 0.28,
      glow: 0.72,
      grain: 0.32,
      vignette: 0.42,
      leak: 0.14,
      pixel: 0,
      warmth: -0.18,
      fade: 0.08,
      sat: 1.12,
      contrast: 1.14,
      green_shadow: 0.55,
    },
    has_date_stamp: true,
  },
  {
    id: 'retro',
    label: "Retro '78",
    tag: 'Vintage',
    description: 'Warm amber vintage print with heavy grain, matte fade, soft light leak, and date stamp.',
    ring_color: '#C8834B',
    primary: { key: 'grain', label: 'Grain', min: 0, max: 100 },
    params: {
      fisheye: 0.12,
      ca: 0.18,
      glow: 0.28,
      grain: 0.52,
      vignette: 0.56,
      leak: 0.48,
      pixel: 0,
      warmth: 0.32,
      fade: 0.28,
      sat: 0.86,
      contrast: 0.9,
      green_shadow: 0.1,
    },
    has_date_stamp: true,
  },
  {
    id: 'disposable',
    label: "Disp '98",
    tag: 'Film',
    description: 'Classic 35mm disposable look: green shadows, grain, corner light leak, and date stamp.',
    ring_color: '#6F9968',
    primary: { key: 'leak', label: 'Light Leak', min: 0, max: 100 },
    params: {
      fisheye: 0.18,
      ca: 0.22,
      glow: 0.22,
      grain: 0.42,
      vignette: 0.46,
      leak: 0.65,
      pixel: 0,
      warmth: 0.12,
      fade: 0.16,
      sat: 0.94,
      contrast: 0.95,
      green_shadow: 0.42,
    },
    has_date_stamp: true,
  },
  {
    id: 'promist',
    label: 'Pro-Mist',
    tag: 'Cinema',
    description: 'Soft diffusion glass that wraps bright lights and sunsets in warm halation glow.',
    ring_color: '#E5B26B',
    primary: { key: 'glow', label: 'Halation', min: 0, max: 100 },
    params: {
      fisheye: 0,
      ca: 0.1,
      glow: 0.82,
      grain: 0.16,
      vignette: 0.28,
      leak: 0,
      pixel: 0,
      warmth: 0.16,
      fade: 0.12,
      sat: 0.98,
      contrast: 0.92,
      green_shadow: 0,
    },
  },
  {
    id: 'ccd',
    label: 'CCD 2004',
    tag: 'Digicam',
    description: 'Early-2000s pocket digicam: soft micro-pixels, cool-cyan tone, noise, and HUD stamp.',
    ring_color: '#5C8EA8',
    primary: { key: 'pixel', label: 'Softness', min: 0, max: 100 },
    params: {
      fisheye: 0.06,
      ca: 0.2,
      glow: 0.4,
      grain: 0.36,
      vignette: 0.24,
      leak: 0,
      pixel: 0.58,
      warmth: -0.14,
      fade: 0.06,
      sat: 1.06,
      contrast: 1.12,
      green_shadow: 0.12,
    },
    has_ccd_hud: true,
  },
  {
    id: 'prism',
    label: 'Prism',
    tag: 'Creative',
    description: 'Playful chromatic glass split with edge RGB separation and dreamy flare.',
    ring_color: '#C96F8A',
    primary: { key: 'ca', label: 'RGB Split', min: 0, max: 100 },
    params: {
      fisheye: 0.16,
      ca: 0.85,
      glow: 0.45,
      grain: 0.14,
      vignette: 0.3,
      leak: 0.28,
      pixel: 0,
      warmth: 0.06,
      fade: 0.08,
      sat: 1.1,
      contrast: 1.02,
      green_shadow: 0,
    },
  },
  {
    id: 'instant',
    label: 'Instant',
    tag: 'Print',
    description: 'Faded warm instant-print tone framed inside a classic cream Polaroid border.',
    ring_color: '#E8DCCB',
    primary: { key: 'fade', label: 'Fade', min: 0, max: 100 },
    params: {
      fisheye: 0.04,
      ca: 0.14,
      glow: 0.32,
      grain: 0.28,
      vignette: 0.42,
      leak: 0.18,
      pixel: 0,
      warmth: 0.18,
      fade: 0.24,
      sat: 0.88,
      contrast: 0.92,
      green_shadow: 0.18,
    },
    has_polaroid_frame: true,
  },
];

export const default_lens_id: CameraLensId = 'clean';

export function getLensPreset(lens_id: CameraLensId | string | null | undefined): LensPreset {
  if (!lens_id) return camera_lens_presets[0];
  return camera_lens_presets.find((preset) => preset.id === lens_id) ?? camera_lens_presets[0];
}

export function cloneLensParams(params: LensParams): LensParams {
  return { ...params };
}

const lens_param_keys: readonly (keyof LensParams)[] = [
  'fisheye',
  'ca',
  'glow',
  'grain',
  'vignette',
  'leak',
  'pixel',
  'warmth',
  'fade',
  'sat',
  'contrast',
  'green_shadow',
];

export function hydrateLensParams(
  lens_id: CameraLensId | string | null | undefined,
  raw_params: Record<string, unknown> | null | undefined,
): LensParams {
  const base = cloneLensParams(getLensPreset(lens_id).params);
  if (!raw_params || typeof raw_params !== 'object') {
    return base;
  }
  for (const key of lens_param_keys) {
    const value = raw_params[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      base[key] = value;
    }
  }
  return base;
}

export function clampUnit(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

export function getPrimarySliderPercent(preset: LensPreset, params: LensParams): number {
  const key = preset.primary.key;
  const raw = key === 'fade' ? params.fade / max_fade_param : params[key];
  const clamped = Math.max(preset.primary.min, Math.min(preset.primary.max, Math.round(raw * 100)));
  return Number.isFinite(clamped) ? clamped : 0;
}

export function applyPrimarySliderPercent(
  preset: LensPreset,
  params: LensParams,
  percent: number,
): LensParams {
  const bounded = Math.max(preset.primary.min, Math.min(preset.primary.max, percent));
  const unit = clampUnit(bounded / 100);
  const key = preset.primary.key;
  const next: LensParams = { ...params };
  if (key === 'fade') {
    next.fade = unit * max_fade_param;
  } else {
    next[key] = unit;
  }
  if (key === 'fisheye') {
    next.ca = unit * 0.6;
  }
  return next;
}

export function isCleanLens(lens_id: CameraLensId, params: LensParams): boolean {
  const preset = getLensPreset(lens_id);
  if (preset.has_polaroid_frame || preset.has_date_stamp || preset.has_ccd_hud) {
    return false;
  }
  if (lens_id === 'clean' && Math.abs(params.vignette) < 0.005) {
    return true;
  }
  return (
    Math.abs(params.fisheye) < 0.005 &&
    Math.abs(params.ca) < 0.005 &&
    Math.abs(params.glow) < 0.005 &&
    Math.abs(params.grain) < 0.005 &&
    Math.abs(params.vignette) < 0.005 &&
    Math.abs(params.leak) < 0.005 &&
    Math.abs(params.pixel) < 0.005 &&
    Math.abs(params.warmth) < 0.005 &&
    Math.abs(params.fade) < 0.005 &&
    Math.abs(params.sat - 1) < 0.005 &&
    Math.abs(params.contrast - 1) < 0.005 &&
    Math.abs(params.green_shadow) < 0.005
  );
}

export function formatQuartzDateStamp(iso_date?: string | null): string {
  const parsed = iso_date ? new Date(iso_date) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const yy = String(date.getFullYear() % 100).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `'${yy} ${mm} ${dd}`;
}

export function formatCcdDateStamp(iso_date?: string | null): string {
  const parsed = iso_date ? new Date(iso_date) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}/${mm}/${dd}`;
}

export function formatShortPrintDate(iso_date?: string | null): string {
  const parsed = iso_date ? new Date(iso_date) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// Flat float array matching the exact declaration order in lens_shader_sksl (14 floats).
export function buildLensUniformArray(
  width: number,
  height: number,
  params: LensParams,
): number[] {
  const safe_w = Number.isFinite(width) && width > 0 ? width : 1;
  const safe_h = Number.isFinite(height) && height > 0 ? height : 1;
  const finite = (n: number, fallback = 0) => (Number.isFinite(n) ? n : fallback);
  return [
    safe_w,
    safe_h,
    finite(params.fisheye),
    finite(params.ca),
    finite(params.glow),
    finite(params.grain),
    finite(params.vignette),
    finite(params.leak),
    finite(params.pixel),
    finite(params.warmth),
    finite(params.fade),
    finite(params.sat, 1),
    finite(params.contrast, 1),
    finite(params.green_shadow),
  ];
}

export function buildLensUniformObject(
  width: number,
  height: number,
  params: LensParams,
) {
  const arr = buildLensUniformArray(width, height, params);
  return {
    u_res: [arr[0], arr[1]] as [number, number],
    u_fisheye: arr[2],
    u_ca: arr[3],
    u_glow: arr[4],
    u_grain: arr[5],
    u_vignette: arr[6],
    u_leak: arr[7],
    u_pixel: arr[8],
    u_warmth: arr[9],
    u_fade: arr[10],
    u_sat: arr[11],
    u_contrast: arr[12],
    u_green_shadow: arr[13],
  };
}
