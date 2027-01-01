export interface SocketNotificationPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export function buildEventsSocketUrl(base_url: string): string {
  return `${base_url.trim().replace(/\/+$/, '')}/events`;
}

export function parseSocketNotification(raw: unknown): SocketNotificationPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const body = typeof obj.body === 'string' ? obj.body.trim() : '';
  if (!title && !body) {
    return null;
  }
  const payload: SocketNotificationPayload = { title, body };
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    payload.data = obj.data as Record<string, unknown>;
  }
  return payload;
}

export function extractNotificationTripId(
  data: Record<string, unknown> | undefined,
): string | null {
  if (!data) return null;
  const raw = data.trip_id;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}
