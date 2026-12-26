import { MotionPressable as Pressable } from '@/features/MotionPressable';
import { useMemo } from 'react';
import { ActivityIndicator, FlatList, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useQuery } from '@powersync/react-native';
import { router } from 'expo-router';
import { useLocalData } from '@/local/LocalDataProvider';
import type { TripRepository } from '@/local/repository';
import { useLocalQuery } from '@/features/use-local-query';
import {
  list_trips_sql,
  mapPowerSyncTrip,
  type PowerSyncTripRow,
} from '@/powersync/trips';
import { useTripCoverUris } from '@/powersync/use-trip-cover-uris';
import { Button, Empty, Feedback, Page, TripPreview, useUiStyles, type ClaySpotKind } from '@/features/ui';
import { formatTripDateTime } from './trip-date-time';

const getDraft = async (repo: TripRepository) => repo.getPickerDraft();
const cover_tones: ('apricot' | 'sage' | 'oat')[] = ['apricot', 'sage', 'oat'];
const cover_spots: ClaySpotKind[] = ['map', 'journal', 'camera'];

export default function TripListScreen() {
  const repo = useLocalData();
  const { tokens, styles: ui } = useUiStyles();
  const { data: trip_rows, isLoading: trips_loading, error: trips_error } = useQuery<PowerSyncTripRow>(list_trips_sql);
  const { value: draft } = useLocalQuery(getDraft, null);
  const trips = useMemo(() => trip_rows.map(mapPowerSyncTrip), [trip_rows]);
  const cover_uris = useTripCoverUris(repo.scope, trips);
  const loading = trips_loading;
  const error = trips_error ? trips_error.message : '';

  return (
    <Page
      title="Trips"
      scroll={false}
      action={<Button title="+ New" onPress={() => router.push('/(main)/create-trip')} />}>
      <FlatList
        data={trips}
        keyExtractor={(trip) => trip.id}
        contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: 36, gap: 14 }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: trips.length > 0 ? 2 : 0 }}>
            <Feedback text={error} />
            {draft && (
              <Button
                title="Resume photo selection"
                secondary
                onPress={() =>
                  router.push({
                    pathname: '/(main)/memory',
                    params: { trip_id: draft.trip_id, ...(draft.memory_id ? { memory_id: draft.memory_id } : {}) },
                  })
                }
              />
            )}
            {loading && <ActivityIndicator color={tokens.colors.accent} />}
          </View>
        }
        ListEmptyComponent={
          !loading ? (
            <Empty
              symbol="+"
              clay="journal"
              title="Ready for a trip?"
              body="Pack your first route, photos, and little detours right here. Works offline too."
            />
          ) : undefined
        }
        renderItem={({ item: trip, index }) => {
          const cover_uri = cover_uris[trip.id] ?? null;
          const tone = cover_tones[index % cover_tones.length];
          const clay = cover_spots[index % cover_spots.length];
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open trip ${trip.name}`}
              onPress={() => router.push({ pathname: '/(main)/trip/[id]', params: { id: trip.id } })}
              style={[ui.card, { padding: 0, overflow: 'hidden', gap: 0 }]}>
              {cover_uri ? (
                <Image
                  accessibilityLabel={`${trip.name} cover`}
                  source={{ uri: cover_uri }}
                  cachePolicy="memory-disk"
                  contentFit="cover"
                  style={{ width: '100%', height: 168 }}
                />
              ) : (
                <TripPreview clay={clay} tone={tone} />
              )}
              <View style={{ padding: 14, gap: 4 }}>
                <Text numberOfLines={1} style={ui.title}>
                  {trip.name}
                </Text>
                <View style={[ui.row, { justifyContent: 'space-between' }]}>
                  <Text style={ui.small}>
                    {trip.memory_count ?? 0} {trip.memory_count === 1 ? 'memory' : 'memories'}
                  </Text>
                  {!!trip.start_date && (
                    <Text numberOfLines={1} style={ui.small}>
                      {formatTripDateTime(trip.start_date)}
                      {trip.end_date ? ` → ${formatTripDateTime(trip.end_date, true)}` : ''}
                    </Text>
                  )}
                </View>
              </View>
            </Pressable>
          );
        }}
        ListFooterComponent={
          trips.length > 0 ? (
            <Text style={[ui.small, { textAlign: 'center', marginTop: 6 }]}>
              Saved on this phone first. Open a trip to check upload status.
            </Text>
          ) : undefined
        }
      />
    </Page>
  );
}
