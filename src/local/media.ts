import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Crypto from 'expo-crypto';
import type { ImagePickerAsset } from 'expo-image-picker';
export class StorageFullError extends Error {
    constructor() { super('Not enough storage. Nothing saved. Free up space on your phone and try again.'); this.name = 'StorageFullError'; }
}
export class PhotoPermissionError extends Error {
    constructor(message: string, readonly can_open_settings: boolean) { super(message); this.name = 'PhotoPermissionError'; }
}
export function assertStorage(bytes = 0) {
    // Small reserve for SQL/WAL metadata; actual writes must still catch disk-full races.
    if (Paths.availableDiskSpace < bytes + 512 * 1024)
        throw new StorageFullError();
}
export function saveErrorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof StorageFullError || /SQLITE_FULL|ENOSPC|disk.*full|no space left|not enough (storage|space)/i.test(message))
        return new StorageFullError().message;
    return error instanceof Error ? error.message : 'Unable to save. Nothing saved. Please try again.';
}
export function mediaDirectory(scope: string) { return new Directory(Paths.document, 'trip-media', encodeURIComponent(scope)); }
export function originalsDirectory(scope: string) { return new Directory(Paths.document, 'trip-originals', encodeURIComponent(scope)); }
export function mediaUri(scope: string, file_name: string) {
  if (!/^[a-f0-9-]+\.(jpg|mp4|mov|m4v)$/i.test(file_name))
    throw new Error('Invalid photo path.');
  const file = new File(mediaDirectory(scope), file_name);
  return file.exists ? file.uri : null;
}
export function originalMediaUri(scope: string, file_name: string | null | undefined) {
  if (!file_name || !/^[a-f0-9-]+\.jpg$/i.test(file_name))
    return null;
  try {
    const file = new File(originalsDirectory(scope), file_name);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}
export async function persistOriginalPhoto(scope: string, asset_uri: string) {
  assertStorage(new File(asset_uri).size ?? 0);
  const dir = originalsDirectory(scope);
  dir.create({ intermediates: true, idempotent: true });
  const name = `${Crypto.randomUUID()}.jpg`;
  const target = new File(dir, name);
  let generated: File | null = null;
  try {
    if (/\.jpe?g(?:[?#].*)?$/i.test(asset_uri)) {
      await new File(asset_uri).copy(target);
    } else {
      const rendered = await ImageManipulator.manipulate(asset_uri).renderAsync();
      const jpeg = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
      generated = new File(jpeg.uri);
      assertStorage(generated.size);
      await generated.copy(target);
    }
    if (!target.exists || target.size <= 0)
      throw new Error('Could not save original photo copy.');
    return { file_name: name, uri: target.uri };
  } catch (error) {
    if (target.exists)
      target.delete();
    throw error;
  } finally {
    if (generated?.exists) {
      try { generated.delete(); } catch { /* Best-effort temp cleanup. */ }
    }
  }
}
export function deleteOriginalPhoto(scope: string, file_name: string | null | undefined) {
  if (!file_name || !/^[a-f0-9-]+\.jpg$/i.test(file_name))
    return;
  try {
    const file = new File(originalsDirectory(scope), file_name);
    if (file.exists)
      file.delete();
  } catch {
    // Best-effort cleanup.
  }
}
export interface MediaLocationPoint {
    latitude: number;
    longitude: number;
}
function parseExifCoordinate(value: unknown, ref: unknown): number | null {
    let result: number | null = null;
    if (typeof value === 'number' && Number.isFinite(value)) {
        result = value;
    } else if (typeof value === 'string') {
        const trimmed = value.trim();
        const as_number = Number(trimmed);
        if (Number.isFinite(as_number)) {
            result = as_number;
        } else {
            // Handle EXIF rational DMS format like "37/1,46/1,2988/100"
            const parts = trimmed.split(',').map(part => {
                const [num, den] = part.trim().split('/').map(Number);
                if (!Number.isFinite(num)) return NaN;
                return den !== undefined ? (den === 0 ? NaN : num / den) : num;
            });
            if (parts.length === 3 && parts.every(Number.isFinite)) {
                result = parts[0] + parts[1] / 60 + parts[2] / 3600;
            }
        }
    } else if (Array.isArray(value) && value.length === 3) {
        const [d, m, s] = value.map(Number);
        if (Number.isFinite(d) && Number.isFinite(m) && Number.isFinite(s)) {
            result = d + m / 60 + s / 3600;
        }
    }
    if (result === null || !Number.isFinite(result)) return null;
    if (typeof ref === 'string') {
        const upper = ref.trim().toUpperCase();
        if (upper === 'S' || upper === 'W') {
            result = -Math.abs(result);
        }
    }
    return result;
}
/**
 * Extracts GPS coordinates from an ImagePickerAsset's EXIF metadata when present.
 */
export function extractAssetLocation(asset: ImagePickerAsset): MediaLocationPoint | null {
    const exif = asset.exif;
    if (!exif || typeof exif !== 'object') return null;
    const latitude = parseExifCoordinate(exif.GPSLatitude, exif.GPSLatitudeRef);
    const longitude = parseExifCoordinate(exif.GPSLongitude, exif.GPSLongitudeRef);
    if (
        latitude === null ||
        longitude === null ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180
    ) {
        return null;
    }
    return { latitude, longitude };
}
export async function chooseTripMedia(source: 'library' | 'camera', media_type: 'images' | 'videos'): Promise<ImagePickerAsset | null> {
    let result: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      let permission = await ImagePicker.getCameraPermissionsAsync();
        if (!permission.granted && permission.canAskAgain)
            permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted)
            throw new PhotoPermissionError('Allow camera access to capture trip media.', !permission.canAskAgain);
        assertStorage();
        result = await ImagePicker.launchCameraAsync({ mediaTypes: [media_type], quality: 1, allowsEditing: false, ...(media_type === 'videos' ? { videoMaxDuration: 15 } : {}) });
    }
    else {
        // The OS photo picker grants access only to selected images; no full-library permission is required.
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: [media_type], quality: 1, allowsEditing: false, allowsMultipleSelection: false, exif: true });
    }
    if (result.canceled) return null;
    const asset = result.assets[0] ?? null;
    if (media_type === 'videos' && asset && (asset.duration === null || asset.duration === undefined || asset.duration > 16_000))
        throw new Error('Trip videos must be 15 seconds or shorter. Choose a shorter clip.');
    return asset;
}
export const chooseTripPhoto = (source: 'library' | 'camera') => chooseTripMedia(source, 'images');
export function isVideoFile(file_name: string) { return /\.(mp4|mov|m4v)$/i.test(file_name); }
export async function persistTripMedia(scope: string, asset_uri: string, is_video = false) {
    assertStorage(new File(asset_uri).size ?? 0);
    const dir = mediaDirectory(scope);
    dir.create({ intermediates: true, idempotent: true });
    const extension = is_video ? (/\.(mov|m4v)(?:[?#].*)?$/i.exec(asset_uri)?.[1]?.toLowerCase() ?? 'mp4') : 'jpg';
    const name = `${Crypto.randomUUID()}.${extension}`;
    const target = new File(dir, name);
    let generated: File | null = null;
    try {
        if (is_video) {
            await new File(asset_uri).copy(target);
        } else {
            const rendered = await ImageManipulator.manipulate(asset_uri).renderAsync();
            const jpeg = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.88 });
            generated = new File(jpeg.uri);
            assertStorage(generated.size);
            await generated.copy(target);
        }
        if (!target.exists || target.size <= 0)
            throw new Error('The photo could not be saved. Nothing saved.');
        return { file_name: name, uri: target.uri };
    }
    catch (error) {
        if (target.exists)
            target.delete();
        throw error;
    }
    finally {
        if (generated?.exists) {
            try {
                generated.delete();
            }
            catch { /* Temporary conversion only. */ }
        }
    }
}
export const persistTripPhoto = (scope: string, asset_uri: string) => persistTripMedia(scope, asset_uri);
export function discardUncommittedPhoto(scope: string, file_name: string) { try {
    const file = new File(mediaDirectory(scope), file_name);
    if (file.exists)
        file.delete();
}
catch { /* Retry orphan cleanup on next startup. */ } }
export function cleanupOrphanPhotos(scope: string, referenced: Set<string>) {
    const dir = mediaDirectory(scope);
    if (!dir.exists)
        return;
    for (const item of dir.list())
        if (item instanceof File && /^[a-f0-9-]+\.(jpg|mp4|mov|m4v)$/i.test(item.name) && !referenced.has(item.name))
            item.delete();
}
