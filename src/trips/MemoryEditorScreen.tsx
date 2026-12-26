import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Linking, Platform, Text, Vibration, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useLocalData } from '@/local/LocalDataProvider';
import { assertStorage, chooseTripMedia, discardUncommittedPhoto, extractAssetLocation, isVideoFile, mediaUri, persistTripMedia, PhotoPermissionError, saveErrorMessage } from '@/local/media';
import TripVideo from '@/local/TripVideo';
import { useProfile } from '@/profile/ProfileProvider';
import { getPowerSyncTrip } from '@/powersync/trips';
import {
    createTripContentCard,
    createTripContentFile,
    deleteTripContentCard,
    getTripContentCard,
    listTripContentFiles,
    updateTripContentCard,
    updateTripContentFileUploadState,
} from '@/powersync/trip-content';
import { getTripContentFileAccessUrl, uploadTripContentFile } from '@/powersync/trip-content-upload';
import {
    getLocalTripContentFileUri,
    isTripContentFileAvailableRemotely,
} from '@/powersync/trip-content-download';
import { Button, Feedback, Field, Page, useUiStyles } from '@/features/ui';
import { TripDateTimeField } from './TripDateTimeField';
export default function MemoryEditorScreen() {
    const { styles: ui } = useUiStyles();
    const { trip_id, memory_id, capture } = useLocalSearchParams<{
        trip_id: string;
        memory_id?: string;
        capture?: 'photo' | 'video';
    }>();
    const auto_capture_started = useRef(false);
    const repo = useLocalData();
    const { profile } = useProfile();
    const owner_id = profile?.id || repo.user_id;
    const [new_id] = useState(() => randomUUID());
    const [source_menu, setSourceMenu] = useState<'library' | 'camera' | null>(null);
    const [trip_name, setTripName] = useState('');
    const [uri, setUri] = useState<string | null>(null);
    const [existing_file, setExistingFile] = useState<string | null>(null);
    const [existing_file_id, setExistingFileId] = useState<string | null>(null);
    const [source, setSource] = useState<'library' | 'camera'>('library');
    const [is_video, setIsVideo] = useState(false);
    const [captured_at, setCapturedAt] = useState<string | null>(null);
    const [caption, setCaption] = useState('');
    const [point, setPoint] = useState<{
        latitude: number;
        longitude: number;
    } | null>(null);
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [card_point, setCardPoint] = useState<{ latitude: number; longitude: number } | null>(null);
    const [card_captured_at, setCardCapturedAt] = useState<string | null>(null);
    const [card_created_at, setCardCreatedAt] = useState<string | undefined>(undefined);
    const [message, setMessage] = useState('');
    const [settings, setSettings] = useState(false);
    const lock = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
        let active = true;
        mounted.current = true;
        async function load() {
            try {
                const trip = await getPowerSyncTrip(trip_id);
                if (!trip)
                    throw new Error('This trip is no longer available.');
                if (active) setTripName(trip.name);
                if (memory_id) {
                    const card = await getTripContentCard(memory_id);
                    if (!card || card.owner_id !== owner_id || card.trip_id !== trip_id)
                        throw new Error('This memory cannot be edited.');
                    const files = await listTripContentFiles(memory_id);
                    const file = files[0] ?? null;
                    const local_file_name = file?.meta_data.local_file_name ?? null;
                    let resolved_uri = file ? getLocalTripContentFileUri(repo.scope, file) : null;
                    if (!resolved_uri && file && isTripContentFileAvailableRemotely(file)) {
                        try {
                            resolved_uri = await getTripContentFileAccessUrl(
                                trip_id,
                                file.id,
                                file.mime_type,
                            );
                        } catch {
                            resolved_uri = null;
                        }
                    }
                    if (active) {
                        setUri(resolved_uri);
                        setExistingFile(local_file_name);
                        setExistingFileId(file?.id ?? null);
                        setSource(card.meta_data.source === 'camera' ? 'camera' : 'library');
                        setIsVideo(file ? (file.mime_type === 'video/mp4' || (local_file_name ? isVideoFile(local_file_name) : false)) : false);
                        setCapturedAt(card.meta_data.captured_at ?? null);
                        setCardCapturedAt(card.meta_data.captured_at ?? null);
                        setCardCreatedAt(card.meta_data.created_at);
                        setCaption(card.meta_data.note ?? '');
                        const loaded_point =
                            typeof card.meta_data.latitude === 'number' && typeof card.meta_data.longitude === 'number'
                                ? { latitude: card.meta_data.latitude, longitude: card.meta_data.longitude }
                                : null;
                        setCardPoint(loaded_point);
                        setPoint(loaded_point);
                    }
                }
                const draft = await repo.getPickerDraft();
                const pending = await ImagePicker.getPendingResultAsync();
                if (active && draft?.trip_id === trip_id && (draft.memory_id ?? undefined) === memory_id && pending && 'assets' in pending && !pending.canceled && pending.assets?.[0]) {
                    const pending_asset = pending.assets[0];
                    if (pending_asset.type === 'video' && (pending_asset.duration === null || pending_asset.duration === undefined || pending_asset.duration > 15_000)) {
                        setMessage('Recovered video is longer than 15 seconds or its duration could not be checked. Choose a shorter clip.');
                    } else {
                        setUri(pending_asset.uri);
                        setExistingFile(null);
                        setSource(draft.source);
                        setIsVideo(pending_asset.type === 'video');
                        setCaption(draft.caption);
                        setPoint(null);
                        setCapturedAt(draft.source === 'camera' ? new Date().toISOString() : null);
                        setMessage('Your media selection was recovered. Review it before saving.');
                    }
                }
            }
            catch (failure) {
                if (active)
                    setMessage(saveErrorMessage(failure));
            }
            finally {
                if (active)
                    setLoading(false);
            }
        }
        void load();
        return () => { active = false; mounted.current = false; };
    }, [repo, owner_id, trip_id, memory_id]);
    async function selectMedia(next_source: 'library' | 'camera', media_type: 'images' | 'videos') {
        if (lock.current)
            return;
        lock.current = true;
        setBusy(true);
        setMessage('');
        setSettings(false);
        try {
            await repo.rememberPicker({ trip_id, memory_id: memory_id ?? null, source: next_source, caption });
            const asset = await chooseTripMedia(next_source, media_type);
            if (!mounted.current)
                return;
            if (asset) {
                setUri(asset.uri);
                setExistingFile(null);
                setSource(next_source);
                setIsVideo(media_type === 'videos' || asset.type === 'video');
                setCapturedAt(current => card_captured_at ?? current ?? (next_source === 'camera' ? new Date().toISOString() : null));
                setPoint(current => card_point ?? extractAssetLocation(asset) ?? current);
            }
            else
                await repo.clearPickerDraft();
        }
        catch (failure) {
            if (mounted.current) {
                setMessage(saveErrorMessage(failure));
                setSettings(failure instanceof PhotoPermissionError && failure.can_open_settings);
            }
        }
        finally {
            lock.current = false;
            if (mounted.current)
                setBusy(false);
        }
    }
    useEffect(() => {
        if (loading || memory_id || auto_capture_started.current) return;
        if (capture === 'photo' || capture === 'video') {
            auto_capture_started.current = true;
            router.replace({
                pathname: '/(main)/camera',
                params: { trip_id, mode: capture === 'video' ? 'video' : 'picture' },
            });
        }
    }, [loading, memory_id, capture, trip_id]);
    async function attachLocation() {
        if (lock.current)
            return;
        lock.current = true;
        setBusy(true);
        setMessage('');
        try {
            let permission = await Location.getForegroundPermissionsAsync();
            if (!permission.granted && permission.canAskAgain)
                permission = await Location.requestForegroundPermissionsAsync();
            if (!permission.granted) {
                setSettings(!permission.canAskAgain);
                throw new Error('Location access is off. You can still save this photo without a location.');
            }
            const value = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('No location was received. You can still save without it.')), 12000))]);
            if (mounted.current)
                setPoint({ latitude: value.coords.latitude, longitude: value.coords.longitude });
        }
        catch (failure) {
            if (mounted.current)
                setMessage(saveErrorMessage(failure));
        }
        finally {
            lock.current = false;
            if (mounted.current)
                setBusy(false);
        }
    }
    async function save() {
        if (lock.current)
            return;
        if (!uri) {
            setMessage('Choose a photo or take a new one first.');
            return;
        }
        lock.current = true;
        setBusy(true);
        setMessage('');
        let added_file: string | null = null;
        try {
            assertStorage();
            let file_name = existing_file;
            if (!file_name) {
                const saved = await persistTripMedia(repo.scope, uri, is_video);
                added_file = saved.file_name;
                file_name = saved.file_name;
            }
            const card_id = memory_id ?? new_id;
            const meta_data = {
                note: caption.trim() || null,
                source,
                captured_at: card_captured_at ?? captured_at,
                ...(card_created_at ? { created_at: card_created_at } : {}),
                latitude: point?.latitude ?? null,
                longitude: point?.longitude ?? null,
            };
            const mime_type = is_video || isVideoFile(file_name) ? 'video/mp4' as const : 'image/jpeg' as const;
            const file_type = mime_type === 'video/mp4' ? 'video' : 'image';
            let upload_file_id: string | null = null;
            if (memory_id) {
                await updateTripContentCard({ id: card_id, meta_data });
                if (added_file) {
                    if (existing_file_id) {
                        upload_file_id = existing_file_id;
                        await updateTripContentFileUploadState({
                            id: existing_file_id,
                            upload_status: 'pending',
                            meta_data: {
                                local_associate_id: existing_file_id,
                                local_file_name: file_name,
                            },
                        });
                    } else {
                        upload_file_id = randomUUID();
                        await createTripContentFile({
                            id: upload_file_id,
                            content_id: card_id,
                            file_type,
                            mime_type,
                            upload_status: 'pending',
                            meta_data: {
                                local_associate_id: upload_file_id,
                                local_file_name: file_name,
                            },
                        });
                    }
                }
            } else {
                await createTripContentCard({
                    id: card_id,
                    owner_id,
                    trip_id,
                    privacy: 'private',
                    meta_data,
                });
                upload_file_id = randomUUID();
                await createTripContentFile({
                    id: upload_file_id,
                    content_id: card_id,
                    file_type,
                    mime_type,
                    upload_status: 'pending',
                    meta_data: {
                        local_associate_id: upload_file_id,
                        local_file_name: file_name,
                    },
                });
            }
            const local_uri = mediaUri(repo.scope, file_name);
            if (upload_file_id && local_uri) {
                void uploadTripContentFile({
                    trip_id,
                    file_id: upload_file_id,
                    local_uri,
                    content_type: mime_type,
                }).catch((upload_error: unknown) => {
                    console.warn('Trip content file upload failed:', upload_error);
                });
            }
            await repo.clearPickerDraft().catch(() => {});
            added_file = null;
            if (mounted.current) {
                if (Platform.OS === 'android') Vibration.vibrate(8);
                router.back();
            }
        }
        catch (failure) {
            if (added_file)
                discardUncommittedPhoto(repo.scope, added_file);
            if (mounted.current)
                setMessage(saveErrorMessage(failure));
        }
        finally {
            lock.current = false;
            if (mounted.current)
                setBusy(false);
        }
    }
    async function removeMemory() {
        if (!memory_id || lock.current) return;
        lock.current = true;
        setBusy(true);
        setMessage('');
        try {
            await deleteTripContentCard(memory_id);
            await repo.clearPickerDraft().catch(() => {});
            if (mounted.current)
                router.back();
        }
        catch (failure) {
            if (mounted.current)
                setMessage(saveErrorMessage(failure));
        }
        finally {
            lock.current = false;
            if (mounted.current)
                setBusy(false);
        }
    }
    return <Page title={memory_id ? 'Edit memory' : 'New memory'} back footer={<Button title={memory_id ? 'Save changes' : 'Save to trip'} busyTitle="Saving…" busy={busy} disabled={loading || !uri} onPress={() => { void save(); }}/>}><Feedback text={message}/>
    <View style={ui.card}><Text style={ui.small}>Save to</Text><Text style={ui.title}>{trip_name || 'This trip'}</Text></View>
    <View style={ui.row}><View style={{ flex: 1 }}><Button title="Photo library" secondary={source_menu !== 'library'} disabled={busy || loading} onPress={() => setSourceMenu(source_menu === 'library' ? null : 'library')}/></View><View style={{ flex: 1 }}><Button title="Camera" secondary={source_menu !== 'camera'} disabled={busy || loading} onPress={() => setSourceMenu(source_menu === 'camera' ? null : 'camera')}/></View></View>
    {source_menu === 'library' && (<View style={ui.row}><View style={{ flex: 1 }}><Button title="Photo library" secondary disabled={busy || loading} onPress={() => { void selectMedia('library', 'images'); }}/></View><View style={{ flex: 1 }}><Button title="Video library" secondary disabled={busy || loading} onPress={() => { void selectMedia('library', 'videos'); }}/></View></View>)}
    {source_menu === 'camera' && (<View style={ui.row}><View style={{ flex: 1 }}><Button title="Take photo" secondary disabled={busy || loading} onPress={() => router.push({ pathname: '/(main)/camera', params: { trip_id, mode: 'picture' } })}/></View><View style={{ flex: 1 }}><Button title="Record video · 15s" secondary disabled={busy || loading} onPress={() => router.push({ pathname: '/(main)/camera', params: { trip_id, mode: 'video' } })}/></View></View>)}
    {uri ? is_video ? <TripVideo uri={uri} style={{ width: '100%', height: 250, borderRadius: 18 }}/> : <Image accessibilityLabel="Selected photo preview" source={{ uri }} style={{ width: '100%', height: 250, borderRadius: 18 }} resizeMode="cover"/> : <View style={[ui.card, { minHeight: 150, justifyContent: 'center' }]}><Text style={[ui.copy, { textAlign: 'center' }]}>Choose a photo or video, or take a new one. Videos must be 15 seconds or shorter.</Text></View>}
    <Field label="Add a note" placeholder="A good little detour…" value={caption} onChangeText={setCaption} multiline editable={!busy}/>
    <TripDateTimeField
      label="Memory date & time"
      value={(() => {
        const raw = card_captured_at ?? captured_at;
        if (!raw) return null;
        const parsed = new Date(raw);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
      })()}
      onChange={date => {
        const iso = date ? date.toISOString() : null;
        setCardCapturedAt(iso);
        setCapturedAt(iso);
      }}
      disabled={busy || loading}
    />
    <View style={ui.card}><Text style={ui.label}>{point ? 'Location attached' : 'No location attached'}</Text>{point && <Text style={ui.copy}>{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</Text>}
      {card_point && <Button title={`Use card location (${card_point.latitude.toFixed(4)}, ${card_point.longitude.toFixed(4)})`} secondary disabled={busy || loading} onPress={() => setPoint(card_point)}/>}
      <Button title="Use current location · optional" secondary disabled={busy || loading} onPress={() => { void attachLocation(); }}/>{point && <Button title="Remove location" secondary disabled={busy} onPress={() => setPoint(null)}/>}<Text style={ui.small}>Choose the saved point location on this card, or fetch your current GPS position.</Text></View>
    {settings && <Button title="Open Settings" secondary disabled={busy} onPress={() => { void Linking.openSettings().catch(() => setMessage('Open your phone settings manually to change permissions.')); }}/>}

    {memory_id && <Button title="Delete memory" destructive disabled={busy || loading} onPress={() => Alert.alert('Delete this memory?', 'It will be removed from this trip.', [{ text: 'Keep', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { void removeMemory(); } }])}/>}
    <Text style={ui.small}>Saved to your phone first. Upload continues in the background. If storage is full, saving is canceled.</Text>
  </Page>;
}
