/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';
import { color_tokens } from '@/theme/tokens';

export const colors = {
  light: {
    text: color_tokens.light.text_primary,
    background: color_tokens.light.background,
    background_element: color_tokens.light.surface,
    background_selected: color_tokens.light.accent_soft,
    text_secondary: color_tokens.light.text_muted,
  },
  dark: {
    text: color_tokens.dark.text_primary,
    background: color_tokens.dark.background,
    background_element: color_tokens.dark.surface,
    background_selected: color_tokens.dark.accent_soft,
    text_secondary: color_tokens.dark.text_muted,
  },
} as const;

export type ThemeColor = keyof typeof colors.light & keyof typeof colors.dark;

export const fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const bottom_tab_inset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const max_content_width = 800;
