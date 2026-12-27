export type CameraLensId =
  | 'clean'
  | 'fisheye'
  | 'fisheye_circle'
  | 'disposable'
  | 'tokyo90s'
  | 'retro'
  | 'promist'
  | 'ccd'
  | 'prism'
  | 'instant';

export interface LensParams {
  fisheye: number;
  ca: number;
  glow: number;
  grain: number;
  vignette: number;
  leak: number;
  pixel: number;
  warmth: number;
  fade: number;
  sat: number;
  contrast: number;
  green_shadow: number;
}

export type LensPrimaryParamKey =
  | 'fisheye'
  | 'ca'
  | 'glow'
  | 'grain'
  | 'leak'
  | 'pixel'
  | 'vignette'
  | 'fade';

export interface LensPrimaryControl {
  key: LensPrimaryParamKey;
  label: string;
  min: number; // slider percentage (0..100)
  max: number;
}

export interface LensPreset {
  id: CameraLensId;
  label: string;
  tag: string;
  description: string;
  ring_color: string;
  primary: LensPrimaryControl;
  params: LensParams;
  has_date_stamp?: boolean;
  has_ccd_hud?: boolean;
  has_polaroid_frame?: boolean;
}

export type InstantStickerId = 'none' | 'globe_cam' | 'camera' | 'map' | 'journal';

export interface InstantStickerOption {
  id: InstantStickerId;
  label: string;
  source?: number;
}

export interface LensExportInput {
  source_uri: string;
  lens_id: CameraLensId;
  params: LensParams;
  caption?: string;
  trip_name?: string;
  instant_sticker?: InstantStickerId;
  captured_at?: string;
}

export interface LensExportResult {
  uri: string;
  width: number;
  height: number;
  lens_id: CameraLensId;
  is_temp: boolean;
}
