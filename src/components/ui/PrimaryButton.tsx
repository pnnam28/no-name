import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { useThemeTokens } from '@/hooks/use-theme';

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  busy = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  secondary?: boolean;
}) {
  const tokens = useThemeTokens();
  const bg_color = secondary ? tokens.colors.surface : tokens.colors.accent;
  const fg_color = secondary ? tokens.colors.text_primary : tokens.colors.accent_ink;
  const lip_color = secondary ? tokens.colors.border : tokens.colors.accent_lip;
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
          borderRadius: tokens.radius.button,
          borderWidth: secondary ? 1.5 : 0,
          borderColor: secondary ? tokens.colors.border : 'transparent',
          borderBottomWidth: pressed ? 1 : 3.5,
          borderBottomColor: lip_color,
          opacity: disabled || busy ? 0.55 : 1,
          transform: [{ translateY: pressed ? 1.5 : 0 }],
        },
      ]}>
      {busy && <ActivityIndicator color={fg_color} />}
      <Text maxFontSizeMultiplier={1.35} style={[styles.label, { color: fg_color }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 13,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: { fontFamily: 'Nunito', fontSize: 16, fontWeight: '800', textAlign: 'center' },
});
