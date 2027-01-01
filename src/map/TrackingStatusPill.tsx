import { MotionPressable as Pressable } from '@/features/MotionPressable';
import { useMemo, useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';
import {
  formatAccuracyText,
  formatMotionAccuracyRange,
  getAccuracyTone,
  type PredictedMotionState,
} from './track-filter';

const clay_track_icons: Record<PredictedMotionState, number> = {
  walking: require('../../assets/images/clay/track-walking.png'),
  cycling: require('../../assets/images/clay/track-cycling.png'),
  driving: require('../../assets/images/clay/track-driving.png'),
  flying: require('../../assets/images/clay/track-flying.png'),
  stationary: require('../../assets/images/clay/track-still.png'),
  searching: require('../../assets/images/clay/hero-globe.png'),
  off: require('../../assets/images/clay/track-paused.png'),
};

interface TrackingStatusPillProps {
  tracking_enabled: boolean;
  predicted_state: PredictedMotionState;
  last_accuracy: number | null;
  expanded?: boolean;
  onPress: () => void;
}

interface StateVisual {
  source: number;
  label: string;
  color: string;
  tint: string;
}

function getStateVisual(state: PredictedMotionState, tokens: ThemeTokens): StateVisual {
  const c = tokens.colors;
  switch (state) {
    case 'walking':
      return { source: clay_track_icons.walking, label: 'Walk / Run', color: c.success, tint: c.success_soft };
    case 'cycling':
      return {
        source: clay_track_icons.cycling,
        label: 'Bike',
        color: '#D48A3B',
        tint: tokens.is_dark ? '#382C1D' : '#FBF0DC',
      };
    case 'driving':
      return { source: clay_track_icons.driving, label: 'Driving', color: c.accent, tint: c.accent_soft };
    case 'flying':
      return {
        source: clay_track_icons.flying,
        label: 'Flying',
        color: '#2D9CDB',
        tint: tokens.is_dark ? '#1B2E3B' : '#E3F2FB',
      };
    case 'stationary':
      return { source: clay_track_icons.stationary, label: 'Still', color: c.text_muted, tint: c.surface_subtle };
    case 'searching':
      return { source: clay_track_icons.searching, label: 'Finding GPS', color: c.accent, tint: c.accent_soft };
    default:
      return { source: clay_track_icons.off, label: 'Paused', color: c.text_muted, tint: c.surface_subtle };
  }
}

export function TrackingStatusPill({
  tracking_enabled,
  predicted_state,
  last_accuracy,
  expanded = false,
  onPress,
}: TrackingStatusPillProps) {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const [show_details, setShowDetails] = useState(false);

  const effective_state: PredictedMotionState = tracking_enabled ? predicted_state : 'off';
  const visual = getStateVisual(effective_state, tokens);
  const range_text = formatMotionAccuracyRange(effective_state);
  const accuracy_text = range_text !== '—' ? range_text : formatAccuracyText(last_accuracy);
  const accuracy_tone = getAccuracyTone(last_accuracy);

  const dot_color =
    !tracking_enabled
      ? tokens.colors.border
      : accuracy_tone === 'good'
        ? tokens.colors.success
        : accuracy_tone === 'fair'
          ? '#D48A3B'
          : accuracy_tone === 'weak'
            ? tokens.colors.destructive
            : visual.color;

  // Collapsed mode: show only the circular clay state icon + corner accuracy dot.
  if (!show_details) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tracking ${visual.label}, accuracy ${accuracy_text}. Tap to show tracking details.`}
        accessibilityState={{ expanded: false }}
        onPress={() => setShowDetails(true)}
        style={[
          styles.icon_only_btn,
          { borderColor: expanded ? tokens.colors.accent : visual.color, backgroundColor: visual.tint },
          tokens.elevation.floating,
        ]}
      >
        <Image source={visual.source} contentFit="contain" style={styles.icon_only_image} />
        <View style={[styles.corner_dot, { backgroundColor: dot_color }]} />
      </Pressable>
    );
  }

  return (
    <View
      style={[
        styles.pill,
        expanded && styles.pill_active,
        tokens.elevation.floating,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Hide tracking details. Currently ${visual.label}.`}
        onPress={() => setShowDetails(false)}
        style={[
          styles.icon_circle,
          { backgroundColor: visual.tint, borderColor: visual.color },
        ]}
      >
        <Image source={visual.source} contentFit="contain" style={styles.icon_image} />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tracking ${visual.label}, accuracy ${accuracy_text}. Tap to open tracking controls.`}
        accessibilityState={{ expanded }}
        onPress={onPress}
        style={styles.text_col}
      >
        <View style={styles.state_row}>
          <View style={[styles.status_dot, { backgroundColor: dot_color }]} />
          <Text numberOfLines={1} style={styles.state_label}>
            {visual.label}
          </Text>
        </View>
        <Text numberOfLines={1} style={styles.accuracy_text}>
          Accuracy: {accuracy_text}
        </Text>
      </Pressable>
    </View>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  const surface_float = tokens.is_dark ? 'rgba(32, 35, 32, 0.94)' : 'rgba(255, 255, 255, 0.94)';
  return StyleSheet.create({
    icon_only_btn: {
      width: 46,
      height: 46,
      borderRadius: 23,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    icon_only_image: {
      width: 30,
      height: 30,
    },
    corner_dot: {
      position: 'absolute',
      right: 1,
      bottom: 1,
      width: 11,
      height: 11,
      borderRadius: 5.5,
      borderWidth: 2,
      borderColor: c.surface,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      minHeight: 48,
      paddingLeft: 5,
      paddingRight: 12,
      paddingVertical: 5,
      borderRadius: tokens.radius.full,
      backgroundColor: surface_float,
      borderWidth: 1,
      borderColor: c.border,
    },
    pill_active: {
      borderColor: c.accent,
      backgroundColor: c.surface,
    },
    icon_circle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    icon_image: {
      width: 26,
      height: 26,
    },
    text_col: {
      gap: 1,
      maxWidth: 136,
      justifyContent: 'center',
      paddingVertical: 2,
    },
    state_row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    status_dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    state_label: {
      fontFamily: 'Nunito',
      fontSize: 12,
      fontWeight: '800',
      color: c.text_primary,
    },
    accuracy_text: {
      fontSize: 10.5,
      fontWeight: '600',
      color: c.text_muted,
      fontVariant: ['tabular-nums'],
    },
  });
}
