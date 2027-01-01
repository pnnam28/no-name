import { io, type Socket } from 'socket.io-client';
import { backend_url } from '../config';
import {
  buildEventsSocketUrl,
  parseSocketNotification,
  type SocketNotificationPayload,
} from './events-socket.logic';

export type { SocketNotificationPayload };

export type SocketNotificationListener = (payload: SocketNotificationPayload) => void;
export type SocketMessageListener = (message: string) => void;

let events_socket: Socket | null = null;
let current_token: string | null = null;
const notification_listeners = new Set<SocketNotificationListener>();
const message_listeners = new Set<SocketMessageListener>();

function ensureSocket(): Socket {
  if (events_socket) {
    return events_socket;
  }
  const socket_url = buildEventsSocketUrl(backend_url);
  const socket = io(socket_url, {
    transports: ['websocket'],
    auth: { token: current_token ?? '' },
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 15000,
  });

  socket.on('notification', (raw: unknown) => {
    const payload = parseSocketNotification(raw);
    if (!payload) {
      if (__DEV__) {
        console.warn('[events-socket] Ignored malformed notification payload:', raw);
      }
      return;
    }
    for (const listener of notification_listeners) {
      listener(payload);
    }
  });

  socket.on('message', (raw: unknown) => {
    const message = typeof raw === 'string' ? raw : String(raw ?? '');
    if (__DEV__) {
      console.log('[events-socket] message:', message);
    }
    for (const listener of message_listeners) {
      listener(message);
    }
  });

  socket.on('connect_error', (error: Error) => {
    if (__DEV__) {
      console.warn('[events-socket] connect_error:', error.message);
    }
  });

  events_socket = socket;
  return socket;
}

export function connectEventsSocket(access_token: string): void {
  const trimmed = access_token.trim();
  if (!trimmed) {
    disconnectEventsSocket();
    return;
  }
  const token_changed = current_token !== trimmed;
  current_token = trimmed;
  const socket = ensureSocket();
  socket.auth = { token: trimmed };

  if (token_changed && socket.connected) {
    socket.disconnect();
  }
  if (!socket.connected) {
    socket.connect();
  }
}

export function disconnectEventsSocket(): void {
  current_token = null;
  if (!events_socket) {
    return;
  }
  events_socket.disconnect();
}

export function subscribeSocketNotifications(
  listener: SocketNotificationListener,
): () => void {
  notification_listeners.add(listener);
  return () => {
    notification_listeners.delete(listener);
  };
}

export function subscribeSocketMessages(
  listener: SocketMessageListener,
): () => void {
  message_listeners.add(listener);
  return () => {
    message_listeners.delete(listener);
  };
}

export function sendEventsMessage(message: string): boolean {
  if (!events_socket?.connected) {
    return false;
  }
  events_socket.emit('message', message);
  return true;
}
