import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Button } from '@/features/ui';
import { useThemeTokens } from '@/hooks/use-theme';

export type GuideTopicId =
  | 'tracking'
  | 'accuracy'
  | 'geofence'
  | 'intervals'
  | 'sensors'
  | 'batch';

export interface GuideTopic {
  id: GuideTopicId;
  title: string;
  body: string;
}

export const gps_guide_topics: GuideTopic[] = [
  {
    id: 'tracking',
    title: 'Auto tracking',
    body: 'Sleeps when you stop.\nWakes when you move.',
  },
  {
    id: 'accuracy',
    title: 'Accuracy',
    body: 'Low (~1 km) · Balanced (~100 m) · High (~10 m).\nTighter circle = more battery.',
  },
  {
    id: 'geofence',
    title: 'Geofence',
    body: '100–150 m sleep bubble.\nGPS stays off until you exit.',
  },
  {
    id: 'intervals',
    title: 'Modes & spacing',
    body: 'Faster modes space dots wider.\nToggle any mode ON / OFF.',
  },
  {
    id: 'sensors',
    title: '2-of-3 wake',
    body: 'Geofence · Motion · Cell/Wi-Fi.\nIf denied, geofence wakes solo.',
  },
  {
    id: 'batch',
    title: 'Batch sync',
    body: 'Saves locally, uploads in chunks\n(20 pts · 2 min · still · stop).',
  },
];

function GuideMiniAnimation({ topic_id }: { topic_id: GuideTopicId }) {
  const tokens = useThemeTokens();
  const c = tokens.colors;

  const pulse = useSharedValue(0);
  const step_a = useSharedValue(0);
  const step_b = useSharedValue(0);
  const step_c = useSharedValue(0);

  useEffect(() => {
    pulse.set(0);
    step_a.set(0);
    step_b.set(0);
    step_c.set(0);

    pulse.set(
      withRepeat(
        withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      ),
    );
    step_a.set(
      withRepeat(
        withSequence(withTiming(1, { duration: 450 }), withDelay(900, withTiming(0, { duration: 300 }))),
        -1,
        false,
      ),
    );
    step_b.set(
      withRepeat(
        withSequence(withDelay(280, withTiming(1, { duration: 450 })), withDelay(620, withTiming(0, { duration: 300 }))),
        -1,
        false,
      ),
    );
    step_c.set(
      withRepeat(
        withSequence(withDelay(560, withTiming(1, { duration: 450 })), withDelay(340, withTiming(0, { duration: 300 }))),
        -1,
        false,
      ),
    );
  }, [pulse, step_a, step_b, step_c, topic_id]);

  const ring_style = useAnimatedStyle(() => ({
    transform: [{ scale: 0.72 + pulse.get() * 0.42 }],
    opacity: 0.65 - pulse.get() * 0.4,
  }));

  const mover_style = useAnimatedStyle(() => ({
    transform: [{ translateX: -26 + pulse.get() * 56 }],
  }));

  const dot_a_style = useAnimatedStyle(() => ({
    opacity: 0.25 + step_a.get() * 0.75,
    transform: [{ scale: 0.8 + step_a.get() * 0.35 }],
  }));
  const dot_b_style = useAnimatedStyle(() => ({
    opacity: 0.25 + step_b.get() * 0.75,
    transform: [{ scale: 0.8 + step_b.get() * 0.35 }],
  }));
  const dot_c_style = useAnimatedStyle(() => ({
    opacity: 0.25 + step_c.get() * 0.75,
    transform: [{ scale: 0.8 + step_c.get() * 0.35 }],
  }));

  if (topic_id === 'tracking' || topic_id === 'accuracy') {
    return (
      <View style={[styles.stage, { backgroundColor: c.background, borderColor: c.border }]}>
        <Animated.View
          style={[
            styles.pulse_ring,
            {
              width: topic_id === 'accuracy' ? 70 : 58,
              height: topic_id === 'accuracy' ? 70 : 58,
              borderRadius: 35,
              borderColor: c.accent,
              backgroundColor: 'rgba(212, 109, 68, 0.16)',
            },
            ring_style,
          ]}
        />
        <View style={[styles.center_dot, { backgroundColor: c.accent, borderColor: c.surface }]} />
      </View>
    );
  }

  if (topic_id === 'geofence') {
    return (
      <View style={[styles.stage, { backgroundColor: c.background, borderColor: c.border }]}>
        <View
          style={[
            styles.fence_circle,
            { borderColor: c.success, backgroundColor: 'rgba(137, 179, 140, 0.14)' },
          ]}
        />
        <Animated.View
          style={[
            styles.center_dot,
            { backgroundColor: c.accent, borderColor: c.surface },
            mover_style,
          ]}
        />
      </View>
    );
  }

  if (topic_id === 'intervals') {
    const mode_rows: { label: string; range: string; count: number; color: string; anim: typeof dot_a_style }[] = [
      { label: 'Walk', range: '5–15 m', count: 7, color: c.success, anim: dot_a_style },
      { label: 'Bike', range: '25–50 m', count: 4, color: '#E8B25D', anim: dot_b_style },
      { label: 'Drive', range: '50–150 m', count: 3, color: c.accent, anim: dot_c_style },
      { label: 'Fly', range: '10–50 km', count: 2, color: '#5CB8EB', anim: dot_c_style },
    ];
    return (
      <View
        style={[
          styles.stage,
          styles.modes_stage,
          { backgroundColor: c.background, borderColor: c.border },
        ]}>
        {mode_rows.map((row) => (
          <View key={row.label} style={styles.mode_preview_row}>
            <Text style={[styles.mode_preview_label, { color: c.text_primary }]}>{row.label}</Text>
            <View style={styles.mode_track_wrap}>
              <View style={[styles.mode_track_line, { backgroundColor: c.border }]} />
              <View style={styles.mode_dots_spread}>
                {Array.from({ length: row.count }, (_, idx) => (
                  <Animated.View
                    key={idx}
                    style={[styles.mode_dot, { backgroundColor: row.color }, row.anim]}
                  />
                ))}
              </View>
            </View>
            <Text style={[styles.mode_preview_range, { color: c.text_muted }]}>{row.range}</Text>
          </View>
        ))}
      </View>
    );
  }

  if (topic_id === 'sensors') {
    return (
      <View style={[styles.stage, { backgroundColor: c.background, borderColor: c.border }]}>
        <View style={styles.sensors_row}>
          <Animated.View style={[styles.sensor_pill, { backgroundColor: c.success }, dot_a_style]}>
            <Text style={styles.sensor_pill_text}>Fence</Text>
          </Animated.View>
          <Animated.View style={[styles.sensor_pill, { backgroundColor: c.accent }, dot_b_style]}>
            <Text style={styles.sensor_pill_text}>Motion</Text>
          </Animated.View>
          <Animated.View style={[styles.sensor_pill, { backgroundColor: '#5CB8EB' }, dot_c_style]}>
            <Text style={styles.sensor_pill_text}>Cell</Text>
          </Animated.View>
        </View>
      </View>
    );
  }

  if (topic_id === 'batch') {
    return (
      <View style={[styles.stage, { backgroundColor: c.background, borderColor: c.border }]}>
        <View style={styles.sensors_row}>
          <Animated.View style={[styles.batch_box, { backgroundColor: c.accent }, dot_a_style]} />
          <Animated.View style={[styles.batch_box, { backgroundColor: c.accent }, dot_b_style]} />
          <Animated.View style={[styles.batch_box, { backgroundColor: c.success }, dot_c_style]}>
            <Text style={styles.batch_text}>20</Text>
          </Animated.View>
        </View>
      </View>
    );
  }

  return null;
}

export function GpsGuideCard({
  topic,
  is_tour_mode,
  step_index,
  total_steps,
  onPrev,
  onNext,
  onClose,
}: {
  topic: GuideTopic;
  is_tour_mode: boolean;
  step_index: number;
  total_steps: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const tokens = useThemeTokens();
  const c = tokens.colors;

  const enter_progress = useSharedValue(0);

  useEffect(() => {
    enter_progress.set(0);
    enter_progress.set(withSpring(1, { damping: 18, stiffness: 220 }));
  }, [enter_progress, topic.id]);

  const content_style = useAnimatedStyle(() => ({
    opacity: enter_progress.get(),
    transform: [{ translateY: (1 - enter_progress.get()) * 12 }],
  }));

  return (
    <View
      style={[
        styles.card,
        tokens.elevation.floating,
        { backgroundColor: c.surface, borderColor: c.border },
      ]}>
      {is_tour_mode && (
        <View style={styles.progress_row}>
          {Array.from({ length: total_steps }, (_, i) => (
            <View
              key={i}
              style={[
                styles.progress_dot,
                {
                  width: i === step_index ? 20 : 6,
                  backgroundColor: i <= step_index ? c.accent : c.border,
                },
              ]}
            />
          ))}
        </View>
      )}

      <Animated.View style={[{ gap: 12, alignItems: 'center' }, content_style]}>
        <GuideMiniAnimation topic_id={topic.id} />
        <Text style={[styles.title, { color: c.text_primary }]}>{topic.title}</Text>
        <Text style={[styles.body, { color: c.text_muted }]}>{topic.body}</Text>
      </Animated.View>

      <View style={styles.actions}>
        {is_tour_mode && step_index > 0 && (
          <View style={{ flex: 1 }}>
            <Button title="Back" secondary onPress={onPrev} />
          </View>
        )}
        {is_tour_mode && step_index < total_steps - 1 ? (
          <>
            <View style={{ flex: 1 }}>
              <Button title="Skip" secondary onPress={onClose} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Next" onPress={onNext} />
            </View>
          </>
        ) : (
          <View style={{ flex: 1 }}>
            <Button title="Got it" onPress={onClose} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
    gap: 16,
  },
  progress_row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  progress_dot: {
    height: 6,
    borderRadius: 3,
  },
  stage: {
    width: '100%',
    height: 92,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pulse_ring: { position: 'absolute', borderWidth: 2 },
  center_dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2.5 },
  fence_circle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    borderStyle: 'dashed',
  },
  mini_track: { position: 'absolute', width: 140, height: 4, borderRadius: 2 },
  dots_row: { flexDirection: 'row', alignItems: 'center', gap: 36 },
  step_dot: { width: 14, height: 14, borderRadius: 7 },
  modes_stage: { height: 112, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'space-between', alignItems: 'stretch' },
  mode_preview_row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mode_preview_label: { width: 38, fontFamily: 'Nunito', fontSize: 12, fontWeight: '800' },
  mode_track_wrap: { flex: 1, height: 14, justifyContent: 'center' },
  mode_track_line: { position: 'absolute', left: 0, right: 0, height: 2, borderRadius: 1 },
  mode_dots_spread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mode_dot: { width: 8, height: 8, borderRadius: 4 },
  mode_preview_range: { width: 62, fontSize: 11, textAlign: 'right' },
  sensors_row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sensor_pill: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999 },
  sensor_pill_text: { fontFamily: 'Nunito', fontSize: 12, fontWeight: '800', color: '#fffdf9' },
  batch_box: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  batch_text: { fontFamily: 'Nunito', fontSize: 10, fontWeight: '900', color: '#fffdf9' },
  bars_row: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 48 },
  bar: { width: 16, borderRadius: 6 },
  title: { fontFamily: 'Nunito', fontSize: 20, fontWeight: '900', textAlign: 'center' },
  body: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 8 },
});
