import { useMemo } from 'react';
import { MotionPressable as Pressable } from '@/features/MotionPressable';
import type { PropsWithChildren } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { TextInputProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useThemeTokens } from '@/hooks/use-theme';
import { color_tokens, radius_scale, type ThemeTokens } from '@/theme/tokens';

export type ClaySpotKind = 'globe' | 'map' | 'camera' | 'journal';

const clay_assets: Record<ClaySpotKind, number> = {
  globe: require('../../assets/images/clay/hero-globe.png'),
  map: require('../../assets/images/clay/map-spot.png'),
  camera: require('../../assets/images/clay/camera-spot.png'),
  journal: require('../../assets/images/clay/journal-spot.png'),
};

// Legacy light-mode palette kept for any unmigrated consumer, mapped to Cozy Cute Clay.
export const palette = {
  ink: color_tokens.light.text_primary,
  muted: color_tokens.light.text_muted,
  cream: color_tokens.light.background,
  paper: color_tokens.light.surface,
  yellow: color_tokens.light.accent,
  lavender: color_tokens.light.accent_soft,
  mint: color_tokens.light.success_soft,
  peach: color_tokens.light.destructive_soft,
};

function createUiStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  const r = tokens.radius;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    header: {
      paddingHorizontal: 20,
      paddingTop: 12,
      paddingBottom: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    heading: {
      fontFamily: 'Nunito',
      fontSize: 27,
      fontWeight: '900',
      letterSpacing: -0.4,
      color: c.text_primary,
    },
    content: { padding: 20, paddingTop: 4, paddingBottom: 40, gap: 16 },
    title: {
      fontFamily: 'Nunito',
      fontSize: 19,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: c.text_primary,
    },
    label: { fontFamily: 'Nunito', fontSize: 14, fontWeight: '800', color: c.text_primary },
    copy: { fontSize: 14, lineHeight: 21, color: c.text_muted },
    small: { fontSize: 12, color: c.text_muted, lineHeight: 18 },
    card: {
      padding: 16,
      borderRadius: r.card,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.border,
      gap: 12,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    button: {
      minHeight: 50,
      borderRadius: r.button,
      paddingHorizontal: 20,
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8,
    },
    button_text: { fontFamily: 'Nunito', fontSize: 15, fontWeight: '800', color: c.accent_ink },
    button_text_secondary: { fontFamily: 'Nunito', fontSize: 15, fontWeight: '800', color: c.text_primary },
    input: {
      minHeight: 50,
      borderRadius: r.input,
      paddingHorizontal: 15,
      paddingVertical: 12,
      backgroundColor: c.surface,
      color: c.text_primary,
      fontSize: 15,
      borderWidth: 1.5,
      borderColor: c.border,
    },
    icon: {
      minWidth: 44,
      minHeight: 44,
      borderRadius: r.full,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chip: {
      borderRadius: r.chip,
      paddingHorizontal: 11,
      paddingVertical: 5,
      alignSelf: 'flex-start',
    },
    chip_text: { fontFamily: 'Nunito', fontSize: 12, fontWeight: '800', color: c.text_primary },
    feedback: {
      fontSize: 14,
      lineHeight: 20,
      color: c.destructive,
      backgroundColor: c.destructive_soft,
      borderRadius: r.input,
      padding: 12,
    },
    empty: { paddingVertical: 32, paddingHorizontal: 18, gap: 12, alignItems: 'center' },
    empty_badge: {
      width: 108,
      height: 108,
      borderRadius: r.full,
      backgroundColor: c.cover_apricot,
      borderWidth: 1.5,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    empty_badge_small: {
      width: 72,
      height: 72,
      borderRadius: r.full,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    empty_clay_image: { width: 78, height: 78 },
    preview: {
      height: 122,
      backgroundColor: c.cover_sage,
      alignItems: 'center',
      justifyContent: 'center',
    },
    preview_medallion: {
      width: 76,
      height: 76,
      borderRadius: 38,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    preview_image: { width: 58, height: 58 },
    footer: {
      paddingHorizontal: 20,
      paddingTop: 12,
      backgroundColor: c.surface,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
  });
}

export function useUiStyles() {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createUiStyles(tokens), [tokens]);
  return { tokens, styles };
}

export function ClaySpot({ kind, size = 56 }: { kind: ClaySpotKind; size?: number }) {
  return (
    <Image
      source={clay_assets[kind]}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessible={false}
    />
  );
}

export function Page({
  title,
  back = false,
  action,
  footer,
  scroll = true,
  children,
}: PropsWithChildren<{
  title: string;
  back?: boolean;
  action?: React.ReactNode;
  footer?: React.ReactNode;
  scroll?: boolean;
}>) {
  const insets = useSafeAreaInsets();
  const { styles } = useUiStyles();
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          {back && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => router.back()}
              style={styles.icon}>
              <Text style={[styles.heading, { fontSize: 22, lineHeight: 22 }]}>‹</Text>
            </Pressable>
          )}
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.35} style={[styles.heading, { flex: 1 }]}>
            {title}
          </Text>
          {action}
        </View>
        {scroll ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {children}
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>{children}</View>
        )}
        {footer && (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>{footer}</View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Button({
  title,
  onPress,
  secondary = false,
  destructive = false,
  disabled = false,
  busy = false,
  busyTitle,
  icon,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  busy?: boolean;
  busyTitle?: string;
  icon?: React.ReactNode;
}) {
  const { tokens, styles } = useUiStyles();
  const bg_color = destructive
    ? tokens.colors.destructive_soft
    : secondary
      ? tokens.colors.surface
      : tokens.colors.accent;
  const fg_color = destructive
    ? tokens.colors.destructive
    : secondary
      ? tokens.colors.text_primary
      : tokens.colors.accent_ink;
  const border_color = destructive
    ? tokens.colors.destructive_soft
    : secondary
      ? tokens.colors.border
      : tokens.colors.accent_lip;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg_color,
          borderWidth: secondary ? 1.5 : 0,
          borderColor: secondary ? tokens.colors.border : 'transparent',
          borderBottomWidth: pressed ? 1 : 3.5,
          borderBottomColor: border_color,
          opacity: disabled || busy ? 0.55 : 1,
          transform: [{ translateY: pressed ? 1.5 : 0 }],
        },
      ]}>
      <ActivityIndicator
        animating={busy}
        style={{ position: 'absolute', left: 16, opacity: busy ? 1 : 0 }}
        color={fg_color}
      />
      {!busy && icon}
      <Text
        numberOfLines={2}
        maxFontSizeMultiplier={1.35}
        style={[
          secondary || destructive ? styles.button_text_secondary : styles.button_text,
          { color: fg_color, textAlign: 'center' },
        ]}>
        {busy ? (busyTitle ?? title) : title}
      </Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const { tokens, styles } = useUiStyles();
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={tokens.colors.text_muted}
        {...props}
        style={[
          styles.input,
          props.multiline && { minHeight: 96, textAlignVertical: 'top' },
          props.style,
        ]}
      />
    </View>
  );
}

export function Chip({ text, success = false }: { text: string; success?: boolean }) {
  const { tokens, styles } = useUiStyles();
  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: success ? tokens.colors.success_soft : tokens.colors.accent_soft },
      ]}>
      <Text
        style={[
          styles.chip_text,
          { color: success ? tokens.colors.success : tokens.colors.accent },
        ]}>
        {text}
      </Text>
    </View>
  );
}

export function Feedback({ text }: { text: string }) {
  const { styles } = useUiStyles();
  return text ? (
    <Text accessibilityLiveRegion="polite" style={styles.feedback}>
      {text}
    </Text>
  ) : null;
}

export function Empty({
  symbol,
  clay,
  title,
  body,
}: {
  symbol: string;
  clay?: ClaySpotKind;
  title: string;
  body: string;
}) {
  const { tokens, styles } = useUiStyles();
  return (
    <View style={styles.empty}>
      <View style={clay ? styles.empty_badge : styles.empty_badge_small}>
        {clay ? (
          <Image source={clay_assets[clay]} style={styles.empty_clay_image} resizeMode="contain" accessible={false} />
        ) : (
          <Text style={{ fontSize: 24, color: tokens.colors.accent }}>{symbol}</Text>
        )}
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={[styles.copy, { textAlign: 'center', maxWidth: 260 }]}>{body}</Text>
    </View>
  );
}

export function TripPreview({
  clay = 'map',
  tone = 'sage',
}: {
  clay?: ClaySpotKind;
  tone?: 'apricot' | 'sage' | 'oat';
}) {
  const { tokens, styles } = useUiStyles();
  const bg_color =
    tone === 'apricot'
      ? tokens.colors.cover_apricot
      : tone === 'oat'
        ? tokens.colors.cover_oat
        : tokens.colors.cover_sage;
  return (
    <View accessible={false} style={[styles.preview, { backgroundColor: bg_color }]}>
      <View style={styles.preview_medallion}>
        <Image source={clay_assets[clay]} style={styles.preview_image} resizeMode="contain" />
      </View>
    </View>
  );
}

// Legacy static StyleSheet kept for backward compatibility with unmigrated screens.
export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color_tokens.light.background },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heading: {
    fontFamily: 'Nunito',
    fontSize: 27,
    fontWeight: '900',
    color: color_tokens.light.text_primary,
  },
  content: { padding: 20, paddingTop: 4, paddingBottom: 40, gap: 16 },
  title: {
    fontFamily: 'Nunito',
    fontSize: 19,
    fontWeight: '800',
    color: color_tokens.light.text_primary,
  },
  label: { fontFamily: 'Nunito', fontSize: 14, fontWeight: '800', color: color_tokens.light.text_primary },
  copy: { fontSize: 14, lineHeight: 21, color: color_tokens.light.text_muted },
  small: { fontSize: 12, color: color_tokens.light.text_muted, lineHeight: 18 },
  card: {
    padding: 16,
    borderRadius: radius_scale.card,
    backgroundColor: color_tokens.light.surface,
    borderWidth: 1.5,
    borderColor: color_tokens.light.border,
    gap: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  button: {
    minHeight: 50,
    borderRadius: radius_scale.button,
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  button_text: { fontFamily: 'Nunito', fontSize: 15, fontWeight: '800', color: color_tokens.light.accent_ink },
  input: {
    minHeight: 50,
    borderRadius: radius_scale.input,
    paddingHorizontal: 15,
    paddingVertical: 12,
    backgroundColor: color_tokens.light.surface,
    color: color_tokens.light.text_primary,
    fontSize: 15,
    borderWidth: 1.5,
    borderColor: color_tokens.light.border,
  },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  chip: {
    borderRadius: radius_scale.chip,
    paddingHorizontal: 11,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  chip_text: { fontFamily: 'Nunito', fontSize: 12, fontWeight: '800', color: color_tokens.light.text_primary },
  feedback: {
    fontSize: 14,
    lineHeight: 20,
    color: color_tokens.light.destructive,
    backgroundColor: color_tokens.light.destructive_soft,
    padding: 12,
    borderRadius: radius_scale.input,
  },
  empty: { paddingVertical: 30, paddingHorizontal: 12, gap: 12, alignItems: 'center' },
});
