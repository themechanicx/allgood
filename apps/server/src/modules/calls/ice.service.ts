import type { IceServerDTO } from '@chat/shared';
import type { Logger } from 'pino';

export interface IceConfig {
  meteredAppName?: string;
  meteredApiKey?: string;
  turnUrl?: string;
  turnUsername?: string;
  turnCredential?: string;
  logger?: Logger;
}

export interface IceServerResult {
  iceServers: IceServerDTO[];
  hasTurn: boolean;
}

export interface IceService {
  getIceServers(): Promise<IceServerResult>;
}

const DEFAULT_STUN: IceServerDTO[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

const METERED_CACHE_MS = 10 * 60 * 1000;

export function createIceService(config: IceConfig): IceService {
  let cached: { result: IceServerResult; expiresAt: number } | null = null;

  async function getIceServers(): Promise<IceServerResult> {
    if (config.meteredAppName && config.meteredApiKey) {
      if (cached && cached.expiresAt > Date.now()) {
        return cached.result;
      }
      try {
        const url = `https://${encodeURIComponent(config.meteredAppName)}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(config.meteredApiKey)}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(url, { signal: controller.signal }).finally(() =>
          clearTimeout(timeout),
        );
        if (res.ok) {
          const data = (await res.json()) as unknown;
          if (Array.isArray(data) && data.length > 0) {
            const servers = data as IceServerDTO[];
            const hasTurn = servers.some((s) => {
              const list = Array.isArray(s.urls) ? s.urls : [s.urls];
              return list.some((u) => typeof u === 'string' && u.startsWith('turn'));
            });
            const result = { iceServers: servers, hasTurn };
            cached = { result, expiresAt: Date.now() + METERED_CACHE_MS };
            return result;
          }
        }
        config.logger?.warn({ status: res.status }, 'Metered TURN fetch failed; using STUN fallback');
      } catch (err) {
        const msg = err instanceof Error ? err.name : 'unknown';
        config.logger?.warn({ errorName: msg }, 'Metered TURN request error; using STUN fallback');
      }
    }

    if (config.turnUrl) {
      const turnServer: IceServerDTO = { urls: config.turnUrl };
      if (config.turnUsername) turnServer.username = config.turnUsername;
      if (config.turnCredential) turnServer.credential = config.turnCredential;
      return {
        iceServers: [...DEFAULT_STUN, turnServer],
        hasTurn: true,
      };
    }

    return {
      iceServers: DEFAULT_STUN,
      hasTurn: false,
    };
  }

  return { getIceServers };
}
