import { Directory, File, Paths } from 'expo-file-system';
import type { TripRepository } from '@/local/repository';
import {
  custom_stickers_setting_key,
  isValidStickerFileName,
  parseCustomStickerIndex,
  serializeCustomStickerIndex,
} from './sticker-index';
import type { CustomSticker, CustomStickerWithUri } from './sticker-types';

// Stored outside trip-media/ so orphan trip photo cleanup never deletes user stickers.
export function stickerDirectory(scope: string): Directory {
  return new Directory(Paths.document, 'custom-stickers', encodeURIComponent(scope));
}

export function stickerUri(scope: string, file_name: string): string | null {
  if (!isValidStickerFileName(file_name)) return null;
  try {
    const file = new File(stickerDirectory(scope), file_name);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

export async function saveStickerPng(
  scope: string,
  png_bytes: Uint8Array,
  id: string,
): Promise<{ file_name: string; uri: string }> {
  const safe_id = id.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe_id) {
    throw new Error('Invalid sticker ID.');
  }
  const dir = stickerDirectory(scope);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  const file_name = `${safe_id}.png`;
  const file = new File(dir, file_name);
  file.create({ overwrite: true });
  await file.write(png_bytes);
  return { file_name, uri: file.uri };
}

export function deleteStickerPng(scope: string, file_name: string): void {
  if (!isValidStickerFileName(file_name)) return;
  try {
    const file = new File(stickerDirectory(scope), file_name);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort local cleanup only.
  }
}

export async function loadCustomStickers(
  repo: TripRepository,
): Promise<CustomStickerWithUri[]> {
  const raw = await repo.getSetting(custom_stickers_setting_key);
  const parsed = parseCustomStickerIndex(raw);
  const resolved: CustomStickerWithUri[] = [];
  for (const item of parsed) {
    const uri = stickerUri(repo.scope, item.file_name);
    if (uri) {
      resolved.push({ ...item, uri });
    }
  }
  return resolved;
}

export async function saveCustomStickersIndex(
  repo: TripRepository,
  items: readonly CustomSticker[],
): Promise<void> {
  await repo.setSetting(custom_stickers_setting_key, serializeCustomStickerIndex(items));
}
