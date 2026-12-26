import { MotionPressable as Pressable } from '@/features/MotionPressable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,

  KeyboardAvoidingView,
  Platform,
  Vibration,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
  type CameraMode,
  type CameraType,
  type FlashMode,
} from 'expo-camera';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { useQuery } from '@powersync/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalData } from '@/local/LocalDataProvider';
import { assertStorage, persistTripMedia, discardUncommittedPhoto, saveErrorMessage } from '@/local/media';
import TripVideo from '@/local/TripVideo';
import { useProfile } from '@/profile/ProfileProvider';
import { list_trips_sql, mapPowerSyncTrip, type PowerSyncTripRow } from '@/powersync/trips';
import { createTripContentCard, createTripContentFile } from '@/powersync/trip-content';
import { uploadTripContentFile } from '@/powersync/trip-content-upload';
import { useCurrentTrip } from './CurrentTripProvider';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';

const max_video_seconds = 15;

interface CapturedMedia {
  uri: string;
  is_video: boolean;
  captured_at: string;
}

export default function CameraScreen() {
  const insets = useSafeAreaInsets();
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const repo = useLocalData();
  const { profile } = useProfile();
  const owner_id = profile?.id || repo.user_id;
  const camera_ref = useRef<CameraView>(null);

  const [camera_permission, requestCameraPermission] = useCameraPermissions();
  const [mic_permission, requestMicPermission] = useMicrophonePermissions();
  const [focused, setFocused] = useState(false);

  const { trip_id: param_trip_id, mode: param_mode } = useLocalSearchParams<{
    trip_id?: string;
    mode?: 'picture' | 'video';
  }>();
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [mode, setMode] = useState<CameraMode>(param_mode === 'video' ? 'video' : 'picture');
  const [zoom, setZoom] = useState(0);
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

  const { active_trips, reference_trip_id, selectReferenceTrip } = useCurrentTrip();
  const { data: trip_rows } = useQuery<PowerSyncTripRow>(list_trips_sql);
  const trips = useMemo(() => trip_rows.map(mapPowerSyncTrip), [trip_rows]);

  const can_go_back = Boolean(param_trip_id) || router.canGoBack();
  // Default to the locked route trip_id when launched from a trip, else the user's explicit selection,
  // else the persisted reference trip, else the most recent active trip, else the first trip.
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

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        if (recording) {
          camera_ref.current?.stopRecording();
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

  async function ensureMicForVideo(): Promise<boolean> {
    if (mic_permission?.granted) return true;
    if (mic_permission && !mic_permission.canAskAgain) {
      setError('Microphone access is off. Enable it in Settings to record video with audio.');
      return false;
    }
    const result = await requestMicPermission();
    return result.granted;
  }

  function cycleFlash() {
    setFlash((current) => (current === 'off' ? 'on' : current === 'on' ? 'auto' : 'off'));
  }

  async function handleShutter() {
    if (capturing || !camera_ref.current) return;
    setError('');

    if (mode === 'video') {
      if (recording) {
        camera_ref.current.stopRecording();
        return;
      }
      await ensureMicForVideo();
      setRecording(true);
      setRecordingSeconds(0);
      try {
        const video = await camera_ref.current.recordAsync({ maxDuration: max_video_seconds });
        if (video?.uri) {
          setCaptured({
            uri: video.uri,
            is_video: true,
            captured_at: new Date().toISOString(),
          });
        }
      } catch (failure) {
        setError(saveErrorMessage(failure));
      } finally {
        setRecording(false);
        setRecordingSeconds(0);
      }
      return;
    }

    setCapturing(true);
    try {
      const photo = await camera_ref.current.takePictureAsync({ quality: 0.85 });
      if (photo?.uri) {
        setCaptured({
          uri: photo.uri,
          is_video: false,
          captured_at: new Date().toISOString(),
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

  // Automatically fetch location when the user finishes capturing media.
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

  async function saveCapturedMedia() {
    if (!captured || saving) return;
    if (!effective_trip_id) {
      setError('Create a trip first so we know where to save this moment.');
      return;
    }
    setSaving(true);
    setError('');
    let added_file: string | null = null;
    try {
      assertStorage();
      const saved = await persistTripMedia(repo.scope, captured.uri, captured.is_video);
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
      if (Platform.OS === 'android') Vibration.vibrate(8);
      setCaptured(null);
      setNote('');
      setPoint(null);
      setLocationError('');
      if (param_trip_id) {
        router.back();
      } else {
        router.push({ pathname: '/(main)/trip/[id]', params: { id: effective_trip_id } });
      }
    } catch (failure) {
      if (added_file) discardUncommittedPhoto(repo.scope, added_file);
      setError(saveErrorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  // Permission loading / prompt states.
  if (!camera_permission) {
    return (
      <View style={styles.permission_screen}>
        <ActivityIndicator color={tokens.colors.accent} />
      </View>
    );
  }

  if (!camera_permission.granted) {
    return (
      <View style={styles.permission_screen}>
        <Text style={styles.permission_title}>Camera access</Text>
        <Text style={styles.permission_body}>
          Allow camera access to take photos and record 15-second videos for your trips.
        </Text>
        {camera_permission.canAskAgain ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => { void requestCameraPermission(); }}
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

  // Post-capture review screen with trip selector.
  if (captured) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.review_screen, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.review_header}>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => { setCaptured(null); setPoint(null); setLocationError(''); setError(''); }}
            style={styles.pill_button}
          >
            <Text style={styles.pill_button_text}>Retake</Text>
          </Pressable>
          <Text style={styles.review_title}>Review capture</Text>
          {can_go_back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel and go back"
              disabled={saving}
              onPress={() => { setCaptured(null); setPoint(null); setLocationError(''); setError(''); router.back(); }}
              style={styles.pill_button}
            >
              <Text style={styles.pill_button_text}>Close</Text>
            </Pressable>
          ) : (
            <View style={{ width: 68 }} />
          )}
        </View>

        <View style={styles.review_media_wrap}>
          {captured.is_video ? (
            <TripVideo uri={captured.uri} style={styles.review_media} />
          ) : (
            <Image
              accessibilityLabel="Captured photo preview"
              source={{ uri: captured.uri }}
              contentFit="cover"
              style={styles.review_media}
            />
          )}
        </View>

        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.review_panel}>
          <View style={styles.destination_row}><Text style={styles.section_label}>Save to</Text><Text numberOfLines={2} style={styles.destination_name}>{trips.find(trip => trip.id === effective_trip_id)?.name ?? 'Choose a trip below'}</Text></View>
          {!param_trip_id && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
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
                  style={styles.trip_chip_active}
                >
                  <Text style={styles.trip_chip_text_active}>＋ Create a trip first</Text>
                </Pressable>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.trip_chip_row}>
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
                        <Text numberOfLines={1} style={[styles.trip_chip_text, selected && styles.trip_chip_text_active]}>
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

          {!!error && <Text style={styles.error_text}>{error}</Text>}

          <Pressable accessibilityRole="button" accessibilityState={{ disabled: saving || !effective_trip_id, busy: saving }} disabled={saving || !effective_trip_id}
            onPress={() => { void saveCapturedMedia(); }} style={[styles.primary_button, (saving || !effective_trip_id) && styles.button_disabled]}>
            <ActivityIndicator animating={saving} color={tokens.colors.accent_ink} style={{ position: 'absolute', left: 18, opacity: saving ? 1 : 0 }} />
            <Text style={styles.primary_button_text}>{saving ? 'Saving…' : 'Save memory'}</Text>
          </Pressable>
          <Text style={[styles.location_hint, { textAlign: 'center' }]}>Saved to your phone first · uploads in the background</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // Live in-app camera view.
  return (
    <View style={styles.camera_screen}>
      {focused && (
        <CameraView
          ref={camera_ref}
          style={StyleSheet.absoluteFill}
          facing={facing}
          flash={flash}
          mode={mode}
          zoom={zoom}
        />
      )}

      <View style={[styles.top_bar, { paddingTop: insets.top + 12 }]}>
        {can_go_back && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            disabled={recording}
            onPress={() => router.back()}
            style={styles.control_pill}
          >
            <Text style={styles.control_text}>‹ Back</Text>
          </Pressable>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Flash ${flash}`}
          onPress={cycleFlash}
          style={styles.control_pill}
        >
          <Text style={styles.control_text}>⚡ {flash.toUpperCase()}</Text>
        </Pressable>

        {recording && (
          <View style={styles.recording_badge}>
            <View style={styles.recording_dot} />
            <Text style={styles.control_text}>
              {recording_seconds}s / {max_video_seconds}s
            </Text>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch camera"
          disabled={recording}
          onPress={() => setFacing((current) => (current === 'back' ? 'front' : 'back'))}
          style={styles.control_pill}
        >
          <Text style={styles.control_text}>⇄ {facing === 'back' ? 'Back' : 'Front'}</Text>
        </Pressable>
      </View>

      <View style={[styles.bottom_bar, { paddingBottom: insets.bottom + 18 }]}>
        {!!error && <Text style={styles.camera_error}>{error}</Text>}

        <View style={styles.mode_row}>
          <Pressable
            accessibilityRole="button"
            disabled={recording}
            onPress={() => setMode('picture')}
            style={[styles.mode_pill, mode === 'picture' && styles.mode_pill_active]}
          >
            <Text style={[styles.mode_text, mode === 'picture' && styles.mode_text_active]}>Photo</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={recording}
            onPress={() => setMode('video')}
            style={[styles.mode_pill, mode === 'video' && styles.mode_pill_active]}
          >
            <Text style={[styles.mode_text, mode === 'video' && styles.mode_text_active]}>Video · 15s</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setZoom((current) => (current === 0 ? 0.25 : 0))}
            style={styles.mode_pill}
          >
            <Text style={styles.mode_text}>{zoom === 0 ? '1×' : '2×'}</Text>
          </Pressable>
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
      </View>
    </View>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  const r = tokens.radius;
  return StyleSheet.create({
    camera_screen: { flex: 1, backgroundColor: '#141715' },
    top_bar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      zIndex: 10,
      elevation: 4,
    },
    control_pill: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: r.full,
      backgroundColor: 'rgba(20,23,21,0.58)',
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
      gap: 16,
      paddingHorizontal: 20,
    },
    mode_row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    mode_pill: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: r.full,
      backgroundColor: 'rgba(20,23,21,0.58)',
    },
    mode_pill_active: { backgroundColor: c.accent },
    mode_text: { fontSize: 13, fontWeight: '700', color: '#F2F1EC' },
    mode_text_active: { color: c.accent_ink },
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
      minHeight: 52,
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
    destination_row: { minHeight: 48, padding: 12, borderRadius: r.card - 4, backgroundColor: c.accent_soft, gap: 4 },
    destination_name: { fontFamily: 'Nunito', fontWeight: '800', fontSize: 16, color: c.text_primary },
    review_screen: { flex: 1, backgroundColor: c.background, paddingHorizontal: 18, gap: 12 },
    review_header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    review_title: { fontFamily: 'Nunito', fontSize: 18, fontWeight: '800', color: c.text_primary },
    pill_button: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: r.full, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    pill_button_text: { fontSize: 14, fontWeight: '600', color: c.text_primary },
    review_media_wrap: { flex: 1, minHeight: 140, borderRadius: r.card, overflow: 'hidden', backgroundColor: '#141715' },
    review_media: { width: '100%', height: '100%' },
    review_panel: { gap: 10, padding: 14, borderRadius: r.card, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    section_label: { fontSize: 13, fontWeight: '600', color: c.text_muted },
    trip_chip_row: { gap: 8 },
    trip_chip: {
      maxWidth: 180,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: r.chip,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    trip_chip_active: { backgroundColor: c.accent_soft, borderColor: c.accent },
    trip_chip_text: { fontSize: 13, fontWeight: '600', color: c.text_primary },
    trip_chip_text_active: { fontSize: 13, fontWeight: '700', color: c.accent },
    note_input: {
      minHeight: 46,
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
    error_text: { fontSize: 13, fontWeight: '600', color: c.destructive },
  });
}
