import { MotionPressable as Pressable, MotionPanel } from '@/features/MotionPressable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Platform,  ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ClaySpot } from '@/features/ui';
import { useThemeTokens } from '@/hooks/use-theme';
import { useThemePreference } from '@/theme/ThemePreferenceProvider';
import type { ThemeTokens } from '@/theme/tokens';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useQuery } from '@powersync/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { buildRouteTimeline } from './camera-engine';
import { Avatar } from '@/components/ui/Avatar';
import { useLocalData } from '@/local/LocalDataProvider';
import { useProfile } from '@/profile/ProfileProvider';
import type { Trip } from '@/local/repository';
import { useTripCoverUris } from '@/powersync/use-trip-cover-uris';
import {
  list_trips_sql,
  mapPowerSyncTrip,
  type PowerSyncTripRow,
} from '@/powersync/trips';
import {
  list_trip_content_cards_sql,
  mapTripContentCard,
  mapTripContentFile,
  type PowerSyncTripContentCardRow,
  type PowerSyncTripContentFileRow,
} from '@/powersync/trip-content';
import {
  getLocalTripContentFileUri,
  isTripContentFileAvailableRemotely,
} from '@/powersync/trip-content-download';
import { getTripContentFileAccessUrl } from '@/powersync/trip-content-upload';
import { useCurrentTrip } from '@/trips/CurrentTripProvider';
import { useTutorial } from '@/onboarding/TutorialContext';
import { TripSummaryCard } from '@/trips/TripSummaryCard';
import { buildTripSummary, type TripSummaryPoint } from '@/trips/trip-summary';
import { useTripSteps } from '@/trips/use-trip-steps';
import { useLocationTracking, type TrackingAccuracyMode } from './LocationTrackingProvider';
import { TrackingStatusPill } from './TrackingStatusPill';
import { formatAccuracyText, formatMotionAccuracyRange } from './track-filter';
import { map_style_options, mapbox_public_token } from './map.config';
import { useMapStyle } from './map-style.store';
import type { MapMemoryPoint } from './map.types';
import { default_route_line_style, type RouteLineStyle } from './route-line-style';
import { MemoryThumbnail } from './MemoryThumbnail';
import MapViewport from './MapViewport';
import { formatCompactTripDateTime, formatTripDateTime } from '@/trips/trip-date-time';

const tool_icons = {
  summary: require('../../assets/images/clay/tools/summary.png'),
  gps: require('../../assets/images/clay/tools/gps.png'),
  line: require('../../assets/images/clay/tools/line.png'),
  map: require('../../assets/images/clay/tools/map.png'),
  light: require('../../assets/images/clay/tools/light.png'),
  dark: require('../../assets/images/clay/tools/dark.png'),
} as const;

const list_trip_files_sql =
  'SELECT f.id, f.content_id, f.storage_key, f.upload_time, f.last_modify_time, f.meta_data, f.upload_status, f.file_type, f.mime_type FROM trip_content_files f INNER JOIN trip_content_card c ON c.id = f.content_id WHERE c.trip_id = ?';

export function MapScreen({ onProfile, onUpdates, onOpenTrip, active_trips = [], has_unread = false, replay_trip_id }: { onProfile?: () => void; onUpdates?: () => void; onOpenTrip?: (trip_id: string) => void; active_trips?: Trip[]; has_unread?: boolean; replay_trip_id?: string }) {
  const repo = useLocalData();
  const { reference_trip_id, reference_trip, effective_trip, selectReferenceTrip } = useCurrentTrip();
  const { data: all_trip_rows } = useQuery<PowerSyncTripRow>(list_trips_sql);
  const all_trips = useMemo(() => all_trip_rows.map(mapPowerSyncTrip), [all_trip_rows]);
  const inactive_trips = useMemo(() => {
    const active_ids = new Set(active_trips.map(trip => trip.id));
    return all_trips.filter(trip => !active_ids.has(trip.id));
  }, [active_trips, all_trips]);
  const [tools_open, setToolsOpen] = useState(false);
  const { maybeStartMapToolsTutorial, map_tools_open_signal } = useTutorial();
  const last_tools_signal = useRef(map_tools_open_signal);
  useEffect(() => {
    if (map_tools_open_signal === last_tools_signal.current) return;
    last_tools_signal.current = map_tools_open_signal;
    const timer = setTimeout(() => {
      setToolsOpen(true);
      setSummaryPanelOpen(false);
      setTrackingPanelOpen(false);
      setLineToolOpen(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [map_tools_open_signal]);
  const [viewed_trip_id, setViewedTripId] = useState<string | null>(null);
  const target_trip_id = viewed_trip_id ?? replay_trip_id ?? effective_trip?.id ?? null;
  const displayed_trip = useMemo(
    () =>
      (target_trip_id
        ? all_trips.find(trip => trip.id === target_trip_id) ??
        active_trips.find(trip => trip.id === target_trip_id) ??
        (target_trip_id === replay_trip_id
          ? {
            id: replay_trip_id,
            owner_id: '',
            name: 'Trip replay',
            start_date: null,
            end_date: null,
            created_at: '',
            updated_at: '',
            local_version: 1,
            deleted_at: null,
          }
          : null)
        : null) ?? effective_trip,
    [active_trips, all_trips, effective_trip, replay_trip_id, target_trip_id],
  );
  const cover_uris = useTripCoverUris(repo.scope, all_trips);
  const { data: memory_card_rows } = useQuery<PowerSyncTripContentCardRow>(
    list_trip_content_cards_sql,
    [displayed_trip?.id ?? ''],
    { throttleMs: 350, active: Boolean(displayed_trip?.id) },
  );
  const { data: memory_file_rows } = useQuery<PowerSyncTripContentFileRow>(
    list_trip_files_sql,
    [displayed_trip?.id ?? ''],
    { throttleMs: 350, active: Boolean(displayed_trip?.id) },
  );
  const [remote_memory_urls, setRemoteMemoryUrls] = useState<Record<string, string>>({});
  const requested_memory_file_ids = useRef<Set<string>>(new Set());
  const files_by_card_id = useMemo(() => {
    const map = new Map<string, ReturnType<typeof mapTripContentFile>>();
    for (const row of memory_file_rows) {
      const file = mapTripContentFile(row);
      if (file.content_id && !map.has(file.content_id)) {
        map.set(file.content_id, file);
      }
    }
    return map;
  }, [memory_file_rows]);
  useEffect(() => {
    const trip_id = displayed_trip?.id;
    if (!trip_id) return;
    const missing: ReturnType<typeof mapTripContentFile>[] = [];
    for (const file of files_by_card_id.values()) {
      if (getLocalTripContentFileUri(repo.scope, file)) continue;
      if (!isTripContentFileAvailableRemotely(file)) continue;
      if (requested_memory_file_ids.current.has(file.id)) continue;
      requested_memory_file_ids.current.add(file.id);
      missing.push(file);
    }
    if (missing.length === 0) return;
    const controller = new AbortController();
    void Promise.all(
      missing.map(async (file) => {
        try {
          const url = await getTripContentFileAccessUrl(
            trip_id,
            file.id,
            file.mime_type,
            controller.signal,
          );
          return [file.id, url] as const;
        } catch {
          requested_memory_file_ids.current.delete(file.id);
          return null;
        }
      }),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const updates: Record<string, string> = {};
      for (const entry of results) {
        if (entry) updates[entry[0]] = entry[1];
      }
      if (Object.keys(updates).length > 0) {
        setRemoteMemoryUrls((prev) => ({ ...prev, ...updates }));
      }
    });
    return () => controller.abort();
  }, [displayed_trip?.id, files_by_card_id, repo.scope]);
  const { trip_memories, untagged_cards } = useMemo(() => {
    if (!displayed_trip) {
      return {
        trip_memories: [] as MapMemoryPoint[],
        untagged_cards: [] as {
          id: string;
          note: string | null;
          uri: string | null;
          is_video: boolean;
          cache_key: string | null;
        }[],
      };
    }
    const points: MapMemoryPoint[] = [];
    const untagged: {
      id: string;
      note: string | null;
      uri: string | null;
      is_video: boolean;
      cache_key: string | null;
    }[] = [];
    for (const row of memory_card_rows) {
      const card = mapTripContentCard(row);
      const file = files_by_card_id.get(card.id);
      const local_uri = file ? getLocalTripContentFileUri(repo.scope, file) : null;
      const uri = local_uri ?? (file ? remote_memory_urls[file.id] ?? null : null);
      const is_video = file ? file.mime_type === 'video/mp4' : false;
      const cache_key = file?.storage_key || file?.id || card.id;
      const { latitude, longitude, captured_at, created_at, note } = card.meta_data;
      if (
        typeof latitude !== 'number' ||
        typeof longitude !== 'number' ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude)
      ) {
        untagged.push({ id: card.id, note: note ?? null, uri, is_video, cache_key });
        continue;
      }
      points.push({
        id: card.id,
        latitude,
        longitude,
        captured_at: captured_at ?? created_at ?? null,
        note: note ?? null,
        uri,
        is_video,
        cache_key,
        is_track_point: !file && !note?.trim() && card.meta_data.source === 'track',
      });
    }
    points.sort((a, b) => (a.captured_at ?? '').localeCompare(b.captured_at ?? ''));
    return { trip_memories: points, untagged_cards: untagged };
  }, [displayed_trip, files_by_card_id, memory_card_rows, remote_memory_urls, repo.scope]);
  const { profile, avatar_uri, notice } = useProfile();
  const insets = useSafeAreaInsets();
  const [map_error, setMapError] = useState(false);
  const [ready, setReady] = useState(false);
  const [map_key, setMapKey] = useState(0);
  const [recenter_key, setRecenterKey] = useState(0);
  const [three_d_enabled, setThreeDEnabled] = useState(false);
  const [location_message, setLocationMessage] = useState('Finding your location…');
  const [demo, setDemo] = useState(Boolean(replay_trip_id));
  const [cinematic, setCinematic] = useState(true);
  const [progress, setProgress] = useState(0);
  const [play_requested, setPlaying] = useState(Boolean(replay_trip_id));
  const last_replay_param = useRef<string | undefined>(replay_trip_id);
  useEffect(() => {
    if (!replay_trip_id || replay_trip_id === last_replay_param.current) return;
    last_replay_param.current = replay_trip_id;
    const timer = setTimeout(() => {
      setViewedTripId(replay_trip_id);
      setProgress(0);
      setCinematic(true);
      setDemo(true);
      setPlaying(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [replay_trip_id]);
  const playing = play_requested && progress < 1;
  const [speed, setSpeed] = useState(1);
  const [timeline_width, setTimelineWidth] = useState(1);
  const tokens = useThemeTokens();
  const { toggleLightDark } = useThemePreference();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const [active_list_open, setActiveListOpen] = useState(false);
  const [active_panel_visible, setActivePanelVisible] = useState(true);
  const active_list_open_ref = useRef(active_list_open);
  useEffect(() => {
    active_list_open_ref.current = active_list_open;
  }, [active_list_open]);
  const sheet_translate_y = useSharedValue(0);
  const resetSheetPosition = useCallback(() => {
    sheet_translate_y.set(
      withSpring(0, { damping: 24, stiffness: 280, reduceMotion: ReduceMotion.System }),
    );
  }, [sheet_translate_y]);
  useEffect(() => {
    resetSheetPosition();
  }, [active_list_open, active_panel_visible, resetSheetPosition]);
  const sheet_drag_style = useAnimatedStyle(() => ({
    transform: [{ translateY: sheet_translate_y.get() }],
  }));
  const sheet_pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dy) > 5 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, gesture) => {
          const dy = gesture.dy;
          const is_open = active_list_open_ref.current;
          // Follow finger 1:1 with gentle rubber-band resistance beyond bounds.
          const clamped_dy =
            dy < 0 ? (is_open ? dy * 0.16 : Math.max(-140, dy * 0.72)) : Math.min(180, dy);
          sheet_translate_y.set(clamped_dy);
        },
        onPanResponderRelease: (_, gesture) => {
          const is_open = active_list_open_ref.current;
          const swipe_down = gesture.dy > 40 || gesture.vy > 0.55;
          const swipe_up = gesture.dy < -30 || gesture.vy < -0.45;
          if (is_open && swipe_down) {
            setActiveListOpen(false);
          } else if (!is_open && swipe_up) {
            setActiveListOpen(true);
          } else if (!is_open && swipe_down) {
            setActivePanelVisible(false);
          }
          resetSheetPosition();
        },
        onPanResponderTerminate: () => {
          resetSheetPosition();
        },
      }),
    [resetSheetPosition, sheet_translate_y],
  );

  const [untagged_panel_visible, setUntaggedPanelVisible] = useState(true);
  const [line_tool_open, setLineToolOpen] = useState(false);
  const [style_panel_open, setStylePanelOpen] = useState(false);
  const { map_style_id, setMapStyle } = useMapStyle();
  const [tracking_panel_open, setTrackingPanelOpen] = useState(false);
  const [summary_panel_open, setSummaryPanelOpen] = useState(false);
  const trip_summary = useMemo(() => {
    const points: TripSummaryPoint[] = trip_memories.map(point => ({
      id: point.id,
      latitude: point.latitude,
      longitude: point.longitude,
      timestamp: point.captured_at ?? null,
    }));
    const media_count =
      trip_memories.filter(point => !point.is_track_point).length + untagged_cards.length;
    const track_count = trip_memories.filter(point => point.is_track_point).length;
    return buildTripSummary(points, media_count, track_count);
  }, [trip_memories, untagged_cards.length]);
  const displayed_trip_steps = useTripSteps(
    displayed_trip?.id,
    displayed_trip?.start_date,
    displayed_trip?.end_date,
  );
  // const route_leg_icons = useMemo<RouteLegIcon[]>(
  //   () =>
  //     trip_summary.legs
  //       .filter(leg => leg.mode !== 'stationary')
  //       .map((leg, index) => ({
  //         key: `${leg.mode}-${leg.start_time}-${index}`,
  //         latitude: leg.mid_latitude,
  //         longitude: leg.mid_longitude,
  //         icon: leg.icon,
  //         color: leg.color,
  //         label: leg.label,
  //       })),
  //   [trip_summary.legs],
  // );
  const {
    tracking_enabled,
    tracking_accuracy,
    tracking_error,
    track_points,
    last_accuracy,
    skipped_count,
    predicted_state,
    toggleTracking,
    setTrackingAccuracy,
    clearTrackedRoute,
  } = useLocationTracking();
  const tracked_coordinates = useMemo<[number, number][]>(
    () =>
      displayed_trip
        ? track_points
          .filter(point => point.trip_id === displayed_trip.id)
          .map(point => [point.longitude, point.latitude])
        : [],
    [displayed_trip, track_points],
  );
  const accuracy_options: { mode: TrackingAccuracyMode; label: string }[] = [
    { mode: 'low', label: 'Low' },
    { mode: 'balanced', label: 'Balanced' },
    { mode: 'high', label: 'High' },
  ];
  const [route_line_style, setRouteLineStyle] = useState<RouteLineStyle>(default_route_line_style);
  const [route_replay_key, setRouteReplayKey] = useState(0);
  const line_color_options = [tokens.colors.accent, tokens.colors.success, '#2d9cdb', '#d48a3b', '#8b7355', tokens.colors.text_primary];
  // Load persisted route line config from local-only user_settings on startup.
  useEffect(() => {
    let active = true;
    void repo
      .getSetting('route_line_style')
      .then((raw) => {
        if (!active || !raw) return;
        try {
          const parsed = JSON.parse(raw) as Partial<RouteLineStyle>;
          if (parsed && typeof parsed === 'object') {
            setRouteLineStyle({ ...default_route_line_style, ...parsed });
          }
        } catch {
          // Ignore malformed saved settings and keep defaults.
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [repo]);
  const updateRouteLineStyle = useCallback(
    (updater: (prev: RouteLineStyle) => RouteLineStyle) => {
      setRouteLineStyle((prev) => {
        const next = updater(prev);
        void repo
          .setSetting('route_line_style', JSON.stringify(next))
          .catch(() => undefined);
        return next;
      });
    },
    [repo],
  );
  const replay_duration_seconds = useMemo(() => {
    if (trip_memories.length < 2) return 30;
    const coords = trip_memories.map(point => [point.longitude, point.latitude] as [number, number]);
    const dwell_mask = trip_memories.map(point => Boolean(point.uri?.trim()));
    const timeline = buildRouteTimeline(coords, dwell_mask);
    return Math.max(10, Math.round(timeline.total_duration_seconds));
  }, [trip_memories]);
  useEffect(() => {
    if (!demo || !playing) return;
    let frame_id = 0;
    let last_time = Date.now();
    let last_commit = last_time;
    const min_commit_ms = 50; // ~20 Hz React updates; Mapbox smoothly interpolates natively.
    const step = () => {
      const now = Date.now();
      const dt_since_commit = now - last_commit;
      if (dt_since_commit >= min_commit_ms) {
        const dt_seconds = (now - last_time) / 1000;
        last_time = now;
        last_commit = now;
        const delta = (dt_seconds * speed) / replay_duration_seconds;
        setProgress(value => Math.min(1, value + delta));
      }
      frame_id = requestAnimationFrame(step);
    };
    frame_id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame_id);
  }, [demo, playing, replay_duration_seconds, speed]);
  const unavailable = Platform.OS === 'web' || !mapbox_public_token;
  return <View style={styles.screen}>
    {!unavailable && <MapViewport key={map_key} onReady={() => { setReady(true); setMapError(false); }} onError={() => setMapError(true)} trip_memories={trip_memories} onMemoryPress={(memory_id) => { if (displayed_trip) router.push({ pathname: '/(main)/memory', params: { trip_id: displayed_trip.id, memory_id } }); }} route_line_style={route_line_style} route_replay_key={route_replay_key} tracked_coordinates={tracked_coordinates} predicted_state={predicted_state}
      three_d_enabled={three_d_enabled} recenter_key={recenter_key} avatar_uri={avatar_uri} name={profile?.display_name || profile?.username} onProfile={onProfile}
      onLocationStatus={setLocationMessage} demo_progress={demo ? progress : null} cinematic={demo && cinematic} />}
    <View pointerEvents="box-none" style={[styles.header, { top: insets.top + 14, right: __DEV__ ? 72 : 18 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Text accessibilityRole="header" style={styles.brand}>no-name</Text>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tokens.colors.accent, marginTop: 2 }} />
      </View>
      <View style={styles.header_actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={has_unread ? 'Updates, unread notifications' : 'Updates'} onPress={onUpdates} style={({ pressed }) => [styles.header_icon_button, { opacity: pressed ? 0.72 : 1 }]}>
          <View style={styles.bell}><View style={styles.bell_base}/><View style={styles.bell_clapper}/></View>
          {has_unread && <View style={styles.notification_dot}/ >}
        </Pressable>
        <View style={styles.header_divider}/>
        <Pressable accessibilityRole="button" accessibilityLabel="Your profile" onPress={onProfile} style={({ pressed }) => [styles.profile_button, { opacity: pressed ? 0.72 : 1 }]}>
          <Avatar uri={avatar_uri} name={profile?.display_name || profile?.username} size={42} />
        </Pressable>
      </View>
    </View>
    {!demo && displayed_trip && untagged_cards.length > 0 && (
      untagged_panel_visible ? (
        <View style={[styles.side_strip, { top: insets.top + 138 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hide memories without location"
            onPress={() => setUntaggedPanelVisible(false)}
            style={styles.side_strip_toggle}
          >
            <Text style={styles.side_strip_title}>× {untagged_cards.length}</Text>
          </Pressable>
          <ScrollView style={{ maxHeight: 220 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
            {untagged_cards.map(card => (
              <Pressable
                key={card.id}
                accessibilityRole="button"
                accessibilityLabel={card.note?.trim() || `Open memory without location in ${displayed_trip.name}`}
                onPress={() => onOpenTrip?.(displayed_trip.id)}
                style={styles.side_card}
              >
                <MemoryThumbnail
                  uri={card.uri}
                  is_video={card.is_video}
                  cache_key={card.cache_key}
                  size={44}
                  border_radius={10}
                />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Show ${untagged_cards.length} memories without location`}
          onPress={() => setUntaggedPanelVisible(true)}
          style={[styles.side_strip_collapsed, { top: insets.top + 138 }]}
        >
          <Text style={styles.side_strip_title}>⌖ {untagged_cards.length}</Text>
        </Pressable>
      )
    )}
    {(!ready || map_error || unavailable) && <View style={styles.map_status}>
      {!map_error && !unavailable && <ActivityIndicator color={tokens.colors.accent} />}
      <Text style={styles.copy}>{unavailable ? 'Open the Android or iOS app to explore your map.' : map_error ? 'The map couldn’t load. Check your connection.' : 'Opening your world…'}</Text>
      {map_error && <Pressable accessibilityRole="button" onPress={() => { setReady(false); setMapError(false); setMapKey(value => value + 1); }} style={styles.secondary}><Text style={styles.label}>Retry map</Text></Pressable>}
    </View>}
    {!unavailable && <View style={[styles.map_tools, { top: insets.top + 138 }]}>
      {tools_open && !demo && <MotionPanel style={styles.tools_menu}>
      {!demo && tools_open && displayed_trip && <Pressable accessibilityRole="button" accessibilityLabel="Trip summary" accessibilityState={{ expanded: summary_panel_open }} onPress={() => { setToolsOpen(false); setSummaryPanelOpen(value => !value); setTrackingPanelOpen(false); setLineToolOpen(false); setStylePanelOpen(false); }} style={({ pressed }) => [styles.map_tool, styles.shadow, summary_panel_open && styles.map_tool_active, { opacity: pressed ? 0.72 : 1 }]}>
        <Image source={tool_icons.summary} contentFit="contain" style={styles.map_tool_icon} />
      </Pressable>}
      {!demo && tools_open && <Pressable accessibilityRole="button" accessibilityLabel="Location tracking controls" accessibilityState={{ expanded: tracking_panel_open }} onPress={() => { setToolsOpen(false); setTrackingPanelOpen(value => !value); setLineToolOpen(false); setSummaryPanelOpen(false); setStylePanelOpen(false); }} style={({ pressed }) => [styles.map_tool, styles.shadow, tracking_enabled && styles.map_tool_tracking, tracking_panel_open && styles.map_tool_active, { opacity: pressed ? 0.72 : 1 }]}>
        <Image source={tool_icons.gps} contentFit="contain" style={styles.map_tool_icon} />
      </Pressable>}
      {!demo && tools_open && <Pressable accessibilityRole="button" accessibilityLabel="Customize route line" accessibilityState={{ expanded: line_tool_open }} onPress={() => { setToolsOpen(false); setLineToolOpen(value => !value); setTrackingPanelOpen(false); setSummaryPanelOpen(false); setStylePanelOpen(false); }} style={({ pressed }) => [styles.map_tool, styles.shadow, line_tool_open && styles.map_tool_active, { opacity: pressed ? 0.72 : 1 }]}>
        <Image source={tool_icons.line} contentFit="contain" style={styles.map_tool_icon} />
      </Pressable>}
      {!demo && tools_open && <Pressable accessibilityRole="button" accessibilityLabel="Map style" accessibilityState={{ expanded: style_panel_open }} onPress={() => { setToolsOpen(false); setStylePanelOpen(value => !value); setLineToolOpen(false); setTrackingPanelOpen(false); setSummaryPanelOpen(false); }} style={({ pressed }) => [styles.map_tool, styles.shadow, style_panel_open && styles.map_tool_active, { opacity: pressed ? 0.72 : 1 }]}>
        <Image source={tool_icons.map} contentFit="contain" style={styles.map_tool_icon} />
      </Pressable>}
      {!demo && tools_open && <Pressable accessibilityRole="button" accessibilityLabel={`Switch to ${tokens.is_dark ? 'light' : 'dark'} mode`} onPress={() => { toggleLightDark(); setToolsOpen(false); }} style={({ pressed }) => [styles.map_tool, styles.shadow, tokens.is_dark && styles.map_tool_active, { opacity: pressed ? 0.72 : 1 }]}>
        <Image source={tokens.is_dark ? tool_icons.light : tool_icons.dark} contentFit="contain" style={styles.map_tool_icon} />
      </Pressable>}
      </MotionPanel>}
      {!demo && <Pressable accessibilityRole="button" accessibilityLabel="Map tools" accessibilityState={{ expanded: tools_open }} onPress={() => { const opening = !tools_open; setToolsOpen(opening); setSummaryPanelOpen(false); setTrackingPanelOpen(false); setLineToolOpen(false); setStylePanelOpen(false); if (opening) { void maybeStartMapToolsTutorial(Boolean(displayed_trip)); } }} style={[styles.map_tool, styles.shadow, tools_open && styles.map_tool_active]}><Text style={[styles.map_tool_text, { fontSize: 11 }]}>Tools</Text></Pressable>}
      <Pressable accessibilityRole="switch" accessibilityLabel="3D map" accessibilityState={{ checked: three_d_enabled }} accessibilityHint="Switch between flat streets and three-dimensional terrain" onPress={() => setThreeDEnabled(value => !value)} style={({ pressed }) => [styles.map_tool, styles.shadow, three_d_enabled && styles.map_tool_active, { opacity: pressed ? 0.72 : 1 }]}>
        <Text style={[styles.map_tool_text, three_d_enabled && styles.map_tool_text_active]}>3D</Text>
      </Pressable>
      {!demo && <Pressable accessibilityRole="button" accessibilityLabel="Return to my location" onPress={() => setRecenterKey(value => value + 1)} style={({ pressed }) => [styles.map_tool, styles.shadow, { opacity: pressed ? 0.72 : 1 }]}>
        <Text style={styles.location_icon}>➤</Text>
      </Pressable>}
      {!demo && (
        <TrackingStatusPill
          tracking_enabled={tracking_enabled}
          predicted_state={predicted_state}
          last_accuracy={last_accuracy}
          expanded={tracking_panel_open}
          onPress={() => {
            setToolsOpen(false);
            setTrackingPanelOpen(value => !value);
            setLineToolOpen(false);
            setSummaryPanelOpen(false);
            setStylePanelOpen(false);
          }}
        />
      )}
    </View>}
    {!unavailable && !demo && summary_panel_open && displayed_trip && (
      <MotionPanel style={[styles.summary_panel, { top: insets.top + 138 }]}>
        <TripSummaryCard summary={trip_summary} steps={displayed_trip_steps} />
      </MotionPanel>
    )}
    {!unavailable && !demo && style_panel_open && (
      <MotionPanel style={[styles.line_tool_panel, styles.shadow, { top: insets.top + 138 }]}>
        <View style={styles.row}>
          <Text style={styles.line_tool_title}>Map style</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close map style picker" onPress={() => setStylePanelOpen(false)}>
            <Text style={styles.copy}>×</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {map_style_options.map(option => {
            const active = map_style_id === option.id;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setMapStyle(option.id)}
                style={[styles.reference_pill, active && styles.reference_pill_active, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}
              >
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: option.swatch, borderWidth: 1, borderColor: tokens.colors.border }} />
                <Text style={[styles.reference_pill_text, active && styles.reference_pill_text_active]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </MotionPanel>
    )}
    {!unavailable && !demo && tracking_panel_open && (
      <MotionPanel style={[styles.line_tool_panel, styles.shadow, { top: insets.top + 138 }]}>
        <View style={styles.row}>
          <Text style={styles.line_tool_title}>Tracking</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close tracking panel" onPress={() => setTrackingPanelOpen(false)}>
            <Text style={styles.copy}>×</Text>
          </Pressable>
        </View>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.copy}>
              {tracking_enabled
                ? `Live · ${tracked_coordinates.length} pts`
                : 'Paused'}
            </Text>
            {tracking_enabled && (
              <Text style={[styles.copy, { fontSize: 11 }]}>
                Range: {formatMotionAccuracyRange(predicted_state)} · GPS: {formatAccuracyText(last_accuracy)}
                {skipped_count > 0 ? ` · ${skipped_count} filtered` : ''}
              </Text>
            )}
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: tracking_enabled }}
            onPress={() => { void toggleTracking(); }}
            style={[styles.reference_pill, tracking_enabled && styles.tracking_pill_active]}
          >
            <Text style={[styles.reference_pill_text, tracking_enabled && styles.reference_pill_text_active]}>
              {tracking_enabled ? 'Turn off' : 'Turn on'}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.copy}>Battery profile</Text>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {accuracy_options.map(option => (
            <Pressable
              key={option.mode}
              accessibilityRole="button"
              accessibilityState={{ selected: tracking_accuracy === option.mode }}
              onPress={() => { void setTrackingAccuracy(option.mode); }}
              style={[styles.reference_pill, tracking_accuracy === option.mode && styles.reference_pill_active]}
            >
              <Text style={[styles.reference_pill_text, tracking_accuracy === option.mode && styles.reference_pill_text_active]}>
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>
        {!!tracking_error && <Text style={[styles.copy, { color: tokens.colors.destructive }]}>{tracking_error}</Text>}
        {displayed_trip && tracked_coordinates.length > 0 && (
          <Pressable
            accessibilityRole="button"
            onPress={() => { void clearTrackedRoute(displayed_trip.id); }}
            style={styles.reference_pill}
          >
            <Text style={styles.reference_pill_text}>Clear route</Text>
          </Pressable>
        )}
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setTrackingPanelOpen(false);
              router.push('/(main)/gps-settings');
            }}
            style={styles.reference_pill}
          >
            <Text style={styles.reference_pill_text}>GPS settings ↗</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setTrackingPanelOpen(false);
              router.push('/(main)/gps-dev');
            }}
            style={styles.reference_pill}
          >
            <Text style={styles.reference_pill_text}>Dev data ↗</Text>
          </Pressable>
        </View>
      </MotionPanel>
    )}
    {!unavailable && !demo && line_tool_open && (
      <MotionPanel style={[styles.line_tool_panel, styles.shadow, { top: insets.top + 138 }]}>
        <View style={styles.row}>
          <Text style={styles.line_tool_title}>Route line</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close route line tool" onPress={() => setLineToolOpen(false)}>
            <Text style={styles.copy}>×</Text>
          </Pressable>
        </View>
        <View style={styles.color_row}>
          {line_color_options.map(color => (
            <Pressable
              key={color}
              accessibilityRole="button"
              accessibilityLabel={`Set line color ${color}`}
              onPress={() => updateRouteLineStyle(prev => ({ ...prev, color }))}
              style={[styles.color_swatch, { backgroundColor: color }, route_line_style.color === color && styles.color_swatch_active]}
            />
          ))}
        </View>
        <View style={styles.row}>
          <Text style={styles.copy}>Width {route_line_style.width.toFixed(1)}</Text>
          <View style={styles.stepper_row}>
            <Pressable accessibilityRole="button" onPress={() => updateRouteLineStyle(prev => ({ ...prev, width: Math.max(1.5, prev.width - 1) }))} style={styles.stepper_btn}><Text style={styles.stepper_text}>−</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => updateRouteLineStyle(prev => ({ ...prev, width: Math.min(12, prev.width + 1) }))} style={styles.stepper_btn}><Text style={styles.stepper_text}>+</Text></Pressable>
          </View>
        </View>
        <View style={styles.row}>
          <Text style={styles.copy}>Opacity {Math.round(route_line_style.opacity * 100)}%</Text>
          <View style={styles.stepper_row}>
            <Pressable accessibilityRole="button" onPress={() => updateRouteLineStyle(prev => ({ ...prev, opacity: Math.max(0.2, +(prev.opacity - 0.15).toFixed(2)) }))} style={styles.stepper_btn}><Text style={styles.stepper_text}>−</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => updateRouteLineStyle(prev => ({ ...prev, opacity: Math.min(1, +(prev.opacity + 0.15).toFixed(2)) }))} style={styles.stepper_btn}><Text style={styles.stepper_text}>+</Text></Pressable>
          </View>
        </View>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            onPress={() => updateRouteLineStyle(prev => ({ ...prev, dasharray: prev.dasharray ? undefined : [2, 2] }))}
            style={[styles.reference_pill, !!route_line_style.dasharray && styles.reference_pill_active]}
          >
            <Text style={[styles.reference_pill_text, !!route_line_style.dasharray && styles.reference_pill_text_active]}>
              {route_line_style.dasharray ? 'Dashed' : 'Solid'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              updateRouteLineStyle(prev => ({ ...prev, animated: true }));
              setRouteReplayKey(value => value + 1);
            }}
            style={styles.reference_pill}
          >
            <Text style={styles.reference_pill_text}>Replay</Text>
          </Pressable>
        </View>
      </MotionPanel>
    )}
    {!active_panel_visible && !demo && <Pressable accessibilityRole="button" accessibilityLabel={`Show active trips, ${active_trips.length} total`} accessibilityState={{ expanded: false }} onPress={() => setActivePanelVisible(true)} style={({ pressed }) => [styles.show_trips, styles.shadow, { bottom: insets.bottom + 16, opacity: pressed ? 0.78 : 1 }]}>
      <View style={styles.active_dot}/><Text style={styles.compact_toggle_title}>Trips ({active_trips.length})</Text><Text style={styles.compact_toggle_chevron}>⌃</Text>
    </Pressable>}
    {active_panel_visible && <Animated.View style={[styles.bottom, styles.shadow, active_list_open && styles.bottom_open, { bottom: insets.bottom + 16 }, sheet_drag_style]}><MotionPanel style={{ flexShrink: 1 }}>

      {demo ? <>
        <View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.title}>{displayed_trip && trip_memories.length >= 2 ? displayed_trip.name : 'Sample route'}</Text><Text style={styles.copy}>{displayed_trip && trip_memories.length >= 2 ? 'Cinematic trip replay' : 'Demo route · not a recorded trip'}</Text></View>
          <Pressable accessibilityRole="switch" accessibilityLabel="Cinematic camera" accessibilityState={{ checked: cinematic }} onPress={() => setCinematic(value => !value)} style={[styles.close, cinematic && styles.map_tool_active]}><Text style={[styles.label, cinematic && styles.map_tool_text_active]}>3D</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Close replay" onPress={() => { setDemo(false); setPlaying(false); setActiveListOpen(false); setRecenterKey(value => value + 1); }} style={styles.close}><Text style={styles.label}>✕</Text></Pressable></View>
        <View style={[styles.row, { marginTop: 16, gap: 12 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause replay' : 'Play replay'} onPress={() => { if (progress >= 1) setProgress(0); setPlaying(value => !value); }} style={styles.play}><Text style={{ fontSize: 20, color: tokens.colors.accent_ink }}>{playing ? 'Ⅱ' : '▶'}</Text></Pressable>
          <View style={{ flex: 1 }}><View style={styles.row}><Text style={styles.copy}>{Math.round(progress * replay_duration_seconds)}s</Text><Text style={styles.copy}>{replay_duration_seconds}s</Text></View>
            <Pressable accessibilityRole="adjustable" accessibilityLabel="Replay position" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={event => setProgress(value => Math.max(0, Math.min(1, value + (event.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))}
              onTouchMove={event => setProgress(Math.max(0, Math.min(1, event.nativeEvent.locationX / timeline_width)))} onLayout={event => setTimelineWidth(event.nativeEvent.layout.width)} onPress={event => setProgress(Math.max(0, Math.min(1, event.nativeEvent.locationX / timeline_width)))} style={styles.timeline_hit}>
              <View style={styles.track}><View style={[styles.fill, { width: `${progress * 100}%` }]} /><View style={[styles.thumb, { left: `${progress * 100}%` }]} /></View>
            </Pressable></View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Replay speed ${speed} times`} onPress={() => setSpeed(value => (value === 0.5 ? 1 : value === 4 ? 0.5 : value * 2))} style={styles.close}><Text style={styles.label}>{speed}×</Text></Pressable>
        </View>
      </> : <>
        <View {...sheet_pan.panHandlers} style={styles.sheet_heading}>
          <View style={styles.sheet_handle_hit}><View style={styles.sheet_handle}/></View>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: active_list_open }} accessibilityLabel={`${active_list_open ? 'Collapse' : 'Expand'} trips, ${all_trips.length} total`} onPress={() => setActiveListOpen(value => !value)} style={styles.heading_expand}>
              <Text style={styles.sheet_title}>Your trips · {all_trips.length}</Text><Text style={styles.sheet_chevron}>{active_list_open ? '⌄' : '⌃'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Hide active trips panel" accessibilityState={{ expanded: true }} onPress={() => setActivePanelVisible(false)} style={styles.hide_panel}><Text style={styles.hide_panel_text}>Hide</Text></Pressable>
          </View>
        </View>
        {all_trips.length === 0 ? <Text style={styles.copy}>Create your first trip, then start keeping your memories.</Text> : active_list_open ?
          <ScrollView style={styles.active_list} contentContainerStyle={{ gap: 8 }}>
            {active_trips.length > 0 && (
              <Text style={[styles.copy, { fontWeight: '800' }]}>Active trips ({active_trips.length})</Text>
            )}
            {active_trips.map(trip => {
              const cover_uri = cover_uris[trip.id] ?? null;
              const is_reference = trip.id === reference_trip_id;
              const is_viewed = trip.id === displayed_trip?.id;
              return <View key={trip.id} style={[styles.trip_item, is_reference && styles.trip_item_reference]}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Open active trip ${trip.name}`} onPress={() => onOpenTrip?.(trip.id)} style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, opacity: pressed ? 0.75 : 1 }]}>
                  {cover_uri ? <Image accessibilityLabel={`${trip.name} cover`} source={{ uri: cover_uri }} cachePolicy="memory-disk" contentFit="cover" style={styles.active_cover} /> : <View style={styles.active_dot}/>}<View style={{ flex: 1 }}><Text numberOfLines={1} style={styles.trip_name}>{trip.name}</Text><Text style={styles.copy}>{formatTripDateTime(trip.start_date)}{trip.end_date ? ` → ${formatTripDateTime(trip.end_date, true)}` : ' · Ongoing'}</Text><Text style={styles.copy}>{trip.memory_count ?? 0} {trip.memory_count === 1 ? 'memory' : 'memories'}</Text></View>
                </Pressable>
                <View style={{ gap: 4, alignItems: 'flex-end' }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Show ${trip.name} on map`} onPress={() => setViewedTripId(trip.id === viewed_trip_id ? null : trip.id)} style={[styles.reference_pill, is_viewed && styles.reference_pill_active]}>
                    <Text style={[styles.reference_pill_text, is_viewed && styles.reference_pill_text_active]}>{is_viewed ? 'On map' : 'Show'}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={is_reference ? `Remove ${trip.name} as reference trip` : `Set ${trip.name} as reference trip`} onPress={() => { void selectReferenceTrip(is_reference ? null : trip.id); }} style={[styles.reference_pill, is_reference && styles.reference_pill_active]}>
                    <Text style={[styles.reference_pill_text, is_reference && styles.reference_pill_text_active]}>{is_reference ? '★ Reference' : 'Set ref'}</Text>
                  </Pressable>
                </View>
              </View>;
            })}
            {inactive_trips.length > 0 && (
              <>
                <Text style={[styles.copy, { marginTop: 6, fontWeight: '800' }]}>Inactive trips ({inactive_trips.length})</Text>
                {inactive_trips.map(trip => {
                  const cover_uri = cover_uris[trip.id] ?? null;
                  const is_viewed = trip.id === displayed_trip?.id;
                  return <View key={trip.id} style={styles.trip_item}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Open trip ${trip.name}`} onPress={() => onOpenTrip?.(trip.id)} style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, opacity: pressed ? 0.75 : 1 }]}>
                      {cover_uri ? <Image accessibilityLabel={`${trip.name} cover`} source={{ uri: cover_uri }} cachePolicy="memory-disk" contentFit="cover" style={styles.active_cover} /> : <View style={[styles.active_dot, { backgroundColor: '#a8a29e' }]}/>}<View style={{ flex: 1 }}><Text numberOfLines={1} style={styles.trip_name}>{trip.name}</Text><Text style={styles.copy}>{trip.start_date ? formatTripDateTime(trip.start_date) : 'No dates'}{trip.end_date ? ` → ${formatTripDateTime(trip.end_date, true)}` : ''}</Text></View>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Show ${trip.name} on map`} onPress={() => setViewedTripId(trip.id === viewed_trip_id ? null : trip.id)} style={[styles.reference_pill, is_viewed && styles.reference_pill_active]}>
                      <Text style={[styles.reference_pill_text, is_viewed && styles.reference_pill_text_active]}>{is_viewed ? 'On map' : 'Show'}</Text>
                    </Pressable>
                  </View>;
                })}
              </>
            )}
          </ScrollView> : (() => {
            const featured_trip = displayed_trip ?? reference_trip ?? active_trips[0] ?? inactive_trips[0];
            const is_reference = featured_trip.id === reference_trip_id;
            const cover_uri = cover_uris[featured_trip.id] ?? null;
            return <Pressable accessibilityRole="button" accessibilityLabel={`Open active trip ${featured_trip.name}`} onPress={() => onOpenTrip?.(featured_trip.id)} style={({ pressed }) => [styles.collapsed_trip, { opacity: pressed ? 0.75 : 1 }]}>
              {cover_uri ? <Image accessibilityLabel={`${featured_trip.name} cover`} source={{ uri: cover_uri }} cachePolicy="memory-disk" contentFit="cover" style={styles.collapsed_cover} /> : <View style={styles.collapsed_clay_badge}><ClaySpot kind="map" size={32} /></View>}<View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text numberOfLines={1} style={[styles.collapsed_trip_name, { flexShrink: 1 }]}>{featured_trip.name}</Text>{is_reference && <View style={styles.collapsed_ref_badge}><Text style={styles.collapsed_ref_text}>Ref</Text></View>}</View><Text numberOfLines={1} style={styles.collapsed_trip_copy}>{featured_trip.end_date ? `${formatCompactTripDateTime(featured_trip.start_date)} → ${formatCompactTripDateTime(featured_trip.end_date, true)}` : `${formatCompactTripDateTime(featured_trip.start_date)} · Ongoing`}</Text></View><Text style={styles.collapsed_trip_copy}>{featured_trip.memory_count ?? 0} items</Text>
            </Pressable>;
          })()}
        {active_list_open && <Pressable accessibilityRole="button" accessibilityLabel={displayed_trip && trip_memories.length >= 2 ? `Replay ${displayed_trip.name}` : 'Try sample replay'} onPress={() => { setProgress(0); setDemo(true); setPlaying(true); }} style={{ minHeight: 34, justifyContent: 'center' }}><Text style={styles.copy}>{displayed_trip && trip_memories.length >= 2 ? 'Replay trip in 3D ↗' : 'Try a sample replay ↗'}</Text></Pressable>}
        {!demo && <View style={{ gap: 10, paddingTop: 10 }}>{effective_trip && <View style={styles.row}><View style={{ flex: 1 }}><Text numberOfLines={1} style={styles.label}>{tracking_enabled ? 'Recording to: ' : 'Default trip: '}{effective_trip?.name ?? 'Choose an active trip'}</Text><Text style={styles.copy}>{tracking_enabled ? 'Route recording is on' : 'Route recording is off'}</Text></View><Pressable accessibilityRole="button" disabled={!effective_trip} onPress={() => { void toggleTracking(); }} style={[styles.reference_pill, tracking_enabled && styles.tracking_pill_active, !effective_trip && { opacity: 0.4 }]}><Text style={[styles.reference_pill_text, tracking_enabled && styles.reference_pill_text_active]}>{tracking_enabled ? 'Stop' : 'Record'}</Text></Pressable></View>}<Pressable accessibilityRole="button" onPress={() => displayed_trip ? router.push({ pathname: '/(main)/memory', params: { trip_id: displayed_trip.id } }) : router.push('/(main)/create-trip')} style={styles.add_memory}><Text style={styles.add_memory_text}>{displayed_trip ? '+ Add memory' : '+ Create a trip'}</Text></Pressable>{displayed_trip && effective_trip && displayed_trip.id !== effective_trip.id && <Text style={styles.copy}>New memories here go to {displayed_trip.name}. Route recording stays in {effective_trip.name}.</Text>}</View>}
        {active_list_open && !!(location_message || notice) && <Text accessibilityLiveRegion="polite" style={[styles.copy, { marginTop: 2 }]}>{location_message || notice}</Text>}
      </>}
    </MotionPanel></Animated.View>}
  </View>;
}
function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  const r = tokens.radius;
  const surface_float = tokens.is_dark ? 'rgba(32, 35, 32, 0.94)' : 'rgba(255, 255, 255, 0.94)';
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    tools_menu: { position: 'absolute', right: 60, top: 0, gap: 10, padding: 10, borderRadius: r.card, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    add_memory: { minHeight: 50, borderRadius: r.button, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent, borderBottomWidth: 3.5, borderBottomColor: c.accent_lip },
    add_memory_text: { fontFamily: 'Nunito', fontSize: 15, fontWeight: '800', color: c.accent_ink },
    header: { position: 'absolute', left: 18, right: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    brand: { fontFamily: 'Nunito', fontSize: 23, fontWeight: '800', letterSpacing: -0.6, color: c.text_primary },
    header_actions: { minHeight: 52, paddingHorizontal: 4, borderRadius: r.full, backgroundColor: surface_float, borderWidth: 1, borderColor: c.border, flexDirection: 'row', alignItems: 'center', gap: 2 },
    header_icon_button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    header_divider: { width: 1, height: 26, backgroundColor: c.border },
    profile_button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    bell: { width: 18, height: 20, borderWidth: 1.8, borderColor: c.text_primary, borderTopLeftRadius: 10, borderTopRightRadius: 10, borderBottomLeftRadius: 4, borderBottomRightRadius: 4, alignItems: 'center', justifyContent: 'flex-end' },
    bell_base: { position: 'absolute', bottom: -4, left: -3, right: -3, height: 2, borderRadius: 1, backgroundColor: c.text_primary },
    bell_clapper: { width: 4, height: 4, borderRadius: 2, marginBottom: -6, backgroundColor: c.text_primary },
    notification_dot: { position: 'absolute', top: 8, right: 8, width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: c.surface, backgroundColor: c.accent },
    shadow: tokens.elevation.floating,
    title: { fontFamily: 'Nunito', fontSize: 22, fontWeight: '800', color: c.text_primary },
    copy: { fontSize: 12, color: c.text_muted, lineHeight: 17 },
    label: { fontSize: 14, fontWeight: '700', color: c.text_primary },
    bottom: { position: 'absolute', left: 16, right: 16, paddingHorizontal: 14, paddingBottom: 14, paddingTop: 4, borderRadius: r.sheet, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    bottom_open: { maxHeight: '60%' },
    sheet_heading: { minHeight: 44, justifyContent: 'center', paddingBottom: 4 },
    sheet_handle_hit: { height: 24, justifyContent: 'center', alignItems: 'center' },
    heading_expand: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6 },
    hide_panel: { minHeight: 34, paddingHorizontal: 12, borderRadius: r.full, backgroundColor: c.surface_subtle, alignItems: 'center', justifyContent: 'center' },
    hide_panel_text: { fontSize: 12, fontWeight: '600', color: c.text_muted },
    show_trips: { position: 'absolute', left: 16, minHeight: 42, paddingHorizontal: 14, borderRadius: r.full, backgroundColor: surface_float, borderWidth: 1, borderColor: c.border, flexDirection: 'row', alignItems: 'center', gap: 8 },
    compact_toggle_title: { fontSize: 13, fontWeight: '700', color: c.text_primary },
    compact_toggle_chevron: { fontSize: 14, fontWeight: '700', color: c.text_muted },
    sheet_handle: { width: 42, height: 5, borderRadius: 3, backgroundColor: c.border, alignSelf: 'center' },
    sheet_title: { fontFamily: 'Nunito', fontSize: 16, fontWeight: '800', color: c.text_primary },
    sheet_chevron: { fontSize: 16, fontWeight: '700', color: c.text_muted },
    active_list: { maxHeight: 260, flexShrink: 1 },
    trip_item: { minHeight: 72, padding: 12, borderRadius: r.card - 2, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface_subtle, flexDirection: 'row', alignItems: 'center', gap: 9 },
    trip_item_reference: { borderColor: c.accent, backgroundColor: c.accent_soft },
    reference_pill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: r.chip, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
    reference_pill_active: { borderColor: c.accent, backgroundColor: c.accent },
    reference_pill_text: { fontSize: 12, fontWeight: '600', color: c.text_muted },
    reference_pill_text_active: { color: c.accent_ink },
    collapsed_ref_badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: r.chip, backgroundColor: c.accent_soft },
    collapsed_ref_text: { fontSize: 11, fontWeight: '700', color: c.accent },
    side_strip: { position: 'absolute', left: 14, width: 58, padding: 6, borderRadius: r.card, backgroundColor: surface_float, borderWidth: 1, borderColor: c.border, gap: 6, alignItems: 'center' },
    side_strip_collapsed: { position: 'absolute', left: 14, paddingHorizontal: 10, paddingVertical: 7, borderRadius: r.card, backgroundColor: surface_float, borderWidth: 1, borderColor: c.border },
    side_strip_toggle: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 2 },
    side_strip_title: { fontSize: 11, fontWeight: '700', color: c.text_muted },
    side_card: { borderRadius: 11, overflow: 'hidden', borderWidth: 1.5, borderColor: c.surface },
    collapsed_trip: { minHeight: 48, paddingHorizontal: 10, paddingVertical: 8, borderRadius: r.card - 4, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface_subtle, flexDirection: 'row', alignItems: 'center', gap: 8 },
    active_dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.success },
    active_cover: { width: 46, height: 46, borderRadius: 12 },
    collapsed_cover: { width: 38, height: 38, borderRadius: 12 },
    collapsed_clay_badge: { width: 42, height: 42, borderRadius: 14, backgroundColor: c.cover_apricot, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
    trip_name: { fontFamily: 'Nunito', fontSize: 16, fontWeight: '800', color: c.text_primary },
    collapsed_trip_name: { fontFamily: 'Nunito', fontSize: 14, fontWeight: '800', color: c.text_primary },
    collapsed_trip_copy: { fontSize: 12, lineHeight: 16, color: c.text_muted },
    trip_action: { fontSize: 13, fontWeight: '700', color: c.text_primary },
    secondary: { minHeight: 48, backgroundColor: c.surface_subtle, borderRadius: r.button, paddingHorizontal: 16, paddingVertical: 12 },
    map_tools: { position: 'absolute', right: 18, gap: 10, alignItems: 'flex-end' },
    line_tool_panel: { position: 'absolute', right: 72, width: 204, padding: 12, borderRadius: r.card, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 9 },
    summary_panel: { position: 'absolute', right: 72, left: 18, maxWidth: 320 },
    line_tool_title: { fontSize: 13, fontWeight: '700', color: c.text_primary },
    color_row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    color_swatch: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
    color_swatch_active: { borderColor: c.text_primary },
    stepper_row: { flexDirection: 'row', gap: 6 },
    stepper_btn: { width: 30, height: 28, borderRadius: 9, backgroundColor: c.surface_subtle, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
    stepper_text: { fontSize: 14, fontWeight: '700', color: c.text_primary },
    map_tool: { width: 46, height: 46, borderRadius: 23, backgroundColor: surface_float, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
    map_tool_active: { backgroundColor: c.accent_soft, borderColor: c.accent },
    map_tool_tracking: { backgroundColor: c.success_soft, borderColor: c.success },
    map_tool_tracking_text: { color: c.success },
    tracking_pill_active: { borderColor: c.success, backgroundColor: c.success },
    map_tool_icon: { width: 30, height: 30 },
    map_tool_text: { fontSize: 13, fontWeight: '700', color: c.text_primary },
    map_tool_text_active: { color: c.accent },
    location_icon: { fontSize: 13, color: c.text_primary, transform: [{ rotate: '-45deg' }] },
    map_status: { position: 'absolute', top: '42%', left: 32, right: 32, padding: 20, borderRadius: r.sheet, backgroundColor: surface_float, borderWidth: 1, borderColor: c.border, alignItems: 'center', gap: 12 },
    play: { width: 52, height: 52, borderRadius: 26, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    close: { minWidth: 44, minHeight: 44, padding: 10, borderRadius: 22, backgroundColor: c.surface_subtle, alignItems: 'center', justifyContent: 'center' },
    timeline_hit: { height: 44, justifyContent: 'center', paddingHorizontal: 8 },
    track: { height: 6, borderRadius: 3, backgroundColor: c.surface_subtle },
    fill: { height: 6, borderRadius: 3, backgroundColor: c.accent },
    thumb: { position: 'absolute', top: -7, marginLeft: -10, width: 20, height: 20, borderRadius: 10, borderWidth: 3, borderColor: c.accent, backgroundColor: c.surface },
  });
}
