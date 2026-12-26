import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { PropsWithChildren } from 'react';
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useProfile } from '@/profile/ProfileProvider';
import { openLocalDatabase } from './database';
import { TripRepository } from './repository';
import { saveErrorMessage } from './media';
import { retryPendingTripContentUploads } from '@/powersync/trip-content-upload';
import { useThemeTokens } from '@/hooks/use-theme';
const local_context = createContext<TripRepository | null>(null);
export function useLocalData() { const value = useContext(local_context); if (!value)
    throw new Error('Local database is not ready.'); return value; }
export function useLocalRevision() { const repo = useLocalData(); return useSyncExternalStore(repo.subscribe, repo.getRevision, repo.getRevision); }
export function LocalDataProvider({ children }: PropsWithChildren) {
    const { profile } = useProfile();
    const user_id = profile?.id;
    const username = profile?.username;
    const display_name = profile?.display_name;
    const [repo, setRepo] = useState<TripRepository | null>(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let active = true;
        async function initialize() {
            if (!user_id)
                return;
            try {
                const db = await openLocalDatabase();
                const scope = user_id;
                const next = new TripRepository(db, scope, user_id, randomUUID);
                if (active) {
                    setRepo(next);
                    setError('');
                }
                // Skip automatic startup orphan cleanup so signing in or switching backends
                // before PowerSync finishes syncing never deletes valid local media files.
            }
            catch (failure) {
                if (active)
                    setError(saveErrorMessage(failure));
            }
        }
        void initialize();
        return () => { active = false; };
    }, [user_id, attempt]);
    useEffect(() => { if (repo && username !== undefined && display_name !== undefined)
        void repo.saveOwnProfile(username, display_name).catch(() => { }); }, [repo, username, display_name]);
    // Retry pending/failed PowerSync media uploads on startup and whenever the app returns to foreground.
    useEffect(() => {
        if (!repo)
            return;
        const scope = repo.scope;
        void retryPendingTripContentUploads(scope).catch(() => { });
        const listener = AppState.addEventListener('change', state => {
            if (state === 'active')
                void retryPendingTripContentUploads(scope).catch(() => { });
        });
        return () => listener.remove();
    }, [repo]);
    const tokens = useThemeTokens();
    if (!repo)
        return <View style={{ flex: 1, backgroundColor: tokens.colors.background, padding: 28, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
    {error ? <><Text accessibilityRole="alert" style={{ color: tokens.colors.text_primary, textAlign: 'center' }}>{error}</Text><Pressable accessibilityRole="button" onPress={() => setAttempt(value => value + 1)} style={{ paddingHorizontal: 18, paddingVertical: 12, backgroundColor: tokens.colors.accent, borderRadius: tokens.radius.button }}><Text style={{ color: tokens.colors.accent_ink, fontWeight: '700' }}>Retry local storage</Text></Pressable></> : <><ActivityIndicator color={tokens.colors.accent}/><Text style={{ color: tokens.colors.text_muted }}>Opening your trips…</Text></>}
  </View>;
    return <local_context.Provider value={repo}>{children}</local_context.Provider>;
}
