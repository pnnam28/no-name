import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Page, useUiStyles } from '@/features/ui';
import { useProfile } from '@/profile/ProfileProvider';
import {
  hasUserReferenceFlag,
  markUserReferenceFlag,
} from '@/powersync/user-references';
import { useCurrentTrip } from '@/trips/CurrentTripProvider';
import { useLocationTracking } from './LocationTrackingProvider';
import {
  gps_guide_topics,
  GpsGuideCard,
  type GuideTopic,
  type GuideTopicId,
} from './GpsGuideCard';
import { GpsVisualPreview } from './GpsVisualPreview';
import { tracking_profiles, type TrackingAccuracyMode } from './track-filter';
import {
  mode_configs,
  resolveModeDistanceInterval,
  type MovementMode,
} from './track-state-machine';

const gps_guide_ref_key = 'gps_settings_guide_seen';

const accuracy_modes: TrackingAccuracyMode[] = ['low', 'balanced', 'high'];
const tunable_modes: {
  mode: Exclude<MovementMode, 'still'>;
  step: number;
  unit: string;
}[] = [
  { mode: 'walking', step: 1, unit: 'm' },
  { mode: 'running', step: 5, unit: 'm' },
  { mode: 'biking', step: 5, unit: 'm' },
  { mode: 'driving', step: 10, unit: 'm' },
  { mode: 'flying', step: 5_000, unit: 'km' },
];

function formatDistanceValue(meters: number, unit: string): string {
  if (unit === 'km') return `${Math.round(meters / 1000)} km`;
  return `${Math.round(meters)} m`;
}

function SectionHeader({
  title,
  onHelp,
}: {
  title: string;
  onHelp: () => void;
}) {
  const { tokens, styles: ui } = useUiStyles();
  return (
    <View style={styles.row_between}>
      <Text style={ui.title}>{title}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Explain ${title}`}
        onPress={onHelp}
        style={[
          styles.help_btn,
          {
            borderColor: tokens.colors.border,
            backgroundColor: tokens.colors.surface_subtle,
            borderRadius: tokens.radius.full,
          },
        ]}>
        <Text style={[ui.small, { fontWeight: '900', color: tokens.colors.text_primary }]}>?</Text>
      </Pressable>
    </View>
  );
}

export function GpsSettingsScreen() {
  const { tokens, styles: ui } = useUiStyles();
  const { profile } = useProfile();
  const user_id = profile?.id ?? null;
  const { effective_trip } = useCurrentTrip();
  const {
    tracking_enabled,
    tracking_state,
    active_mode,
    tracking_accuracy,
    custom_intervals,
    disabled_modes,
    geofence_radius_m,
    tracking_error,
    sensor_telemetry,
    pending_batch_count,
    track_points,
    toggleTracking,
    setTrackingAccuracy,
    setCustomModeInterval,
    toggleModeEnabled,
    setGeofenceRadius,
    flushPendingBatchNow,
    requestMotionPermission,
    clearTrackedRoute,
  } = useLocationTracking();

  const [guide_index, setGuideIndex] = useState<number | null>(null);
  const [single_topic, setSingleTopic] = useState<GuideTopic | null>(null);
  const [show_visual_preview, setShowVisualPreview] = useState(false);

  // Automatically show the GPS explainer the first time a user opens GPS Settings.
  useEffect(() => {
    if (!user_id) return;
    let active = true;
    void hasUserReferenceFlag(user_id, gps_guide_ref_key)
      .then((seen) => {
        if (active && !seen) {
          setGuideIndex(0);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user_id]);

  const closeGuide = () => {
    setGuideIndex(null);
    setSingleTopic(null);
    if (user_id) {
      void markUserReferenceFlag(user_id, gps_guide_ref_key).catch(() => undefined);
    }
  };

  const openTopic = (id: GuideTopicId) => {
    const found = gps_guide_topics.find((item) => item.id === id) ?? null;
    setGuideIndex(null);
    setSingleTopic(found);
  };

  const active_guide_topic =
    single_topic ?? (guide_index !== null ? gps_guide_topics[guide_index] ?? null : null);
  const is_tour_mode = single_topic === null && guide_index !== null;

  const c = tokens.colors;
  const r = tokens.radius;

  return (
    <Page title="GPS Settings" back>
      <View style={styles.intro_bar}>
        <Text style={[ui.small, { flex: 1 }]}>
          Tap any <Text style={{ fontWeight: '900' }}>?</Text> to see what a setting does.
        </Text>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open GPS guide"
            onPress={() => {
              setSingleTopic(null);
              setGuideIndex(0);
            }}
            style={[
              styles.guide_pill,
              { borderColor: c.accent, backgroundColor: c.accent_soft, borderRadius: r.full },
            ]}>
            <Text style={[ui.small, { fontWeight: '800', color: c.accent }]}>Guide</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: show_visual_preview }}
            accessibilityLabel={show_visual_preview ? 'Hide GPS preview' : 'Visualize GPS settings'}
            onPress={() => setShowVisualPreview((value) => !value)}
            style={[
              styles.guide_pill,
              {
                borderColor: show_visual_preview ? c.accent : c.border,
                backgroundColor: show_visual_preview ? c.accent : c.surface_subtle,
                borderRadius: r.full,
              },
            ]}>
            <Text
              style={[
                ui.small,
                { fontWeight: '800', color: show_visual_preview ? c.accent_ink : c.text_primary },
              ]}>
              {show_visual_preview ? 'Hide preview' : 'Visualize'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={ui.card}>
        <SectionHeader title="Background tracking" onHelp={() => openTopic('tracking')} />
        <View style={styles.row_between}>
          <Text style={[ui.copy, { flex: 1 }]}>
            {tracking_enabled
              ? tracking_state === 'stationary'
                ? 'Stationary (GPS off)'
                : `Moving · ${mode_configs[active_mode].label}`
              : 'Off'}
          </Text>
          <Button
            title={tracking_enabled ? 'Turn off' : 'Turn on'}
            secondary={tracking_enabled}
            onPress={() => {
              void toggleTracking();
            }}
          />
        </View>
        {!!tracking_error && (
          <Text style={[ui.small, { color: c.destructive }]}>{tracking_error}</Text>
        )}
      </View>

      {show_visual_preview && (
        <GpsVisualPreview
          accuracy={tracking_accuracy}
          geofence_radius_m={geofence_radius_m}
          custom_intervals={custom_intervals}
          disabled_modes={disabled_modes}
        />
      )}

      <View style={ui.card}>
        <SectionHeader title="Accuracy mode" onHelp={() => openTopic('accuracy')} />
        <Text style={ui.small}>
          Controls OS target accuracy and battery use (independent of movement mode).
        </Text>
        <View style={{ gap: 8 }}>
          {accuracy_modes.map((mode) => {
            const cfg = tracking_profiles[mode];
            const selected = tracking_accuracy === mode;
            return (
              <Pressable
                key={mode}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  void setTrackingAccuracy(mode);
                }}
                style={[
                  styles.option_row,
                  {
                    borderColor: selected ? c.accent : c.border,
                    backgroundColor: selected ? c.accent_soft : c.background,
                    borderRadius: r.input,
                  },
                ]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[ui.label, selected && { color: c.accent }]}>
                    {cfg.label} · {cfg.precision_label}
                  </Text>
                  <Text style={ui.small}>
                    {cfg.source_label} · Battery: {cfg.battery_label}
                  </Text>
                </View>
                <View
                  style={[
                    styles.radio_dot,
                    {
                      borderColor: selected ? c.accent : c.border,
                      backgroundColor: selected ? c.accent : 'transparent',
                    },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={ui.card}>
        <SectionHeader title="Stationary geofence" onHelp={() => openTopic('geofence')} />
        <View style={styles.row_between}>
          <Text style={[ui.small, { flex: 1 }]}>Range: 100–150 m exit bubble while GPS sleeps.</Text>
          <Text style={[ui.label, { color: c.accent }]}>{geofence_radius_m} m</Text>
        </View>
        <View style={styles.pill_row}>
          {[100, 125, 150].map((radius) => {
            const active = geofence_radius_m === radius;
            return (
              <Pressable
                key={radius}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  void setGeofenceRadius(radius);
                }}
                style={[
                  styles.pill,
                  {
                    borderColor: active ? c.accent : c.border,
                    backgroundColor: active ? c.accent : c.surface_subtle,
                    borderRadius: r.full,
                  },
                ]}>
                <Text
                  style={[
                    ui.small,
                    { fontWeight: '800', color: active ? c.accent_ink : c.text_primary },
                  ]}>
                  {radius} m
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={ui.card}>
        <SectionHeader title="Mode distance intervals" onHelp={() => openTopic('intervals')} />
        <Text style={ui.small}>
          Toggle modes On/Off to choose what saves points. Intervals auto-scale by Accuracy or can be customized per mode.
        </Text>
        <View style={{ gap: 10 }}>
          {tunable_modes.map(({ mode, step, unit }) => {
            const cfg = mode_configs[mode];
            const is_enabled = !disabled_modes.includes(mode);
            const has_custom = typeof custom_intervals[mode] === 'number';
            const value = resolveModeDistanceInterval(mode, tracking_accuracy, custom_intervals);
            return (
              <View key={mode} style={[styles.mode_row, !is_enabled && { opacity: 0.6 }]}>
                <Pressable
                  accessibilityRole="switch"
                  accessibilityLabel={`${cfg.label} recording`}
                  accessibilityState={{ checked: is_enabled }}
                  onPress={() => {
                    void toggleModeEnabled(mode);
                  }}
                  style={[
                    styles.mode_toggle_pill,
                    {
                      borderColor: is_enabled ? c.success : c.border,
                      backgroundColor: is_enabled ? c.success : c.surface_subtle,
                      borderRadius: r.full,
                    },
                  ]}>
                  <Text
                    style={[
                      ui.small,
                      {
                        fontWeight: '800',
                        fontSize: 11,
                        color: is_enabled ? '#fffdf9' : c.text_muted,
                      },
                    ]}>
                    {is_enabled ? 'ON' : 'OFF'}
                  </Text>
                </Pressable>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={ui.label}>{cfg.label}</Text>
                  <Text style={ui.small}>
                    {is_enabled
                      ? `${formatDistanceValue(cfg.min_distance_m, unit)} – ${formatDistanceValue(cfg.max_distance_m, unit)}${has_custom ? ' · Custom' : ' · Auto'}`
                      : 'Paused · still detects transitions'}
                  </Text>
                </View>
                {is_enabled && (
                  <View style={styles.stepper_row}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Decrease ${cfg.label} distance interval`}
                      onPress={() => {
                        void setCustomModeInterval(mode, value - step);
                      }}
                      style={[
                        styles.stepper_btn,
                        { borderColor: c.border, backgroundColor: c.surface_subtle, borderRadius: r.full },
                      ]}>
                      <Text style={[ui.label, { lineHeight: 18 }]}>−</Text>
                    </Pressable>
                    <Text style={[ui.label, styles.value_text]}>
                      {formatDistanceValue(value, unit)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Increase ${cfg.label} distance interval`}
                      onPress={() => {
                        void setCustomModeInterval(mode, value + step);
                      }}
                      style={[
                        styles.stepper_btn,
                        { borderColor: c.border, backgroundColor: c.surface_subtle, borderRadius: r.full },
                      ]}>
                      <Text style={[ui.label, { lineHeight: 18 }]}>+</Text>
                    </Pressable>
                    {has_custom && (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          void setCustomModeInterval(mode, null);
                        }}
                        style={[
                          styles.reset_pill,
                          { borderColor: c.border, borderRadius: r.full },
                        ]}>
                        <Text style={ui.small}>Auto</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </View>

      <View style={ui.card}>
        <SectionHeader title="Sensors & permissions" onHelp={() => openTopic('sensors')} />
        <Text style={ui.copy}>
          Motion & Fitness: {sensor_telemetry.motion_permission}
          {!sensor_telemetry.motion_module_compiled ? ' (rebuild dev client to enable native module)' : ''}
        </Text>
        <Button
          title={
            sensor_telemetry.motion_permission === 'granted'
              ? 'Motion permission granted'
              : 'Allow Motion & Fitness'
          }
          secondary={sensor_telemetry.motion_permission === 'granted'}
          onPress={() => {
            void requestMotionPermission();
          }}
        />
      </View>

      <View style={ui.card}>
        <SectionHeader title="Batch sync queue" onHelp={() => openTopic('batch')} />
        <Text style={ui.copy}>
          {pending_batch_count} pending card{pending_batch_count === 1 ? '' : 's'} buffered locally
          (flushes at 20 pts, 2 min, still, or stop).
        </Text>
        <View style={ui.row}>
          <View style={{ flex: 1 }}>
            <Button
              title="Flush batch now"
              secondary
              disabled={pending_batch_count === 0}
              onPress={() => {
                void flushPendingBatchNow();
              }}
            />
          </View>
          {effective_trip && track_points.length > 0 && (
            <View style={{ flex: 1 }}>
              <Button
                title="Clear route"
                secondary
                onPress={() => {
                  void clearTrackedRoute(effective_trip.id);
                }}
              />
            </View>
          )}
        </View>
      </View>

      <Button
        title="Open GPS dev telemetry ↗"
        onPress={() => {
          router.push('/(main)/gps-dev');
        }}
      />

      <Modal
        visible={Boolean(active_guide_topic)}
        transparent
        animationType="fade"
        onRequestClose={closeGuide}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close GPS explanation"
          onPress={closeGuide}
          style={[styles.modal_backdrop, { backgroundColor: 'rgba(15, 16, 14, 0.56)' }]}>
          <Pressable onPress={() => undefined}>
            {active_guide_topic && (
              <GpsGuideCard
                topic={active_guide_topic}
                is_tour_mode={is_tour_mode}
                step_index={guide_index ?? 0}
                total_steps={gps_guide_topics.length}
                onPrev={() => setGuideIndex((idx) => Math.max(0, (idx ?? 0) - 1))}
                onNext={() =>
                  setGuideIndex((idx) => Math.min(gps_guide_topics.length - 1, (idx ?? 0) + 1))
                }
                onClose={closeGuide}
              />
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </Page>
  );
}

const styles = StyleSheet.create({
  intro_bar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  guide_pill: { paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1.5 },
  row_between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  help_btn: { width: 28, height: 28, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  option_row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderWidth: 1.5,
  },
  radio_dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
  pill_row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  pill: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1.5 },
  mode_row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mode_toggle_pill: {
    minWidth: 42,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepper_row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepper_btn: {
    width: 32,
    height: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value_text: { minWidth: 50, textAlign: 'center' },
  reset_pill: { paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1 },
  modal_backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modal_card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  modal_header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
