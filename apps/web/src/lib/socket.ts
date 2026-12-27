'use client';

import type { ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import { io, type Socket } from 'socket.io-client';
import { redirectToLogin, refreshAccessToken } from '@/lib/api';
import { useAuth } from '@/stores/auth';

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socketInstance: ChatSocket | null = null;
let refreshingForSocket = false;
let retriedUnauthorized = false;

function resolveSocketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return 'http://localhost:4000';
}

export function getSocket(): ChatSocket {
  if (socketInstance) {
    return socketInstance;
  }

  const socket: ChatSocket = io(resolveSocketUrl(), {
    withCredentials: true,
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
    auth: (cb) => {
      cb({ token: useAuth.getState().accessToken ?? '' });
    },
  });

  socket.on('connect', () => {
    retriedUnauthorized = false;
  });

  socket.on('connect_error', (err) => {
    if (err.message !== 'UNAUTHORIZED') {
      return;
    }

    if (useAuth.getState().tabScopedDemo) {
      socket.disconnect();
      useAuth.getState().clear();
      redirectToLogin();
      return;
    }

    if (refreshingForSocket) {
      return;
    }

    if (retriedUnauthorized) {
      socket.disconnect();
      useAuth.getState().clear();
      redirectToLogin();
      return;
    }

    refreshingForSocket = true;
    void refreshAccessToken()
      .then(() => {
        retriedUnauthorized = true;
        if (socketInstance === socket) {
          socket.connect();
        }
      })
      .catch(() => {
        socket.disconnect();
        useAuth.getState().clear();
        redirectToLogin();
      })
      .finally(() => {
        refreshingForSocket = false;
      });
  });

  socketInstance = socket;
  return socket;
}

export function disconnectSocket(): void {
  if (!socketInstance) {
    return;
  }
  socketInstance.removeAllListeners();
  socketInstance.disconnect();
  socketInstance = null;
  refreshingForSocket = false;
  retriedUnauthorized = false;
}
