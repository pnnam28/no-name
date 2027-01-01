import { MotionPressable as Pressable } from '@/features/MotionPressable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';
import {
  formatMotionAccuracyRange,
  getMotionStateDisplay,
  type PredictedMotionState,
} from './track-filter';
import {
  endTrackingLiveActivity,
  setLiveActivityTestOverride,
  startOrUpdateTrackingLiveActivity,
} from './tracking-live-activity';

const test_states: { state: PredictedMotionState; points: number }[] = [
  { state: 'walking', points: 12 },
  { state: 'cycling', points: 28 },
  { state: 'driving', points: 64 },
  { state: 'flying', points: 112 },
  { state: 'stationary', points: 112 },
  { state: 'searching', points: 112 },
];

export function DynamicIslandTestSection({ trip_name }: { trip_name: string }) {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const [selected_index, setSelectedIndex] = useState<number | null>(null);
  const [auto_cycling, setAutoCycling] = useState(false);
  const [status_text, setStatusText] = useState('Idle — tap a state or Auto-cycle');
  const [status_is_error, setStatusIsError] = useState(false);
  const step_ref = useRef(0);

  const pushTestState = useCallback(
    async (index: number) => {
      const sample = test_states[index];
      const display = getMotionStateDisplay(sample.state);
      const accuracy_text = formatMotionAccuracyRange(sample.state);
      setLiveActivityTestOverride(true);
      setSelectedIndex(index);
      const result = await startOrUpdateTrackingLiveActivity(
        {
          trip_name: trip_name || 'Test trip',
          state: sample.state,
          state_label: display.label,
          accuracy_text,
          points_count: sample.points,
          symbol_name: display.symbol_name,
          accent_hex: display.accent_hex,
        },
        'test',
      );

      if (result.ok) {
        const short_id = result.id ? result.id.slice(0, 8) : 'ok';
        setStatusIsError(false);
        setStatusText(`${result.status}: ${display.label} (${short_id})`);
      } else {
        setStatusIsError(true);
        setStatusText(`${result.status}: ${result.message || 'Unknown error'}`);
        setAutoCycling(false);
      }
    },
    [trip_name],
  );

  useEffect(() => {
    if (!auto_cycling) return;
    const timer = setInterval(() => {
      step_ref.current = (step_ref.current + 1) % test_states.length;
      void pushTestState(step_ref.current);
    }, 2500);
    return () => clearInterval(timer);
  }, [auto_cycling, pushTestState]);

  const handleToggleAuto = useCallback(() => {
    if (auto_cycling) {
      setAutoCycling(false);
      setStatusIsError(false);
      setStatusText('Auto-cycle paused');
      return;
    }
    step_ref.current = 0;
    setAutoCycling(true);
    void pushTestState(0);
  }, [auto_cycling, pushTestState]);

  const handleStop = useCallback(async () => {
    setAutoCycling(false);
    setSelectedIndex(null);
    setLiveActivityTestOverride(false);
    await endTrackingLiveActivity();
    setStatusIsError(false);
    setStatusText('Ended Live Activity');
  }, []);

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Dynamic Island test (dev)</Text>
      <View style={styles.chip_row}>
        {test_states.map((item, index) => {
          const display = getMotionStateDisplay(item.state);
          const active = selected_index === index;
          return (
            <Pressable
              key={item.state}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setAutoCycling(false);
                step_ref.current = index;
                void pushTestState(index);
              }}
              style={[styles.chip, active && { borderColor: display.accent_hex, backgroundColor: tokens.colors.surface_subtle }]}
            >
              <View style={[styles.dot, { backgroundColor: display.accent_hex }]} />
              <Text style={[styles.chip_text, active && styles.chip_text_active]}>
                {display.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.action_row}>
        <Pressable
          accessibilityRole="button"
          onPress={handleToggleAuto}
          style={[styles.action_btn, auto_cycling && styles.action_btn_active]}
        >
          <Text style={[styles.action_text, auto_cycling && styles.action_text_active]}>
            {auto_cycling ? 'Pause cycle' : 'Auto-cycle'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => { void handleStop(); }}
          style={styles.action_btn}
        >
          <Text style={styles.action_text}>Stop</Text>
        </Pressable>
      </View>
      <Text
        numberOfLines={3}
        style={[styles.status, status_is_error && { color: tokens.colors.destructive }]}
      >
        {status_text}
      </Text>
    </View>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  return StyleSheet.create({
    section: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
      paddingTop: 8,
      gap: 7,
    },
    heading: {
      fontSize: 11,
      fontWeight: '800',
      color: c.text_muted,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    chip_row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 5,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: tokens.radius.full,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    chip_text: {
      fontSize: 11,
      fontWeight: '700',
      color: c.text_muted,
    },
    chip_text_active: {
      color: c.text_primary,
    },
    action_row: {
      flexDirection: 'row',
      gap: 6,
    },
    action_btn: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 6,
      borderRadius: tokens.radius.full,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    action_btn_active: {
      borderColor: c.accent,
      backgroundColor: c.accent_soft,
    },
    action_text: {
      fontSize: 11,
      fontWeight: '800',
      color: c.text_primary,
    },
    action_text_active: {
      color: c.accent,
    },
    status: {
      fontSize: 10.5,
      fontWeight: '600',
      color: c.text_muted,
      lineHeight: 14,
    },
  });
}
