export type StickerBorderStyle = 'clean' | 'die_cut' | 'thick';

export type StickerSource = number | { uri: string };

export interface CustomSticker {
  id: string;
  label: string;
  file_name: string;
  border: StickerBorderStyle;
  cutout_applied: boolean;
  created_at: string;
}

export interface CustomStickerWithUri extends CustomSticker {
  uri: string;
}
