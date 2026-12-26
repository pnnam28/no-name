import { colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useOptionalThemePreference } from '@/theme/ThemePreferenceProvider';
import { getThemeTokens, type ThemeMode, type ThemeTokens } from '@/theme/tokens';

export function useResolvedThemeMode(): ThemeMode {
  const color_scheme = useColorScheme();
  const context = useOptionalThemePreference();
  if (context) return context.resolved_mode;
  return color_scheme === 'dark' ? 'dark' : 'light';
}

export function useTheme() {
  const mode = useResolvedThemeMode();
  return colors[mode];
}

export function useThemeTokens(): ThemeTokens {
  const mode = useResolvedThemeMode();
  return getThemeTokens(mode);
}
