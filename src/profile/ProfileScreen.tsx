import { useEffect, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiError } from '@/backend/api/client';
import { ProfileError, profileErrorMessage, users_api } from '@/backend/api/users';
import type { Profile } from '@/backend/api/users';
import { useTheme, useThemeTokens } from '@/hooks/use-theme';
import { AvatarError, AvatarPermissionError, chooseAvatar, discardAvatar, uploadAvatar } from './avatar-upload';
import type { AvatarSource, AvatarUpload } from './avatar-upload';
import { CenteredDialog } from '@/components/ui/CenteredDialog';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { GlobeBackdrop } from '@/components/GlobeBackdrop';
import { useProfile } from './ProfileProvider';

interface ProfileScreenProps extends PropsWithChildren {
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onboarding?: boolean;
  onComplete?: () => void;
  onSignOut?: () => void;
}

export function ProfileScreen({ disabled = false, onBusyChange, children, onboarding = false, onComplete, onSignOut }: ProfileScreenProps) {
  const local_profile = useProfile();
  const completion = useRef(onComplete);
  useEffect(() => { completion.current = onComplete; }, [onComplete]);
  const theme = useTheme();
  const tokens = useThemeTokens();
  const profile = local_profile.profile;
  const loading = local_profile.loading;
  const load_error = local_profile.error;
  const is_auth_error = local_profile.auth_error;
  const [username_draft, setUsername] = useState<string | null>(null);
  const [name_draft, setDisplayName] = useState<string | null>(null);
  const username = username_draft ?? profile?.username ?? '';
  const display_name = name_draft ?? profile?.display_name ?? '';
  const [editing, setEditing] = useState(false);
  const created_here = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const avatar_url = local_profile.avatar_uri;
  const [avatar_message, setAvatarMessage] = useState('');

  const [upload, setUpload] = useState<AvatarUpload | null>(null);
  const [show_photo_settings, setShowPhotoSettings] = useState(false);
  const mounted = useRef(false);
  const action_lock = useRef(false);
  const selected_upload = useRef<AvatarUpload | null>(null);
  const blocked = disabled || busy || loading;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (selected_upload.current) discardAvatar(selected_upload.current);
    };
  }, []);

  function showProfile(value: Profile) {
    local_profile.updateProfile(value);
    setUsername(value.username);
    setDisplayName(value.display_name);
  }

  useEffect(() => {
    if (profile && onboarding && !created_here.current) completion.current?.();
  }, [profile, onboarding]);

  async function runAction(action: () => Promise<void>) {
    if (action_lock.current || blocked) return;
    action_lock.current = true;
    setBusy(true);
    setMessage('');
    onBusyChange?.(true);
    try { await action(); }
    catch (error) {
      if (mounted.current) {
        if (error instanceof AvatarPermissionError) setShowPhotoSettings(error.can_open_settings);
        setMessage(error instanceof AvatarError ? error.message : profileErrorMessage(error));
      }
    } finally {
      action_lock.current = false;
      if (mounted.current) setBusy(false);
      onBusyChange?.(false);
    }
  }

  async function createProfile() {
    const clean_username = username.trim();
    if (!/^[A-Za-z0-9]{6,10}$/.test(clean_username)) {
      throw new ProfileError('Username must be 6 to 10 ASCII letters or digits.');
    }
    try {
      const result = await users_api.createProfile(clean_username, display_name);
      created_here.current = true;
      if (mounted.current) { showProfile(result); setMessage('Profile created. You can now add an avatar.'); }
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      try {
        const result = await users_api.getMe();
        if (mounted.current) { showProfile(result); setMessage('Your existing profile was loaded.'); }
      } catch (lookup_error) {
        if (lookup_error instanceof ApiError && lookup_error.status === 404) {
          throw new ProfileError('Creation conflicted but no current profile was found. Try another username or retry later.');
        }
        throw lookup_error;
      }
    }
  }

  async function saveDisplayName() {
    const result = await users_api.updateDisplayName(display_name);
    if (mounted.current) { showProfile(result); setEditing(false); setMessage('Display name saved.'); }
  }

  async function selectAvatar(source: AvatarSource = 'library') {
    setShowPhotoSettings(false);
    const selected = await chooseAvatar(source);
    if (!selected) return;
    if (!mounted.current) { discardAvatar(selected); return; }
    if (selected_upload.current) discardAvatar(selected_upload.current);
    selected_upload.current = selected;
    setUpload(selected);
    setMessage('JPEG ready to upload.');
  }

  async function openPhotoSettings() {
    try {
      await Linking.openSettings();
      if (mounted.current) setMessage('After allowing camera or photo access in Settings, return here and try again.');
    } catch {
      if (mounted.current) setMessage('Unable to open Settings. Open your device settings manually and allow camera or photo access for this app.');
    }
  }

  async function sendAvatar() {
    if (!profile || !upload) return;
    const result = await uploadAvatar(upload, profile.avatar_properties);
    if (mounted.current) showProfile(result);
    await local_profile.saveConfirmedAvatar(upload.uri);
    if (mounted.current) {
      showProfile(result);
      selected_upload.current = null;
      setUpload(null);
      setMessage('Avatar confirmed by the server.');
    }
    discardAvatar(upload);
  }

  async function reloadProfileAndAvatar() {
    await local_profile.reload();
  }

  function discardSelection() {
    if (!upload || blocked) return;
    discardAvatar(upload);
    selected_upload.current = null;
    setUpload(null);
    setMessage('Local selection cleared. A server upload may stay pending until its five-minute expiry.');
  }

  function retryProfile() {
    void local_profile.reload();
  }


  if (onboarding) return <View style={{ flex: 1, backgroundColor: tokens.colors.background, justifyContent: 'center' }}>
    <GlobeBackdrop expanded />
    <CenteredDialog>
      {loading ? <><ActivityIndicator color={tokens.colors.accent} /><Text style={[onboarding_styles.copy, { color: tokens.colors.text_muted }]}>Getting your profile…</Text></>
        : load_error ? (
          <>
            <Text accessibilityRole="alert" style={[onboarding_styles.copy, { color: tokens.colors.destructive }]}>{load_error}</Text>
            {is_auth_error && onSignOut ? (
              <PrimaryButton label="Sign in again" onPress={onSignOut} />
            ) : (
              <PrimaryButton label="Retry profile" onPress={retryProfile} />
            )}
          </>
        )
        : !profile ? <>
          <Text style={[onboarding_styles.kicker, { color: tokens.colors.text_muted }]}>STEP 1 OF 2</Text>
          <Text accessibilityRole="header" style={[onboarding_styles.title, { color: tokens.colors.text_primary }]}>Pick your name</Text>
          <Text style={[onboarding_styles.copy, { color: tokens.colors.text_muted }]}>Choose a display name and username for your trips.</Text>
          <Text style={[onboarding_styles.label, { color: tokens.colors.text_primary }]}>Your name</Text>
          <TextInput accessibilityLabel="Display name" placeholder="e.g. Jamie" placeholderTextColor={tokens.colors.text_muted} value={display_name} onChangeText={setDisplayName} editable={!blocked} style={[onboarding_styles.input, { backgroundColor: tokens.colors.surface_subtle, borderColor: tokens.colors.border, color: tokens.colors.text_primary }]} />
          <Text style={[onboarding_styles.label, { color: tokens.colors.text_primary }]}>Username</Text>
          <TextInput accessibilityLabel="Username" placeholder="e.g. jamie01" placeholderTextColor={tokens.colors.text_muted} value={username} onChangeText={setUsername} editable={!blocked} autoCapitalize="none" autoCorrect={false} maxLength={10} style={[onboarding_styles.input, { backgroundColor: tokens.colors.surface_subtle, borderColor: tokens.colors.border, color: tokens.colors.text_primary }]} />
          <Text style={[onboarding_styles.hint, { color: tokens.colors.text_muted }]}>6 to 10 letters or numbers. No spaces.</Text>
          <PrimaryButton label="Continue" busy={busy} disabled={blocked || !display_name.trim()} onPress={() => { void runAction(createProfile); }} />
        </> : <>
          <Text style={[onboarding_styles.kicker, { color: tokens.colors.text_muted }]}>STEP 2 OF 2</Text>
          {upload || avatar_url ? <Image accessibilityLabel="Avatar preview" source={{ uri: upload?.uri ?? avatar_url! }} style={onboarding_styles.avatar} />
            : <View style={[onboarding_styles.avatar, { backgroundColor: tokens.colors.accent_soft }]}><Text style={[onboarding_styles.initial, { color: tokens.colors.accent }]}>{(profile.display_name || profile.username).slice(0, 1).toUpperCase()}</Text></View>}
          <Text accessibilityRole="header" style={[onboarding_styles.title, { color: tokens.colors.text_primary }]}>Add a photo</Text>
          <Text style={[onboarding_styles.copy, { color: tokens.colors.text_muted }]}>Optional. You can always keep your initial.</Text>
          {show_photo_settings && <PrimaryButton label="Open Settings" secondary disabled={blocked} onPress={() => { void runAction(openPhotoSettings); }} />}
          {upload ? <>
            <PrimaryButton label={upload.confirmation_attempted ? 'Retry saving photo' : 'Save photo'} busy={busy} disabled={blocked} onPress={() => { void runAction(async () => { await sendAvatar(); if (mounted.current) completion.current?.(); }); }} />
            <PrimaryButton label="Choose another photo" secondary disabled={blocked} onPress={discardSelection} />
          </> : <>
            <PrimaryButton label="Take a photo" busy={busy} disabled={blocked} onPress={() => { void runAction(() => selectAvatar('camera')); }} />
            <PrimaryButton label="Choose from library" secondary busy={busy} disabled={blocked} onPress={() => { void runAction(() => selectAvatar('library')); }} />
          </>}
          <PrimaryButton label="Skip for now" secondary disabled={blocked} onPress={() => completion.current?.()} />
        </>}
      {!!message && <Text accessibilityLiveRegion="polite" style={[onboarding_styles.hint, { color: tokens.colors.text_muted }]}>{message}</Text>}
    </CenteredDialog>
  </View>;

  if (profile && !editing) return <ScrollView contentContainerStyle={[styles.content, { alignItems: 'stretch', gap: 16 }]} keyboardShouldPersistTaps="handled">
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Change avatar" disabled={blocked} onPress={() => { void runAction(() => selectAvatar('library')); }}>
        {avatar_url ? <Image source={{ uri: avatar_url }} style={styles.avatar} /> : <View style={[styles.avatar, styles.center, { backgroundColor: tokens.colors.accent_soft }]}><Text style={[styles.initial, { color: tokens.colors.accent }]}>{(profile.display_name || profile.username).slice(0, 1).toUpperCase()}</Text></View>}
        <View style={{ position: 'absolute', bottom: 0, right: 0, backgroundColor: tokens.colors.accent, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 2, borderColor: tokens.colors.surface }}><Text style={{ color: tokens.colors.accent_ink, fontSize: 11, fontWeight: '700' }}>Edit</Text></View>
      </Pressable>
      <View style={{ flex: 1, gap: 6 }}><Text style={[styles.title, { color: tokens.colors.text_primary }]}>{profile.display_name || profile.username}</Text><Text style={{ color: tokens.colors.text_muted, fontSize: 15 }}>@{profile.username}</Text>
        <Action label="Edit profile" secondary blocked={blocked} onPress={() => setEditing(true)} /></View>
    </View>
    {!upload && (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Action label="Take a photo" secondary blocked={blocked} onPress={() => { void runAction(() => selectAvatar('camera')); }} />
        </View>
        <View style={{ flex: 1 }}>
          <Action label="Choose photo" secondary blocked={blocked} onPress={() => { void runAction(() => selectAvatar('library')); }} />
        </View>
      </View>
    )}
    <Text style={[styles.hint, { color: tokens.colors.text_muted }]}>{local_profile.cached ? 'Saved on this phone' : 'Your profile is up to date online'}</Text>
    {!!(message || local_profile.notice || avatar_message) && <Text accessibilityLiveRegion="polite" style={{ color: tokens.colors.text_muted }}>{message || local_profile.notice || avatar_message}</Text>}
    {show_photo_settings && <Action label="Open photo settings" blocked={blocked} secondary onPress={() => { void runAction(openPhotoSettings); }} />}
    {upload && <View style={{ gap: 12 }}><Image source={{ uri: upload.uri }} style={styles.preview} /><Text style={[styles.hint, { color: tokens.colors.text_muted }]}>Preview · not saved yet</Text>
      <Action label={upload.confirmation_attempted ? 'Retry saving photo' : 'Save photo'} blocked={blocked} onPress={() => { void runAction(sendAvatar); }} />
      <Action label="Discard selection" blocked={blocked} secondary onPress={discardSelection} /></View>}
    <Action label="Refresh profile and photo" secondary blocked={blocked} onPress={() => { void local_profile.reload(); }} />
    {children}
  </ScrollView>;

  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {editing && <Action label="← Back to profile" secondary blocked={blocked} onPress={() => { setEditing(false); setDisplayName(null); }} />}
      {loading ? <View style={styles.center}>
        <ActivityIndicator color={theme.text} /><Text style={{ color: theme.text }}>Loading your profile…</Text>
      </View> : load_error ? <View style={styles.section}>
        <Text accessibilityRole="alert" style={{ color: theme.text }}>{load_error}</Text>
        <Action blocked={blocked} label="Retry profile" secondary onPress={retryProfile} />
      </View> : <>
        {profile && <View style={{ alignItems: 'center', gap: 10 }}>
          {avatar_url ? <Image source={{ uri: avatar_url }} style={styles.avatar} /> : <View style={[styles.avatar, styles.center, { backgroundColor: tokens.colors.accent_soft }]}><Text style={[styles.initial, { color: tokens.colors.accent }]}>{(profile.display_name || profile.username).slice(0, 1).toUpperCase()}</Text></View>}
          <Text style={{ color: tokens.colors.text_muted, fontSize: 15 }}>@{profile.username}</Text>
        </View>}
        <View style={styles.intro}>
          <Text style={[styles.eyebrow, { color: theme.text_secondary }]}>{profile ? 'YOUR SPACE' : 'LET’S GET ACQUAINTED'}</Text>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{profile ? profile.display_name || profile.username : 'Create your profile'}</Text>
          <Text style={[styles.description, { color: theme.text_secondary }]}>{profile
            ? (local_profile.cached ? 'Saved on this phone · refreshes when connected' : 'Manage your name and the photo people see.') : 'Choose a username and tell us what you’d like to be called. You can add a photo next.'}</Text>
        </View>
        <View style={[styles.section, styles.panel, { backgroundColor: theme.background_element }]}>
          <Text accessibilityRole="header" style={[styles.subtitle, { color: theme.text }]}>Profile details</Text>
          <Text style={{ color: theme.text }}>Username</Text>
          <TextInput accessibilityLabel="Username" value={username} onChangeText={setUsername} editable={!profile && !blocked}
            autoCapitalize="none" autoCorrect={false} maxLength={10} placeholder="e.g. nam123" placeholderTextColor={theme.text_secondary}
            style={[styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.text_secondary, opacity: profile ? 0.65 : 1 }]} />
          <Text style={[styles.hint, { color: theme.text_secondary }]}>{profile ? 'Your username cannot be changed here.' : '6 to 10 ASCII letters or numbers. No spaces or symbols.'}</Text>
          <Text style={{ color: theme.text }}>Display name</Text>
          <TextInput accessibilityLabel="Display name" value={display_name} onChangeText={setDisplayName} editable={!blocked}
            placeholder="Your display name" placeholderTextColor={theme.text_secondary}
            style={[styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.text_secondary }]} />
          <Action blocked={blocked} label={profile ? 'Save display name' : 'Create profile'} onPress={() => { void runAction(profile ? saveDisplayName : createProfile); }} />
          {profile && <Text style={[styles.hint, { color: theme.text_secondary }]}>Profile status: {profile.status}</Text>}
        </View>
        {profile && <View style={[styles.section, styles.panel, { backgroundColor: theme.background_element }]}>
          <Text accessibilityRole="header" style={[styles.subtitle, { color: theme.text }]}>Your avatar</Text>
          {avatar_url ? <Image accessibilityLabel="Saved avatar" source={{ uri: avatar_url }} style={styles.avatar}
            onError={() => { setAvatarMessage('The saved image could not be loaded. Tap Refresh to try again.'); }} />
            : <View style={[styles.avatar, styles.center, { backgroundColor: theme.background_selected }]}>
              <Text style={[styles.initial, { color: theme.text }]}>{(profile.display_name || profile.username).slice(0, 1).toUpperCase()}</Text>
            </View>}
          {!!avatar_message && <Text style={[styles.hint, { color: theme.text_secondary }]}>{avatar_message}</Text>}
          <Text style={[styles.hint, { color: theme.text_secondary }]}>JPEG, up to 5 MiB. Selected photos are converted before uploading.</Text>
          {show_photo_settings && <Action blocked={blocked} label="Open Settings" secondary onPress={() => { void runAction(openPhotoSettings); }} />}
          {!upload ? <>
            <Action blocked={blocked} label="Take a photo" onPress={() => { void runAction(() => selectAvatar('camera')); }} />
            <Action blocked={blocked} label="Choose a photo" secondary onPress={() => { void runAction(() => selectAvatar('library')); }} />
          </> : <>
            <Text style={{ color: theme.text }}>Selected photo · not yet confirmed</Text>
            <Image accessibilityLabel="Selected avatar preview" source={{ uri: upload.uri }} style={styles.preview} />
            <Action blocked={blocked} label={upload.confirmation_attempted ? 'Retry confirmation / upload' : 'Upload avatar'} onPress={() => { void runAction(sendAvatar); }} />
            <Action blocked={blocked} label="Discard local selection" secondary onPress={discardSelection} />
            {upload.confirmation_attempted && <Text style={[styles.hint, { color: theme.text_secondary }]}>If confirmation failed, reload and check the saved avatar first. The backend may already have completed the update.</Text>}
          </>}
          <Action blocked={blocked} label="Reload profile and avatar" secondary onPress={() => { void runAction(reloadProfileAndAvatar); }} />
        </View>}
        {!profile && <Action blocked={blocked} label="Check for an existing profile" secondary onPress={retryProfile} />}
      </>}
      {busy && <ActivityIndicator color={theme.text} />}
      {!!(message || local_profile.notice) && <Text accessibilityLiveRegion="polite" style={[styles.feedback, { color: theme.text }]}>{message || local_profile.notice}</Text>}
      <View style={[styles.section, styles.account, { borderTopColor: theme.background_selected }]}>
        <Text accessibilityRole="header" style={[styles.subtitle, { color: theme.text }]}>Account</Text>
        {children}
      </View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, content: { flexGrow: 1, padding: 24, gap: 24, width: '100%', maxWidth: 600, alignSelf: 'center' },
  intro: { gap: 10 }, eyebrow: { fontSize: 11, letterSpacing: 2, fontWeight: '600' },
  title: { fontFamily: 'Nunito', fontSize: 30, fontWeight: '900' }, subtitle: { fontSize: 18, fontWeight: '600' },
  description: { fontSize: 15, lineHeight: 23 }, section: { gap: 12 }, panel: { padding: 20, borderRadius: 22 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  button: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', padding: 12 },
  hint: { fontSize: 13, lineHeight: 20 }, center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  avatar: { width: 112, height: 112, borderRadius: 56, alignSelf: 'center' }, initial: { fontSize: 40, fontWeight: '600' },
  preview: { width: 112, height: 112, borderRadius: 16, alignSelf: 'center' },
  account: { borderTopWidth: 1, paddingTop: 24 }, feedback: { fontSize: 14, lineHeight: 22 },
});

const onboarding_styles = StyleSheet.create({
  emoji: { fontSize: 40, textAlign: 'center' }, kicker: { fontFamily: 'Nunito', fontSize: 11, fontWeight: '800', letterSpacing: 1, color: '#79748f', textAlign: 'center' },
  title: { fontFamily: 'Nunito', fontSize: 26, fontWeight: '900', color: '#202b53', textAlign: 'center' },
  copy: { fontFamily: 'Nunito', fontSize: 14, lineHeight: 20, color: '#626b86', textAlign: 'center' }, label: { fontFamily: 'Nunito', fontSize: 12, color: '#535d79', fontWeight: '800' },
  input: { backgroundColor: '#f2f4fb', borderRadius: 12, borderWidth: 1, borderColor: '#e1e4f1', minHeight: 46, paddingHorizontal: 12, color: '#202b53', fontFamily: 'Nunito', fontSize: 16 },
  hint: { fontSize: 12, color: '#626b86', textAlign: 'center' }, avatar: { width: 82, height: 82, borderRadius: 29, backgroundColor: '#ffe57a', alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: 'Nunito', fontSize: 38, fontWeight: '900', color: '#735500' },
});

function Action({ label, onPress, secondary = false, unavailable = false, blocked = false }: {
    label: string; onPress: () => void; secondary?: boolean; unavailable?: boolean; blocked?: boolean;
  }) {
    const tokens = useThemeTokens();
    const is_disabled = blocked || unavailable;
    return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: is_disabled }}
      disabled={is_disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: secondary ? tokens.colors.surface_subtle : tokens.colors.accent,
        borderColor: tokens.colors.border, borderWidth: secondary ? 1 : 0, borderRadius: tokens.radius.button, opacity: is_disabled || pressed ? 0.55 : 1 }]}>
      <Text style={{ color: secondary ? tokens.colors.text_primary : tokens.colors.accent_ink, fontWeight: '700', fontSize: 15 }}>{label}</Text>
    </Pressable>;
  }
