export interface UserDeviceRecord {
  device_id: string;
  user_id: string;
  platform: string | null;
  push_token: string | null;
  extra: Record<string, unknown>;
}

export interface UserDevicePayload {
  device_id: string;
  platform?: string | null;
  push_token?: string | null;
  extra?: Record<string, unknown>;
}

export function sanitizeDeviceBody(input: UserDevicePayload): UserDevicePayload {
  const body: UserDevicePayload = { device_id: input.device_id };
  if (input.platform === null) {
    body.platform = null;
  } else if (typeof input.platform === 'string' && input.platform.trim()) {
    body.platform = input.platform.trim();
  }
  if (input.push_token === null) {
    body.push_token = null;
  } else if (typeof input.push_token === 'string' && input.push_token.trim()) {
    body.push_token = input.push_token.trim();
  }
  if (input.extra && typeof input.extra === 'object' && !Array.isArray(input.extra)) {
    body.extra = input.extra;
  }
  return body;
}

export function parseUserDeviceRecord(raw: unknown): UserDeviceRecord {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const extra =
    obj.extra && typeof obj.extra === 'object' && !Array.isArray(obj.extra)
      ? (obj.extra as Record<string, unknown>)
      : {};
  return {
    device_id: typeof obj.device_id === 'string' ? obj.device_id : '',
    user_id: typeof obj.user_id === 'string' ? obj.user_id : '',
    platform: typeof obj.platform === 'string' ? obj.platform : null,
    push_token: typeof obj.push_token === 'string' ? obj.push_token : null,
    extra,
  };
}
