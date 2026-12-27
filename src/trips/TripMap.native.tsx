import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, MapView, MarkerView } from '@rnmapbox/maps';
import { map_style_url, mapbox_public_token } from '@/map/map.config';
import { MemoryThumbnail } from '@/map/MemoryThumbnail';
import { MemoryBatchModal } from '@/map/MemoryBatchModal';
import {
  clusterMemoriesByRange,
  clusterRadiusMetersForZoom,
  formatBatchCount,
} from '@/map/memory-clustering';
import type { MapMemoryPoint } from '@/map/map.types';
import { TripPreview } from '@/features/ui';
import { isVideoFile, mediaUri } from '@/local/media';
import type { Memory } from '@/local/repository';

export default function TripMap({
  memories,
  scope,
  onMemory,
}: {
  memories: Memory[];
  scope: string;
  onMemory: (id: string) => void;
}) {
  const [map_zoom, setMapZoom] = useState(13);
  const [batch_items, setBatchItems] = useState<MapMemoryPoint[] | null>(null);

  const points = useMemo<MapMemoryPoint[]>(() => {
    return memories
      .filter((memory) => memory.latitude !== null && memory.longitude !== null)
      .map((memory) => ({
        id: memory.id,
        latitude: memory.latitude!,
        longitude: memory.longitude!,
        captured_at: memory.captured_at ?? memory.created_at,
        note: memory.caption || null,
        uri: memory.file_name ? mediaUri(scope, memory.file_name) : null,
        is_video: memory.file_name ? isVideoFile(memory.file_name) : false,
        cache_key: memory.file_name || memory.id,
      }));
  }, [memories, scope]);

  const batches = useMemo(() => {
    if (points.length === 0) return [];
    const radius_meters = clusterRadiusMetersForZoom(map_zoom, points[0].latitude);
    return clusterMemoriesByRange(points, radius_meters);
  }, [points, map_zoom]);

  if (!points.length || !mapbox_public_token) {
    return <TripPreview />;
  }

  return (
    <View style={styles.container}>
      <MapView
        style={styles.map}
        styleURL={map_style_url}
        surfaceView={false}
        logoEnabled
        attributionEnabled
        onMapIdle={(state) => {
          const next_zoom = state.properties?.zoom;
          if (typeof next_zoom === 'number' && Number.isFinite(next_zoom)) {
            const rounded = Math.round(next_zoom);
            setMapZoom((current) => (current === rounded ? current : rounded));
          }
        }}
      >
        <Camera
          defaultSettings={{
            centerCoordinate: [points[0].longitude, points[0].latitude],
            zoomLevel: 13,
            pitch: 0,
          }}
        />
        {batches.map((batch) => {
          const is_batch = batch.items.length > 1;
          return (
            <MarkerView
              key={batch.key}
              coordinate={[batch.longitude, batch.latitude]}
              allowOverlap
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  is_batch
                    ? `${batch.items.length} memories in this area. Tap to view all.`
                    : 'Open memory at this location'
                }
                onPress={() => {
                  if (is_batch) {
                    setBatchItems(batch.items);
                  } else {
                    onMemory(batch.primary.id);
                  }
                }}
                style={styles.marker_wrap}
              >
                {is_batch && <View pointerEvents="none" style={styles.stack_back} />}
                <View style={styles.marker}>
                  <MemoryThumbnail
                    uri={batch.primary.uri}
                    is_video={batch.primary.is_video}
                    cache_key={batch.primary.cache_key}
                    size={48}
                    border_radius={12}
                  />
                </View>
                {is_batch && (
                  <View style={styles.count_badge}>
                    <Text style={styles.count_badge_text}>
                      {formatBatchCount(batch.items.length)}
                    </Text>
                  </View>
                )}
              </Pressable>
            </MarkerView>
          );
        })}
      </MapView>

      <MemoryBatchModal
        items={batch_items}
        onClose={() => setBatchItems(null)}
        onSelectMemory={onMemory}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 230,
    borderRadius: 24,
    overflow: 'hidden',
  },
  map: {
    flex: 1,
  },
  marker_wrap: {
    paddingTop: 7,
    paddingRight: 7,
    paddingLeft: 4,
    paddingBottom: 4,
  },
  stack_back: {
    position: 'absolute',
    top: 3,
    left: 0,
    width: 52,
    height: 52,
    borderRadius: 15,
    backgroundColor: '#F1E8DA',
    borderWidth: 2,
    borderColor: '#FFFDF9',
    transform: [{ rotate: '-6deg' }],
  },
  marker: {
    borderRadius: 14,
    borderWidth: 2.5,
    borderColor: '#FFFDF9',
    backgroundColor: '#F1E8DA',
    overflow: 'hidden',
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
    borderColor: '#FFFDF9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  count_badge_text: {
    fontFamily: 'Nunito',
    fontSize: 11,
    fontWeight: '900',
    color: '#FFFDF9',
  },
});
