import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export type ThemeMode = 'light' | 'dark';

export interface ColorTokens {
  background: string;
  surface: string;
  surface_subtle: string;
  text_primary: string;
  text_muted: string;
  border: string;
  accent: string;
  accent_lip: string;
  accent_ink: string;
  accent_soft: string;
  success: string;
  success_soft: string;
  destructive: string;
  destructive_soft: string;
  cover_apricot: string;
  cover_sage: string;
  cover_oat: string;
  scrim: string;
}

export const color_tokens: Record<ThemeMode, ColorTokens> = {
  light: {
    background: '#F8F2E8',
    surface: '#FFFDF9',
    surface_subtle: '#F1E8DA',
    text_primary: '#2B241F',
    text_muted: '#75685D',
    border: '#E8DCCB',
    accent: '#D46D44',
    accent_lip: '#AD4F2C',
    accent_ink: '#FFFFFF',
    accent_soft: '#FBE5DA',
    success: '#537356',
    success_soft: '#E3EFE1',
    destructive: '#C24141',
    destructive_soft: '#FAE6E4',
    cover_apricot: '#F7DFCF',
    cover_sage: '#DCEAD7',
    cover_oat: '#F4E8C8',
    scrim: 'rgba(43, 36, 31, 0.36)',
  },
  dark: {
    background: '#1B1917',
    surface: '#26221E',
    surface_subtle: '#322C27',
    text_primary: '#F7F1E8',
    text_muted: '#B0A396',
    border: '#3D352E',
    accent: '#E68A62',
    accent_lip: '#B55B36',
    accent_ink: '#21140E',
    accent_soft: '#422A1F',
    success: '#89B38C',
    success_soft: '#223124',
    destructive: '#E87373',
    destructive_soft: '#3B2020',
    cover_apricot: '#423026',
    cover_sage: '#2A382B',
    cover_oat: '#3B3424',
    scrim: 'rgba(0, 0, 0, 0.56)',
  },
};

export const spacing_scale = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius_scale = {
  chip: 999,
  input: 16,
  button: 22,
  card: 24,
  sheet: 28,
  full: 999,
} as const;

export const type_scale: Record<
  'display' | 'title' | 'heading' | 'body' | 'label' | 'caption',
  TextStyle
> = {
  display: {
    fontFamily: 'Nunito',
    fontSize: 30,
    lineHeight: 35,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  title: {
    fontFamily: 'Nunito',
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  heading: {
    fontFamily: 'Nunito',
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '800',
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
  },
  label: {
    fontFamily: 'Nunito',
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
  },
  caption: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
};

export const font_scale_bounds = {
  chrome: 1.35,
  body: 1.6,
} as const;

export const elevation_tokens: Record<'none' | 'floating', ViewStyle> = {
  none: {
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  floating: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#2B241F',
      shadowOpacity: 0.12,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 5 },
    },
    android: {
      elevation: 3,
    },
    default: {
      shadowColor: '#2B241F',
      shadowOpacity: 0.1,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 5 },
    },
  }),
};

export const motion_tokens = {
  press_in_ms: 85,
  panel_enter_ms: 210,
  panel_exit_ms: 120,
} as const;

export interface ThemeTokens {
  mode: ThemeMode;
  is_dark: boolean;
  colors: ColorTokens;
  spacing: typeof spacing_scale;
  radius: typeof radius_scale;
  type: typeof type_scale;
  font_scale_bounds: typeof font_scale_bounds;
  elevation: typeof elevation_tokens;
  motion: typeof motion_tokens;
}

export function getThemeTokens(mode: ThemeMode): ThemeTokens {
  return {
    mode,
    is_dark: mode === 'dark',
    colors: color_tokens[mode],
    spacing: spacing_scale,
    radius: radius_scale,
    type: type_scale,
    font_scale_bounds,
    elevation: elevation_tokens,
    motion: motion_tokens,
  };
}
