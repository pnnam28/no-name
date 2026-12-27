import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import Mapbox, { Camera, CircleLayer, Images, LineLayer, LocationPuck, MapView, MarkerView, RasterDemSource, ShapeSource, SymbolLayer, Terrain, UserTrackingMode } from '@rnmapbox/maps';
import { map_style_url, mapbox_public_token, terrain_source_url } from './map.config';
import { cinematicCamera, demo_cards_geojson, demo_route_geojson, routePosition } from './demo-route';
import { buildRouteTimeline, computeCameraPose, interpolateRoute, type FocusTarget } from './camera-engine';
import { MemoryThumbnail } from './MemoryThumbnail';
import { MemoryBatchModal } from './MemoryBatchModal';
import {
  clusterMemoriesByRange,
  clusterRadiusMetersForZoom,
  formatBatchCount,
} from './memory-clustering';
import { default_route_line_style, sliceLineByProgress } from './route-line-style';
import type { MapMemoryPoint, MapViewportProps } from './map.types';

const demo_card_images = {
  'demo-card-1': require('../../assets/test-images/1.jpg'),
  'demo-card-2': require('../../assets/test-images/2.jpg'),
  'demo-card-3': require('../../assets/test-images/1.jpg'),
};

if (mapbox_public_token) Mapbox.setAccessToken(mapbox_public_token);
export default function MapViewport({ onError, onReady, three_d_enabled = false, recenter_key, demo_progress, cinematic = false, onLocationStatus, trip_memories = [], onMemoryPress, route_line_style, route_replay_key, tracked_coordinates = [], route_leg_icons = [] }: MapViewportProps) {
  const camera = useRef<Camera>(null);
  const [location_enabled, setLocationEnabled] = useState(false);
  const [follow_user, setFollowUser] = useState(false);
  const location_enabled_ref = useRef(false);
  const demo_active = demo_progress !== null && demo_progress !== undefined;
  const location_callback = useRef(onLocationStatus);
  const pitch = three_d_enabled ? 55 : 0;
  useEffect(() => {
    // Change perspective without moving away from the area the user is exploring.
    camera.current?.setCamera({ pitch, animationDuration: 650 });
  }, [pitch]);
  useEffect(() => { location_callback.current = onLocationStatus; }, [onLocationStatus]);
  useEffect(() => {
    let active = true;
    async function checkLocationPermission(should_request: boolean) {
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (should_request && !permission.granted && permission.canAskAgain) {
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (!active) return;
        if (!permission.granted) {
          location_enabled_ref.current = false;
          setLocationEnabled(false);
          setFollowUser(false);
          location_callback.current?.('Location is off. Enable it in Settings to find yourself.');
          return;
        }
        if (!(await Location.hasServicesEnabledAsync())) {
          if (!active) return;
          location_enabled_ref.current = false;
          setLocationEnabled(false);
          setFollowUser(false);
          location_callback.current?.('Turn on device location, then return to the app.');
          return;
        }
        if (!active) return;
        const was_enabled = location_enabled_ref.current;
        location_enabled_ref.current = true;
        setLocationEnabled(true);
        if (!was_enabled) setFollowUser(true);
        location_callback.current?.('');
      } catch {
        if (active) location_callback.current?.('Location is unavailable. Check device settings and try again.');
      }
    }
    void checkLocationPermission(true);
    const app_listener = AppState.addEventListener('change', state => {
      if (state === 'active') void checkLocationPermission(false);
    });
    return () => { active = false; app_listener.remove(); };
  }, []);
  useEffect(() => {
    if (!recenter_key) return;
    if (location_enabled_ref.current) setFollowUser(true);
    else { location_callback.current?.('Enable location in Settings, then return to the map.'); void Linking.openSettings().catch(() => undefined); }
  }, [recenter_key]);
  const line_style = useMemo(
    () => ({ ...default_route_line_style, ...route_line_style }),
    [route_line_style],
  );
  const route_coordinates = useMemo<[number, number][]>(
    () => trip_memories.map(point => [point.longitude, point.latitude]),
    [trip_memories],
  );
  const replay_real_trip = demo_active && route_coordinates.length >= 2;
  const real_focus_targets = useMemo<FocusTarget[]>(
    () =>
      trip_memories
        .filter(point => !point.is_track_point)
        .map(point => ({
          id: point.id,
          coordinate: [point.longitude, point.latitude] as [number, number],
          focus_radius_meters: 220,
        })),
    [trip_memories],
  );
  const camera_options = useMemo(() => {
    const dwell_mask = trip_memories.map(point => Boolean(point.uri?.trim()));
    const timeline = buildRouteTimeline(route_coordinates, dwell_mask);
    return { dwell_mask, timeline };
  }, [route_coordinates, trip_memories]);
  const cinematic_pose = demo_active && cinematic
    ? replay_real_trip
      ? computeCameraPose(route_coordinates, real_focus_targets, demo_progress!, camera_options)
      : cinematicCamera(demo_progress!)
    : null;
  const active_card_id = cinematic_pose?.focus_target_id ?? null;
  useEffect(() => {
    if (!demo_active) return;
    if (cinematic && cinematic_pose) {
      camera.current?.setCamera({
        centerCoordinate: cinematic_pose.centerCoordinate,
        zoomLevel: cinematic_pose.zoomLevel,
        pitch: cinematic_pose.pitch,
        heading: cinematic_pose.heading,
        animationDuration: 60,
        animationMode: 'linearTo',
      });
    } else if (!cinematic) {
      const center = replay_real_trip
        ? interpolateRoute(route_coordinates, demo_progress!, camera_options)
        : routePosition(demo_progress!);
      camera.current?.setCamera({ centerCoordinate: center, zoomLevel: 14.5, pitch, heading: 0, animationDuration: 60 });
    }
  }, [demo_active, demo_progress, cinematic, cinematic_pose, pitch, replay_real_trip, route_coordinates, camera_options]);
  const route_key = useMemo(
    () => trip_memories.map(point => point.id).join('|'),
    [trip_memories],
  );
  const [line_progress, setLineProgress] = useState(1);
  useEffect(() => {
    if (!line_style.animated || route_coordinates.length < 2) {
      return;
    }
    let frame_id = 0;
    const start_time = Date.now();
    const duration = Math.max(200, line_style.animation_duration_ms);
    const step = () => {
      const elapsed = Date.now() - start_time;
      const next = Math.min(1, elapsed / duration);
      setLineProgress(next);
      if (next < 1) {
        frame_id = requestAnimationFrame(step);
      }
    };
    frame_id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame_id);
  }, [line_style.animated, line_style.animation_duration_ms, route_coordinates.length, route_key, route_replay_key]);
  const trip_route_geojson = useMemo(() => {
    if (route_coordinates.length < 2) return null;
    const coordinates = line_style.animated
      ? sliceLineByProgress(route_coordinates, line_progress)
      : route_coordinates;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates,
      },
    };
  }, [line_progress, line_style.animated, route_coordinates]);
  const [batch_items, setBatchItems] = useState<MapMemoryPoint[] | null>(null);
  const [map_zoom, setMapZoom] = useState(14);
  const reference_latitude = trip_memories[0]?.latitude ?? 37;
  const track_dots_geojson = useMemo(() => {
    const dots = trip_memories.filter(point => point.is_track_point);
    if (dots.length === 0) return null;
    return {
      type: 'FeatureCollection' as const,
      features: dots.map(point => ({
        type: 'Feature' as const,
        id: point.id,
        properties: { id: point.id },
        geometry: {
          type: 'Point' as const,
          coordinates: [point.longitude, point.latitude],
        },
      })),
    };
  }, [trip_memories]);
  const grouped_memories = useMemo(() => {
    const radius_meters = clusterRadiusMetersForZoom(map_zoom, reference_latitude);
    return clusterMemoriesByRange(trip_memories, radius_meters);
  }, [trip_memories, map_zoom, reference_latitude]);
  const tracked_route_geojson = useMemo(() => {
    if (tracked_coordinates.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: tracked_coordinates,
      },
    };
  }, [tracked_coordinates]);
  const terrain_active = three_d_enabled || (demo_active && cinematic);
  return <MapView style={StyleSheet.absoluteFill} styleURL={map_style_url} surfaceView={true}
    scrollEnabled zoomEnabled rotateEnabled pitchEnabled={three_d_enabled} logoEnabled attributionEnabled scaleBarEnabled={false}
    compassEnabled compassFadeWhenNorth={false} compassPosition={{ bottom: 122, right: 22 }}
    attributionPosition={{ bottom: 122, left: 12 }} logoPosition={{ bottom: 122, left: 42 }}
    onMapLoadingError={onError} onDidFinishLoadingStyle={onReady}
    onMapIdle={state => {
      const next_zoom = state.properties?.zoom;
      if (typeof next_zoom === 'number' && Number.isFinite(next_zoom)) {
        const rounded = Math.round(next_zoom);
        setMapZoom(current => (current === rounded ? current : rounded));
      }
    }}>
    <Camera
      ref={camera}
      defaultSettings={{ centerCoordinate: [0, 20], zoomLevel: 1.5, pitch }}
      followUserLocation={location_enabled && !demo_active && follow_user}
      followUserMode={UserTrackingMode.Follow}
      followZoomLevel={15}
      followPitch={pitch}
      onUserTrackingModeChange={event => {
        if (!event.nativeEvent.payload.followUserLocation) setFollowUser(false);
      }}
    />
    <RasterDemSource id="terrain-dem" url={terrain_source_url} tileSize={512} maxZoomLevel={14}>
      <Terrain sourceID="terrain-dem" style={{ exaggeration: terrain_active ? 1 : 0 }} />
    </RasterDemSource>
    {location_enabled && !demo_active && (
      <LocationPuck puckBearingEnabled puckBearing="heading" pulsing="default" visible />
    )}
    {!demo_active && tracked_route_geojson && (
      <ShapeSource id="tracked-route" shape={tracked_route_geojson}>
        <LineLayer
          id="tracked-route-border"
          style={{
            lineColor: line_style.border_color,
            lineWidth: 7,
            lineOpacity: line_style.border_opacity,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
        <LineLayer
          id="tracked-route-line"
          style={{
            lineColor: line_style.color,
            lineWidth: 4,
            lineOpacity: line_style.opacity,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
      </ShapeSource>
    )}
    {(!demo_active || replay_real_trip) && trip_route_geojson && (
      <ShapeSource id="trip-route" shape={trip_route_geojson}>
        <LineLayer
          id="trip-route-border"
          style={{
            lineColor: line_style.border_color,
            lineWidth: line_style.border_width,
            lineOpacity: line_style.border_opacity,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
        <LineLayer
          key={line_style.dasharray ? 'dashed' : 'solid'}
          id={line_style.dasharray ? 'trip-route-line-dashed' : 'trip-route-line-solid'}
          style={{
            lineColor: line_style.color,
            lineWidth: line_style.width,
            lineOpacity: line_style.opacity,
            lineCap: 'round',
            lineJoin: 'round',
            ...(line_style.dasharray ? { lineDasharray: line_style.dasharray } : {}),
          }}
        />
      </ShapeSource>
    )}
    {(!demo_active || replay_real_trip) && track_dots_geojson && (
      <ShapeSource
        id="trip-track-dots"
        shape={track_dots_geojson}
        hitbox={{ width: 28, height: 28 }}
        onPress={event => {
          const feature_id = event.features?.[0]?.properties?.id;
          if (typeof feature_id === 'string' && onMemoryPress) {
            onMemoryPress(feature_id);
          }
        }}
      >
        <CircleLayer
          id="trip-track-dots-layer"
          style={{
            circleRadius: 3.5,
            circleColor: line_style.color,
            circleOpacity: 0.85,
            circleStrokeColor: '#fffdf9',
            circleStrokeWidth: 1.5,
          }}
        />
      </ShapeSource>
    )}
    {(!demo_active || replay_real_trip) && route_leg_icons.map(leg => (
      <MarkerView
        key={leg.key}
        coordinate={[leg.longitude, leg.latitude]}
        allowOverlap={true}
        allowOverlapWithPuck={true}
        allowZElevate={true}
      >
        <View accessibilityLabel={leg.label} style={[styles.leg_icon_badge, { borderColor: leg.color }]}>
          <Text style={styles.leg_icon_text}>{leg.icon}</Text>
        </View>
      </MarkerView>
    ))}
    {(!demo_active || replay_real_trip) && grouped_memories.map(group => {
      const is_batch = group.items.length > 1;
      const marker_size =
        demo_active && cinematic
          ? active_card_id && group.items.some(item => item.id === active_card_id)
            ? 84
            : 64
          : 46;
      const marker_radius = demo_active && cinematic ? 14 : 11;
      return (
        <MarkerView
          key={group.key}
          coordinate={[group.longitude, group.latitude]}
          allowOverlap={true}
          allowOverlapWithPuck={true}
          allowZElevate={true}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              is_batch
                ? `${group.items.length} memories in this area. Tap to view all.`
                : group.primary.note?.trim() || 'Open trip memory'
            }
            onPress={() => {
              if (is_batch) {
                setBatchItems(group.items);
              } else {
                onMemoryPress?.(group.primary.id);
              }
            }}
            style={styles.memory_marker_wrap}
          >
            {is_batch && (
              <View
                pointerEvents="none"
                style={[
                  styles.batch_stack_back,
                  {
                    width: marker_size + 4,
                    height: marker_size + 4,
                    borderRadius: marker_radius + 3,
                  },
                ]}
              />
            )}
            <View style={styles.memory_marker}>
              <MemoryThumbnail
                uri={group.primary.uri}
                is_video={group.primary.is_video}
                cache_key={group.primary.cache_key}
                size={marker_size}
                border_radius={marker_radius}
              />
            </View>
            {is_batch && (
              <View style={styles.count_badge}>
                <Text style={styles.count_badge_text}>
                  {formatBatchCount(group.items.length)}
                </Text>
              </View>
            )}
          </Pressable>
        </MarkerView>
      );
    })}
    <MemoryBatchModal
      items={batch_items}
      onClose={() => setBatchItems(null)}
      onSelectMemory={memory_id => onMemoryPress?.(memory_id)}
    />
    {demo_active && replay_real_trip && (
      <ShapeSource
        id="trip-replay-position"
        shape={{
          type: 'Feature',
          properties: {},
          geometry: { type: 'Point', coordinates: interpolateRoute(route_coordinates, demo_progress!, camera_options) },
        }}
      >
        <CircleLayer id="trip-replay-position-dot" style={{ circleRadius: 9, circleColor: line_style.color, circleStrokeColor: '#fffdf9', circleStrokeWidth: 3 }} />
      </ShapeSource>
    )}
    {demo_active && !replay_real_trip && <>
      <Images images={demo_card_images} />
      <ShapeSource id="sample-route" shape={demo_route_geojson}>
        <LineLayer id="sample-route-border" style={{ lineColor: '#fffdf9', lineWidth: 10, lineCap: 'round', lineJoin: 'round' }} />
        <LineLayer id="sample-route-line" style={{ lineColor: '#8b80ff', lineWidth: 6, lineCap: 'round', lineJoin: 'round' }} />
      </ShapeSource>
      {cinematic && <ShapeSource id="demo-cards" shape={demo_cards_geojson}>
        <SymbolLayer id="demo-cards-layer"
          filter={['==', ['get', 'id'], active_card_id ?? '']}
          style={{
            iconImage: ['get', 'image_key'],
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
            iconPitchAlignment: 'viewport',
            iconAnchor: 'bottom',
            iconOffset: [10, 80],
            iconSize: ['interpolate', ['linear'], ['zoom'], 15, 0.18, 16.5, 0.28, 18, 0.42],
          }} />
      </ShapeSource>}
      <ShapeSource id="sample-position" shape={{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: routePosition(demo_progress!) } }}>
        <CircleLayer id="sample-position-dot" style={{ circleRadius: 9, circleColor: '#7767ff', circleStrokeColor: '#fffdf9', circleStrokeWidth: 3 }} />
      </ShapeSource>
    </>}
  </MapView>;
}

const styles = StyleSheet.create({
  memory_marker_wrap: {
    paddingTop: 7,
    paddingRight: 7,
    paddingLeft: 4,
    paddingBottom: 4,
  },
  batch_stack_back: {
    position: 'absolute',
    top: 3,
    left: 0,
    backgroundColor: '#F1E8DA',
    borderWidth: 2,
    borderColor: '#FFFDF9',
    transform: [{ rotate: '-6deg' }],
    elevation: 2,
  },
  memory_marker: {
    borderRadius: 14,
    borderWidth: 2.5,
    borderColor: '#fffdf9',
    backgroundColor: '#F1E8DA',
    overflow: 'hidden',
    elevation: 4,
  },
  count_badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 11,
    backgroundColor: '#D46D44',
    borderWidth: 2,
    borderColor: '#fffdf9',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  count_badge_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '900',
    color: '#fffdf9',
  },
  leg_icon_badge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#fffdf9',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
  },
  leg_icon_text: {
    fontSize: 12,
  },
});
