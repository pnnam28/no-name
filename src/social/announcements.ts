import type { TripRepository } from '@/local/repository';
import {
  hasUserReferenceFlag,
  markUserReferenceFlag,
} from '@/powersync/user-references';

export interface AppAnnouncement {
  id: string;
  reference_key: string;
  popup_reference_key: string;
  title: string;
  body: string;
  published_at: string;
}

export const app_announcements: readonly AppAnnouncement[] = [
  {
    id: 'announcement:update-2026-12-29',
    reference_key: 'announced_update_2026_12_29',
    popup_reference_key: 'popup_update_2026_12_29',
    title: "What's New: Stickers & Map Styles",
    body: [
      '• Fixed Instant sticker dragging on iOS.',
      '• Added sticker zoom from 1× to 2× (pinch or − / + buttons).',
      '• Updated Photo library and Camera into a single toggle.',
      '• Added Auto, Light, Dark, and Satellite map styles (Tools → Map).',
    ].join('\n'),
    published_at: '2026-12-29T12:08:00.000Z',
  },
  {
    id: 'announcement:update-2026-12-31',
    reference_key: 'announced_update_2026_12_31',
    popup_reference_key: 'popup_update_2026_12_31',
    title: "What's New: Adaptive GPS & Live Updates",
    body: [
      '• Added adaptive GPS tracking with Low, Balanced, and High accuracy plus Stationary sleep/wake.',
      '• Added GPS Settings (in Profile & Map tools) with custom per-mode intervals and geofence radius.',
      '• Added GPS Dev Data telemetry for live chip state, sensors, and wake signals.',
      '• Added batched live GPS uploads (20 pts / 2 min) and atomic card-batch syncing.',
      '• Connected real-time WebSocket and Push notifications directly to your Updates inbox.',
    ].join('\n'),
    published_at: '2026-12-31T22:14:00.000Z',
  },
];

export async function syncAppAnnouncements(
  repo: TripRepository,
  user_id: string,
): Promise<AppAnnouncement | null> {
  if (!user_id) return null;

  let pending_popup: AppAnnouncement | null = null;

  for (const item of app_announcements) {
    const already_announced = await hasUserReferenceFlag(user_id, item.reference_key);
    if (!already_announced) {
      await repo.addAnnouncementNotice({
        id: item.id,
        title: item.title,
        body: item.body,
        created_at: item.published_at,
      });
      await markUserReferenceFlag(user_id, item.reference_key);
    }

    const popup_seen = await hasUserReferenceFlag(user_id, item.popup_reference_key);
    if (!popup_seen) {
      pending_popup = item;
    }
  }

  return pending_popup;
}

export async function markAnnouncementPopupSeen(
  user_id: string,
  announcement: AppAnnouncement,
): Promise<void> {
  if (!user_id) return;
  await markUserReferenceFlag(user_id, announcement.popup_reference_key);
}
