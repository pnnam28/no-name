import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useThemeTokens } from '@/hooks/use-theme';
import {
  formatDistance,
  formatDuration,
  formatSteps,
  type TransportMode,
  type TripSummary,
} from './trip-summary';

const summary_icon = require('../../assets/images/clay/tools/summary.png');

const mode_accent_colors: Record<TransportMode, string> = {
  stationary: '#C5B9AB',
  walking: '#89B38C',
  cycling: '#E8B25D',
  driving: '#E68A62',
  flying: '#5CB8EB',
};

function StatTile({
  value,
  label,
  dot_color,
}: {
  value: string;
  label: string;
  dot_color: string;
}) {
  const tokens = useThemeTokens();
  const c = tokens.colors;
  const r = tokens.radius;

  return (
    <View
      style={[
        styles.tile,
        {
          backgroundColor: c.background,
          borderColor: c.border,
          borderRadius: r.input,
        },
      ]}>
      <View style={styles.tile_label_row}>
        <View style={[styles.tile_dot, { backgroundColor: dot_color }]} />
        <Text style={[styles.tile_label, { color: c.text_muted }]}>{label}</Text>
      </View>
      <Text style={[styles.tile_value, { color: c.text_primary }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

export function TripSummaryCard({
  summary,
  steps,
}: {
  summary: TripSummary;
  steps?: number | null;
}) {
  const tokens = useThemeTokens();
  const c = tokens.colors;
  const r = tokens.radius;

  const moving_modes = summary.mode_totals.filter(
    (item) => item.mode !== 'stationary' && item.distance_km > 0,
  );
  const bar_total = moving_modes.reduce((sum, item) => sum + item.distance_km, 0);

  return (
    <View
      style={[
        styles.card,
        tokens.elevation.floating,
        {
          backgroundColor: c.surface,
          borderColor: c.border,
          borderRadius: r.card,
        },
      ]}>
      <View style={styles.header_row}>
        <View style={styles.header_title_wrap}>
          <Image source={summary_icon} contentFit="contain" style={styles.header_icon} />
          <Text style={[styles.heading, { color: c.text_primary }]}>Trip summary</Text>
        </View>
        <View
          style={[
            styles.badge,
            { backgroundColor: c.accent_soft, borderRadius: r.full },
          ]}>
          <Text style={[styles.badge_text, { color: c.accent }]}>
            {summary.geotagged_count} {summary.geotagged_count === 1 ? 'pin' : 'pins'}
          </Text>
        </View>
      </View>

      <View style={styles.grid}>
        <View style={styles.grid_row}>
          <StatTile
            value={formatDistance(summary.total_distance_km)}
            label="Distance"
            dot_color="#E68A62"
          />
          <StatTile
            value={formatDuration(summary.total_duration_ms)}
            label="Duration"
            dot_color="#5CB8EB"
          />
        </View>
        <View style={styles.grid_row}>
          <StatTile
            value={String(summary.media_count)}
            label={summary.media_count === 1 ? 'Memory' : 'Memories'}
            dot_color="#E8B25D"
          />
          <StatTile
            value={steps !== undefined ? formatSteps(steps) : '—'}
            label="Steps"
            dot_color="#89B38C"
          />
        </View>
      </View>

      {moving_modes.length > 0 && bar_total > 0 && (
        <View style={styles.breakdown}>
          <View style={[styles.mode_bar, { backgroundColor: c.surface_subtle }]}>
            {moving_modes.map((item) => (
              <View
                key={item.mode}
                style={{
                  flex: Math.max(0.08, item.distance_km / bar_total),
                  backgroundColor: mode_accent_colors[item.mode],
                  borderRadius: 4,
                }}
              />
            ))}
          </View>
          <View style={styles.chip_wrap}>
            {moving_modes.map((item) => (
              <View
                key={item.mode}
                style={[
                  styles.mode_chip,
                  {
                    backgroundColor: c.background,
                    borderColor: c.border,
                    borderRadius: r.full,
                  },
                ]}>
                <View
                  style={[
                    styles.mode_dot,
                    { backgroundColor: mode_accent_colors[item.mode] },
                  ]}
                />
                <Text style={[styles.mode_chip_text, { color: c.text_primary }]}>
                  {item.label} · {formatDistance(item.distance_km)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {summary.geotagged_count < 2 && (
        <Text style={[styles.hint, { color: c.text_muted }]}>
          Add 2+ pinned memories or track points to unlock route distance and travel breakdown.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    borderWidth: 1.5,
    gap: 12,
  },
  header_row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  header_title_wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  header_icon: {
    width: 22,
    height: 22,
  },
  heading: {
    fontFamily: 'Nunito',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badge_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '800',
  },
  grid: {
    gap: 8,
  },
  grid_row: {
    flexDirection: 'row',
    gap: 8,
  },
  tile: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
  },
  tile_label_row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  tile_dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  tile_label: {
    fontSize: 11,
    fontWeight: '600',
  },
  tile_value: {
    fontFamily: 'Nunito',
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  breakdown: {
    gap: 8,
  },
  mode_bar: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 2,
  },
  chip_wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  mode_chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
  },
  mode_dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  mode_chip_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '800',
  },
  hint: {
    fontSize: 12,
    lineHeight: 17,
  },
});
