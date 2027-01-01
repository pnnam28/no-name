import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Linking, Modal, Platform, Pressable, Text, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useLocalData } from '@/local/LocalDataProvider';
import {
    assertStorage,
    chooseTripMedia,
    deleteOriginalPhoto,
    discardUncommittedPhoto,
    extractAssetLocation,
    isVideoFile,
    mediaUri,
    originalMediaUri,
    persistOriginalPhoto,
    persistTripMedia,
    PhotoPermissionError,
    saveErrorMessage,
} from '@/local/media';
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
import { useThemeTokens } from '@/hooks/use-theme';
import {
    LensDial,
    LensPreview,
    applyPrimarySliderPercent,
    clean_lens_params,
    cloneLensParams,
    default_instant_sticker_id,
    default_lens_id,
    deleteTempLensFile,
    exportLensedPhoto,
    getLensPreset,
    hydrateLensParams,
    isCleanLens,
    isValidStickerPlacement,
    normalizePhotoForLens,
    resolveInstantSticker,
    type CameraLensId,
    type InstantStickerId,
    type InstantStickerOption,
    type LensParams,
    type StickerPlacement,
} from '@/lenses';
import { StickerMakerModal, useCustomStickers } from '@/stickers';
import { Button, Feedback, Field, Page, useUiStyles } from '@/features/ui';
import { TripDateTimeField } from './TripDateTimeField';
import { decodeLatLngToPlace } from '@/map/reverse-geocode';
const filter_icon = require('../../assets/images/clay/tools/filter.png');

export default function MemoryEditorScreen() {
    const tokens = useThemeTokens();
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
    const [source_menu, setSourceMenu] = useState<'library' | 'camera' | null>(memory_id ? null : 'library');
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
    const [location_name, setLocationName] = useState<string | null>(null);
    const [geocoding_location, setGeocodingLocation] = useState(false);
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [card_point, setCardPoint] = useState<{ latitude: number; longitude: number } | null>(null);
    const [card_captured_at, setCardCapturedAt] = useState<string | null>(null);
    const [card_created_at, setCardCreatedAt] = useState<string | undefined>(undefined);
    const [message, setMessage] = useState('');
    const [settings, setSettings] = useState(false);
    const [viewer_open, setViewerOpen] = useState(false);

    // Non-destructive lens & sticker editing state.
    const [saved_original_file_name, setSavedOriginalFileName] = useState<string | null>(null);
    const [original_uri, setOriginalUri] = useState<string | null>(null);
    const [saved_lens_id, setSavedLensId] = useState<CameraLensId | null>(null);
    const [lens_id, setLensId] = useState<CameraLensId>(default_lens_id);
    const [lens_params, setLensParams] = useState<LensParams>(() => cloneLensParams(clean_lens_params));
    const [instant_sticker, setInstantSticker] = useState<InstantStickerId>(default_instant_sticker_id);
    const [sticker_placement, setStickerPlacement] = useState<StickerPlacement | null>(null);
    const [instant_sticker_2, setInstantSticker2] = useState<InstantStickerId>(default_instant_sticker_id);
    const [sticker_placement_2, setStickerPlacement2] = useState<StickerPlacement | null>(null);
    const [active_sticker_slot, setActiveStickerSlot] = useState<1 | 2>(1);
    const [editing_lens, setEditingLens] = useState(false);
    const [lens_dirty, setLensDirty] = useState(false);
    const [comparing, setComparing] = useState(false);
    const [sticker_maker_open, setStickerMakerOpen] = useState(false);

    const {
        stickers: custom_sticker_records,
        createSticker: createCustomSticker,
        deleteSticker: deleteCustomSticker,
    } = useCustomStickers();
    const custom_sticker_options = useMemo<InstantStickerOption[]>(
        () =>
            custom_sticker_records.map((item) => ({
                id: item.id,
                label: item.label,
                source: { uri: item.uri },
                is_custom: true,
            })),
        [custom_sticker_records],
    );

    const lock = useRef(false);
    const mounted = useRef(true);

    const resetLensState = useCallback(() => {
        setSavedOriginalFileName(null);
        setOriginalUri(null);
        setSavedLensId(null);
        setLensId(default_lens_id);
        setLensParams(cloneLensParams(clean_lens_params));
        setInstantSticker(default_instant_sticker_id);
        setStickerPlacement(null);
        setInstantSticker2(default_instant_sticker_id);
        setStickerPlacement2(null);
        setActiveStickerSlot(1);
        setEditingLens(false);
        setLensDirty(false);
        setComparing(false);
    }, []);

    const handleSelectLens = useCallback((next_id: CameraLensId) => {
        const preset = getLensPreset(next_id);
        setLensId(preset.id);
        setLensParams(cloneLensParams(preset.params));
        setLensDirty(true);
        setMessage('');
    }, []);

    const handleChangeLensPrimary = useCallback(
        (percent: number) => {
            const preset = getLensPreset(lens_id);
            setLensParams((current) => applyPrimarySliderPercent(preset, current, percent));
            setLensDirty(true);
        },
        [lens_id],
    );

    const handleSelectSticker = useCallback(
        (next_sticker_id: InstantStickerId) => {
            if (active_sticker_slot === 2) {
                setInstantSticker2(next_sticker_id);
                if (next_sticker_id === 'none') {
                    setStickerPlacement2(null);
                }
            } else {
                setInstantSticker(next_sticker_id);
                if (next_sticker_id === 'none') {
                    setStickerPlacement(null);
                }
            }
            setLensDirty(true);
        },
        [active_sticker_slot],
    );

    const handleStickerPlacementChange = useCallback((next_placement: StickerPlacement) => {
        setStickerPlacement(next_placement);
        setLensDirty(true);
    }, []);

    const handleStickerPlacement2Change = useCallback((next_placement: StickerPlacement) => {
        setStickerPlacement2(next_placement);
        setLensDirty(true);
    }, []);

    const handleDeleteCustomSticker = useCallback(
        (sticker_id: string) => {
            void deleteCustomSticker(sticker_id).catch((err: unknown) => {
                setMessage(saveErrorMessage(err));
            });
            setInstantSticker((current) => {
                if (current === sticker_id) {
                    setStickerPlacement(null);
                    setLensDirty(true);
                    return default_instant_sticker_id;
                }
                return current;
            });
            setInstantSticker2((current) => {
                if (current === sticker_id) {
                    setStickerPlacement2(null);
                    setLensDirty(true);
                    return default_instant_sticker_id;
                }
                return current;
            });
        },
        [deleteCustomSticker],
    );

    const handleUnedit = useCallback(() => {
        setLensId(default_lens_id);
        setLensParams(cloneLensParams(clean_lens_params));
        setInstantSticker(default_instant_sticker_id);
        setStickerPlacement(null);
        setInstantSticker2(default_instant_sticker_id);
        setStickerPlacement2(null);
        setActiveStickerSlot(1);
        setLensDirty(true);
        setEditingLens(false);
        setComparing(false);
        setMessage('');
    }, []);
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
                        const saved_location_name =
                            typeof card.meta_data.location_name === 'string' && card.meta_data.location_name.trim()
                                ? card.meta_data.location_name.trim()
                                : null;
                        setLocationName(saved_location_name);
                        if (loaded_point && !saved_location_name) {
                            setGeocodingLocation(true);
                            void decodeLatLngToPlace(loaded_point)
                                .then((decoded) => {
                                    if (active && decoded) setLocationName(decoded);
                                })
                                .finally(() => {
                                    if (active) setGeocodingLocation(false);
                                });
                        }

                        const raw_original = card.meta_data.original_local_file_name ?? null;
                        const resolved_original_uri = originalMediaUri(repo.scope, raw_original);
                        const loaded_lens_raw = card.meta_data.lens_id ?? null;
                        const loaded_preset = getLensPreset(loaded_lens_raw);
                        const has_saved_lens = Boolean(loaded_lens_raw && loaded_preset.id !== 'clean');

                        setSavedOriginalFileName(resolved_original_uri ? raw_original : null);
                        setOriginalUri(resolved_original_uri);
                        setSavedLensId(has_saved_lens ? loaded_preset.id : null);
                        setLensId(has_saved_lens ? loaded_preset.id : default_lens_id);
                        setLensParams(
                            has_saved_lens
                                ? hydrateLensParams(loaded_preset.id, card.meta_data.lens_params)
                                : cloneLensParams(clean_lens_params),
                        );
                        setInstantSticker(
                            typeof card.meta_data.instant_sticker === 'string'
                                ? card.meta_data.instant_sticker
                                : default_instant_sticker_id,
                        );
                        setStickerPlacement(
                            isValidStickerPlacement(card.meta_data.instant_sticker_placement)
                                ? card.meta_data.instant_sticker_placement
                                : null,
                        );
                        setInstantSticker2(
                            typeof card.meta_data.instant_sticker_2 === 'string'
                                ? card.meta_data.instant_sticker_2
                                : default_instant_sticker_id,
                        );
                        setStickerPlacement2(
                            isValidStickerPlacement(card.meta_data.instant_sticker_placement_2)
                                ? card.meta_data.instant_sticker_placement_2
                                : null,
                        );
                        setLensDirty(false);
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
                        resetLensState();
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
    }, [repo, owner_id, trip_id, memory_id, resetLensState]);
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
                const extracted_point = extractAssetLocation(asset);
                const next_point = card_point ?? extracted_point;
                setPoint(current => next_point ?? current);
                if (next_point) {
                    setLocationName(null);
                    setGeocodingLocation(true);
                    void decodeLatLngToPlace(next_point)
                        .then((decoded) => {
                            if (mounted.current && decoded) {
                                setLocationName(decoded);
                            }
                        })
                        .finally(() => {
                            if (mounted.current) {
                                setGeocodingLocation(false);
                            }
                        });
                }
                resetLensState();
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
            if (mounted.current) {
                const coords = { latitude: value.coords.latitude, longitude: value.coords.longitude };
                setPoint(coords);
                setLocationName(null);
                setGeocodingLocation(true);
                const decoded = await decodeLatLngToPlace(coords);
                if (mounted.current) {
                    setLocationName(decoded);
                    setGeocodingLocation(false);
                }
            }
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
        let added_original_file: string | null = null;
        let normalized_temp_uri: string | null = null;
        let exported_temp_uri: string | null = null;
        let old_original_to_delete: string | null = null;
        try {
            assertStorage();
            let file_name = existing_file;
            const has_stickers = instant_sticker !== 'none' || instant_sticker_2 !== 'none';
            const current_is_clean = isCleanLens(lens_id, lens_params) && !has_stickers;
            let next_lens_id: CameraLensId | null = saved_lens_id;
            let next_lens_params: Record<string, number> | null = saved_lens_id ? { ...lens_params } : null;
            let next_instant_sticker: string | null =
                instant_sticker !== 'none' ? instant_sticker : null;
            let next_instant_sticker_placement: StickerPlacement | null =
                instant_sticker !== 'none' && isValidStickerPlacement(sticker_placement)
                    ? sticker_placement
                    : null;
            let next_instant_sticker_2: string | null =
                instant_sticker_2 !== 'none' ? instant_sticker_2 : null;
            let next_instant_sticker_placement_2: StickerPlacement | null =
                instant_sticker_2 !== 'none' && isValidStickerPlacement(sticker_placement_2)
                    ? sticker_placement_2
                    : null;
            let next_original_file_name: string | null = saved_original_file_name;

            if (!is_video && (lens_dirty || (!file_name && !current_is_clean))) {
                const raw_edit_source = original_uri ?? uri;
                if (current_is_clean) {
                    if (original_uri) {
                        const reverted = await persistTripMedia(repo.scope, original_uri, false);
                        added_file = reverted.file_name;
                        file_name = reverted.file_name;
                        old_original_to_delete = saved_original_file_name;
                    }
                    next_lens_id = null;
                    next_lens_params = null;
                    next_instant_sticker = null;
                    next_instant_sticker_placement = null;
                    next_instant_sticker_2 = null;
                    next_instant_sticker_placement_2 = null;
                    next_original_file_name = null;
                } else {
                    let source_for_lens = raw_edit_source;
                    if (!/^file:\/\//i.test(source_for_lens)) {
                        const normalized = await normalizePhotoForLens(source_for_lens);
                        normalized_temp_uri = normalized.uri;
                        source_for_lens = normalized.uri;
                    }

                    if (!saved_original_file_name) {
                        try {
                            const orig_copy = await persistOriginalPhoto(repo.scope, source_for_lens);
                            added_original_file = orig_copy.file_name;
                            next_original_file_name = orig_copy.file_name;
                        } catch (orig_err) {
                            console.warn('Could not save original copy for re-editing:', orig_err);
                        }
                    }

                    const resolved_sticker =
                        instant_sticker !== 'none'
                            ? resolveInstantSticker(instant_sticker, custom_sticker_options)
                            : null;
                    const resolved_sticker_2 =
                        instant_sticker_2 !== 'none'
                            ? resolveInstantSticker(instant_sticker_2, custom_sticker_options)
                            : null;
                    const exported = await exportLensedPhoto({
                        source_uri: source_for_lens,
                        lens_id,
                        params: lens_params,
                        caption: caption.trim() || undefined,
                        trip_name: trip_name || undefined,
                        instant_sticker: instant_sticker !== 'none' ? instant_sticker : undefined,
                        instant_sticker_source: resolved_sticker?.source,
                        instant_sticker_placement:
                            instant_sticker !== 'none' ? sticker_placement : undefined,
                        instant_sticker_2: instant_sticker_2 !== 'none' ? instant_sticker_2 : undefined,
                        instant_sticker_2_source: resolved_sticker_2?.source,
                        instant_sticker_placement_2:
                            instant_sticker_2 !== 'none' ? sticker_placement_2 : undefined,
                        captured_at: card_captured_at ?? captured_at ?? undefined,
                    });
                    if (exported.is_temp) {
                        exported_temp_uri = exported.uri;
                    }
                    const persisted = await persistTripMedia(repo.scope, exported.uri, false);
                    added_file = persisted.file_name;
                    file_name = persisted.file_name;
                    next_lens_id = exported.lens_id;
                    next_lens_params = { ...lens_params };
                    next_instant_sticker = instant_sticker !== 'none' ? instant_sticker : null;
                    next_instant_sticker_placement =
                        instant_sticker !== 'none' && isValidStickerPlacement(sticker_placement)
                            ? sticker_placement
                            : null;
                    next_instant_sticker_2 = instant_sticker_2 !== 'none' ? instant_sticker_2 : null;
                    next_instant_sticker_placement_2 =
                        instant_sticker_2 !== 'none' && isValidStickerPlacement(sticker_placement_2)
                            ? sticker_placement_2
                            : null;
                }
            }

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
                location_name: point ? location_name : null,
                lens_id: next_lens_id,
                lens_params: next_lens_params,
                instant_sticker: next_instant_sticker,
                instant_sticker_placement: next_instant_sticker_placement,
                instant_sticker_2: next_instant_sticker_2,
                instant_sticker_placement_2: next_instant_sticker_placement_2,
                original_local_file_name: next_original_file_name,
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
            if (old_original_to_delete) {
                deleteOriginalPhoto(repo.scope, old_original_to_delete);
            }
            added_file = null;
            added_original_file = null;
            if (mounted.current) {
                if (Platform.OS === 'android') Vibration.vibrate(8);
                router.back();
            }
        }
        catch (failure) {
            if (added_file)
                discardUncommittedPhoto(repo.scope, added_file);
            if (added_original_file)
                deleteOriginalPhoto(repo.scope, added_original_file);
            if (mounted.current)
                setMessage(saveErrorMessage(failure));
        }
        finally {
            deleteTempLensFile(normalized_temp_uri);
            deleteTempLensFile(exported_temp_uri);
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
            if (saved_original_file_name) {
                deleteOriginalPhoto(repo.scope, saved_original_file_name);
            }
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
    const active_lens_preset = useMemo(() => getLensPreset(lens_id), [lens_id]);
    const edit_source_uri = original_uri ?? uri;
    const is_currently_clean = isCleanLens(lens_id, lens_params);
    const has_any_edit = Boolean(saved_lens_id || !is_currently_clean);
    const show_interactive_lens = Boolean(uri && !is_video && (editing_lens || (lens_dirty && !is_currently_clean)));
    const viewer_uri = lens_dirty && is_currently_clean && original_uri ? original_uri : uri;
    const display_uri = lens_dirty && is_currently_clean && original_uri ? original_uri : uri;

    return <Page title={memory_id ? 'Edit memory' : 'New memory'} back footer={<Button title={memory_id ? 'Save changes' : 'Save to trip'} busyTitle="Saving…" busy={busy} disabled={loading || !uri} onPress={() => { void save(); }}/>}><Feedback text={message}/>
    <View style={ui.card}><Text style={ui.small}>Save to</Text><Text style={ui.title}>{trip_name || 'This trip'}</Text></View>
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        gap: 4,
        padding: 4,
        borderRadius: tokens.radius.full,
        backgroundColor: tokens.colors.surface_subtle,
        borderWidth: 1,
        borderColor: tokens.colors.border,
      }}
    >
      {([
        { key: 'library', label: 'Photo library' },
        { key: 'camera', label: 'Camera' },
      ] as const).map((option) => {
        const active = source_menu === option.key;
        return (
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active, disabled: busy || loading }}
            disabled={busy || loading}
            onPress={() => setSourceMenu(active ? null : option.key)}
            style={{
              flex: 1,
              minHeight: 42,
              borderRadius: tokens.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: active ? tokens.colors.accent : 'transparent',
              opacity: busy || loading ? 0.5 : 1,
            }}
          >
            <Text
              style={{
                fontFamily: 'Nunito',
                fontSize: 14,
                fontWeight: '800',
                color: active ? tokens.colors.accent_ink : tokens.colors.text_primary,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
    {source_menu === 'library' && (<View style={ui.row}><View style={{ flex: 1 }}><Button title="Choose photo" secondary disabled={busy || loading} onPress={() => { void selectMedia('library', 'images'); }}/></View><View style={{ flex: 1 }}><Button title="Choose video" secondary disabled={busy || loading} onPress={() => { void selectMedia('library', 'videos'); }}/></View></View>)}
    {source_menu === 'camera' && (<View style={ui.row}><View style={{ flex: 1 }}><Button title="Take photo" secondary disabled={busy || loading} onPress={() => router.push({ pathname: '/(main)/camera', params: { trip_id, mode: 'picture' } })}/></View><View style={{ flex: 1 }}><Button title="Record video · 15s" secondary disabled={busy || loading} onPress={() => router.push({ pathname: '/(main)/camera', params: { trip_id, mode: 'video' } })}/></View></View>)}
    {uri ? is_video ? <TripVideo uri={uri} style={{ width: '100%', height: 250, borderRadius: 18 }}/> : (
      <View style={{ gap: 10 }}>
        {show_interactive_lens && edit_source_uri ? (
          <View style={{ height: editing_lens ? 360 : 280, borderRadius: 24, overflow: 'hidden' }}>
            <LensPreview
              uri={edit_source_uri}
              lens_id={lens_id}
              params={lens_params}
              captured_at={card_captured_at ?? captured_at ?? undefined}
              caption={caption}
              trip_name={trip_name || undefined}
              instant_sticker={instant_sticker}
              instant_sticker_2={instant_sticker_2}
              active_sticker_slot={active_sticker_slot}
              custom_stickers={custom_sticker_options}
              sticker_placement={sticker_placement}
              sticker_placement_2={sticker_placement_2}
              onSelectStickerSlot={setActiveStickerSlot}
              onStickerPlacementChange={handleStickerPlacementChange}
              onStickerPlacement2Change={handleStickerPlacement2Change}
              comparing={comparing}
              disabled={busy}
              onComparingChange={setComparing}
            />
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View full photo"
            onPress={() => setViewerOpen(true)}
          >
            <Image
              accessibilityLabel="Selected photo preview"
              source={{ uri: display_uri ?? uri }}
              style={{ width: '100%', height: 250, borderRadius: 18 }}
              resizeMode="cover"
            />
          </Pressable>
        )}

        <View style={ui.row}>
          <View style={{ flex: 1 }}>
            <Button
              title={
                editing_lens
                  ? 'Done editing'
                  : is_currently_clean
                    ? 'Edit lens'
                    : active_lens_preset.label
              }
              icon={
                !editing_lens ? (
                  <Image
                    source={filter_icon}
                    resizeMode="contain"
                    style={{ width: 20, height: 20 }}
                  />
                ) : undefined
              }
              secondary={!editing_lens}
              disabled={busy || loading}
              onPress={() => setEditingLens((open) => !open)}
            />
          </View>
          {has_any_edit && (!is_currently_clean || Boolean(original_uri)) && (
            <View style={{ flex: 1 }}>
              <Button
                title="Unedit"
                secondary
                disabled={busy || loading || (is_currently_clean && !saved_lens_id)}
                onPress={handleUnedit}
              />
            </View>
          )}
        </View>

        {editing_lens && (
          <>
            {saved_lens_id && !original_uri && (
              <Text style={ui.small}>
                Original copy isn&apos;t on this phone — new edits apply on top of the current photo.
              </Text>
            )}
            <LensDial
              selected_id={lens_id}
              params={lens_params}
              instant_sticker={instant_sticker}
              instant_sticker_2={instant_sticker_2}
              active_sticker_slot={active_sticker_slot}
              custom_stickers={custom_sticker_options}
              disabled={busy}
              onSelectLens={handleSelectLens}
              onChangePrimaryPercent={handleChangeLensPrimary}
              onSelectSticker={handleSelectSticker}
              onSelectStickerSlot={setActiveStickerSlot}
              onPressAddSticker={() => setStickerMakerOpen(true)}
              onDeleteCustomSticker={handleDeleteCustomSticker}
            />
            <Button
              title="View full photo"
              secondary
              disabled={busy}
              onPress={() => setViewerOpen(true)}
            />
          </>
        )}
      </View>
    ) : <View style={[ui.card, { minHeight: 150, justifyContent: 'center' }]}><Text style={[ui.copy, { textAlign: 'center' }]}>Choose a photo or video, or take a new one. Videos must be 15 seconds or shorter.</Text></View>}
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
    <View style={ui.card}>
      <Text style={ui.label}>
        {point
          ? location_name || (geocoding_location ? 'Finding city…' : 'Location attached')
          : 'No location attached'}
      </Text>
      {point && (
        <Text style={location_name ? ui.small : ui.copy}>
          {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
        </Text>
      )}
      {card_point && (
        <Button
          title={`Use card location (${card_point.latitude.toFixed(4)}, ${card_point.longitude.toFixed(4)})`}
          secondary
          disabled={busy || loading}
          onPress={() => {
            setPoint(card_point);
            setLocationName(null);
            setGeocodingLocation(true);
            void decodeLatLngToPlace(card_point)
              .then((decoded) => {
                if (mounted.current && decoded) setLocationName(decoded);
              })
              .finally(() => {
                if (mounted.current) setGeocodingLocation(false);
              });
          }}
        />
      )}
      <Button title="Use current location · optional" secondary disabled={busy || loading} onPress={() => { void attachLocation(); }}/>
      {point && (
        <Button
          title="Remove location"
          secondary
          disabled={busy}
          onPress={() => {
            setPoint(null);
            setLocationName(null);
            setGeocodingLocation(false);
          }}
        />
      )}
      <Text style={ui.small}>Choose the saved point location on this card, or fetch your current GPS position.</Text>
    </View>
    {settings && <Button title="Open Settings" secondary disabled={busy} onPress={() => { void Linking.openSettings().catch(() => setMessage('Open your phone settings manually to change permissions.')); }}/>}

    {memory_id && <Button title="Delete memory" destructive disabled={busy || loading} onPress={() => Alert.alert('Delete this memory?', 'It will be removed from this trip.', [{ text: 'Keep', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { void removeMemory(); } }])}/>}
    <Text style={ui.small}>Saved to your phone first. Upload continues in the background. If storage is full, saving is canceled.</Text>
    <Modal visible={viewer_open && Boolean(viewer_uri) && !is_video} animationType="fade" onRequestClose={() => setViewerOpen(false)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#161816' }}>
        <View style={{ alignItems: 'flex-end', padding: 12 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close full photo"
            onPress={() => setViewerOpen(false)}
            style={[ui.icon, { backgroundColor: tokens.colors.surface, borderRadius: 24 }]}
          >
            <Text style={ui.label}>✕</Text>
          </Pressable>
        </View>
        {!!viewer_uri && !is_video && (
          <Pressable style={{ flex: 1 }} onPress={() => setViewerOpen(false)}>
            <Image
              accessibilityLabel="Full memory photo"
              source={{ uri: viewer_uri }}
              resizeMode="contain"
              style={{ width: '100%', height: '100%' }}
            />
          </Pressable>
        )}
      </SafeAreaView>
    </Modal>
    <StickerMakerModal
      visible={sticker_maker_open}
      default_label={trip_name || undefined}
      onClose={() => setStickerMakerOpen(false)}
      onCreateSticker={createCustomSticker}
      onCreated={(created) => {
        handleSelectSticker(created.id);
      }}
    />
  </Page>;
}
