import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useLocalData } from '@/local/LocalDataProvider';
import { assertStorage, chooseTripPhoto, saveErrorMessage } from '@/local/media';
import {
  createPowerSyncTrip,
  getPowerSyncTrip,
  updatePowerSyncTrip,
} from '@/powersync/trips';
import {
  downloadTripCover,
  getLocalTripCoverUri,
  saveLocalTripCover,
  uploadTripCover,
} from '@/powersync/trip-cover-upload';
import { Button, Feedback, Field, Page, useUiStyles } from '@/features/ui';
import { useTutorial } from '@/onboarding/TutorialContext';
import { TripDateTimeField } from './TripDateTimeField';
import { parseTripDateTime } from './trip-date-time';
export default function TripFormScreen() {
    const { id } = useLocalSearchParams<{
        id?: string;
    }>();
    const repo = useLocalData();
    const { maybeStartFirstTripTutorial } = useTutorial();
    const { styles: ui } = useUiStyles();
    const [new_id] = useState(() => randomUUID());
    const [name, setName] = useState('');
    const [start_date, setStartDate] = useState<Date | null>(null);
    const [end_date, setEndDate] = useState<Date | null>(null);
    const [cover_uri, setCoverUri] = useState<string | null>(null);
    const [cover_changed, setCoverChanged] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(!!id);
    const lock = useRef(false);
    useEffect(() => {
        let active = true;
        if (!id) return;
        getPowerSyncTrip(id).then(trip => {
            if (!active) return;
            if (!trip) throw new Error('This trip is no longer available.');
            setName(trip.name);
            setStartDate(parseTripDateTime(trip.start_date));
            setEndDate(parseTripDateTime(trip.end_date, true));
            const local_cover = getLocalTripCoverUri(repo.scope, id);
            setCoverUri(local_cover);
            if (!local_cover && trip.image_cover_key) {
                void downloadTripCover(repo.scope, id)
                    .then(uri => { if (active) setCoverUri(uri); })
                    .catch(() => { /* Keep empty cover preview when offline or unavailable. */ });
            }
        }).catch(() => {
            if (active) setError('Unable to open this trip.');
        }).finally(() => {
            if (active) setLoading(false);
        });
        return () => { active = false; };
    }, [id, repo.scope]);
    async function pickCover(source: 'library' | 'camera' = 'library') {
        if (lock.current) return;
        lock.current = true;
        setError('');
        try {
            const asset = await chooseTripPhoto(source);
            if (asset) {
                setCoverUri(asset.uri);
                setCoverChanged(true);
            }
        } catch (failure) {
            setError(saveErrorMessage(failure));
        } finally {
            lock.current = false;
        }
    }
    async function save() { if (lock.current)
        return; lock.current = true; setBusy(true); setError(''); try {
        assertStorage();
        const trip_id = id ?? new_id;
        const start_value = start_date?.toISOString() ?? '';
        const end_value = end_date?.toISOString() ?? '';
        if (id)
            await updatePowerSyncTrip({ id, name, start_date: start_value, end_date: end_value });
        else
            await createPowerSyncTrip({ id: new_id, owner_id: repo.user_id, name, start_date: start_value, end_date: end_value });
        if (cover_changed && cover_uri) {
            const saved_cover_uri = await saveLocalTripCover(repo.scope, trip_id, cover_uri);
            void uploadTripCover({
                trip_id,
                local_uri: saved_cover_uri,
                content_type: 'image/jpeg',
            }).catch((upload_error: unknown) => {
                console.warn('Trip cover upload failed:', upload_error);
            });
        }
        if (id) {
            router.back();
        } else {
            router.replace({ pathname: '/(main)/trip/[id]', params: { id: new_id } });
            void maybeStartFirstTripTutorial(new_id);
        }
    }
    catch (failure) {
        setError(saveErrorMessage(failure));
    }
    finally {
        lock.current = false;
        setBusy(false);
    } }
    return <Page title={id ? 'Trip details' : 'New trip'} back><Feedback text={error}/><Field label="Trip name" placeholder="e.g. Weekend walk" value={name} onChangeText={setName} editable={!busy && !loading}/>
    <View style={ui.card}>
      <Text style={ui.label}>Trip cover · optional</Text>
      {cover_uri && <Image accessibilityLabel="Trip cover preview" source={{ uri: cover_uri }} cachePolicy="memory-disk" contentFit="cover" style={{ width: '100%', height: 180, borderRadius: 14 }} />}
      <Button title={cover_uri ? 'Retake cover photo' : 'Take cover photo'} secondary disabled={busy || loading} onPress={() => { void pickCover('camera'); }} />
      <Button title={cover_uri ? 'Change from library' : 'Choose from library'} secondary disabled={busy || loading} onPress={() => { void pickCover('library'); }} />
    </View>
    <View style={ui.card}><Text style={ui.label}>Trip dates · optional</Text><TripDateTimeField label="Starts" value={start_date} onChange={setStartDate} disabled={busy || loading}/><TripDateTimeField label="Ends" value={end_date} onChange={setEndDate} disabled={busy || loading}/><Text style={ui.small}>Choose the local date and time for each end of your trip.</Text></View>
    <Text style={ui.copy}>Private to you until shared.</Text><Button title={id ? 'Save changes' : 'Create trip'} busyTitle="Saving…" busy={busy} disabled={loading} onPress={() => { void save(); }}/><Text style={ui.small}>Saved on this phone first. If storage is full, the save is canceled.</Text>
  </Page>;
}
