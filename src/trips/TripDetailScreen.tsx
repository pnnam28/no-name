import { MotionPressable as Pressable, MotionPanel } from '@/features/MotionPressable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useQuery } from '@powersync/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useLocalData } from '@/local/LocalDataProvider';
import type { Memory, TripRepository } from '@/local/repository';
import { isVideoFile, saveErrorMessage } from '@/local/media';
import TripVideo from '@/local/TripVideo';
import {
  mapPowerSyncTrip,
  type PowerSyncTripRow,
  deletePowerSyncTrip,
  updatePowerSyncTrip,
} from '@/powersync/trips';
import {
  deleteTripContentCard,
  list_trip_content_cards_sql,
  mapTripContentCard,
  mapTripContentFile,
  type PowerSyncTripContentCardRow,
  type PowerSyncTripContentFileRow,
} from '@/powersync/trip-content';
import { uploadTripContentFile, getTripContentFileAccessUrl } from '@/powersync/trip-content-upload';
import {
  downloadTripContentFile,
  getLocalTripContentFileUri,
  isTripContentFileAvailableRemotely,
} from '@/powersync/trip-content-download';
import { useProfile } from '@/profile/ProfileProvider';
import { useLocalQuery } from '@/features/use-local-query';
import { Button, Empty, Feedback, Page, useUiStyles } from '@/features/ui';
import { TripSummaryCard } from './TripSummaryCard';
import { buildTripSummary, type TripSummaryPoint } from './trip-summary';
import { useTripSteps } from './use-trip-steps';
import { formatTripDateTime } from './trip-date-time';
// Fetch all file rows belonging to cards in this trip in one query.
const list_trip_files_sql =
  'SELECT f.id, f.content_id, f.storage_key, f.upload_time, f.last_modify_time, f.meta_data, f.upload_status, f.file_type, f.mime_type FROM trip_content_files f INNER JOIN trip_content_card c ON c.id = f.content_id WHERE c.trip_id = ?';
export default function TripDetailScreen() {
  const { id } = useLocalSearchParams<{
    id: string;
  }>();
  const repo = useLocalData();
  const { tokens, styles: ui } = useUiStyles();
  const { profile } = useProfile();
  const [now_ms] = useState(() => Date.now());
  const owner_id = profile?.id || repo.user_id;
  const [message, setMessage] = useState('');
  const [viewer, setViewer] = useState<{ uri: string; memory_id: string; editable: boolean } | null>(null);
  const [summary_open, setSummaryOpen] = useState(false);
  const [media_ratios, setMediaRatios] = useState<Record<string, number>>({});
  const updateMediaRatio = useCallback((memory_id: string, width: number, height: number) => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    const clamped = Math.min(1.55, Math.max(0.68, width / height));
    setMediaRatios((prev) => {
      const current = prev[memory_id];
      if (current !== undefined && Math.abs(current - clamped) < 0.02) return prev;
      return { ...prev, [memory_id]: clamped };
    });
  }, []);
  const [retrying_ids, setRetryingIds] = useState<Record<string, boolean>>({});
  const [upload_errors, setUploadErrors] = useState<Record<string, string>>({});
  const retry_locks = useRef(new Set<string>());
  const { data: trip_rows, isLoading: trip_loading, error: trip_error } = useQuery<PowerSyncTripRow>(
    'SELECT id, image_cover_key, created_time, ended_time, trip_name, privacy FROM trip WHERE id = ?',
    [id],
    { throttleMs: 350, active: Boolean(id) },
  );
  const { data: card_rows, isLoading: cards_loading, error: cards_error } = useQuery<PowerSyncTripContentCardRow>(
    list_trip_content_cards_sql,
    [id],
    { throttleMs: 350, active: Boolean(id) },
  );

  const { data: file_rows, isLoading: files_loading, error: files_error } = useQuery<PowerSyncTripContentFileRow>(
    list_trip_files_sql,
    [id],
    { throttleMs: 350, active: Boolean(id) },
  );

  // Merge cards and files into one map keyed by card ID.
  const cards_and_files = useMemo(() => {
    const map = new Map<
      string,
      {
        url: string | null;
        card: ReturnType<typeof mapTripContentCard> | null;
        file: ReturnType<typeof mapTripContentFile> | null;
      }
    >();
    for (const card_row of card_rows) {
      if (!map.has(card_row.id)) {
        map.set(card_row.id, {
          url: null,
          card: mapTripContentCard(card_row),
          file: null,
        });
      }
    }
    for (const file_row of file_rows) {
      const file = mapTripContentFile(file_row);
      if (!file.content_id) continue;
      const local_uri = getLocalTripContentFileUri(repo.scope, file);
      const existing = map.get(file.content_id);
      if (!existing) {
        map.set(file.content_id, { url: local_uri, card: null, file });
      } else if (!existing.file) {
        existing.url = local_uri;
        existing.file = file;
      }
    }
    return map;
  }, [card_rows, file_rows, repo.scope]);

  const trip = useMemo(() => (trip_rows[0] ? mapPowerSyncTrip(trip_rows[0]) : null), [trip_rows]);
  // Track which remote files are currently being downloaded to this phone.
  const [downloading_ids, setDownloadingIds] = useState<Record<string, boolean>>({});
  // Active memory card for the in-app actions modal (avoids Android's 3-button Alert.alert limit).
  const [menu_target, setMenuTarget] = useState<{
    memory: Memory;
    file: ReturnType<typeof mapTripContentFile> | null | undefined;
    can_download: boolean;
  } | null>(null);
  // Signed 1-hour read URLs and failed lookups scoped by trip ID (avoids synchronous reset in effects).
  const [remote_url_state, setRemoteUrlState] = useState<{
    trip_id: string;
    urls: Record<string, string>;
    failed: Record<string, boolean>;
  }>({ trip_id: id, urls: {}, failed: {} });
  const remote_urls = remote_url_state.trip_id === id ? remote_url_state.urls : {};
  const failed_remote_ids = remote_url_state.trip_id === id ? remote_url_state.failed : {};
  // Track file IDs we already requested so the effect does not re-fetch on re-renders.
  const requested_file_ids = useRef<Set<string>>(new Set());
  // Abort controller scoped to the current trip ID (not recreated on cards_and_files updates).
  const trip_abort_ref = useRef<AbortController | null>(null);

  // Abort stale requests and reset request tracking only when switching trips or unmounting.
  useEffect(() => {
    const controller = new AbortController();
    trip_abort_ref.current = controller;
    requested_file_ids.current.clear();
    return () => {
      controller.abort();
      if (trip_abort_ref.current === controller) {
        trip_abort_ref.current = null;
      }
    };
  }, [id]);

  // Local-first fallback: fetch signed URLs per file independently so fast responses render right away
  // and PowerSync re-renders never abort or drop in-flight results.
  useEffect(() => {
    const controller = trip_abort_ref.current;
    if (!controller || controller.signal.aborted) return;

    const missing_files: ReturnType<typeof mapTripContentFile>[] = [];
    for (const { url, file } of cards_and_files.values()) {
      if (!file || url) continue;
      if (!isTripContentFileAvailableRemotely(file)) continue;
      if (requested_file_ids.current.has(file.id)) continue;
      requested_file_ids.current.add(file.id);
      missing_files.push(file);
    }
    if (missing_files.length === 0) return;

    for (const file of missing_files) {
      void getTripContentFileAccessUrl(
        id,
        file.id,
        file.mime_type,
        controller.signal,
      )
        .then((url) => {
          if (controller.signal.aborted) {
            requested_file_ids.current.delete(file.id);
            return;
          }
          setRemoteUrlState((prev) => {
            const base = prev.trip_id === id ? prev : { trip_id: id, urls: {}, failed: {} };
            if (base.urls[file.id] === url && !base.failed[file.id]) return prev;
            const next_failed = { ...base.failed };
            delete next_failed[file.id];
            return { trip_id: id, urls: { ...base.urls, [file.id]: url }, failed: next_failed };
          });
        })
        .catch((failure) => {
          requested_file_ids.current.delete(file.id);
          if (controller.signal.aborted) return;
          console.warn('[TripDetail] failed to load access URL', file.id, failure);
          setRemoteUrlState((prev) => {
            const base = prev.trip_id === id ? prev : { trip_id: id, urls: {}, failed: {} };
            if (base.failed[file.id]) return prev;
            return { trip_id: id, urls: base.urls, failed: { ...base.failed, [file.id]: true } };
          });
        });
    }
  }, [cards_and_files, id]);

  // Collapse empty tracked GPS cards into a single summary bar so they don't flood the trip list.
  const [show_track_points, setShowTrackPoints] = useState(false);
  // Adapt PowerSync cards + files into the Memory shape expected by TripMap and the card list below.
  const { memories, track_memories } = useMemo<{ memories: Memory[]; track_memories: Memory[] }>(() => {
    const content_list: Memory[] = [];
    const track_list: Memory[] = [];
    for (const { card, file } of cards_and_files.values()) {
      if (!card) continue;
      const created_at = card.meta_data.created_at ?? file?.upload_time ?? '';
      const updated_at = card.meta_data.updated_at ?? file?.last_modify_time ?? created_at;
      const item: Memory = {
        id: card.id,
        owner_id: card.owner_id,
        trip_id: card.trip_id,
        caption: card.meta_data.note ?? '',
        file_name: file?.meta_data.local_file_name ?? '',
        source: card.meta_data.source === 'camera' ? 'camera' : 'library',
        captured_at: card.meta_data.captured_at ?? null,
        latitude: typeof card.meta_data.latitude === 'number' ? card.meta_data.latitude : null,
        longitude: typeof card.meta_data.longitude === 'number' ? card.meta_data.longitude : null,
        upload_status: file?.upload_status ?? null,
        created_at,
        updated_at,
        local_version: 1,
        deleted_at: null,
      };
      const is_empty_track = !file && !item.caption.trim() && card.meta_data.source === 'track';
      if (is_empty_track) {
        track_list.push(item);
      } else {
        content_list.push(item);
      }
    }
    return { memories: content_list, track_memories: track_list };
  }, [cards_and_files]);
    const trip_summary = useMemo(() => {
        const points: TripSummaryPoint[] = [];
        for (const item of [...memories, ...track_memories]) {
            if (item.latitude === null || item.longitude === null) continue;
            points.push({
                id: item.id,
                latitude: item.latitude,
                longitude: item.longitude,
                timestamp: item.captured_at ?? item.created_at ?? null,
            });
        }
        return buildTripSummary(points, memories.length, track_memories.length);
    }, [memories, track_memories]);
    const trip_steps = useTripSteps(trip?.id, trip?.start_date, trip?.end_date);
    const query = useCallback(async (r: TripRepository) => ({ invites: await r.listInvites(id) }), [id]);
    const { value: local_data, loading: local_loading, error: local_error } = useLocalQuery(query, { invites: [] } as Awaited<ReturnType<typeof query>>);
    const data = { trip, memories, invites: local_data.invites };
    const loading = trip_loading || cards_loading || files_loading || local_loading;
    const error = trip_error?.message || cards_error?.message || files_error?.message || local_error;
    const editMemory = (memory_id: string) => router.push({ pathname: '/(main)/memory', params: { trip_id: id, memory_id } });
    // Files in this trip that exist remotely and are not yet stored on this device.
    const downloadable_files = useMemo(() => {
        const list: ReturnType<typeof mapTripContentFile>[] = [];
        for (const { url, file } of cards_and_files.values()) {
            if (!file || url) continue;
            if (!isTripContentFileAvailableRemotely(file)) continue;
            list.push(file);
        }
        return list;
    }, [cards_and_files]);
    const [downloading_all, setDownloadingAll] = useState(false);
    const [download_all_progress, setDownloadAllProgress] = useState<{ done: number; total: number } | null>(null);
    async function downloadFile(file: ReturnType<typeof mapTripContentFile>) {
        if (downloading_ids[file.id]) return;
        setDownloadingIds(prev => ({ ...prev, [file.id]: true }));
        setMessage('');
        try {
            await downloadTripContentFile({
                scope: repo.scope,
                trip_id: id,
                file,
                signed_url: remote_urls[file.id],
            });
        }
        catch (failure) {
            setMessage(saveErrorMessage(failure));
        }
        finally {
            setDownloadingIds(prev => {
                const next = { ...prev };
                delete next[file.id];
                return next;
            });
        }
    }
    async function downloadAllFiles() {
        if (downloading_all || downloadable_files.length === 0) return;
        const targets = [...downloadable_files];
        setDownloadingAll(true);
        setDownloadAllProgress({ done: 0, total: targets.length });
        setMessage('');
        let failed_count = 0;
        try {
            for (let i = 0; i < targets.length; i += 1) {
                const file = targets[i];
                if (downloading_ids[file.id]) {
                    setDownloadAllProgress({ done: i + 1, total: targets.length });
                    continue;
                }
                setDownloadingIds(prev => ({ ...prev, [file.id]: true }));
                try {
                    await downloadTripContentFile({
                        scope: repo.scope,
                        trip_id: id,
                        file,
                        signed_url: remote_urls[file.id],
                    });
                }
                catch {
                    failed_count += 1;
                }
                finally {
                    setDownloadingIds(prev => {
                        const next = { ...prev };
                        delete next[file.id];
                        return next;
                    });
                }
                setDownloadAllProgress({ done: i + 1, total: targets.length });
            }
            if (failed_count > 0) {
                setMessage(`${failed_count} ${failed_count === 1 ? 'file' : 'files'} could not be downloaded. Tap again to retry.`);
            }
        }
        finally {
            setDownloadingAll(false);
            setDownloadAllProgress(null);
        }
    }
    async function retryUpload(file: ReturnType<typeof mapTripContentFile>) {
    if (retry_locks.current.has(file.id)) return;
    retry_locks.current.add(file.id);
    setRetryingIds(prev => ({ ...prev, [file.id]: true }));
    setUploadErrors(prev => ({ ...prev, [file.id]: '' }));
    try {
      const local_uri = getLocalTripContentFileUri(repo.scope, file);
      if (!local_uri) throw new Error('The local copy is not available on this phone.');
      await uploadTripContentFile({ trip_id: id, file_id: file.id, local_uri, content_type: file.mime_type });
      setMessage('Upload confirmed by the server.');
    } catch (failure) {
      setUploadErrors(prev => ({ ...prev, [file.id]: saveErrorMessage(failure) }));
    } finally {
      retry_locks.current.delete(file.id);
      setRetryingIds(prev => ({ ...prev, [file.id]: false }));
    }
  }
  async function removeTrip() { try {
        await deletePowerSyncTrip(id);
        router.replace('/(main)/(tabs)/trips');
    }
    catch (failure) {
        setMessage(saveErrorMessage(failure));
    } }
    async function endTrip() {
        if (!data.trip) return;
        try {
            await updatePowerSyncTrip({
                id: data.trip.id,
                name: data.trip.name,
                start_date: data.trip.start_date ?? '',
                end_date: new Date().toISOString(),
            });
            setMessage('Trip ended.');
        }
        catch (failure) {
            setMessage(saveErrorMessage(failure));
        }
    }
    function memoryMenu(
        memory: Memory,
        file: ReturnType<typeof mapTripContentFile> | null | undefined,
        can_download: boolean,
    ) {
        setMenuTarget({ memory, file, can_download });
    }
    function confirmDeleteMemory(memory_id: string) {
        Alert.alert('Delete this memory?', 'It will be removed from this trip.', [
            { text: 'Keep', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => { void deleteTripContentCard(memory_id).catch(failure => setMessage(saveErrorMessage(failure))); } },
        ]);
    }
    return <Page title={data.trip?.name ?? 'Your trip'} back action={data.trip ? <Button title="Edit" secondary onPress={() => router.push({ pathname: '/(main)/create-trip', params: { id } })}/> : undefined} footer={data.trip ? <Button title="＋ Add memory" onPress={() => router.push({ pathname: '/(main)/memory', params: { trip_id: id } })}/> : undefined}><Feedback text={error || message}/>
    {!loading && !data.trip ? <Empty symbol="⌖" title="Trip not available" body="This trip may have been deleted or belongs to another account."/> : data.trip && <>
      {/*<TripMap memories={data.memories} scope={repo.scope} onMemory={editMemory}/><Text style={ui.small}>Only you have access. {data.invites.length ? `${data.invites.length} invitation drafts have not been sent.` : 'No members have been invited.'}</Text>*/}
      <View style={[ui.row, { justifyContent: 'space-between' }]}><Text style={ui.label}>Trip journal</Text><Button title={summary_open ? 'Hide summary' : 'Trip summary'} secondary onPress={() => setSummaryOpen(value => !value)}/></View>
      {summary_open && <MotionPanel><TripSummaryCard summary={trip_summary} steps={trip_steps}/></MotionPanel>}
      {trip_summary.geotagged_count >= 2 && (
        <Button
          title="▶ Replay trip in 3D (beta)"
          onPress={() => router.push({ pathname: '/(main)/(tabs)', params: { replay_trip_id: id } })}
        />
      )}
      {!!data.trip.start_date && <Text style={ui.copy}>{formatTripDateTime(data.trip.start_date)}{data.trip.end_date ? ` → ${formatTripDateTime(data.trip.end_date, true)}` : ''}</Text>}
      <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={ui.title}>Memories ({data.memories.length})</Text>
        {(downloadable_files.length > 0 || downloading_all) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Download all trip media"
            disabled={downloading_all}
            onPress={() => { void downloadAllFiles(); }}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 999,
              backgroundColor: downloading_all ? tokens.colors.accent_soft : tokens.colors.accent,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: downloading_all ? tokens.colors.accent : tokens.colors.accent_ink }}>
              {downloading_all && download_all_progress
                ? `Downloading ${download_all_progress.done}/${download_all_progress.total}`
                : `↓ Download all (${downloadable_files.length})`}
            </Text>
          </Pressable>
        )}
      </View>{data.memories.length === 0 && track_memories.length === 0 && <Empty symbol="+" clay="camera" title="Your first memory goes here" body="Add a photo from your library or take a new one. Include a location to pin it on the map."/>}
      {(() => {
        const chapter_map = new Map<string, { label: string; sort_key: number; memories: typeof data.memories }>();
        for (const memory of data.memories) {
          const raw_time = memory.captured_at ?? memory.created_at;
          const parsed = raw_time ? new Date(raw_time) : null;
          const valid = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
          const key = valid
            ? `${valid.getFullYear()}-${String(valid.getMonth() + 1).padStart(2, '0')}-${String(valid.getDate()).padStart(2, '0')}`
            : 'undated';
          const label = valid
            ? new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(valid)
            : 'Undated';
          const sort_key = valid
            ? new Date(valid.getFullYear(), valid.getMonth(), valid.getDate()).getTime()
            : Number.MAX_SAFE_INTEGER;
          const existing = chapter_map.get(key);
          if (existing) existing.memories.push(memory);
          else chapter_map.set(key, { label, sort_key, memories: [memory] });
        }
        const chapters = Array.from(chapter_map.values()).sort((a, b) => a.sort_key - b.sort_key);
        let day_number = 0;

        return chapters.map(chapter => {
          const is_dated = chapter.sort_key !== Number.MAX_SAFE_INTEGER;
          if (is_dated) day_number++;
          const sorted_memories = [...chapter.memories].sort((a, b) => {
            const ta = Date.parse(a.captured_at ?? a.created_at ?? '') || 0;
            const tb = Date.parse(b.captured_at ?? b.created_at ?? '') || 0;
            return ta - tb;
          });
          let photo_count = 0;
          let video_count = 0;
          let geo_count = 0;
          for (const item of sorted_memories) {
            const entry = cards_and_files.get(item.id);
            const file = entry?.file;
            const is_video = file ? file.mime_type === 'video/mp4' : (item.file_name ? isVideoFile(item.file_name) : false);
            if (is_video) video_count++;
            else photo_count++;
            if (item.latitude !== null && item.longitude !== null) geo_count++;
          }
          const summary_parts = [
            `${sorted_memories.length} ${sorted_memories.length === 1 ? 'memory' : 'memories'}`,
            photo_count > 0 ? `${photo_count} ${photo_count === 1 ? 'photo' : 'photos'}` : null,
            video_count > 0 ? `${video_count} ${video_count === 1 ? 'video' : 'videos'}` : null,
            geo_count > 0 ? `${geo_count} mapped` : null,
          ].filter(Boolean);

          const left_column: typeof sorted_memories = [];
          const right_column: typeof sorted_memories = [];
          let left_height = 0;
          let right_height = 0;
          for (const item of sorted_memories) {
            const ratio = media_ratios[item.id] ?? 1.05;
            // Approximate normalized height (media height + card caption footer).
            const estimated = 1 / ratio + 0.52;
            if (left_height <= right_height) {
              left_column.push(item);
              left_height += estimated;
            } else {
              right_column.push(item);
              right_height += estimated;
            }
          }

          const renderMemoryCard = (memory: (typeof sorted_memories)[number]) => {
            // Prefer the local file URI on disk; fall back to the fetched 1-hour signed URL.
            const entry = cards_and_files.get(memory.id);
            const file = entry?.file;
            const uri = entry?.url ?? (file ? remote_urls[file.id] ?? null : null);
            const is_video = file ? file.mime_type === 'video/mp4' : (memory.file_name ? isVideoFile(memory.file_name) : false);
            const can_download = !entry?.url && !!file && isTripContentFileAvailableRemotely(file);
            const is_downloading = !!file && !!downloading_ids[file.id];
            const display_time = memory.captured_at ?? memory.created_at;
            const upload_confirmed = file?.upload_status === 'completed' && !!file.storage_key;
            const upload_failed = file?.upload_status === 'failed';
            const local_available = !!entry?.url;
            const media_ratio = media_ratios[memory.id] ?? (is_video ? 1.25 : 1.0);
            const status_label = is_downloading
              ? 'Downloading…'
              : retrying_ids[file?.id ?? '']
                ? 'Uploading…'
                : upload_confirmed
                  ? 'Synced'
                  : upload_failed
                    ? 'Needs retry'
                    : 'Pending';
            const status_color = upload_failed
              ? tokens.colors.destructive
              : upload_confirmed
                ? tokens.colors.success
                : tokens.colors.text_muted;
            const status_bg = upload_failed
              ? tokens.colors.destructive_soft
              : upload_confirmed
                ? tokens.colors.success_soft
                : tokens.colors.surface_subtle;

            return (
              <View
                key={memory.id}
                style={[ui.card, { padding: 0, overflow: 'hidden', gap: 0 }]}>
                {uri ? is_video ? (
                  <TripVideo uri={uri} style={{ width: '100%', aspectRatio: media_ratio }} />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="View photo full screen"
                    onPress={() => setViewer({ uri, memory_id: memory.id, editable: memory.owner_id === owner_id })}>
                    <Image
                      accessibilityLabel="Trip memory photo"
                      source={{ uri, cacheKey: file?.storage_key || file?.id || memory.id }}
                      cachePolicy="memory-disk"
                      contentFit="cover"
                      onLoad={(event) => {
                        updateMediaRatio(memory.id, event.source.width, event.source.height);
                      }}
                      style={{ width: '100%', aspectRatio: media_ratio }}
                    />
                  </Pressable>
                ) : file ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="View or edit memory"
                    onPress={() => editMemory(memory.id)}
                    style={{
                      width: '100%',
                      aspectRatio: media_ratio,
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingHorizontal: 8,
                      backgroundColor: tokens.colors.cover_oat,
                    }}>
                    <Text style={[ui.small, { textAlign: 'center' }]}>
                      {is_downloading ? 'Downloading…' : can_download && !failed_remote_ids[file.id] ? 'Loading…' : 'Not on phone'}
                    </Text>
                  </Pressable>
                ) : null}

                <View style={{ padding: 10, gap: 6 }}>
                  <View style={{ gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                      <Text numberOfLines={1} style={[ui.label, { flex: 1 }]}>
                        {memory.caption.trim() || (profile?.display_name || profile?.username || 'Memory')}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Memory actions"
                        onPress={() => memoryMenu(memory, file, can_download)}
                        style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.colors.surface_subtle }}>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: tokens.colors.text_primary }}>⋮</Text>
                      </Pressable>
                    </View>
                    <Text numberOfLines={1} style={ui.small}>
                      {display_time ? new Date(display_time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'Just now'}
                      {memory.latitude !== null ? ' · Pinned' : ''}
                    </Text>
                  </View>

                  {file && (
                    <View style={{ gap: 6 }}>
                      <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: status_bg }}>
                        <Text accessibilityLiveRegion="polite" style={{ fontSize: 11, fontWeight: '700', color: status_color }}>
                          {status_label}
                        </Text>
                      </View>
                      {!!upload_errors[file.id] && (
                        <Text numberOfLines={2} style={{ fontSize: 11, color: tokens.colors.destructive }}>
                          {upload_errors[file.id]}
                        </Text>
                      )}
                      {upload_failed && local_available && memory.owner_id === owner_id && (
                        <Button
                          title="Retry"
                          busyTitle="Sending…"
                          busy={!!retrying_ids[file.id]}
                          onPress={() => { void retryUpload(file); }}
                        />
                      )}
                    </View>
                  )}
                </View>
              </View>
            );
          };

          return (
            <View key={`${chapter.sort_key}-${chapter.label}`} style={{ gap: 10 }}>
              <View style={{ paddingHorizontal: 4, paddingTop: 6, gap: 2 }}>
                <Text style={ui.label}>{is_dated ? `Day ${day_number} · ${chapter.label}` : chapter.label}</Text>
                <Text style={ui.small}>{summary_parts.join(' · ')}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <View style={{ flex: 1, gap: 12 }}>{left_column.map(renderMemoryCard)}</View>
                <View style={{ flex: 1, gap: 12 }}>{right_column.map(renderMemoryCard)}</View>
              </View>
            </View>
          );
        });
      })()}
      {track_memories.length > 0 && (
        <View style={[ui.card, { padding: 12, gap: 8 }]}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: show_track_points }} onPress={() => setShowTrackPoints(value => !value)} style={[ui.row, { justifyContent: 'space-between' }]}>
            <Text style={ui.label}>⌖ {track_memories.length} tracked route {track_memories.length === 1 ? 'point' : 'points'}</Text>
            <Text style={ui.small}>{show_track_points ? 'Hide ⌃' : 'Show ⌄'}</Text>
          </Pressable>
          {show_track_points && track_memories.slice(0, 100).map(point => (
            <View key={point.id} style={[ui.row, { justifyContent: 'space-between', paddingVertical: 2 }]}>
              <Text numberOfLines={1} style={[ui.small, { flex: 1 }]}>{point.latitude !== null ? `${point.latitude.toFixed(5)}, ${point.longitude!.toFixed(5)}` : 'No coords'} · {point.created_at ? new Date(point.created_at).toLocaleTimeString() : ''}</Text>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Add content to tracked point" onPress={() => editMemory(point.id)}>
                  <Text style={[ui.small, { color: tokens.colors.accent, fontWeight: '700' }]}>Add</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Delete tracked point" onPress={() => confirmDeleteMemory(point.id)}>
                  <Text style={[ui.small, { color: tokens.colors.destructive }]}>Delete</Text>
                </Pressable>
              </View>
            </View>
          ))}
          {show_track_points && track_memories.length > 100 && (
            <Text style={ui.small}>Showing first 100 of {track_memories.length} tracked points.</Text>
          )}
        </View>
      )}
      {(!data.trip.end_date || Date.parse(data.trip.end_date) > now_ms) && (
        <Button
          title="End trip"
          secondary
          onPress={() => Alert.alert('End this trip?', 'Sets the trip end time to now.', [
            { text: 'Keep going', style: 'cancel' },
            { text: 'End trip', onPress: () => { void endTrip(); } },
          ])}
        />
      )}
      {data.invites.length > 0 && <View style={ui.card}><Text style={ui.label}>Invitations · not sent</Text>{data.invites.map(invite => <Text style={ui.copy} key={invite.id}>@{invite.username}</Text>)}</View>}
      <Button title="Delete trip" destructive onPress={() => Alert.alert('Delete this trip?', 'This removes the trip and queues the change for sync. Check any pending uploads before continuing.', [{ text: 'Keep trip', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { void removeTrip(); } }])}/>
    </>}
    <Modal visible={!!viewer} animationType="fade" onRequestClose={() => setViewer(null)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#161816' }}>
        <View style={{ alignItems: 'flex-end', padding: 12 }}><Pressable accessibilityRole="button" accessibilityLabel="Close photo" onPress={() => setViewer(null)} style={[ui.icon, { backgroundColor: tokens.colors.surface, borderRadius: 24 }]}><Text style={ui.label}>✕</Text></Pressable></View>
        {!!viewer && <MotionPanel style={{ flex: 1 }}><Image source={{ uri: viewer.uri }} contentFit="contain" style={{ width: '100%', height: '100%' }}/></MotionPanel>}
        {viewer?.editable && <Button title="Edit memory" secondary onPress={() => { const memory_id = viewer.memory_id; setViewer(null); editMemory(memory_id); }}/>}
      </SafeAreaView>
    </Modal>
    <Modal visible={!!menu_target} transparent animationType="fade" onRequestClose={() => setMenuTarget(null)}>
      <Pressable style={{ flex: 1, backgroundColor: tokens.colors.scrim, justifyContent: 'center', padding: 24 }} onPress={() => setMenuTarget(null)}>
        <Pressable style={[ui.card, { gap: 10 }]} onPress={() => {}}>
          <Text style={ui.title}>Your memory</Text>
          {menu_target?.can_download && menu_target.file && <Button title={downloading_ids[menu_target.file.id] ? 'Downloading…' : 'Download to phone'} secondary disabled={!!downloading_ids[menu_target.file.id]} onPress={() => {
            const target_file = menu_target.file!;
            setMenuTarget(null);
            void downloadFile(target_file);
          }}/>}
          {menu_target && menu_target.memory.owner_id === owner_id && <Button title="Edit memory" secondary onPress={() => {
            const memory_id = menu_target.memory.id;
            setMenuTarget(null);
            editMemory(memory_id);
          }}/>}
          {menu_target && <Button title="Delete memory" secondary onPress={() => {
            const memory_id = menu_target.memory.id;
            setMenuTarget(null);
            confirmDeleteMemory(memory_id);
          }}/>}
          <Button title="Cancel" onPress={() => setMenuTarget(null)}/>
        </Pressable>
      </Pressable>
    </Modal>
  </Page>;
}
