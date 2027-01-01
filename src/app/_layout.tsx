import { DarkTheme, DefaultTheme, ThemeProvider, Stack, router, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider, useAuthSession } from '@/backend/AuthProvider';
import { PowerSyncProvider } from '@/powersync/PowerSyncProvider';
import { useThemeTokens } from '@/hooks/use-theme';
import { ThemePreferenceProvider } from '@/theme/ThemePreferenceProvider';
import { AppUpdateBanner } from '@/features/AppUpdateBanner';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function TabLayout() {
  return (
    <ThemePreferenceProvider>
      <AppShell />
    </ThemePreferenceProvider>
  );
}

function AppShell() {
  const [fonts_loaded, font_error] = useFonts({ Nunito: require('../../assets/fonts/Nunito.ttf') });
  const tokens = useThemeTokens();
  useEffect(() => {
    if (fonts_loaded || font_error) void SplashScreen.hideAsync();
  }, [fonts_loaded, font_error]);
  const base_theme = tokens.is_dark ? DarkTheme : DefaultTheme;
  const navigation_theme = {
    ...base_theme,
    colors: {
      ...base_theme.colors,
      background: tokens.colors.background,
      card: tokens.colors.surface,
      text: tokens.colors.text_primary,
      border: tokens.colors.border,
      primary: tokens.colors.accent,
    },
  };
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: tokens.colors.background }}>
      <ThemeProvider value={navigation_theme}>
        <StatusBar style={tokens.is_dark ? 'light' : 'dark'} />
        <AuthProvider>
          <PowerSyncProvider>
            <AuthenticatedRouter />
          </PowerSyncProvider>
        </AuthProvider>
        <AppUpdateBanner />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function AuthenticatedRouter() {
  const session = useAuthSession();
  const is_authenticated = session.status === 'authenticated';
  const segments = useSegments();
  const first_segment = segments[0] ?? '';

  useEffect(() => {
    if (session.status === 'initializing') return;
    const is_authenticated_route = first_segment === '(main)' || first_segment === 'explore';
    if (is_authenticated && !is_authenticated_route)
      router.replace('/(main)/(tabs)');
    else if (!is_authenticated && is_authenticated_route)
      router.replace('/');
  }, [first_segment, is_authenticated, session.status]);

  return <Stack screenOptions={{ headerShown: false }} />;
}
