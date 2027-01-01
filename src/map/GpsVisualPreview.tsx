import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useThemeTokens } from '@/hooks/use-theme';
import type { TrackingAccuracyMode } from './track-filter';
import {
  mode_configs,
  resolveModeDistanceInterval,
  type CustomModeIntervals,
  type MovementMode,
} from './track-state-machine';

type VisualMode = Exclude<MovementMode, 'still'>;

const visual_modes: { mode: VisualMode; label: string; trip_m: number; bat_add: number; unit: 'm' | 'km' }[] = [
  { mode: 'walking', label: 'Walk', trip_m: 5_000, bat_add: 12, unit: 'm' },
  { mode: 'running', label: 'Run', trip_m: 5_000, bat_add: 10, unit: 'm' },
  { mode: 'biking', label: 'Bike', trip_m: 5_000, bat_add: 6, unit: 'm' },
  { mode: 'driving', label: 'Drive', trip_m: 5_000, bat_add: 4, unit: 'm' },
  { mode: 'flying', label: 'Fly', trip_m: 250_000, bat_add: -10, unit: 'km' },
];

const accuracy_visuals: Record<
  TrackingAccuracyMode,
  { halo_size: number; bat_base: number; label: string }
> = {
  low: { halo_size: 76, bat_base: 18, label: '±1 km' },
  balanced: { halo_size: 46, bat_base: 42, label: '±100 m' },
  high: { halo_size: 24, bat_base: 78, label: '±10 m' },
};

function pointOnCurve(t: number, width: number, height: number): { x: number; y: number } {
  const pad_x = 28;
  const usable_w = Math.max(120, width - pad_x * 2);
  const x = pad_x + t * usable_w;
  const wave = Math.sin(t * Math.PI * 2.15) * (height * 0.24);
  const y = height * 0.52 - wave;
  return { x, y };
}

function formatStopCountdown(ms: number, mode: VisualMode): string {
  if (mode === 'flying') return '3m post-exit';
  const sec = Math.round(ms / 1000);
  if (sec >= 60) return `${sec}s (1–2m)`;
  return `${sec}s`;
}

export function GpsVisualPreview({
  accuracy,
  geofence_radius_m,
  custom_intervals,
  disabled_modes = [],
}: {
  accuracy: TrackingAccuracyMode;
  geofence_radius_m: number;
  custom_intervals: CustomModeIntervals;
  disabled_modes?: VisualMode[];
}) {
  const tokens = useThemeTokens();
  const c = tokens.colors;
  const r = tokens.radius;
  const [selected_mode, setSelectedMode] = useState<VisualMode>('driving');
  const [canvas_width, setCanvasWidth] = useState(300);

  const canvas_height = 118;
  const meta = visual_modes.find((item) => item.mode === selected_mode) ?? visual_modes[3];
  const cfg = mode_configs[selected_mode];
  const is_disabled = disabled_modes.includes(selected_mode);
  const acc_vis = accuracy_visuals[accuracy];
  const interval_m = resolveModeDistanceInterval(selected_mode, accuracy, custom_intervals);
  const total_points = is_disabled ? 0 : Math.max(2, Math.round(meta.trip_m / Math.max(1, interval_m)));
  const batches = is_disabled ? 0 : Math.max(1, Math.ceil(total_points / 20));
  const drawn_dots = is_disabled ? 0 : Math.min(total_points, 42);
  const interval_text =
    meta.unit === 'km' ? `${Math.round(interval_m / 1000)} km` : `${Math.round(interval_m)} m`;

  const fence_size = Math.round(28 + ((geofence_radius_m - 100) / 50) * 18); // 28–46 px
  const start_pt = pointOnCurve(0, canvas_width, canvas_height);
  const puck_pt = pointOnCurve(0.62, canvas_width, canvas_height);

  const bat_score = Math.max(10, Math.min(96, acc_vis.bat_base + meta.bat_add));
  const bat_color =
    bat_score < 35 ? c.success : bat_score < 68 ? '#E8B25D' : c.destructive;
  const bat_label = bat_score < 35 ? 'Low' : bat_score < 68 ? 'Moderate' : 'High';

  // Background guide dots tracing the full curved path.
  const guide_dots = Array.from({ length: 30 }, (_, i) =>
    pointOnCurve(i / 29, canvas_width, canvas_height),
  );

  // Sampled saved GPS dots colored by alternating 20-point upload batch.
  const saved_dots = Array.from({ length: drawn_dots }, (_, i) => {
    const t = drawn_dots === 1 ? 0 : i / (drawn_dots - 1);
    const pt = pointOnCurve(t, canvas_width, canvas_height);
    const batch_index = Math.floor(((i * total_points) / drawn_dots) / 20);
    return {
      key: i,
      x: pt.x,
      y: pt.y,
      color: batch_index % 2 === 0 ? c.accent : c.success,
    };
  });

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.surface, borderColor: c.border, borderRadius: r.card },
      ]}>
      <View style={styles.header_row}>
        <Text style={[styles.title, { color: c.text_primary }]}>Live preview</Text>
        <Text style={[styles.caption, { color: c.text_muted }]}>
          Halo {acc_vis.label} · {meta.unit === 'km' ? '250 km' : '5 km'}
        </Text>
      </View>

      <View style={styles.mode_row}>
        {visual_modes.map((item) => {
          const active = item.mode === selected_mode;
          return (
            <Pressable
              key={item.mode}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setSelectedMode(item.mode)}
              style={[
                styles.mode_pill,
                {
                  borderColor: active ? c.accent : c.border,
                  backgroundColor: active ? c.accent : c.surface_subtle,
                  borderRadius: r.full,
                },
              ]}>
              <Text
                style={[
                  styles.mode_pill_text,
                  {
                    color: active ? c.accent_ink : c.text_primary,
                    textDecorationLine: disabled_modes.includes(item.mode) ? 'line-through' : 'none',
                  },
                ]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        onLayout={(event) => {
          const w = Math.round(event.nativeEvent.layout.width);
          if (w > 0 && w !== canvas_width) setCanvasWidth(w);
        }}
        style={[
          styles.canvas,
          {
            height: canvas_height,
            backgroundColor: c.background,
            borderColor: c.border,
            borderRadius: r.input,
          },
        ]}>
        {/* Guide road dots */}
        {guide_dots.map((pt, idx) => (
          <View
            key={`g-${idx}`}
            style={[
              styles.guide_dot,
              {
                left: pt.x - 1.5,
                top: pt.y - 1.5,
                backgroundColor: c.border,
              },
            ]}
          />
        ))}

        {/* Stationary geofence bubble at start */}
        <View
          style={[
            styles.geofence_bubble,
            {
              width: fence_size,
              height: fence_size,
              borderRadius: fence_size / 2,
              left: start_pt.x - fence_size / 2,
              top: start_pt.y - fence_size / 2,
              borderColor: c.success,
              backgroundColor: 'rgba(137, 179, 140, 0.16)',
            },
          ]}
        />

        {/* Uncertainty halo around current dot */}
        <View
          style={[
            styles.halo,
            {
              width: acc_vis.halo_size,
              height: acc_vis.halo_size,
              borderRadius: acc_vis.halo_size / 2,
              left: puck_pt.x - acc_vis.halo_size / 2,
              top: puck_pt.y - acc_vis.halo_size / 2,
              borderColor: c.accent,
              backgroundColor: 'rgba(212, 109, 68, 0.14)',
            },
          ]}
        />

        {/* Saved GPS dots */}
        {saved_dots.map((dot) => (
          <View
            key={`d-${dot.key}`}
            style={[
              styles.saved_dot,
              {
                left: dot.x - 3.5,
                top: dot.y - 3.5,
                backgroundColor: dot.color,
                borderColor: c.surface,
              },
            ]}
          />
        ))}

        {/* Active live puck */}
        <View
          style={[
            styles.puck,
            {
              left: puck_pt.x - 6,
              top: puck_pt.y - 6,
              backgroundColor: c.accent,
              borderColor: c.surface,
            },
          ]}
        />

        <Text style={[styles.corner_label, { left: 8, bottom: 5, color: c.text_muted }]}>
          {geofence_radius_m}m fence
        </Text>
        <Text style={[styles.corner_label, { right: 8, top: 5, color: c.text_muted }]}>
          {is_disabled ? 'Disabled — 0 pts saved' : 'Alternating = 20-pt batches'}
        </Text>
      </View>

      <View style={styles.stats_row}>
        <View style={[styles.stat_box, { backgroundColor: c.background, borderColor: c.border }]}>
          <Text style={[styles.stat_label, { color: c.text_muted }]}>Interval</Text>
          <Text style={[styles.stat_value, { color: c.text_primary }]}>{interval_text}</Text>
        </View>
        <View style={[styles.stat_box, { backgroundColor: c.background, borderColor: c.border }]}>
          <Text style={[styles.stat_label, { color: c.text_muted }]}>
            {meta.unit === 'km' ? '250 km' : '5 km'} dots
          </Text>
          <Text style={[styles.stat_value, { color: c.text_primary }]}>
            {total_points} ({batches}b)
          </Text>
        </View>
        <View style={[styles.stat_box, { backgroundColor: c.background, borderColor: c.border }]}>
          <Text style={[styles.stat_label, { color: c.text_muted }]}>Stop timer</Text>
          <Text style={[styles.stat_value, { color: c.text_primary }]}>
            {formatStopCountdown(cfg.stop_countdown_ms, selected_mode)}
          </Text>
        </View>
      </View>

      <View style={styles.bat_wrap}>
        <View style={styles.header_row}>
          <Text style={[styles.stat_label, { color: c.text_muted }]}>Estimated battery impact</Text>
          <Text style={[styles.stat_label, { fontWeight: '800', color: bat_color }]}>
            {bat_label}
          </Text>
        </View>
        <View style={[styles.bat_track, { backgroundColor: c.surface_subtle }]}>
          <View
            style={[
              styles.bat_fill,
              { width: `${bat_score}%`, backgroundColor: bat_color },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderWidth: 1.5, gap: 12 },
  header_row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontFamily: 'Nunito', fontSize: 19, fontWeight: '800', letterSpacing: -0.2 },
  caption: { fontSize: 12 },
  mode_row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  mode_pill: { paddingHorizontal: 11, paddingVertical: 6, borderWidth: 1.5 },
  mode_pill_text: { fontFamily: 'Nunito', fontSize: 12, fontWeight: '800' },
  canvas: { position: 'relative', overflow: 'hidden', borderWidth: 1 },
  guide_dot: { position: 'absolute', width: 3, height: 3, borderRadius: 1.5 },
  geofence_bubble: { position: 'absolute', borderWidth: 1.5, borderStyle: 'dashed' },
  halo: { position: 'absolute', borderWidth: 1.2 },
  saved_dot: { position: 'absolute', width: 7, height: 7, borderRadius: 3.5, borderWidth: 1 },
  puck: { position: 'absolute', width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  corner_label: { position: 'absolute', fontSize: 10, fontWeight: '600' },
  stats_row: { flexDirection: 'row', gap: 8 },
  stat_box: { flex: 1, borderRadius: 12, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 7, gap: 1 },
  stat_label: { fontSize: 11 },
  stat_value: { fontFamily: 'Nunito', fontSize: 13, fontWeight: '800' },
  bat_wrap: { gap: 4 },
  bat_track: { height: 7, borderRadius: 4, overflow: 'hidden' },
  bat_fill: { height: '100%', borderRadius: 4 },
});
