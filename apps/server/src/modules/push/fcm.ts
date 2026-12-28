import crypto from 'node:crypto';
import type { Logger } from 'pino';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface FcmSendResult {
  sent: number;
  failed: number;
  deadTokens: string[];
  lastError: string | null;
}

export interface FcmClient {
  readonly enabled: boolean;
  sendDataToTokens(
    tokens: string[],
    data: Record<string, string>,
    opts?: { priority?: 'HIGH' | 'NORMAL'; ttlSeconds?: number },
  ): Promise<FcmSendResult>;
}

function parseServiceAccount(raw?: string): ServiceAccount | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const decoded = trimmed.startsWith('{')
    ? trimmed
    : Buffer.from(trimmed, 'base64').toString('utf8');
  const parsed = JSON.parse(decoded) as Partial<ServiceAccount>;
  if (
    typeof parsed.project_id !== 'string' ||
    typeof parsed.client_email !== 'string' ||
    typeof parsed.private_key !== 'string' ||
    !parsed.project_id ||
    !parsed.client_email ||
    !parsed.private_key
  ) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON missing project_id, client_email, or private_key');
  }
  return {
    project_id: parsed.project_id,
    client_email: parsed.client_email,
    private_key: parsed.private_key.replace(/\\n/g, '\n'),
    token_uri:
      typeof parsed.token_uri === 'string' && parsed.token_uri
        ? parsed.token_uri
        : 'https://oauth2.googleapis.com/token',
  };
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export function createFcmClient(rawServiceAccount?: string, logger?: Logger): FcmClient {
  let account: ServiceAccount | null = null;
  try {
    account = parseServiceAccount(rawServiceAccount);
  } catch (err) {
    logger?.error({ err }, 'Invalid FIREBASE_SERVICE_ACCOUNT_JSON; native FCM disabled');
    account = null;
  }

  let cachedToken: { token: string; expiresAt: number } | null = null;

  async function getAccessToken(sa: ServiceAccount): Promise<string> {
    const nowMs = Date.now();
    if (cachedToken && cachedToken.expiresAt > nowMs + 60_000) {
      return cachedToken.token;
    }

    const nowSec = Math.floor(nowMs / 1000);
    const tokenUri = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    );
    const unsigned = `${header}.${claims}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const signature = signer.sign(sa.private_key).toString('base64url');
    const assertion = `${unsigned}.${signature}`;

    const resp = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`FCM OAuth token exchange failed (${resp.status}): ${txt.slice(0, 160)}`);
    }
    const body = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) {
      throw new Error('FCM OAuth response missing access_token');
    }
    const ttlMs = Math.max(300, Number(body.expires_in ?? 3000) - 300) * 1000;
    cachedToken = { token: body.access_token, expiresAt: nowMs + ttlMs };
    return body.access_token;
  }

  async function sendDataToTokens(
    tokens: string[],
    data: Record<string, string>,
    opts: { priority?: 'HIGH' | 'NORMAL'; ttlSeconds?: number } = {},
  ): Promise<FcmSendResult> {
    if (!account || tokens.length === 0) {
      return { sent: 0, failed: 0, deadTokens: [], lastError: null };
    }

    const sa = account;
    let accessToken: string;
    try {
      accessToken = await getAccessToken(sa);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger?.warn({ err }, 'FCM OAuth token fetch failed');
      return { sent: 0, failed: tokens.length, deadTokens: [], lastError: msg };
    }

    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
    const priority = opts.priority ?? 'HIGH';
    const ttl = `${Math.max(10, Math.floor(opts.ttlSeconds ?? 60))}s`;
    const deadTokens: string[] = [];
    let sent = 0;
    let failed = 0;
    let lastError: string | null = null;

    await Promise.allSettled(
      tokens.map(async (token) => {
        try {
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token,
                data,
                android: {
                  priority,
                  ttl,
                },
              },
            }),
          });
          if (resp.ok) {
            sent += 1;
            return;
          }
          failed += 1;
          const errText = await resp.text().catch(() => '');
          lastError = `FCM HTTP ${resp.status}: ${errText.slice(0, 160)}`;
          if (resp.status === 404 || errText.includes('UNREGISTERED')) {
            deadTokens.push(token);
          } else {
            logger?.warn({ status: resp.status, body: errText.slice(0, 200) }, 'FCM send failed');
          }
        } catch (err) {
          failed += 1;
          lastError = err instanceof Error ? err.message : String(err);
          logger?.warn({ err }, 'FCM send request error');
        }
      }),
    );

    return { sent, failed, deadTokens, lastError };
  }

  return {
    enabled: Boolean(account),
    sendDataToTokens,
  };
}
