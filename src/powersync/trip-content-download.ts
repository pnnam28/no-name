import { File } from 'expo-file-system';
import { trip_content_api } from '@/backend/api/trip-content';
import { assertStorage, mediaDirectory, mediaUri } from '@/local/media';
import {
  updateTripContentFileMetaData,
  type TripContentFile,
} from './trip-content';

export interface DownloadTripContentFileInput {
  scope: string;
  trip_id: string;
  file: TripContentFile;
  signed_url?: string;
  signal?: AbortSignal;
}

export interface DownloadTripContentFileResult {
  uri: string;
  file_name: string;
  source: 'local' | 'downloaded';
}

export class TripContentDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TripContentDownloadError';
  }
}

const in_flight_downloads = new Map<string, Promise<DownloadTripContentFileResult>>();

function fileExtensionForMimeType(mime_type: TripContentFile['mime_type']): 'jpg' | 'mp4' {
  return mime_type === 'video/mp4' ? 'mp4' : 'jpg';
}

/**
 * Returns the deterministic local cache filename used for downloaded copies of this file.
 */
export function getDownloadedTripContentFileName(
  file: Pick<TripContentFile, 'id' | 'mime_type'>,
): string {
  return `${file.id}.${fileExtensionForMimeType(file.mime_type)}`;
}

/**
 * Checks whether the trip content file is already stored on this device.
 * Checks `meta_data.local_file_name` first, then the deterministic `${file.id}.${ext}` cache filename
 * so downloaded files remain found even if PowerSync sync overwrites `meta_data`.
 */
export function getLocalTripContentFileUri(
  scope: string,
  file: TripContentFile,
): string | null {
  const candidates = [
    file.meta_data.local_file_name,
    getDownloadedTripContentFileName(file),
  ];
  for (const name of candidates) {
    if (!name) continue;
    try {
      const uri = mediaUri(scope, name);
      if (uri) return uri;
    } catch {
      // Ignore malformed candidate filenames and try the next candidate.
    }
  }
  return null;
}

/**
 * Returns true when the file has completed uploading and has a real storage key
 * that can be requested from the backend.
 */
export function isTripContentFileAvailableRemotely(file: TripContentFile): boolean {
  return (
    file.upload_status === 'completed' &&
    Boolean(file.storage_key) &&
    !file.storage_key!.startsWith('pending:')
  );
}

/**
 * Ensures a remote trip content file is downloaded into local trip media storage
 * and updates its PowerSync `meta_data.local_file_name` (and `size_bytes`).
 */
export async function downloadTripContentFile(
  input: DownloadTripContentFileInput,
): Promise<DownloadTripContentFileResult> {
  const existing_uri = getLocalTripContentFileUri(input.scope, input.file);
  if (existing_uri) {
    let file_name = getDownloadedTripContentFileName(input.file);
    const meta_file_name = input.file.meta_data.local_file_name;
    if (meta_file_name) {
      try {
        if (mediaUri(input.scope, meta_file_name)) {
          file_name = meta_file_name;
        }
      } catch {
        // Ignore malformed meta_data.local_file_name and fall back to the deterministic cache name.
      }
    }
    return {
      uri: existing_uri,
      file_name,
      source: 'local',
    };
  }

  if (!isTripContentFileAvailableRemotely(input.file)) {
    throw new TripContentDownloadError('This file is not ready to download yet.');
  }

  const key = `${input.scope}|${input.file.id}`;
  const existing_promise = in_flight_downloads.get(key);
  if (existing_promise) {
    return existing_promise;
  }

  const task = (async (): Promise<DownloadTripContentFileResult> => {
    const extension = fileExtensionForMimeType(input.file.mime_type);
    const file_name = `${input.file.id}.${extension}`;
    if (!/^[a-f0-9-]+\.(jpg|mp4)$/i.test(file_name)) {
      throw new TripContentDownloadError('Invalid file ID for local download.');
    }
    const signed_url =
      input.signed_url ??
      (await trip_content_api.getFileAccessUrl(
        input.trip_id,
        { id: input.file.id, content_type: input.file.mime_type },
        input.signal,
      ));

    assertStorage(input.file.meta_data.size_bytes ?? 0);

    const dir = mediaDirectory(input.scope);
    dir.create({ intermediates: true, idempotent: true });

    const temp_file = new File(dir, `${file_name}.tmp`);
    const target_file = new File(dir, file_name);
    let moved = false;

    try {
      // Signed storage URL already supplies authorization. Never attach app tokens.
      await File.downloadFileAsync(signed_url, temp_file, { idempotent: true });

      if (!temp_file.exists || temp_file.size <= 0) {
        throw new TripContentDownloadError('The downloaded file was empty.');
      }

      const size_bytes = temp_file.size;
      temp_file.moveSync(target_file, { overwrite: true });
      moved = true;

      if (!target_file.exists || target_file.size <= 0) {
        throw new TripContentDownloadError('The downloaded file could not be saved.');
      }
      await updateTripContentFileMetaData({
        id: input.file.id,
        meta_data: {
          ...input.file.meta_data,
          local_file_name: file_name,
          size_bytes,
        },
      });

      return {
        uri: target_file.uri,
        file_name,
        source: 'downloaded',
      };
    } catch (error) {
      console.warn('Trip content download failed:', input.file.id, error);
      if (moved && target_file.exists) {
        try {
          target_file.delete();
        } catch {
          // Best-effort cleanup so disk and metadata stay consistent.
        }
      }
      if (error instanceof TripContentDownloadError) throw error;
      throw new TripContentDownloadError(
        error instanceof Error
          ? error.message
          : 'Could not download this file. Check your connection and retry.',
      );
    } finally {
      // moveSync updates temp_file.uri to the destination in expo-file-system v58,
      // so only delete temp_file when it was not moved.
      if (!moved && temp_file.exists) {
        try {
          temp_file.delete();
        } catch {
          // Best-effort temp file cleanup.
        }
      }
    }
  })();

  in_flight_downloads.set(key, task);
  try {
    return await task;
  } finally {
    in_flight_downloads.delete(key);
  }
}
