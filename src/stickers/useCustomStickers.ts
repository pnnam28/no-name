import { useCallback, useEffect, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { useLocalData } from '@/local/LocalDataProvider';
import {
  normalizeStickerLabel,
  prependCustomSticker,
  removeCustomStickerById,
} from './sticker-index';
import {
  deleteStickerPng,
  loadCustomStickers,
  saveCustomStickersIndex,
  saveStickerPng,
} from './sticker-storage';
import { exportCustomStickerPng } from './sticker-engine';
import type {
  CustomSticker,
  CustomStickerWithUri,
  StickerBorderStyle,
} from './sticker-types';

export interface CreateCustomStickerInput {
  prepared_uri: string;
  cutout_applied: boolean;
  border: StickerBorderStyle;
  label?: string;
}

export function useCustomStickers() {
  const repo = useLocalData();
  const [stickers, setStickers] = useState<CustomStickerWithUri[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const items = await loadCustomStickers(repo);
      setStickers(items);
    } catch (error) {
      console.warn('[stickers] Failed to load custom stickers:', error);
    } finally {
      setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    let active = true;
    void loadCustomStickers(repo)
      .then((items) => {
        if (active) setStickers(items);
      })
      .catch((error) => {
        console.warn('[stickers] Failed to load custom stickers:', error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repo]);

  const createSticker = useCallback(
    async (input: CreateCustomStickerInput): Promise<CustomStickerWithUri> => {
      const id = `cs-${randomUUID()}`;
      const png_bytes = await exportCustomStickerPng({
        uri: input.prepared_uri,
        cutout_applied: input.cutout_applied,
        border: input.border,
      });
      const saved = await saveStickerPng(repo.scope, png_bytes, id);
      const created: CustomSticker = {
        id,
        label: normalizeStickerLabel(input.label, stickers.length + 1),
        file_name: saved.file_name,
        border: input.border,
        cutout_applied: input.cutout_applied,
        created_at: new Date().toISOString(),
      };

      const { items: next_items, evicted } = prependCustomSticker(stickers, created);
      try {
        await saveCustomStickersIndex(repo, next_items);
      } catch (error) {
        deleteStickerPng(repo.scope, saved.file_name);
        throw error;
      }

      for (const old of evicted) {
        deleteStickerPng(repo.scope, old.file_name);
      }

      const created_with_uri: CustomStickerWithUri = { ...created, uri: saved.uri };
      setStickers((current) => {
        const merged = prependCustomSticker(current, created_with_uri).items as CustomStickerWithUri[];
        return merged;
      });
      return created_with_uri;
    },
    [repo, stickers],
  );

  const deleteSticker = useCallback(
    async (sticker_id: string): Promise<void> => {
      const { items: next_items, removed } = removeCustomStickerById(stickers, sticker_id);
      if (!removed) return;
      await saveCustomStickersIndex(repo, next_items);
      deleteStickerPng(repo.scope, removed.file_name);
      setStickers((current) => current.filter((item) => item.id !== sticker_id));
    },
    [repo, stickers],
  );

  return {
    stickers,
    loading,
    createSticker,
    deleteSticker,
    reload,
  };
}
