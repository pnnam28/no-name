import { useEffect } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClaySpot } from '@/features/ui';
import { useThemeTokens } from '@/hooks/use-theme';
import { useTutorial, type TourStep } from './TutorialContext';

interface HighlightBox {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
}

function getHighlightBox(
  target: TourStep['target'],
  width: number,
  height: number,
  top_inset: number,
  bottom_inset: number,
): HighlightBox {
  const tab_bar_height = 56 + bottom_inset;
  const tab_w = width / 3;
  const tab_top = height - tab_bar_height + 2;

  switch (target) {
    case 'tab_map':
      return { left: 6, top: tab_top, width: tab_w - 12, height: 50, radius: 18 };
    case 'tab_camera':
      return { left: tab_w + 6, top: tab_top, width: tab_w - 12, height: 50, radius: 18 };
    case 'tab_trips':
      return { left: tab_w * 2 + 6, top: tab_top, width: tab_w - 12, height: 50, radius: 18 };
    case 'trips_new_button':
      return { left: width - 118, top: top_inset + 8, width: 102, height: 54, radius: 24 };
    case 'camera_shutter':
      return {
        left: width / 2 - 46,
        top: height - tab_bar_height - (Platform.OS === 'ios' ? 118 : 114),
        width: 92,
        height: 92,
        radius: 46,
      };
    case 'map_trip_bar':
      return {
        left: 14,
        top: height - tab_bar_height - 196,
        width: width - 28,
        height: 182,
        radius: 28,
      };
    case 'trips_first_card':
      return {
        left: 16,
        top: top_inset + 76,
        width: width - 32,
        height: 214,
        radius: 24,
      };
  }
}

export function InteractiveTourOverlay() {
  const { is_active, is_saving, step_index, current_step, total_steps, nextStep, prevStep, skipTutorial } =
    useTutorial();
  const tokens = useThemeTokens();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (!is_active) return;
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1.06, { duration: 850, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
          withTiming(0.98, { duration: 850, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
        ),
        -1,
        true,
      ),
    );
  }, [is_active, pulse]);

  const pulse_style = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.get() }],
  }));

  if (!is_active || !current_step) return null;

  const box = getHighlightBox(current_step.target, width, height, insets.top, insets.bottom);
  const is_last = step_index >= total_steps - 1;
  const tab_bar_height = 56 + insets.bottom;

  let card_anchor: ViewStyle;
  if (current_step.card_position === 'top') {
    card_anchor = { top: insets.top + 86 };
  } else if (current_step.card_position === 'middle') {
    card_anchor = { top: Math.max(insets.top + 92, height * 0.28) };
  } else {
    card_anchor = { bottom: tab_bar_height + 18 };
  }

  // Slight horizontal pointer alignment under/over the spotlighted control.
  const is_bottom_tab =
    current_step.target === 'tab_map' ||
    current_step.target === 'tab_camera' ||
    current_step.target === 'tab_trips';
  const pointer_center_x = Math.max(36, Math.min(width - 36, box.left + box.width / 2));

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* Gentle tinted dim so the real screen stays visible underneath */}
      <View
        pointerEvents="auto"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: tokens.is_dark ? 'rgba(12, 11, 10, 0.56)' : 'rgba(43, 36, 31, 0.34)' },
        ]}
      />

      {/* Glowing pulsing spotlight ring around the exact target control */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.spotlight_ring,
          {
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
            borderRadius: box.radius,
            borderColor: tokens.colors.accent,
            backgroundColor: 'rgba(255, 253, 249, 0.10)',
          },
          pulse_style,
        ]}
      />

      {/* Bottom tab pointer arrow */}
      {is_bottom_tab && (
        <View
          pointerEvents="none"
          style={[
            styles.pointer_dot,
            {
              left: pointer_center_x - 7,
              top: box.top - 16,
              backgroundColor: tokens.colors.accent,
              borderColor: tokens.colors.surface,
            },
          ]}
        />
      )}

      {/* Floating Cozy Cute Clay coachmark card */}
      <Animated.View
        key={current_step.id}
        entering={FadeInDown.duration(260).reduceMotion(ReduceMotion.System)}
        style={[
          styles.card,
          card_anchor,
          {
            backgroundColor: tokens.colors.surface,
            borderColor: tokens.colors.border,
            borderRadius: tokens.radius.card,
          },
          tokens.elevation.floating,
        ]}>
        <View style={styles.card_top}>
          <View style={[styles.step_pill, { backgroundColor: tokens.colors.accent_soft }]}>
            <Text style={[styles.step_pill_text, { color: tokens.colors.accent }]}>
              {step_index + 1} / {total_steps} · {current_step.kicker}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip tutorial"
            disabled={is_saving}
            onPress={skipTutorial}
            hitSlop={8}>
            <Text style={[styles.skip_text, { color: tokens.colors.text_muted }]}>Skip</Text>
          </Pressable>
        </View>

        <View style={styles.content_row}>
          <View
            style={[
              styles.clay_badge,
              {
                backgroundColor: tokens.colors.cover_apricot,
                borderColor: tokens.colors.border,
              },
            ]}>
            <ClaySpot kind={current_step.clay} size={42} />
          </View>
          <View style={styles.text_col}>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={1.35}
              style={[styles.title, { color: tokens.colors.text_primary }]}>
              {current_step.title}
            </Text>
            <Text style={[styles.body, { color: tokens.colors.text_muted }]}>
              {current_step.body}
            </Text>
          </View>
        </View>

        <View style={styles.actions}>
          {step_index > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={is_saving}
              onPress={prevStep}
              style={[
                styles.secondary_btn,
                {
                  backgroundColor: tokens.colors.surface_subtle,
                  borderColor: tokens.colors.border,
                  borderRadius: tokens.radius.button,
                },
              ]}>
              <Text style={[styles.secondary_text, { color: tokens.colors.text_primary }]}>
                Back
              </Text>
            </Pressable>
          ) : (
            <View />
          )}

          <Pressable
            accessibilityRole="button"
            disabled={is_saving}
            onPress={nextStep}
            style={({ pressed }) => [
              styles.primary_btn,
              {
                backgroundColor: tokens.colors.accent,
                borderBottomColor: tokens.colors.accent_lip,
                borderBottomWidth: pressed ? 1 : 3.5,
                borderRadius: tokens.radius.button,
                opacity: is_saving ? 0.6 : 1,
                transform: [{ translateY: pressed ? 1.5 : 0 }],
              },
            ]}>
            <Text style={[styles.primary_text, { color: tokens.colors.accent_ink }]}>
              {current_step.action_label ?? (is_last ? 'Finish tour' : 'Next')}
            </Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  spotlight_ring: {
    position: 'absolute',
    borderWidth: 3,
    zIndex: 40,
  },
  pointer_dot: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    zIndex: 42,
  },
  card: {
    position: 'absolute',
    left: 16,
    right: 16,
    padding: 16,
    borderWidth: 1.5,
    gap: 12,
    zIndex: 50,
  },
  card_top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  step_pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  step_pill_text: {
    fontFamily: 'Nunito',
    fontSize: 12,
    fontWeight: '800',
  },
  skip_text: {
    fontFamily: 'Nunito',
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  content_row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  clay_badge: {
    width: 56,
    height: 56,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  text_col: { flex: 1, gap: 3 },
  title: {
    fontFamily: 'Nunito',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 2,
  },
  secondary_btn: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary_text: {
    fontFamily: 'Nunito',
    fontSize: 14,
    fontWeight: '800',
  },
  primary_btn: {
    minHeight: 44,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 112,
  },
  primary_text: {
    fontFamily: 'Nunito',
    fontSize: 14,
    fontWeight: '800',
  },
});
