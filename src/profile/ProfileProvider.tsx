import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { useAuthSession } from '@/backend/AuthProvider';
import { auth_api } from '@/backend/api/auth';
import { ApiError } from '@/backend/api/client';
import { profileErrorMessage, users_api } from '@/backend/api/users';
import type { Profile } from '@/backend/api/users';
import { avatarCacheUri, clearProfileCache, readProfileCache, saveAvatarCache, saveProfileCache } from './profile-cache';

// Used only to choose a cache namespace, NEVER to authorize requests or accept a session.
function cacheIdentity(access_token: string | null): string | null {
  try {
    const payload = access_token?.split('.')[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const value = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
    return typeof value.sub === 'string' && /^[a-zA-Z0-9_-]+$/.test(value.sub) ? value.sub : null;
  } catch { return null; }
}
interface ProfileContextValue {
  profile: Profile | null; avatar_uri: string | null; loading: boolean; error: string;
  auth_error: boolean; notice: string; cached: boolean; reload: () => Promise<void>;
  updateProfile: (profile: Profile) => void;
  saveConfirmedAvatar: (uri: string) => Promise<void>;
  clearCache: () => void;
}
const profile_context = createContext<ProfileContextValue | null>(null);
export function useProfile() {
  const value = useContext(profile_context);
  if (!value) throw new Error('ProfileProvider is missing');
  return value;
}
export function ProfileProvider({ children }: PropsWithChildren) {
  const session = useAuthSession();
  const initial_id = session.user?.id ?? cacheIdentity(session.access_token);
  const [user_id, setUserId] = useState(initial_id);
  const [profile, setProfile] = useState<Profile | null>(() => initial_id ? readProfileCache(initial_id)?.profile ?? null : null);
  const [avatar_uri, setAvatarUri] = useState<string | null>(() => {
    const record = initial_id ? readProfileCache(initial_id) : null;
    return initial_id && record ? avatarCacheUri(initial_id, record.avatar_file) : null;
  });
  const [loading, setLoading] = useState(!profile);
  const [error, setError] = useState('');
  const [auth_error, setAuthError] = useState(false);
  const [notice, setNotice] = useState('');
  const [cached, setCached] = useState(!!profile);
  const active = useRef(true);
  const request_number = useRef(0);
  const avatar_revision = useRef(0);
  const profile_ref = useRef(profile);
  const current_id = useRef(initial_id);

  function updateProfile(next_profile: Profile, from_reload = false) {
    if (!from_reload) request_number.current++;
    if (current_id.current && next_profile.id !== current_id.current) throw new Error('Profile identity mismatch');
    current_id.current = next_profile.id;
    setUserId(next_profile.id);
    profile_ref.current = next_profile;
    setProfile(next_profile);
    setError('');
    setAuthError(false);
    try { saveProfileCache(next_profile); setCached(true); setNotice(''); }
    catch { setCached(false); setNotice('Profile updated, but could not be saved on this phone.'); }
  }
  async function saveConfirmedAvatar(uri: string) {
    const id = current_id.current;
    if (!id) return;
    const revision = ++avatar_revision.current;
    try {
      const local_uri = await saveAvatarCache(id, uri, () => active.current && revision === avatar_revision.current);
      if (active.current && local_uri) { setAvatarUri(local_uri); setNotice(''); }
    } catch { if (active.current) setNotice('Photo is saved on the server; the local copy could not be saved.'); }
  }
  async function reload() {
    const request_id = ++request_number.current;
    const revision = avatar_revision.current;
    setError('');
    setAuthError(false);
    if (!profile_ref.current) setLoading(true);
    try {
      let id = current_id.current;
      if (!id) {
        id = (await auth_api.signInViaToken()).user_id;
        if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid identity');
        current_id.current = id;
        if (active.current) setUserId(id);
      }
      const next_profile = await users_api.getMe();
      if (!active.current || request_id !== request_number.current) return;
      updateProfile(next_profile, true);
      setLoading(false);
      try {
        const url = await users_api.getMyAvatar();
        if (!active.current || revision !== avatar_revision.current) return;
        const local_uri = await saveAvatarCache(next_profile.id, url, () => active.current && revision === avatar_revision.current && request_id === request_number.current);
        if (active.current && local_uri) setAvatarUri(local_uri);
      } catch {
        if (active.current) setNotice('Using the last saved photo. Tap Refresh to try again.');
      }
    } catch (failure) {
      if (!active.current || request_id !== request_number.current) return;
      if (failure instanceof ApiError && failure.status === 404) {
        if (current_id.current) { try { clearProfileCache(current_id.current); } catch { /* Retry on next load. */ } }
        profile_ref.current = null; setProfile(null); setAvatarUri(null); setCached(false);
      } else if (profile_ref.current) setNotice('Showing your saved profile. Could not refresh from the server.');
      else {
        const is_auth_failure =
          failure instanceof ApiError &&
          ['REFRESH_REJECTED', 'NO_REFRESH_TOKEN', 'AUTH_RETRY_LIMIT', 'AUTH_REQUIRED'].includes(
            failure.code ?? '',
          );
        setAuthError(is_auth_failure);
        setError(profileErrorMessage(failure));
      }
    } finally { if (active.current && request_id === request_number.current) setLoading(false); }
  }
  useEffect(() => {
    active.current = true;
    const timer = setTimeout(() => { void reload(); }, 0);
    return () => { active.current = false; clearTimeout(timer); };
    // One provider per authenticated session; token refresh must not reset profile UI.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function clearCache() {
    avatar_revision.current++;
    request_number.current++;
    if (user_id) clearProfileCache(user_id);
    setCached(false); setAvatarUri(null);
  }
  return <profile_context.Provider value={{ profile, avatar_uri, loading, error, auth_error, notice, cached, reload, updateProfile, saveConfirmedAvatar, clearCache }}>{children}</profile_context.Provider>;
}
