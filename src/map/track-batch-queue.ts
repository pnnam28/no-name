import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import {
  parsePendingTrackBatch,
  removePendingTrackCardsByIds,
  shouldFlushTrackBatch,
  takeTrackBatchChunk,
  track_batch_flush_chunk_size,
  track_batch_max_age_ms,
  track_batch_max_points,
  type PendingTrackCard,
} from './track-batch-logic';

export {
  parsePendingTrackBatch,
  removePendingTrackCardsByIds,
  shouldFlushTrackBatch,
  takeTrackBatchChunk,
  track_batch_flush_chunk_size,
  track_batch_max_age_ms,
  track_batch_max_points,
  type PendingTrackCard,
};

const pending_batch_storage_key = 'no-name.pending_track_batch';

function getBatchDirectory(): Directory {
  return new Directory(Paths.document, 'tracking');
}

function getBatchFile(): File {
  return new File(getBatchDirectory(), 'pending-track-batch.json');
}

export function loadPendingTrackBatch(): PendingTrackCard[] {
  try {
    if (Platform.OS === 'web') {
      const raw =
        typeof globalThis.localStorage !== 'undefined'
          ? globalThis.localStorage.getItem(pending_batch_storage_key)
          : null;
      return parsePendingTrackBatch(raw);
    }
    const file = getBatchFile();
    if (!file.exists) return [];
    return parsePendingTrackBatch(file.textSync());
  } catch {
    return [];
  }
}

export function savePendingTrackBatch(queue: readonly PendingTrackCard[]): void {
  try {
    const serialized = JSON.stringify(queue);
    if (Platform.OS === 'web') {
      if (typeof globalThis.localStorage !== 'undefined') {
        if (queue.length === 0) {
          globalThis.localStorage.removeItem(pending_batch_storage_key);
        } else {
          globalThis.localStorage.setItem(pending_batch_storage_key, serialized);
        }
      }
      return;
    }
    const dir = getBatchDirectory();
    dir.create({ intermediates: true, idempotent: true });
    if (queue.length === 0) {
      const file = getBatchFile();
      if (file.exists) {
        file.delete();
      }
      return;
    }
    const temp = new File(dir, 'pending-track-batch.tmp');
    temp.writeSync(serialized);
    temp.moveSync(getBatchFile(), { overwrite: true });
  } catch {
    // Best-effort persistence so background tracking never crashes on transient FS errors.
  }
}
