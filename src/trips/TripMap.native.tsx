import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Camera, MapView, MarkerView } from '@rnmapbox/maps';
import { useThemeTokens } from '@/hooks/use-theme';
import { mapbox_public_token, resolveMapStyleUrl } from '@/map/map.config';
import { useMapStyle } from '@/map/map-style.store';
import { MemoryPin } from '@/map/MemoryPin';
import { MemoryBatchModal } from '@/map/MemoryBatchModal';
import {
  clusterMemoriesByRange,
  clusterRadiusMetersForZoom,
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
  const tokens = useThemeTokens();
  const { map_style_id } = useMapStyle();
  const active_style_url = resolveMapStyleUrl(map_style_id, tokens.is_dark);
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
        styleURL={active_style_url}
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
              anchor={{ x: 0.5, y: 1 }}
              allowOverlap
            >
              <MemoryPin
                items={batch.items}
                primary={batch.primary}
                size={46}
                onPress={() => {
                  if (is_batch) {
                    setBatchItems(batch.items);
                  } else {
                    onMemory(batch.primary.id);
                  }
                }}
              />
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
});
