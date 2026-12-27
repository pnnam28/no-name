import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { ApiError } from '@/backend/api/client';
import { users_api } from '@/backend/api/users';

export class AvatarError extends Error {
  constructor(message: string, public readonly confirmation_uncertain = false) {
    super(message);
    this.name = 'AvatarError';
  }
}

export type AvatarSource = 'library' | 'camera';

export class AvatarPermissionError extends AvatarError {
  constructor(
    public readonly can_open_settings: boolean,
    public readonly source: AvatarSource = 'library',
  ) {
    super(
      source === 'camera'
        ? can_open_settings
          ? 'Camera access is disabled. Open Settings to allow camera access, then take your avatar photo again.'
          : 'Camera access was not granted. You can try again when ready.'
        : can_open_settings
          ? 'Photo access is disabled. Open Settings to allow selected photos, then choose your avatar again.'
          : 'Photo access was not granted. You can try again when ready.',
    );
    this.name = 'AvatarPermissionError';
  }
}

async function requirePhotoAccess(): Promise<void> {
  // Explicit permission step requested for this UI; not a backend requirement.
  // Selected-photo access is sufficient. Never demand full-library access.
  let permission = await ImagePicker.getMediaLibraryPermissionsAsync();
  if (permission.granted || permission.accessPrivileges === 'limited') return;
  if (permission.canAskAgain) {
    permission = await ImagePicker.requestMediaLibraryPermissionsAsync(false);
  }
  if (permission.granted || permission.accessPrivileges === 'limited') return;
  throw new AvatarPermissionError(!permission.canAskAgain, 'library');
}

async function requireCameraAccess(): Promise<void> {
  let permission = await ImagePicker.getCameraPermissionsAsync();
  if (permission.granted) return;
  if (permission.canAskAgain) {
    permission = await ImagePicker.requestCameraPermissionsAsync();
  }
  if (permission.granted) return;
  throw new AvatarPermissionError(!permission.canAskAgain, 'camera');
}

export interface AvatarUpload {
  file: File;
  uri: string;
  put_url?: string;
  expires_at?: number;
  uploaded: boolean;
  confirmation_attempted: boolean;
}

const max_avatar_bytes = 5 * 1024 * 1024;

export function discardAvatar(upload: AvatarUpload): void {
  try { upload.file.delete(); } catch { /* Cache cleanup must not hide an operation's result. */ }
}

export async function chooseAvatar(source: AvatarSource = 'library'): Promise<AvatarUpload | null> {
  if (Platform.OS === 'web') throw new AvatarError('Choose and upload avatars on the Android or iOS app.');
  let prepared_file: File | null = null;
  try {
    if (source === 'camera') {
      await requireCameraAccess();
    } else {
      await requirePhotoAccess();
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            allowsEditing: false,
            cameraType: ImagePicker.CameraType.front,
            quality: 1,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: false,
            allowsEditing: false,
            quality: 1,
          });
    if (result.canceled) return null;
    const asset = result.assets[0];
    if (!asset) throw new AvatarError('No image was selected.');
    const context = ImageManipulator.manipulate(asset.uri);
    const rendered = await context.renderAsync();
    const jpeg = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    prepared_file = new File(jpeg.uri);
    if (!prepared_file.exists || prepared_file.size <= 0 || prepared_file.size > max_avatar_bytes) {
      throw new AvatarError('Choose a smaller image. The prepared JPEG must be nonempty and at most 5 MiB.');
    }
    return { file: prepared_file, uri: jpeg.uri, uploaded: false, confirmation_attempted: false };
  } catch (error) {
    if (prepared_file) { try { prepared_file.delete(); } catch { /* Generated cache file only. */ } }
    if (error instanceof AvatarError) throw error;
    throw new AvatarError(
      source === 'camera'
        ? 'Unable to open the camera or prepare this photo. Check camera access or choose from your library.'
        : 'Unable to open or prepare this photo. Check photo access or choose another image.',
    );
  }
}

export async function uploadAvatar(upload: AvatarUpload, avatar_properties: unknown) {
  if (!upload.file.exists || upload.file.size <= 0 || upload.file.size > max_avatar_bytes) {
    throw new AvatarError('The prepared JPEG is missing, empty, or larger than 5 MiB. Choose another image.');
  }
  if (upload.expires_at !== undefined && Date.now() >= upload.expires_at) {
    upload.put_url = undefined;
    upload.expires_at = undefined;
    upload.uploaded = false;
    upload.confirmation_attempted = false;
  }
  if (!upload.put_url) {
    const requested_at = Date.now();
    try {
      upload.put_url = await users_api.getAvatarUploadUrl();
      upload.expires_at = requested_at + 300_000;
    } catch (error) {
      if (error instanceof ApiError && error.status === 500) {
        throw new AvatarError('An upload URL could not be issued. Another upload may still be pending; wait and retry.');
      }
      throw error;
    }
  }
  if (!upload.uploaded) {
    let response: Awaited<ReturnType<typeof expoFetch>>;
    try {
      // Signed storage URL already supplies authorization. Never attach app tokens.
      response = await expoFetch(upload.put_url, {
        method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: upload.file, credentials: 'omit',
      });
    } catch { throw new AvatarError('Photo transfer could not be confirmed. Check your connection and retry.'); }
    if (!response.ok) throw new AvatarError('Storage rejected the photo. Retry, or wait for the upload authorization to expire.');
    upload.uploaded = true;
  }
  upload.confirmation_attempted = true;
  try {
    // Preserve existing metadata verbatim, including null. No invented metadata/schema.
    return await users_api.validateAvatarUpload(avatar_properties);
  } catch {
    throw new AvatarError(
      'The server did not confirm the avatar update. It may already have completed. Reload the profile and avatar before retrying.',
      true,
    );
  }
}
