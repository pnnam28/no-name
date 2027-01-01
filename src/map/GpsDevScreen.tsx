import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { Button, Page, useUiStyles } from '@/features/ui';
import {
  background_location_task,
  stationary_geofence_task,
  useLocationTracking,
} from './LocationTrackingProvider';
import {
  countActiveWakeSignals,
  mode_configs,
  wake_signal_window_ms,
  type WakeSignalKind,
} from './track-state-machine';

interface GpsChipStatusSnapshot {
  checked_at_ms: number;
  services_enabled: boolean | null;
  background_mode_enabled: boolean | null;
  gps_available: boolean | null;
  network_available: boolean | null;
  passive_available: boolean | null;
  bg_location_running: boolean | null;
  bg_geofence_armed: boolean | null;
}

function inferFixSource(
  accuracy_m: number | null,
  fix_timestamp_ms: number | undefined,
  now_ms: number,
  gps_active: boolean,
): string {
  if (!gps_active) return 'GPS off (sleeping)';
  if (!fix_timestamp_ms) return 'Waiting for fix…';
  const age_s = Math.max(0, Math.round((now_ms - fix_timestamp_ms) / 1000));
  if (age_s > 60) return `Stale (${age_s}s old)`;
  if (accuracy_m === null || !Number.isFinite(accuracy_m)) return 'Unknown';
  if (accuracy_m <= 15) return 'Satellite GPS (high lock)';
  if (accuracy_m <= 60) return 'Mixed GPS / Wi-Fi';
  if (accuracy_m <= 300) return 'Wi-Fi / Cell';
  return 'Cell tower only';
}

function formatAge(timestamp_ms: number | null | undefined, now_ms: number): string {
  if (!timestamp_ms) return 'never';
  const sec = Math.max(0, Math.round((now_ms - timestamp_ms) / 1000));
  if (sec < 60) return `${sec}s ago`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s ago`;
}

function DataRow({ label, value }: { label: string; value: string }) {
  const { styles: ui } = useUiStyles();
  return (
    <View style={styles.data_row}>
      <Text style={[ui.small, { flex: 1 }]}>{label}</Text>
      <Text style={[ui.label, styles.data_value]} selectable>
        {value}
      </Text>
    </View>
  );
}

export function GpsDevScreen() {
  const { tokens, styles: ui } = useUiStyles();
  const c = tokens.colors;
  const r = tokens.radius;
  const {
    tracking_enabled,
    tracking_state,
    active_mode,
    disabled_modes,
    tracking_accuracy,
    geofence_radius_m,
    last_fix,
    last_accuracy,
    last_speed_kmh,
    adaptive_state,
    sensor_telemetry,
    active_os_config,
    pending_batch_count,
    pending_batch_oldest_ms,
    telemetry_log,
    track_points,
    flushPendingBatchNow,
    requestMotionPermission,
    simulateWakeSignal,
  } = useLocationTracking();

  const [now_ms, setNowMs] = useState(() => Date.now());
  const [chip_status, setChipStatus] = useState<GpsChipStatusSnapshot>({
    checked_at_ms: 0,
    services_enabled: null,
    background_mode_enabled: null,
    gps_available: null,
    network_available: null,
    passive_available: null,
    bg_location_running: null,
    bg_geofence_armed: null,
  });

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Poll real OS location provider & background task status only while this dev screen is open.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    const poll = async () => {
      try {
        const [services, provider, bg_loc, bg_geo] = await Promise.all([
          Location.hasServicesEnabledAsync().catch(() => null),
          Location.getProviderStatusAsync().catch(() => null),
          Location.hasStartedLocationUpdatesAsync(background_location_task).catch(() => null),
          Location.hasStartedGeofencingAsync(stationary_geofence_task).catch(() => null),
        ]);
        if (!active) return;
        setChipStatus({
          checked_at_ms: Date.now(),
          services_enabled: services,
          background_mode_enabled: provider?.backgroundModeEnabled ?? null,
          gps_available: typeof provider?.gpsAvailable === 'boolean' ? provider.gpsAvailable : null,
          network_available:
            typeof provider?.networkAvailable === 'boolean' ? provider.networkAvailable : null,
          passive_available:
            typeof provider?.passiveAvailable === 'boolean' ? provider.passiveAvailable : null,
          bg_location_running: bg_loc,
          bg_geofence_armed: bg_geo,
        });
      } catch {
        // Keep last snapshot on transient native lookup errors.
      }
    };
    void poll();
    const id = setInterval(() => {
      void poll();
    }, 2000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const chip_badge = (() => {
    if (chip_status.services_enabled === false) {
      return { label: 'OS OFF', color: c.destructive };
    }
    if (chip_status.bg_location_running || active_os_config.gps_active) {
      return { label: 'ACTIVE', color: c.success };
    }
    if (chip_status.bg_geofence_armed || (tracking_enabled && tracking_state === 'stationary')) {
      return { label: 'SLEEPING', color: c.accent };
    }
    return { label: 'OFF', color: c.text_muted };
  })();

  const wake_summary = countActiveWakeSignals(
    adaptive_state.wake_signals,
    now_ms,
    wake_signal_window_ms,
  );
  const countdown_remaining_s =
    adaptive_state.countdown_started_at_ms && adaptive_state.countdown_mode
      ? Math.max(
          0,
          Math.ceil(
            (mode_configs[adaptive_state.countdown_mode].stop_countdown_ms -
              (now_ms - adaptive_state.countdown_started_at_ms)) /
              1000,
          ),
        )
      : null;

  const pressure_delta =
    sensor_telemetry.barometer_pressure_hpa !== null &&
    adaptive_state.baseline_pressure_hpa !== null
      ? adaptive_state.baseline_pressure_hpa - sensor_telemetry.barometer_pressure_hpa
      : null;

  const wake_signals: { kind: WakeSignalKind; label: string; ts: number | null }[] = [
    { kind: 'geofence', label: 'Geofence exit', ts: adaptive_state.wake_signals.geofence_ms },
    { kind: 'motion', label: 'Motion (>10s)', ts: adaptive_state.wake_signals.motion_ms },
    { kind: 'cell_wifi', label: 'Cell / Wi-Fi shift', ts: adaptive_state.wake_signals.cell_wifi_ms },
  ];

  return (
    <Page title="GPS Dev Data" back>
      <View style={ui.card}>
        <View style={styles.row_between}>
          <Text style={ui.title}>GPS Chip State (Live)</Text>
          <View style={styles.chip_badge}>
            <View style={[styles.status_dot, { backgroundColor: chip_badge.color }]} />
            <Text style={[ui.label, { color: chip_badge.color, fontSize: 12 }]}>
              {chip_badge.label}
            </Text>
          </View>
        </View>
        <DataRow
          label="Estimated fix source"
          value={inferFixSource(
            last_accuracy,
            last_fix?.timestamp_ms,
            now_ms,
            Boolean(chip_status.bg_location_running || active_os_config.gps_active),
          )}
        />
        <DataRow
          label="App GPS request"
          value={active_os_config.gps_active ? 'REQUESTING' : 'STOPPED'}
        />
        <DataRow
          label="BG location task"
          value={
            chip_status.bg_location_running === null
              ? '—'
              : chip_status.bg_location_running
                ? 'RUNNING'
                : 'STOPPED'
          }
        />
        <DataRow
          label="BG geofence task"
          value={
            chip_status.bg_geofence_armed === null
              ? '—'
              : chip_status.bg_geofence_armed
                ? 'ARMED'
                : 'STOPPED'
          }
        />
        <DataRow
          label="OS location services"
          value={
            chip_status.services_enabled === null
              ? '—'
              : chip_status.services_enabled
                ? 'ENABLED'
                : 'DISABLED'
          }
        />
        <DataRow
          label="BG mode allowed"
          value={
            chip_status.background_mode_enabled === null
              ? '—'
              : chip_status.background_mode_enabled
                ? 'YES'
                : 'NO'
          }
        />
        {Platform.OS === 'android' && (
          <>
            <DataRow
              label="GPS provider (hw)"
              value={
                chip_status.gps_available === null
                  ? '—'
                  : chip_status.gps_available
                    ? 'AVAILABLE'
                    : 'OFF'
              }
            />
            <DataRow
              label="Network provider"
              value={
                chip_status.network_available === null
                  ? '—'
                  : chip_status.network_available
                    ? 'AVAILABLE'
                    : 'OFF'
              }
            />
            <DataRow
              label="Passive provider"
              value={
                chip_status.passive_available === null
                  ? '—'
                  : chip_status.passive_available
                    ? 'AVAILABLE'
                    : 'OFF'
              }
            />
          </>
        )}
        <Text style={ui.small}>
          Polled every 2s ({formatAge(chip_status.checked_at_ms || null, now_ms)}). OS APIs do not
          expose raw GPS chip voltage; task flags, provider status, and fix accuracy reflect live
          state.
        </Text>
      </View>

      <View style={ui.card}>
        <Text style={ui.title}>State & Mode</Text>
        <DataRow label="Tracking" value={tracking_enabled ? 'ON' : 'OFF'} />
        <DataRow label="State" value={tracking_state.toUpperCase()} />
        <DataRow label="Active mode" value={mode_configs[active_mode].label} />
        <DataRow
          label="Active mode saving"
          value={
            active_mode !== 'still' && disabled_modes.includes(active_mode)
              ? 'PAUSED (disabled)'
              : 'SAVING'
          }
        />
        <DataRow
          label="Disabled modes"
          value={disabled_modes.length > 0 ? disabled_modes.join(', ') : 'none'}
        />
        <DataRow label="Accuracy setting" value={tracking_accuracy.toUpperCase()} />
        <DataRow
          label="Hysteresis candidate"
          value={
            adaptive_state.candidate_mode
              ? `${adaptive_state.candidate_mode} (${adaptive_state.candidate_count}/2)`
              : 'none'
          }
        />
        <DataRow
          label="Stop countdown"
          value={
            countdown_remaining_s !== null
              ? `${countdown_remaining_s}s left (${adaptive_state.countdown_mode})`
              : 'inactive'
          }
        />
        <DataRow label="Saved route pts" value={String(track_points.length)} />
      </View>

      <View style={ui.card}>
        <Text style={ui.title}>Live GPS Fix</Text>
        <DataRow
          label="Speed"
          value={last_speed_kmh !== null ? `${last_speed_kmh.toFixed(1)} km/h` : '—'}
        />
        <DataRow
          label="Accuracy (±m)"
          value={last_accuracy !== null ? `±${Math.round(last_accuracy)} m` : '—'}
        />
        <DataRow
          label="Coordinates"
          value={
            last_fix
              ? `${last_fix.latitude.toFixed(5)}, ${last_fix.longitude.toFixed(5)}`
              : '—'
          }
        />
        <DataRow
          label="Altitude"
          value={
            last_fix?.altitude !== null && last_fix?.altitude !== undefined
              ? `${last_fix.altitude.toFixed(1)} m`
              : '—'
          }
        />
        <DataRow label="Last fix age" value={formatAge(last_fix?.timestamp_ms, now_ms)} />
      </View>

      <View style={ui.card}>
        <View style={styles.row_between}>
          <Text style={ui.title}>Wake Signals (2 of 3)</Text>
          <Text style={[ui.label, { color: wake_summary.count >= 2 ? c.success : c.accent }]}>
            {wake_summary.count} / 3 active
          </Text>
        </View>
        {wake_signals.map((sig) => {
          const is_active = wake_summary.active.includes(sig.kind);
          return (
            <View key={sig.kind} style={styles.signal_row}>
              <View
                style={[
                  styles.status_dot,
                  { backgroundColor: is_active ? c.success : c.border },
                ]}
              />
              <Text style={[ui.small, { flex: 1, fontWeight: is_active ? '800' : '400' }]}>
                {sig.label} · {formatAge(sig.ts, now_ms)}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void simulateWakeSignal(sig.kind);
                }}
                style={[styles.sim_pill, { borderColor: c.border, borderRadius: r.full }]}>
                <Text style={ui.small}>Simulate</Text>
              </Pressable>
            </View>
          );
        })}
        <Text style={ui.small}>Geofence radius: {geofence_radius_m} m · Window: 90s</Text>
      </View>

      <View style={ui.card}>
        <Text style={ui.title}>Sensors</Text>
        <DataRow
          label="Motion native module"
          value={sensor_telemetry.motion_module_compiled ? 'compiled' : 'needs rebuild'}
        />
        <DataRow label="Motion permission" value={sensor_telemetry.motion_permission} />
        <DataRow
          label="Motion activity"
          value={
            sensor_telemetry.motion_activity
              ? `${sensor_telemetry.motion_activity.state} (${sensor_telemetry.motion_activity.confidence}) · ${formatAge(sensor_telemetry.motion_activity.timestamp_ms, now_ms)}`
              : sensor_telemetry.motion_available
                ? 'waiting'
                : 'unavailable'
          }
        />
        <DataRow
          label="SLC / Cell-WiFi"
          value={
            sensor_telemetry.last_slc
              ? `${sensor_telemetry.last_slc.latitude.toFixed(4)}, ${sensor_telemetry.last_slc.longitude.toFixed(4)} · ${formatAge(sensor_telemetry.last_slc.timestamp_ms, now_ms)}`
              : sensor_telemetry.slc_available
                ? 'listening'
                : 'unavailable'
          }
        />
        <DataRow
          label="Pedometer"
          value={
            sensor_telemetry.pedometer_available
              ? `${sensor_telemetry.pedometer_steps} steps · ${sensor_telemetry.pedometer_steps_per_min ?? 0} spm`
              : 'unavailable'
          }
        />
        <DataRow
          label="Barometer"
          value={
            sensor_telemetry.barometer_available
              ? `${sensor_telemetry.barometer_pressure_hpa?.toFixed(1) ?? '—'} hPa${pressure_delta !== null ? ` (Δ ${pressure_delta >= 0 ? '-' : '+'}${Math.abs(pressure_delta).toFixed(1)})` : ''}`
              : 'unavailable'
          }
        />
        <DataRow
          label="Baseline pressure"
          value={
            adaptive_state.baseline_pressure_hpa !== null
              ? `${adaptive_state.baseline_pressure_hpa.toFixed(1)} hPa`
              : '—'
          }
        />
        {sensor_telemetry.motion_permission !== 'granted' && (
          <Button
            title="Request Motion & Fitness"
            secondary
            onPress={() => {
              void requestMotionPermission();
            }}
          />
        )}
      </View>

      <View style={ui.card}>
        <Text style={ui.title}>Active OS Config</Text>
        <DataRow label="GPS radio" value={active_os_config.gps_active ? 'ACTIVE' : 'OFF'} />
        <DataRow label="Accuracy target" value={active_os_config.accuracy_label} />
        <DataRow label="distanceInterval" value={`${active_os_config.distance_interval_m} m`} />
        <DataRow label="timeInterval (Android)" value={`${active_os_config.time_interval_ms} ms`} />
        <DataRow
          label="deferredUpdates"
          value={`${active_os_config.deferred_interval_ms} ms / ${active_os_config.deferred_distance_m} m`}
        />
        <DataRow label="activityType (iOS)" value={active_os_config.activity_type} />
      </View>

      <View style={ui.card}>
        <Text style={ui.title}>Batch Upload Queue</Text>
        <DataRow label="Pending cards" value={`${pending_batch_count} / 20`} />
        <DataRow label="Oldest queued" value={formatAge(pending_batch_oldest_ms, now_ms)} />
        <Button
          title="Flush batch now"
          secondary
          disabled={pending_batch_count === 0}
          onPress={() => {
            void flushPendingBatchNow();
          }}
        />
      </View>

      <View style={ui.card}>
        <Text style={ui.title}>Event Log ({telemetry_log.length})</Text>
        {telemetry_log.length === 0 ? (
          <Text style={ui.small}>No tracking events recorded in this session yet.</Text>
        ) : (
          <View style={{ gap: 6 }}>
            {telemetry_log.slice(0, 20).map((item) => (
              <Text key={item.id} style={ui.small} selectable>
                [{new Date(item.at_ms).toLocaleTimeString()}] {item.kind.toUpperCase()}: {item.message}
              </Text>
            ))}
          </View>
        )}
      </View>

      <Button
        title="Open GPS Settings"
        secondary
        onPress={() => {
          router.push('/(main)/gps-settings');
        }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  row_between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  data_row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  data_value: { textAlign: 'right', fontSize: 13 },
  signal_row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status_dot: { width: 10, height: 10, borderRadius: 5 },
  chip_badge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sim_pill: { paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1 },
});
