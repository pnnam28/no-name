import { MotionPressable as Pressable } from '@/features/MotionPressable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import {
  getUIRotation,
  useCameraPermission,
  useMicrophonePermission,
  useOrientation,
  type FlashMode,
} from 'react-native-vision-camera';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { useQuery } from '@powersync/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalData } from '@/local/LocalDataProvider';
import {
  assertStorage,
  deleteOriginalPhoto,
  discardUncommittedPhoto,
  persistOriginalPhoto,
  persistTripMedia,
  saveErrorMessage,
} from '@/local/media';
import TripVideo from '@/local/TripVideo';
import { useProfile } from '@/profile/ProfileProvider';
import { list_trips_sql, mapPowerSyncTrip, type PowerSyncTripRow } from '@/powersync/trips';
import { createTripContentCard, createTripContentFile } from '@/powersync/trip-content';
import { uploadTripContentFile } from '@/powersync/trip-content-upload';
import { useCurrentTrip } from './CurrentTripProvider';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';
import {
  LensDial,
  LensPreview,
  LiveLensCamera,
  applyPrimarySliderPercent,
  clean_lens_params,
  cloneLensParams,
  default_instant_sticker_id,
  default_lens_id,
  deleteTempLensFile,
  exportLensedPhoto,
  getLensPreset,
  isCleanLens,
  normalizePhotoForLens,
  resolveInstantSticker,
  type CameraLensId,
  type InstantStickerId,
  type InstantStickerOption,
  type LensParams,
  type LiveLensCameraHandle,
  type StickerPlacement,
} from '@/lenses';
import { StickerMakerModal, useCustomStickers } from '@/stickers';

const max_video_seconds = 15;

interface CapturedMedia {
  uri: string;
  normalized_uri: string | null;
  is_video: boolean;
  orientation: 'portrait' | 'landscape';
  captured_at: string;
}

type ReviewDrawer = 'none' | 'lens' | 'details';

const filter_icon = require('../../assets/images/clay/tools/filter.png');

export default function CameraScreen() {
  const insets = useSafeAreaInsets();
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const repo = useLocalData();
  const { profile } = useProfile();
  const owner_id = profile?.id || repo.user_id;
  const camera_ref = useRef<LiveLensCameraHandle>(null);

  const camera_permission = useCameraPermission();
  const mic_permission = useMicrophonePermission();
  const device_orientation = useOrientation('device') ?? 'up';
  const interface_orientation = useOrientation('interface') ?? 'up';
  const is_landscape = device_orientation === 'left' || device_orientation === 'right';
  const ui_rotation_deg = useMemo(
    () => getUIRotation(device_orientation, interface_orientation),
    [device_orientation, interface_orientation],
  );
  const rotated_control_style = useMemo(
    () => (ui_rotation_deg === 0 ? undefined : { transform: [{ rotate: `${ui_rotation_deg}deg` }] }),
    [ui_rotation_deg],
  );
  const [focused, setFocused] = useState(false);

  const { trip_id: param_trip_id, mode: param_mode } = useLocalSearchParams<{
    trip_id?: string;
    mode?: 'picture' | 'video';
  }>();
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [mode, setMode] = useState<'picture' | 'video'>(param_mode === 'video' ? 'video' : 'picture');
  const [zoom, setZoom] = useState(1);
  const [recording, setRecording] = useState(false);
  const [recording_seconds, setRecordingSeconds] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState<CapturedMedia | null>(null);

  const [selected_trip_id, setSelectedTripId] = useState<string | null>(
    param_trip_id || null,
  );
  const [note, setNote] = useState('');
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [location_error, setLocationError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Lens state shared seamlessly between live viewfinder and post-capture review.
  const [lens_id, setLensId] = useState<CameraLensId>(default_lens_id);
  const [lens_params, setLensParams] = useState<LensParams>(() => cloneLensParams(clean_lens_params));
  const [instant_sticker, setInstantSticker] = useState<InstantStickerId>(default_instant_sticker_id);
  const [sticker_placement, setStickerPlacement] = useState<StickerPlacement | null>(null);
  const [instant_sticker_2, setInstantSticker2] = useState<InstantStickerId>(default_instant_sticker_id);
  const [sticker_placement_2, setStickerPlacement2] = useState<StickerPlacement | null>(null);
  const [active_sticker_slot, setActiveStickerSlot] = useState<1 | 2>(1);
  const [sticker_maker_open, setStickerMakerOpen] = useState(false);
  const [live_lens_open, setLiveLensOpen] = useState(false);
  const [live_comparing, setLiveComparing] = useState(false);
  const [review_drawer, setReviewDrawer] = useState<ReviewDrawer>('none');
  const [comparing, setComparing] = useState(false);
  const [lens_export_failed, setLensExportFailed] = useState(false);
  const normalized_temp_ref = useRef<string | null>(null);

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

  const handleDeleteCustomSticker = useCallback(
    (sticker_id: string) => {
      void deleteCustomSticker(sticker_id).catch((err: unknown) => {
        setError(saveErrorMessage(err));
      });
      setInstantSticker((current) => {
        if (current === sticker_id) {
          setStickerPlacement(null);
          return default_instant_sticker_id;
        }
        return current;
      });
      setInstantSticker2((current) => {
        if (current === sticker_id) {
          setStickerPlacement2(null);
          return default_instant_sticker_id;
        }
        return current;
      });
    },
    [deleteCustomSticker],
  );

  const { active_trips, reference_trip_id, selectReferenceTrip } = useCurrentTrip();
  const { data: trip_rows } = useQuery<PowerSyncTripRow>(list_trips_sql);
  const trips = useMemo(() => trip_rows.map(mapPowerSyncTrip), [trip_rows]);

  const can_go_back = Boolean(param_trip_id) || router.canGoBack();
  const effective_trip_id = useMemo(() => {
    if (param_trip_id) {
      return param_trip_id;
    }
    if (selected_trip_id && trips.some((trip) => trip.id === selected_trip_id)) {
      return selected_trip_id;
    }
    if (reference_trip_id) {
      return reference_trip_id;
    }
    return active_trips[0]?.id ?? trips[0]?.id ?? null;
  }, [param_trip_id, selected_trip_id, reference_trip_id, active_trips, trips]);

  const active_lens_preset = useMemo(() => getLensPreset(lens_id), [lens_id]);

  const handleSelectSticker = useCallback(
    (next_sticker_id: InstantStickerId) => {
      if (active_sticker_slot === 2) {
        setInstantSticker2(next_sticker_id);
        if (next_sticker_id === 'none') setStickerPlacement2(null);
      } else {
        setInstantSticker(next_sticker_id);
        if (next_sticker_id === 'none') setStickerPlacement(null);
      }
    },
    [active_sticker_slot],
  );
  const active_trip_name = trips.find((trip) => trip.id === effective_trip_id)?.name ?? 'Choose trip';

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        if (recording) {
          void camera_ref.current?.stopRecording().catch(() => undefined);
        }
      };
    }, [recording]),
  );

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      setRecordingSeconds((seconds) => Math.min(max_video_seconds, seconds + 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    return () => {
      deleteTempLensFile(normalized_temp_ref.current);
      normalized_temp_ref.current = null;
    };
  }, []);

  const clearCapturedMedia = useCallback(() => {
    deleteTempLensFile(normalized_temp_ref.current);
    normalized_temp_ref.current = null;
    setCaptured(null);
    setPoint(null);
    setLocationError('');
    setError('');
    setComparing(false);
    setReviewDrawer('none');
    setLensExportFailed(false);
    setStickerPlacement(null);
  }, []);

  const handleSelectLens = useCallback((next_id: CameraLensId) => {
    const preset = getLensPreset(next_id);
    setLensId(preset.id);
    setLensParams(cloneLensParams(preset.params));
    setLensExportFailed(false);
    setError('');
  }, []);

  const handleChangeLensPrimary = useCallback(
    (percent: number) => {
      const preset = getLensPreset(lens_id);
      setLensParams((current) => applyPrimarySliderPercent(preset, current, percent));
      setLensExportFailed(false);
    },
    [lens_id],
  );

  async function ensureMicForVideo(): Promise<boolean> {
    if (mic_permission.hasPermission) return true;
    if (!mic_permission.canRequestPermission) {
      setError('Microphone access is off. Enable it in Settings to record video with audio.');
      return false;
    }
    return mic_permission.requestPermission();
  }

  function cycleFlash() {
    setFlash((current) => (current === 'off' ? 'on' : current === 'on' ? 'auto' : 'off'));
  }

  function cycleZoom() {
    setZoom((current) => (current === 1 ? 2 : 1));
  }

  async function handleShutter() {
    if (capturing || !camera_ref.current) return;
    setError('');
    setLensExportFailed(false);

    if (mode === 'video') {
      if (recording) {
        try {
          await camera_ref.current.stopRecording();
        } catch (failure) {
          setError(saveErrorMessage(failure));
          setRecording(false);
          setRecordingSeconds(0);
        }
        return;
      }
      await ensureMicForVideo();
      setRecording(true);
      setRecordingSeconds(0);
      try {
        await camera_ref.current.startRecording(
          max_video_seconds,
          (uri) => {
            setRecording(false);
            setRecordingSeconds(0);
            setCaptured({
              uri,
              normalized_uri: null,
              is_video: true,
              orientation: is_landscape ? 'landscape' : 'portrait',
              captured_at: new Date().toISOString(),
            });
          },
          (failure) => {
            setRecording(false);
            setRecordingSeconds(0);
            setError(saveErrorMessage(failure));
          },
        );
      } catch (failure) {
        setError(saveErrorMessage(failure));
        setRecording(false);
        setRecordingSeconds(0);
      }
      return;
    }

    setCapturing(true);
    try {
      const photo_uri = await camera_ref.current.capturePhoto(flash);
      if (photo_uri) {
        const captured_at = new Date().toISOString();
        setLiveLensOpen(false);
        setReviewDrawer('none');
        setCaptured({
          uri: photo_uri,
          normalized_uri: null,
          is_video: false,
          orientation: is_landscape ? 'landscape' : 'portrait',
          captured_at,
        });
        void normalizePhotoForLens(photo_uri)
          .then((normalized) => {
            deleteTempLensFile(normalized_temp_ref.current);
            normalized_temp_ref.current = normalized.uri;
            setCaptured((current) =>
              current && current.uri === photo_uri && current.captured_at === captured_at
                ? { ...current, normalized_uri: normalized.uri }
                : current,
            );
          })
          .catch((normalize_error: unknown) => {
            console.warn('Photo normalization for lens skipped:', normalize_error);
          });
      }
    } catch (failure) {
      setError(saveErrorMessage(failure));
    } finally {
      setCapturing(false);
    }
  }

  const fetchCurrentLocation = useCallback(async () => {
    setLocating(true);
    setLocationError('');
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted && permission.canAskAgain) {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (!permission.granted) {
        setLocationError('Location access is off. You can still save without it.');
        return;
      }
      const value = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error('Could not get location. You can still save without it.')),
            12000,
          ),
        ),
      ]);
      setPoint({ latitude: value.coords.latitude, longitude: value.coords.longitude });
    } catch (failure) {
      setLocationError(
        failure instanceof Error
          ? failure.message
          : 'Could not get location. You can still save without it.',
      );
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (!captured) return;
    let active = true;
    void (async () => {
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (!active) return;
        setLocating(true);
        setLocationError('');
        if (!permission.granted && permission.canAskAgain) {
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (!active) return;
        if (!permission.granted) {
          setLocationError('Location access is off. You can still save without it.');
          return;
        }
        const value = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error('Could not get location. You can still save without it.')),
              12000,
            ),
          ),
        ]);
        if (!active) return;
        setPoint({ latitude: value.coords.latitude, longitude: value.coords.longitude });
      } catch (failure) {
        if (!active) return;
        setLocationError(
          failure instanceof Error
            ? failure.message
            : 'Could not get location. You can still save without it.',
        );
      } finally {
        if (active) setLocating(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [captured]);

  async function saveCapturedMedia(options?: { skip_lens?: boolean }) {
    if (!captured || saving) return;
    if (!effective_trip_id) {
      setReviewDrawer('details');
      setError('Create a trip first so we know where to save this moment.');
      return;
    }
    setSaving(true);
    setError('');
    setLensExportFailed(false);
    let added_file: string | null = null;
    let added_original_file: string | null = null;
    let exported_temp_uri: string | null = null;
    const has_stickers = instant_sticker !== 'none' || instant_sticker_2 !== 'none';
    const use_clean =
      Boolean(options?.skip_lens) ||
      captured.is_video ||
      (isCleanLens(lens_id, lens_params) && !has_stickers);
    try {
      assertStorage();
      const clean_source_uri = captured.normalized_uri ?? captured.uri;
      let source_to_persist = clean_source_uri;
      let applied_lens_id: CameraLensId | null = null;
      let applied_lens_params: Record<string, number> | null = null;

      if (!use_clean) {
        try {
          const resolved_sticker =
            instant_sticker !== 'none'
              ? resolveInstantSticker(instant_sticker, custom_sticker_options)
              : null;
          const resolved_sticker_2 =
            instant_sticker_2 !== 'none'
              ? resolveInstantSticker(instant_sticker_2, custom_sticker_options)
              : null;
          const exported = await exportLensedPhoto({
            source_uri: source_to_persist,
            lens_id,
            params: lens_params,
            caption: note.trim() || undefined,
            trip_name: effective_trip_id ? active_trip_name : undefined,
            instant_sticker: instant_sticker !== 'none' ? instant_sticker : undefined,
            instant_sticker_source: resolved_sticker?.source,
            instant_sticker_placement:
              instant_sticker !== 'none' ? sticker_placement : undefined,
            instant_sticker_2: instant_sticker_2 !== 'none' ? instant_sticker_2 : undefined,
            instant_sticker_2_source: resolved_sticker_2?.source,
            instant_sticker_placement_2:
              instant_sticker_2 !== 'none' ? sticker_placement_2 : undefined,
            captured_at: captured.captured_at,
          });
          source_to_persist = exported.uri;
          if (exported.is_temp) {
            exported_temp_uri = exported.uri;
          }
          applied_lens_id = exported.lens_id;
          applied_lens_params = { ...lens_params };
        } catch (lens_failure) {
          console.warn('Lens export failed:', lens_failure);
          setLensExportFailed(true);
          setError(
            `Couldn't apply ${active_lens_preset.label} on this device. Retry or save the original photo.`,
          );
          return;
        }
        try {
          const original_copy = await persistOriginalPhoto(repo.scope, clean_source_uri);
          added_original_file = original_copy.file_name;
        } catch (orig_error) {
          console.warn('Could not save original copy for re-editing:', orig_error);
        }
      }

      const saved = await persistTripMedia(repo.scope, source_to_persist, captured.is_video);
      added_file = saved.file_name;

      const card_id = randomUUID();
      const file_id = randomUUID();
      const mime_type = captured.is_video ? 'video/mp4' : 'image/jpeg';
      const file_type = captured.is_video ? 'video' : 'image';

      await createTripContentCard({
        id: card_id,
        owner_id,
        trip_id: effective_trip_id,
        privacy: 'private',
        meta_data: {
          note: note.trim() || null,
          source: 'camera',
          captured_at: captured.captured_at,
          latitude: point?.latitude ?? null,
          longitude: point?.longitude ?? null,
          orientation: captured.orientation,
          ...(applied_lens_id
            ? {
                lens_id: applied_lens_id,
                lens_params: applied_lens_params,
                ...(added_original_file ? { original_local_file_name: added_original_file } : {}),
              }
            : {}),
          ...(instant_sticker !== 'none' && !options?.skip_lens && !captured.is_video
            ? {
                instant_sticker,
                ...(sticker_placement ? { instant_sticker_placement: sticker_placement } : {}),
              }
            : {}),
          ...(instant_sticker_2 !== 'none' && !options?.skip_lens && !captured.is_video
            ? {
                instant_sticker_2,
                ...(sticker_placement_2 ? { instant_sticker_placement_2: sticker_placement_2 } : {}),
              }
            : {}),
        },
      });
      await createTripContentFile({
        id: file_id,
        content_id: card_id,
        file_type,
        mime_type,
        upload_status: 'pending',
        meta_data: {
          local_associate_id: file_id,
          local_file_name: saved.file_name,
        },
      });

      void uploadTripContentFile({
        trip_id: effective_trip_id,
        file_id,
        local_uri: saved.uri,
        content_type: mime_type,
      }).catch((upload_error: unknown) => {
        console.warn('Trip content file upload failed:', upload_error);
      });

      added_file = null;
      added_original_file = null;
      if (Platform.OS === 'android') Vibration.vibrate(8);
      clearCapturedMedia();
      setNote('');
      if (param_trip_id) {
        router.back();
      } else {
        router.push({ pathname: '/(main)/trip/[id]', params: { id: effective_trip_id } });
      }
    } catch (failure) {
      if (added_file) discardUncommittedPhoto(repo.scope, added_file);
      if (added_original_file) deleteOriginalPhoto(repo.scope, added_original_file);
      setError(saveErrorMessage(failure));
    } finally {
      deleteTempLensFile(exported_temp_uri);
      setSaving(false);
    }
  }

  // Permission prompt state.
  if (!camera_permission.hasPermission) {
    return (
      <View style={styles.permission_screen}>
        <Text style={styles.permission_title}>Camera access</Text>
        <Text style={styles.permission_body}>
          Allow camera access to take photos with live lenses and record 15-second videos for your trips.
        </Text>
        {camera_permission.canRequestPermission ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => { void camera_permission.requestPermission(); }}
            style={styles.primary_button}
          >
            <Text style={styles.primary_button_text}>Allow camera</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => { void Linking.openSettings().catch(() => undefined); }}
            style={styles.primary_button}
          >
            <Text style={styles.primary_button_text}>Open Settings</Text>
          </Pressable>
        )}
      </View>
    );
  }

  // Post-capture review screen: HUGE preview, lens & details tucked behind compact toggle buttons.
  if (captured) {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.review_screen,
          { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10 },
        ]}
      >
        <View style={styles.review_header}>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={clearCapturedMedia}
            style={styles.pill_button}
          >
            <Text style={styles.pill_button_text}>Retake</Text>
          </Pressable>
          <Text style={styles.review_title}>
            {captured.is_video ? 'Review video' : 'Developed shot'}
          </Text>
          {can_go_back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel and go back"
              disabled={saving}
              onPress={() => { clearCapturedMedia(); router.back(); }}
              style={styles.pill_button}
            >
              <Text style={styles.pill_button_text}>Close</Text>
            </Pressable>
          ) : (
            <View style={{ width: 64 }} />
          )}
        </View>

        <View style={styles.review_media_wrap}>
          {captured.is_video ? (
            <TripVideo uri={captured.uri} style={styles.review_media} />
          ) : (
            <LensPreview
              uri={captured.normalized_uri ?? captured.uri}
              lens_id={lens_id}
              params={lens_params}
              captured_at={captured.captured_at}
              caption={note}
              trip_name={effective_trip_id ? active_trip_name : undefined}
              instant_sticker={instant_sticker}
              instant_sticker_2={instant_sticker_2}
              active_sticker_slot={active_sticker_slot}
              custom_stickers={custom_sticker_options}
              sticker_placement={sticker_placement}
              sticker_placement_2={sticker_placement_2}
              onSelectStickerSlot={setActiveStickerSlot}
              onStickerPlacementChange={setStickerPlacement}
              onStickerPlacement2Change={setStickerPlacement2}
              comparing={comparing}
              disabled={saving}
              onComparingChange={setComparing}
            />
          )}
        </View>

        {/* Compact toggle toolbar keeps the photo big by default */}
        <View style={styles.toolbar_row}>
          {!captured.is_video && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: review_drawer === 'lens' }}
              accessibilityLabel="Toggle lens picker"
              disabled={saving}
              onPress={() => setReviewDrawer((current) => (current === 'lens' ? 'none' : 'lens'))}
              style={[
                styles.toolbar_pill,
                (review_drawer === 'lens' || lens_id !== 'clean') && styles.toolbar_pill_active,
              ]}
            >
              <View style={styles.filter_btn_inner}>
                <Image source={filter_icon} contentFit="contain" style={styles.filter_btn_icon} />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.toolbar_pill_text,
                    (review_drawer === 'lens' || lens_id !== 'clean') && styles.toolbar_pill_text_active,
                  ]}
                >
                  {active_lens_preset.label} {review_drawer === 'lens' ? '▴' : '▾'}
                </Text>
              </View>
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: review_drawer === 'details' }}
            accessibilityLabel="Toggle trip, note, and location details"
            disabled={saving}
            onPress={() => setReviewDrawer((current) => (current === 'details' ? 'none' : 'details'))}
            style={[
              styles.toolbar_pill,
              styles.toolbar_pill_grow,
              review_drawer === 'details' && styles.toolbar_pill_active,
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.toolbar_pill_text,
                review_drawer === 'details' && styles.toolbar_pill_text_active,
              ]}
            >
              {active_trip_name}
              {point ? ' · 📍' : ''}
              {note.trim() ? ' · 📝' : ''} {review_drawer === 'details' ? '▴' : '▾'}
            </Text>
          </Pressable>
        </View>

        {!captured.is_video && review_drawer === 'lens' && (
          <LensDial
            selected_id={lens_id}
            params={lens_params}
            instant_sticker={instant_sticker}
            instant_sticker_2={instant_sticker_2}
            active_sticker_slot={active_sticker_slot}
            custom_stickers={custom_sticker_options}
            disabled={saving}
            onSelectLens={handleSelectLens}
            onChangePrimaryPercent={handleChangeLensPrimary}
            onSelectSticker={handleSelectSticker}
            onSelectStickerSlot={setActiveStickerSlot}
            onPressAddSticker={() => setStickerMakerOpen(true)}
            onDeleteCustomSticker={handleDeleteCustomSticker}
          />
        )}

        {review_drawer === 'details' && (
          <ScrollView
            style={styles.details_scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.review_panel}
          >
            {!param_trip_id && (
              <>
                <View style={styles.details_header_row}>
                  <Text style={styles.section_label}>Save to trip</Text>
                  {effective_trip_id && active_trips.some((trip) => trip.id === effective_trip_id) && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        void selectReferenceTrip(
                          effective_trip_id === reference_trip_id ? null : effective_trip_id,
                        );
                      }}
                      style={[
                        styles.trip_chip,
                        effective_trip_id === reference_trip_id && styles.trip_chip_active,
                      ]}
                    >
                      <Text
                        style={[
                          styles.trip_chip_text,
                          effective_trip_id === reference_trip_id && styles.trip_chip_text_active,
                        ]}
                      >
                        {effective_trip_id === reference_trip_id ? '★ Default trip' : 'Use as default'}
                      </Text>
                    </Pressable>
                  )}
                </View>
                {trips.length === 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/(main)/create-trip')}
                    style={[styles.trip_chip, styles.trip_chip_active]}
                  >
                    <Text style={styles.trip_chip_text_active}>＋ Create a trip first</Text>
                  </Pressable>
                ) : (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.trip_chip_row}
                  >
                    {trips.map((trip) => {
                      const selected = trip.id === effective_trip_id;
                      return (
                        <Pressable
                          key={trip.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setSelectedTripId(trip.id)}
                          style={[styles.trip_chip, selected && styles.trip_chip_active]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[styles.trip_chip_text, selected && styles.trip_chip_text_active]}
                          >
                            {trip.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </>
            )}

            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note (optional)"
              placeholderTextColor={tokens.colors.text_muted}
              editable={!saving}
              style={styles.note_input}
            />

            <View style={styles.location_row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.location_label}>
                  {locating
                    ? 'Getting location…'
                    : point
                      ? `📍 ${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`
                      : 'No location attached'}
                </Text>
                {!!location_error && !point && (
                  <Text style={styles.location_hint}>{location_error}</Text>
                )}
              </View>
              {point ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => setPoint(null)}
                  style={styles.location_pill}
                >
                  <Text style={styles.location_pill_text}>Remove</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={saving || locating}
                  onPress={() => { void fetchCurrentLocation(); }}
                  style={styles.location_pill}
                >
                  <Text style={styles.location_pill_text}>{locating ? 'Locating…' : 'Attach'}</Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
        )}

        {!!error && (
          <View style={styles.error_box}>
            <Text style={styles.error_text}>{error}</Text>
            {lens_export_failed && (
              <Pressable
                accessibilityRole="button"
                disabled={saving || !effective_trip_id}
                onPress={() => { void saveCapturedMedia({ skip_lens: true }); }}
                style={styles.fallback_pill}
              >
                <Text style={styles.fallback_pill_text}>Save original</Text>
              </Pressable>
            )}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: saving || !effective_trip_id, busy: saving }}
          disabled={saving || !effective_trip_id}
          onPress={() => { void saveCapturedMedia(); }}
          style={[styles.primary_button, (saving || !effective_trip_id) && styles.button_disabled]}
        >
          <ActivityIndicator
            animating={saving}
            color={tokens.colors.accent_ink}
            style={{ position: 'absolute', left: 18, opacity: saving ? 1 : 0 }}
          />
          <Text style={styles.primary_button_text}>
            {saving
              ? !captured.is_video && !isCleanLens(lens_id, lens_params)
                ? 'Applying lens…'
                : 'Saving…'
              : lens_export_failed
                ? 'Retry lens'
                : 'Save memory'}
          </Text>
        </Pressable>

        <StickerMakerModal
          visible={sticker_maker_open}
          default_label={effective_trip_id ? active_trip_name : undefined}
          onClose={() => setStickerMakerOpen(false)}
          onCreateSticker={createCustomSticker}
          onCreated={(created) => setInstantSticker(created.id)}
        />
      </KeyboardAvoidingView>
    );
  }

  // Live in-app camera view with real-time SkSL lenses running straight inside the viewfinder.
  return (
    <View style={styles.camera_screen}>
      <LiveLensCamera
        ref={camera_ref}
        facing={facing}
        active={focused && !captured}
        zoom={zoom}
        mic_enabled={mic_permission.hasPermission}
        lens_id={lens_id}
        lens_params={lens_params}
        trip_name={effective_trip_id ? active_trip_name : undefined}
        instant_sticker={instant_sticker}
        instant_sticker_2={instant_sticker_2}
        custom_stickers={custom_sticker_options}
        top_inset={insets.top}
        comparing={live_comparing}
        mode={mode}
        onError={(message) => setError(message)}
      />

      <View style={[styles.top_bar, { paddingTop: insets.top + 12 }]}>
        {can_go_back ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            disabled={recording}
            onPress={() => router.back()}
            style={styles.control_pill}
          >
            <Text style={[styles.control_text, rotated_control_style]}>‹ Back</Text>
          </Pressable>
        ) : (
          <View style={{ width: 64 }} />
        )}

        {recording ? (
          <View style={styles.recording_badge}>
            <View style={styles.recording_dot} />
            <Text style={styles.control_text}>
              {recording_seconds}s / {max_video_seconds}s
            </Text>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Flash ${flash}`}
            onPress={cycleFlash}
            style={styles.control_pill}
          >
            <Text style={[styles.control_text, rotated_control_style]}>⚡ {flash.toUpperCase()}</Text>
          </Pressable>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch camera"
          disabled={recording}
          onPress={() => setFacing((current) => (current === 'back' ? 'front' : 'back'))}
          style={styles.control_pill}
        >
          <Text style={[styles.control_text, rotated_control_style]}>⇄ {facing === 'back' ? 'Back' : 'Front'}</Text>
        </Pressable>
      </View>

      {live_comparing && (
        <View pointerEvents="none" style={[styles.live_compare_badge, { top: insets.top + 62 }]}>
          <Text style={styles.control_text}>Standard (Clean)</Text>
        </View>
      )}

      <View style={[styles.bottom_bar, { paddingBottom: insets.bottom + 18 }]}>
        {!!error && (
          <Text numberOfLines={3} ellipsizeMode="tail" style={styles.camera_error}>
            {error}
          </Text>
        )}

        {mode === 'picture' && live_lens_open && !recording && (
          <View style={styles.live_lens_drawer}>
            <LensDial
              selected_id={lens_id}
              params={lens_params}
              instant_sticker={instant_sticker}
              instant_sticker_2={instant_sticker_2}
              active_sticker_slot={active_sticker_slot}
              custom_stickers={custom_sticker_options}
              onSelectLens={handleSelectLens}
              onChangePrimaryPercent={handleChangeLensPrimary}
              onSelectSticker={handleSelectSticker}
              onSelectStickerSlot={setActiveStickerSlot}
              onPressAddSticker={() => setStickerMakerOpen(true)}
              onDeleteCustomSticker={handleDeleteCustomSticker}
            />
          </View>
        )}

        <View style={styles.mode_row}>
          <Pressable
            accessibilityRole="button"
            disabled={recording}
            onPress={() => { setMode('picture'); }}
            style={[styles.mode_pill, mode === 'picture' && styles.mode_pill_active]}
          >
            <Text style={[styles.mode_text, mode === 'picture' && styles.mode_text_active]}>Photo</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={recording}
            onPress={() => { setMode('video'); setLiveLensOpen(false); }}
            style={[styles.mode_pill, mode === 'video' && styles.mode_pill_active]}
          >
            <Text style={[styles.mode_text, mode === 'video' && styles.mode_text_active]}>Video · 15s</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={cycleZoom}
            style={styles.mode_pill}
          >
            <Text style={styles.mode_text}>{zoom === 1 ? '1×' : '2×'}</Text>
          </Pressable>
        </View>

        <View style={styles.shutter_row}>
          <View style={styles.shutter_side}>
            {mode === 'picture' && lens_id !== 'clean' && !recording && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hold to preview clean camera"
                onPressIn={() => setLiveComparing(true)}
                onPressOut={() => setLiveComparing(false)}
                style={styles.control_pill}
              >
                <Text style={styles.control_text}>Clean</Text>
              </Pressable>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={mode === 'video' ? (recording ? 'Stop recording' : 'Start recording') : 'Take photo'}
            disabled={capturing}
            onPress={() => { void handleShutter(); }}
            style={styles.shutter_outer}
          >
            <View
              style={[
                styles.shutter_inner,
                mode === 'video' && styles.shutter_video,
                recording && styles.shutter_recording,
              ]}
            />
          </Pressable>

          <View style={[styles.shutter_side, styles.shutter_side_right]}>
            {mode === 'picture' && !recording && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: live_lens_open }}
                accessibilityLabel={`Lenses, active ${active_lens_preset.label}`}
                onPress={() => setLiveLensOpen((open) => !open)}
                style={[
                  styles.lens_toggle_btn,
                  (live_lens_open || lens_id !== 'clean') && styles.lens_toggle_btn_active,
                ]}
              >
                <View style={styles.filter_btn_inner}>
                  <Image source={filter_icon} contentFit="contain" style={styles.filter_btn_icon} />
                  <Text numberOfLines={1} style={styles.lens_toggle_text}>
                    {live_lens_open ? 'Hide' : active_lens_preset.label}
                  </Text>
                </View>
              </Pressable>
            )}
          </View>
        </View>
      </View>

      <StickerMakerModal
        visible={sticker_maker_open}
        default_label={effective_trip_id ? active_trip_name : undefined}
        onClose={() => setStickerMakerOpen(false)}
        onCreateSticker={createCustomSticker}
        onCreated={(created) => handleSelectSticker(created.id)}
      />
    </View>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  const r = tokens.radius;
  return StyleSheet.create({
    camera_screen: { flex: 1, backgroundColor: '#141715' },
    top_bar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      zIndex: 10,
      elevation: 4,
    },
    live_compare_badge: {
      position: 'absolute',
      alignSelf: 'center',
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: r.full,
      backgroundColor: 'rgba(20,23,21,0.78)',
      zIndex: 10,
    },
    control_pill: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: r.full,
      backgroundColor: 'rgba(20,23,21,0.6)',
    },
    control_text: { fontSize: 13, fontWeight: '700', color: '#F2F1EC' },
    recording_badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: r.full,
      backgroundColor: 'rgba(194,65,65,0.9)',
    },
    recording_dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF' },
    bottom_bar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      zIndex: 10,
    },
    live_lens_drawer: {
      width: '100%',
    },
    mode_row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    mode_pill: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: r.full,
      backgroundColor: 'rgba(20,23,21,0.6)',
    },
    mode_pill_active: { backgroundColor: c.accent },
    mode_text: { fontSize: 13, fontWeight: '700', color: '#F2F1EC' },
    mode_text_active: { color: c.accent_ink },
    shutter_row: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 6,
    },
    shutter_side: {
      flex: 1,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    shutter_side_right: {
      alignItems: 'flex-end',
    },
    lens_toggle_btn: {
      maxWidth: 122,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: r.full,
      backgroundColor: 'rgba(20,23,21,0.66)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.22)',
    },
    lens_toggle_btn_active: {
      backgroundColor: c.accent,
      borderColor: c.accent,
    },
    filter_btn_inner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    filter_btn_icon: {
      width: 18,
      height: 18,
    },
    lens_toggle_text: {
      fontSize: 12,
      fontWeight: '800',
      color: '#FFFFFF',
    },
    shutter_outer: {
      width: 78,
      height: 78,
      borderRadius: 39,
      borderWidth: 4,
      borderColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    shutter_inner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#FFFFFF' },
    shutter_video: { backgroundColor: c.accent },
    shutter_recording: { width: 32, height: 32, borderRadius: 8 },
    camera_error: {
      fontSize: 13,
      fontWeight: '600',
      color: '#F6E6DF',
      textAlign: 'center',
      backgroundColor: 'rgba(20,23,21,0.78)',
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: r.chip,
    },
    permission_screen: {
      flex: 1,
      backgroundColor: c.background,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 28,
      gap: 14,
    },
    permission_title: { fontFamily: 'Nunito', fontSize: 24, fontWeight: '800', color: c.text_primary },
    permission_body: { fontSize: 15, color: c.text_muted, textAlign: 'center', lineHeight: 22 },
    primary_button: {
      minHeight: 50,
      paddingHorizontal: 22,
      borderRadius: r.button,
      backgroundColor: c.accent,
      borderBottomWidth: 3.5,
      borderBottomColor: c.accent_lip,
      alignItems: 'center',
      justifyContent: 'center',
    },
    button_disabled: { opacity: 0.5 },
    primary_button_text: { fontSize: 15, fontWeight: '700', color: c.accent_ink },
    review_screen: { flex: 1, backgroundColor: c.background, paddingHorizontal: 16, gap: 10 },
    review_header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    review_title: { fontFamily: 'Nunito', fontSize: 18, fontWeight: '800', color: c.text_primary },
    pill_button: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: r.full,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    pill_button_text: { fontSize: 14, fontWeight: '600', color: c.text_primary },
    review_media_wrap: {
      flex: 1,
      minHeight: 240,
      borderRadius: r.card,
      overflow: 'hidden',
      backgroundColor: '#141715',
    },
    review_media: { width: '100%', height: '100%' },
    toolbar_row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    toolbar_pill: {
      minHeight: 42,
      paddingHorizontal: 14,
      borderRadius: r.full,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    toolbar_pill_grow: {
      flex: 1,
    },
    toolbar_pill_active: {
      backgroundColor: c.accent_soft,
      borderColor: c.accent,
    },
    toolbar_pill_text: {
      fontFamily: 'Nunito',
      fontSize: 13,
      fontWeight: '700',
      color: c.text_primary,
    },
    toolbar_pill_text_active: {
      color: c.accent,
      fontWeight: '800',
    },
    details_scroll: {
      maxHeight: 210,
      flexGrow: 0,
    },
    review_panel: {
      gap: 10,
      padding: 12,
      borderRadius: r.card,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    details_header_row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    section_label: { fontSize: 13, fontWeight: '600', color: c.text_muted },
    trip_chip_row: { gap: 8 },
    trip_chip: {
      maxWidth: 180,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: r.chip,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    trip_chip_active: { backgroundColor: c.accent_soft, borderColor: c.accent },
    trip_chip_text: { fontSize: 13, fontWeight: '600', color: c.text_primary },
    trip_chip_text_active: { fontSize: 13, fontWeight: '700', color: c.accent },
    note_input: {
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: r.input,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
      fontSize: 14,
      color: c.text_primary,
    },
    location_row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: r.input,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    location_label: { fontSize: 13, fontWeight: '600', color: c.text_primary },
    location_hint: { fontSize: 12, color: c.text_muted, marginTop: 2 },
    location_pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: r.chip, backgroundColor: c.accent_soft },
    location_pill_text: { fontSize: 12, fontWeight: '700', color: c.accent },
    error_box: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      padding: 10,
      borderRadius: r.input,
      backgroundColor: c.destructive_soft,
    },
    error_text: { flex: 1, fontSize: 13, fontWeight: '600', color: c.destructive },
    fallback_pill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: r.full,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    fallback_pill_text: { fontSize: 12, fontWeight: '700', color: c.text_primary },
  });
}
